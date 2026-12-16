import {
  readQueryFile,
  SparqlConstructReader,
  SparqlItemSelector,
  Stage,
  type Validator,
} from '@lde/pipeline';
import {
  reportDir,
  scanStageGroups,
  type StageDefinition,
  type StageGroupName,
  stageName,
} from './scan-stages.js';
import {createShaclValidator} from './validator.js';

export interface StagesOptions {
  group: StageGroupName;
  /** The base config directory, with a directory per stage group. */
  baseDir: string;
  /** Directories whose files override or add to those in {@link baseDir}. */
  overrideDirs: string[];
  /** Where validation reports go, in a directory per stage group. */
  validationOutputDir: string;
  batchSize: number;
  maxConcurrency: number;
  /** Maximum number of selector results of the first stage. */
  maxResults?: number;
}

/**
 * The stages of a stage group as one chain: each stage reads the output of the
 * one before it, only the output of the last stage is written, and that output
 * is validated against the group's shapes.
 */
export async function createStages({
  group: groupName,
  baseDir,
  overrideDirs,
  validationOutputDir,
  batchSize,
  maxConcurrency,
  maxResults,
}: StagesOptions): Promise<Stage[]> {
  const group = (await scanStageGroups(baseDir, overrideDirs)).find(
    ({name}) => name === groupName,
  );
  if (!group || group.stages.length === 0) {
    throw new Error(`No ${groupName} stages found`);
  }

  const validator = createShaclValidator(
    group.shapesFile,
    reportDir(validationOutputDir, group.name),
  );
  const [first, ...rest] = group.stages;
  const validatorAt = (index: number) =>
    index === group.stages.length - 1 ? validator : undefined;
  const runOptions = {batchSize, maxConcurrency};
  const chained = await Promise.all(
    rest.map((stageDef, index) =>
      createStage(stageDef, {...runOptions, validator: validatorAt(index + 1)}),
    ),
  );

  return [
    await createStage(first, {
      ...runOptions,
      validator: validatorAt(0),
      maxResults,
      stages: chained,
    }),
  ];
}

async function createStage(
  stageDef: StageDefinition,
  {
    batchSize,
    maxConcurrency,
    validator,
    maxResults,
    stages,
  }: {
    batchSize: number;
    maxConcurrency: number;
    validator?: Validator;
    maxResults?: number;
    stages?: Stage[];
  },
): Promise<Stage> {
  const [selectorQuery, readers] = await Promise.all([
    stageDef.selectorFile && readQueryFile(stageDef.selectorFile),
    Promise.all(
      stageDef.executorFiles.map(file =>
        SparqlConstructReader.fromFile(file, {
          lineBuffer: true,
          deduplicate: true,
        }),
      ),
    ),
  ]);

  return new Stage({
    name: stageName(stageDef),
    readers,
    itemSelector: selectorQuery
      ? new SparqlItemSelector({query: selectorQuery, maxResults})
      : undefined,
    batchSize,
    maxConcurrency,
    validation: validator && {validator, onInvalid: 'write'},
    ...(stages && stages.length > 0 ? {stages, chainOutput: 'last'} : {}),
  });
}
