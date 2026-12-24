import {Command, Option} from '@commander-js/extra-typings';
import {applicationConfig, getPipelineConfig} from '../config/index.js';
import {STAGE_GROUPS, type StageGroupName} from '../pipeline/scan-stages.js';
import {baseDir, datasetOptions, qleverOptions} from './options.js';

export const command = new Command('transform')
  .description(
    'Run a stage group on the dataset, as check wrote it or as the register describes it',
  )
  .requiredOption('--pipeline <name>', 'name of the pipeline in pipelines.yaml')
  .addOption(
    new Option('--group <group>', 'stage group to run')
      .choices(STAGE_GROUPS)
      .makeOptionMandatory(),
  )
  .requiredOption('--outputFile <outputFile>', 'where to write the N-Triples')
  .option(
    '--inputFile <inputFile>',
    "RDF file to use instead of the dataset's distributions",
  )
  .option(
    '--inputDatasetFile <inputDatasetFile>',
    'dataset file written by check; defaults to the one of the pipeline with --inputFile, and to the register without',
  )
  .option(
    '--force',
    'download the data dump again, even when it is already downloaded',
    false,
  )
  .action(async options => {
    await transform({
      pipeline: options.pipeline,
      stage: options.group,
      datasetFile: options.inputDatasetFile,
      inputFile: options.inputFile,
      outputFile: options.outputFile,
      force: options.force,
    });
  });

/**
 * Run one stage group on the dataset from a dataset file the check step wrote,
 * or else from the register or the pipeline's local description. An input
 * file replaces the dataset's distributions; without a dataset file it takes
 * the metadata from the pipeline's own. A data dump that is already downloaded
 * is used as it is, unless `force` is set.
 */
export async function transform({
  pipeline,
  stage,
  datasetFile,
  inputFile,
  outputFile,
  force = false,
}: {
  pipeline: string;
  stage: StageGroupName;
  datasetFile?: string;
  inputFile?: string;
  outputFile: string;
  force?: boolean;
}): Promise<void> {
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {runTransform} = await import('../pipeline/index.js');

  const pipelineConfig = await getPipelineConfig(pipeline);
  const sourceDatasetFile =
    datasetFile ??
    (inputFile === undefined
      ? undefined
      : pipelineConfig.paths.sourceDescription);
  await runTransform({
    name: `${pipeline}-${stage}`,
    source:
      sourceDatasetFile === undefined
        ? {dataset: datasetOptions(pipelineConfig)}
        : {datasetFile: sourceDatasetFile, inputFile},
    qlever: qleverOptions(force),
    stages: {
      group: stage,
      baseDir: baseDir(),
      overrideDirs: [pipelineConfig.paths.pipelineDir],
      validationOutputDir: applicationConfig.getPath(
        applicationConfig.VALIDATION_OUTPUT_DIR,
      ),
      batchSize: applicationConfig.STAGE_BATCH_SIZE,
      maxConcurrency: applicationConfig.STAGE_MAX_CONCURRENCY,
      maxResults: pipelineConfig.stages.maxResults,
    },
    stageOutputDir: applicationConfig.getPath(
      applicationConfig.STAGE_OUTPUT_DIR,
      stage,
    ),
    outputFile,
  });
}
