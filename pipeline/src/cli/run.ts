import {mkdir} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {getPipelineConfig} from '../config.js';
import logger from '../logger.js';
import type {StageGroupName} from '../pipeline/scan-stages.js';
import {check} from './check.js';
import {describe} from './describe.js';
import {rdf2edm} from './rdf2edm.js';
import {record} from './record.js';
import {transform} from './transform.js';
import {upload} from './upload.js';

const {positionals, values} = parseArgs({
  allowPositionals: true,
  options: {upload: {type: 'boolean', default: false}},
});
if (positionals.length !== 1) {
  console.error('Usage: run <name> [--upload]');
  process.exit(1);
}

try {
  await run(positionals[0], values.upload);
} catch (error) {
  logger.error(error, 'Pipeline failed');
  process.exitCode = 1;
}

/**
 * Simulates the Argo workflow locally. Everything here is what Argo does
 * through the workflow configuration: fixing the paths on the shared volume,
 * passing output parameters on as strings, and deciding with `when:`
 * conditions which steps run. Each step call stands for one Argo task.
 */
async function run(pipeline: string, doUpload: boolean) {
  // Workflow parameters: the shared volume and the paths on it.
  const {dir, files, paths} = (await getPipelineConfig(pipeline)).output;
  await mkdir(dir, {recursive: true});

  const checked = await check({pipeline, datasetFile: paths.dataset});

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
      outputFile: paths.schemaAp,
    });
  }

  await transform({
    pipeline,
    stage: 'edm',
    input: runSchemaAp
      ? {file: paths.schemaAp, datasetFile: paths.dataset}
      : undefined,
    outputFile: paths.nt,
  });

  await rdf2edm({
    mountDir: dir,
    inputFile: files.nt,
    outputFile: files.edmXmlZip,
  });

  await describe({
    pipeline,
    datasetFile: paths.dataset,
    ntFile: paths.nt,
    ntGzFile: paths.ntGz,
    edmXmlZipFile: paths.edmXmlZip,
    descriptionFile: paths.description,
  });

  await upload({
    pipeline,
    ntGzFile: paths.ntGz,
    edmXmlZipFile: paths.edmXmlZip,
    descriptionFile: paths.description,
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
