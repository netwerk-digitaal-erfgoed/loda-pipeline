import {Dataset, Distribution} from '@lde/dataset';
import {
  type DatasetSelector,
  ManualDatasetSelection,
  Pipeline,
} from '@lde/pipeline';
import {LoggerReporter} from '@lde/pipeline-logger-reporter';
import {applicationConfig, type PipelineConfig} from '../config.js';
import logger from '../logger.js';
import {
  createDatasetSelector,
  selectOne,
} from '../pipeline/dataset-selector.js';
import {createQleverResolvers} from '../pipeline/distribution-resolver.js';
import {
  type PipelineStatus,
  StatusAwareReporter,
} from '../pipeline/status-reporter.js';
import {OutputFileWriter} from './output-writer.js';
import {createStages, StageGroupName} from './stages.js';

export interface TransformOptions {
  /** The stage group to run. */
  stage: StageGroupName;
  /**
   * An RDF file to transform, such as the output of an earlier stage group.
   * Without it, the dataset's own data dump is imported.
   */
  inputFile?: string;
  /** Where to write the output, as N-Triples. */
  outputFile: string;
}

export interface TransformResult {
  status: PipelineStatus;
  errors: Error[];
}

/**
 * Run one stage group of a pipeline on its dataset and write the output to a
 * file, validating it against the group's shapes. Does not check provenance:
 * the dataset is always processed.
 */
export async function transform(
  pipelineConfig: PipelineConfig,
  options: TransformOptions,
): Promise<TransformResult> {
  const {distributionResolver, stageOutputResolver} =
    await createQleverResolvers(
      applicationConfig.getPath(applicationConfig.IMPORT_DIR),
      applicationConfig.QLEVER_MEMORY_GB,
      applicationConfig.QLEVER_ENV,
      applicationConfig.QLEVER_IMAGE,
    );

  const statusReporter = new StatusAwareReporter();
  const pipeline = new Pipeline({
    name: `${pipelineConfig.name}-${options.stage}`,
    datasetSelector: await datasetSelector(pipelineConfig, options.inputFile),
    distributionResolver,
    stages: await createStages(pipelineConfig, options.stage),
    writers: new OutputFileWriter(options.outputFile),
    chaining: {
      stageOutputResolver,
      outputDir: applicationConfig.getPath(
        applicationConfig.STAGE_OUTPUT_DIR,
        options.stage,
      ),
    },
    reporter: [
      new LoggerReporter(logger.child({component: 'pipeline'})),
      statusReporter,
    ],
  });

  try {
    await pipeline.run();
  } finally {
    await distributionResolver.cleanup();
  }

  return {status: statusReporter.status, errors: statusReporter.errors};
}

/**
 * Selects the pipeline's dataset. With an input file, the dataset keeps its
 * metadata, which the queries bind to, but is read from that file only.
 */
async function datasetSelector(
  pipelineConfig: PipelineConfig,
  inputFile?: string,
): Promise<DatasetSelector> {
  const selector = await createDatasetSelector(
    new URL(pipelineConfig.dataset.uri),
    new URL(applicationConfig.REGISTRY_ENDPOINT),
    pipelineConfig.dataset.file
      ? applicationConfig.getPath(pipelineConfig.dataset.file)
      : undefined,
  );
  if (inputFile === undefined) {
    return selector;
  }

  const dataset = await selectOne(selector);
  return new ManualDatasetSelection([
    new Dataset({
      iri: dataset.iri,
      title: dataset.title,
      description: dataset.description,
      language: dataset.language,
      license: dataset.license,
      creator: dataset.creator,
      publisher: dataset.publisher,
      distributions: [Distribution.localFile(inputFile)],
    }),
  ]);
}
