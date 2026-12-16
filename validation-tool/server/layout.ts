import path from 'node:path';
import {Dataset} from '@lde/dataset';
import {FileWriter} from '@lde/pipeline';
import {
  type ApplicationConfig,
  createOutputConfig,
  getPipelineConfigs,
  type OutputFile,
  type PipelineConfig,
  readApplicationConfig,
} from '../../pipeline/src/config.ts';
import {
  reportDir,
  scanStageGroups,
  type StageGroupName,
} from '../../pipeline/src/pipeline/scan-stages.ts';

/** The output file each stage group writes, as the pipeline's run command names it. */
const STAGE_GROUP_OUTPUT: Record<StageGroupName, OutputFile> = {
  'nde-schema-ap': 'schemaAp',
  edm: 'nt',
};

/** The output of a stage group and its validation report. */
export interface StageGroupLayout {
  name: StageGroupName;
  shapes: string;
  data: string;
  report: string;
}

/** Where a pipeline reads and writes its files, as absolute paths. */
export interface PipelineLayout {
  name: string;
  datasetUri: string;
  datasetFile?: string;
  /** The dataset metadata that the check command writes and the transform command reads. */
  checkedDatasetFile: string;
  registryEndpoint: string;
  importDir: string;
  validationOutputDir: string;
  /** The name of the dataset's files in the output directories. */
  file: string;
  /** The stage groups that have stages, in the order they run. */
  stageGroups: StageGroupLayout[];
}

/**
 * The layout of every pipeline in the repository's pipelines.yaml.
 * The pipeline's CLI does not print it, but a `--layout` flag that does would be easy to add.
 */
export async function readLayouts(repoDir: string): Promise<PipelineLayout[]> {
  const app = readApplicationConfig(repoDir);
  return Promise.all(
    (await getPipelineConfigs()).map(config =>
      pipelineLayout(config, app, repoDir),
    ),
  );
}

/** The layout of a pipeline, with its relative paths resolved against `rootDir`. */
async function pipelineLayout(
  config: PipelineConfig,
  app: ApplicationConfig,
  rootDir: string,
): Promise<PipelineLayout> {
  const dataset = new Dataset({
    iri: new URL(config.dataset.uri),
    distributions: [],
  });
  const resolve = (file: string) => path.resolve(rootDir, file);
  const outputPath = (outputDir: string) =>
    resolve(new FileWriter({outputDir}).getOutputPath(dataset));
  const output = createOutputConfig(resolve(app.OUTPUT_DIR), config.dataset.uri);
  const baseDir = resolve(app.BASE_CONFIG_DIR);

  const groups = await scanStageGroups(baseDir, config.overrides?.map(resolve));
  const stageGroups = groups
    .filter(group => group.stages.length > 0)
    .map(
      (group): StageGroupLayout => ({
        name: group.name,
        shapes: group.shapesFile,
        data: output.paths[STAGE_GROUP_OUTPUT[group.name]],
        report: outputPath(reportDir(app.VALIDATION_OUTPUT_DIR, group.name)),
      }),
    );

  return {
    name: config.name,
    datasetUri: config.dataset.uri,
    datasetFile: config.dataset.file && resolve(config.dataset.file),
    checkedDatasetFile: output.paths.dataset,
    registryEndpoint: app.REGISTRY_ENDPOINT,
    importDir: resolve(app.IMPORT_DIR),
    validationOutputDir: resolve(app.VALIDATION_OUTPUT_DIR),
    file: path.basename(outputPath(app.OUTPUT_DIR)),
    stageGroups,
  };
}
