import {type ImportResolver, Pipeline} from '@lde/pipeline';
import {applicationConfig, type PipelineConfig} from '../config.js';
import {createDatasetSelector} from './dataset-selector.js';
import {createQleverResolvers} from './distribution-resolver.js';
import {createProvenance} from '../check/provenance.js';
import {createStages} from './stage.js';
import {createRdf2EdmTaskRunner, Rdf2EdmWriter} from './rdf2edm-writer.js';
import {LoggerReporter} from '@lde/pipeline-logger-reporter';
import logger from '../logger.js';
import {computePipelineVersion} from './version.js';
import {StatusAwareReporter} from './status-reporter.js';

export async function build(pipelineConfig: PipelineConfig): Promise<{
  pipeline: Pipeline;
  distributionResolver: ImportResolver;
  statusReporter: StatusAwareReporter;
}> {
  const datasetFilePath: string | undefined = pipelineConfig.dataset.file
    ? applicationConfig.getPath(pipelineConfig.dataset.file)
    : undefined;
  const datasetSelector = await createDatasetSelector(
    new URL(pipelineConfig.dataset.uri),
    new URL(applicationConfig.REGISTRY_ENDPOINT),
    datasetFilePath,
  );

  const {distributionResolver, stageOutputResolver} =
    await createQleverResolvers(
      applicationConfig.getPath(applicationConfig.IMPORT_DIR),
      applicationConfig.QLEVER_MEMORY_GB,
      applicationConfig.QLEVER_ENV,
      applicationConfig.QLEVER_IMAGE,
    );

  const stages = await createStages(
    applicationConfig.getPath(applicationConfig.BASE_CONFIG_DIR),
    applicationConfig.getPath(applicationConfig.VALIDATION_OUTPUT_DIR),
    {
      batchSize: applicationConfig.STAGE_BATCH_SIZE,
      maxConcurrency: applicationConfig.STAGE_MAX_CONCURRENCY,
    },
    pipelineConfig.overrides?.map(dir => applicationConfig.getPath(dir)),
    pipelineConfig.maxResults,
  );

  const writers = new Rdf2EdmWriter(
    createRdf2EdmTaskRunner(pipelineConfig.output.dir, applicationConfig),
    logger.child({component: 'rdf2edm'}),
    pipelineConfig,
  );

  const provenanceStore = await createProvenance(pipelineConfig);

  const pipelineVersion = await computePipelineVersion(
    pipelineConfig,
    [
      applicationConfig.BASE_CONFIG_DIR,
      ...(pipelineConfig.overrides ?? []),
    ].map(dir => applicationConfig.getPath(dir)),
    applicationConfig.RDF2EDM_IMAGE,
  );

  const statusReporter = new StatusAwareReporter();

  const pipeline = new Pipeline({
    name: pipelineConfig.name,
    datasetSelector,
    distributionResolver,
    stages,
    writers,
    chaining: {
      stageOutputResolver,
      outputDir: applicationConfig.getPath(applicationConfig.STAGE_OUTPUT_DIR),
    },
    reporter: [
      new LoggerReporter(logger.child({component: 'pipeline'})),
      statusReporter,
    ],
    provenanceStore,
    pipelineVersion,
  });

  return {pipeline, distributionResolver, statusReporter};
}
