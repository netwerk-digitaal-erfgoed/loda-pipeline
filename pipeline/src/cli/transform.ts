import {applicationConfig, getPipelineConfig} from '../config.js';
import {runTransform} from '../pipeline/index.js';
import type {StageGroupName} from '../pipeline/scan-stages.js';
import {
  baseDir,
  datasetOptions,
  overrideDirs,
  qleverOptions,
} from './options.js';

/**
 * Run one stage group, from the dataset's own data dump, or from an input
 * file with the dataset metadata the check step wrote.
 */
export async function transform({
  pipeline,
  stage,
  input,
  outputFile,
}: {
  pipeline: string;
  stage: StageGroupName;
  input?: {file: string; datasetFile: string};
  outputFile: string;
}): Promise<void> {
  const pipelineConfig = await getPipelineConfig(pipeline);
  await runTransform({
    name: `${pipeline}-${stage}`,
    source: input
      ? {inputFile: input.file, datasetFile: input.datasetFile}
      : {dataset: datasetOptions(pipelineConfig)},
    qlever: qleverOptions(),
    stages: {
      group: stage,
      baseDir: baseDir(),
      overrideDirs: overrideDirs(pipelineConfig),
      validationOutputDir: applicationConfig.getPath(
        applicationConfig.VALIDATION_OUTPUT_DIR,
      ),
      batchSize: applicationConfig.STAGE_BATCH_SIZE,
      maxConcurrency: applicationConfig.STAGE_MAX_CONCURRENCY,
      maxResults: pipelineConfig.maxResults,
    },
    stageOutputDir: applicationConfig.getPath(
      applicationConfig.STAGE_OUTPUT_DIR,
      stage,
    ),
    outputFile,
  });
}
