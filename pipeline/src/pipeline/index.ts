import {
  createDatasetFileSelector,
  createDatasetSelector,
  type DatasetSelectorOptions,
} from './dataset-selector.js';
import {
  createQleverResolvers,
  type QleverOptions,
} from './distribution-resolver.js';
import {createStages, type StagesOptions} from './stages.js';
import {transform} from './transform.js';

export interface RunTransformOptions {
  /** Name of the run, for logging. */
  name: string;
  /**
   * The dataset looked up in the register or its local description, or the
   * dataset the check step wrote, optionally with an RDF file such as the
   * output of an earlier stage group in place of its distributions.
   */
  source:
    | {dataset: DatasetSelectorOptions}
    | {datasetFile: string; inputFile?: string};
  qlever: QleverOptions;
  stages: StagesOptions;
  /** Where chained stages write their output for the next stage to query. */
  stageOutputDir: string;
  /** Where to write the output, as N-Triples. */
  outputFile: string;
}

/**
 * Run one stage group on the dataset and write the output to a file,
 * validating it against the group's shapes. Throws when the run fails or
 * generates no triples.
 */
export async function runTransform({
  name,
  source,
  qlever,
  stages: stagesOptions,
  stageOutputDir,
  outputFile,
}: RunTransformOptions): Promise<void> {
  const [{distributionResolver, stageOutputResolver}, datasetSelector, stages] =
    await Promise.all([
      createQleverResolvers(qlever),
      'dataset' in source
        ? createDatasetSelector(source.dataset)
        : createDatasetFileSelector(source.datasetFile, source.inputFile),
      createStages(stagesOptions),
    ]);
  await transform({
    name,
    datasetSelector,
    distributionResolver,
    stageOutputResolver,
    stageOutputDir,
    stages,
    outputFile,
  });
}
