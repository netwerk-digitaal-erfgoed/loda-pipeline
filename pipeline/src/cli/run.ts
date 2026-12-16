import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {getPipelineConfig} from '../config.js';
import logger from '../logger.js';
import type {StageGroupName} from '../transform/stages.js';
import {
  checkStep,
  describeStep,
  rdf2edmStep,
  recordStep,
  transformStep,
  uploadStep,
} from './steps.js';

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
async function run(pipeline: string, upload: boolean) {
  // Workflow parameters: the paths on the shared volume.
  const {dir, files} = (await getPipelineConfig(pipeline)).output;
  const baseName = path.parse(files.nt).name;
  const volume = {
    dir,
    datasetFile: path.join(dir, `${baseName}.dataset.json`),
    schemaApFile: path.join(dir, `${baseName}.nde-schema-ap.nt`),
    ntFile: files.nt,
    ntGzFile: files.ntGz,
    edmXmlZipFile: files.edmXmlZip,
    descriptionFile: files.description,
  };
  const onVolume = (file: string) => path.join(volume.dir, file);
  await mkdir(volume.dir, {recursive: true});

  const check = await checkStep({
    pipeline,
    datasetFile: volume.datasetFile,
  });

  // when: {{steps.check.outputs.parameters.status}} == ready
  if (check.status !== 'ready') {
    logger.info('Dataset unchanged since the last run; nothing to do');
    return;
  }
  const groups = JSON.parse(check.groups) as StageGroupName[];

  // when: nde-schema-ap in {{steps.check.outputs.parameters.groups}}
  const runSchemaAp = groups.includes('nde-schema-ap');
  if (runSchemaAp) {
    await transformStep({
      pipeline,
      stage: 'nde-schema-ap',
      outputFile: volume.schemaApFile,
    });
  }

  await transformStep({
    pipeline,
    stage: 'edm',
    inputFile: runSchemaAp ? volume.schemaApFile : undefined,
    outputFile: onVolume(volume.ntFile),
  });

  await rdf2edmStep({
    mountDir: volume.dir,
    inputFile: volume.ntFile,
    outputFile: volume.edmXmlZipFile,
  });

  await describeStep({
    pipeline,
    datasetFile: volume.datasetFile,
    ntFile: onVolume(volume.ntFile),
    ntGzFile: onVolume(volume.ntGzFile),
    edmXmlZipFile: onVolume(volume.edmXmlZipFile),
    descriptionFile: onVolume(volume.descriptionFile),
  });

  await uploadStep({pipeline, upload});

  // when: {{workflow.parameters.upload}} == true
  if (upload) {
    await recordStep({
      pipeline,
      sourceFingerprint: check.sourceFingerprint,
      pipelineVersion: check.pipelineVersion,
    });
  }
}
