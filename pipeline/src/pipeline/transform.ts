import {
  type DatasetSelector,
  type ImportResolver,
  Pipeline,
  type Stage,
  type StageOutputResolver,
} from '@lde/pipeline';
import {LoggerReporter} from '@lde/pipeline-logger-reporter';
import logger from '../logger.js';
import {OutputFileWriter} from './output-writer.js';
import {StatusAwareReporter} from './status-reporter.js';

export interface TransformOptions {
  /** Name of the run, for logging. */
  name: string;
  datasetSelector: DatasetSelector;
  distributionResolver: ImportResolver;
  stageOutputResolver: StageOutputResolver;
  /** Where chained stages write their output for the next stage to query. */
  stageOutputDir: string;
  stages: Stage[];
  /** Where to write the output, as N-Triples. */
  outputFile: string;
}

/**
 * Run stages on a dataset and write the output to a file. Does not check
 * provenance: the dataset is always processed. Throws when the run fails or
 * generates no triples.
 */
export async function transform({
  name,
  datasetSelector,
  distributionResolver,
  stageOutputResolver,
  stageOutputDir,
  stages,
  outputFile,
}: TransformOptions): Promise<void> {
  const statusReporter = new StatusAwareReporter();
  const pipeline = new Pipeline({
    name,
    datasetSelector,
    distributionResolver,
    stages,
    writers: new OutputFileWriter(outputFile),
    chaining: {stageOutputResolver, outputDir: stageOutputDir},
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
  statusReporter.assertSucceeded(name);
}
