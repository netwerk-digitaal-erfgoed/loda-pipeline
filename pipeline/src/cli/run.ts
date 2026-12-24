import {mkdir} from 'node:fs/promises';
import {Command} from '@commander-js/extra-typings';
import {getPipelineConfig} from '../config/index.js';
import logger from '../logger.js';
import type {StageGroupName} from '../pipeline/scan-stages.js';
import {check} from './check.js';
import {describe} from './describe.js';
import {rdf2edm} from './rdf2edm.js';
import {record} from './record.js';
import {transform} from './transform.js';
import {upload} from './upload.js';

export const command = new Command('run')
  .description('Run the full pipeline')
  .requiredOption('--pipeline <name>', 'name of the pipeline in pipelines.yaml')
  .option(
    '--local',
    'allow file: distributions in the local dataset description',
    false,
  )
  .option('--upload', 'upload and record; dry-runs the upload without', false)
  .option(
    '--force',
    'download the data dump again, even when it is already downloaded',
    false,
  )
  .action(async options => {
    await run(options);
  });

/**
 * Simulates the Argo workflow locally. Everything here is what Argo does
 * through the workflow configuration: fixing the paths on the shared volume,
 * passing output parameters on as strings, and deciding with `when:`
 * conditions which steps run. Each step call stands for one Argo task.
 */
export async function run({
  pipeline,
  upload: doUpload,
  local,
  force,
}: {
  pipeline: string;
  upload: boolean;
  local: boolean;
  force: boolean;
}): Promise<void> {
  // Workflow parameters: the shared volume and the paths on it.
  const {outputDir, sourceDescription, outputDescription, getOutputFile} = (
    await getPipelineConfig(pipeline)
  ).paths;
  await mkdir(outputDir, {recursive: true});

  const checked = await check({
    pipeline,
    datasetFile: sourceDescription,
    local,
  });

  // when: {{steps.check.outputs.parameters.status}} == ready
  if (checked.status !== 'ready') {
    logger.info('Dataset unchanged since the last run; nothing to do');
    return;
  }
  const groups = JSON.parse(checked.groups) as StageGroupName[];

  // when: nde-schema-ap in {{steps.check.outputs.parameters.groups}}
  const runSchemaAp = groups.includes('nde-schema-ap');
  if (runSchemaAp) {
    await transform({
      pipeline,
      stage: 'nde-schema-ap',
      datasetFile: sourceDescription,
      outputFile: getOutputFile('nde-schema-ap', 'n-triples').path,
      force,
    });
  }

  await transform({
    pipeline,
    stage: 'edm',
    datasetFile: sourceDescription,
    inputFile: runSchemaAp
      ? getOutputFile('nde-schema-ap', 'n-triples').path
      : undefined,
    outputFile: getOutputFile('edm', 'n-triples').path,
    force,
  });

  await rdf2edm({
    mountDir: outputDir,
    inputFile: getOutputFile('edm', 'n-triples').name,
    outputFile: getOutputFile('edm', 'rdf+xml', 'zip').name,
  });

  await describe({
    pipeline,
    datasetFile: sourceDescription,
    ntFile: getOutputFile('edm', 'n-triples').path,
    ntGzFile: getOutputFile('edm', 'n-triples', 'gzip').path,
    edmXmlZipFile: getOutputFile('edm', 'rdf+xml', 'zip').path,
    descriptionFile: outputDescription,
  });

  await upload({
    pipeline,
    ntGzFile: getOutputFile('edm', 'n-triples', 'gzip').path,
    edmXmlZipFile: getOutputFile('edm', 'rdf+xml', 'zip').path,
    descriptionFile: outputDescription,
    upload: doUpload,
  });

  // when: {{workflow.parameters.upload}} == true
  if (doUpload) {
    await record({
      pipeline,
      sourceFingerprint: checked.sourceFingerprint,
      pipelineVersion: checked.pipelineVersion,
    });
  }
}
