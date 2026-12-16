import {
  createDatasetSelector,
  createInputSelector,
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
   * The dataset's own data dump, or an RDF file such as the output of an
   * earlier stage group with the dataset metadata the check step wrote.
   */
  source:
    | {dataset: DatasetSelectorOptions}
    | {inputFile: string; datasetFile: string};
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
        : createInputSelector(source.inputFile, source.datasetFile),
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
