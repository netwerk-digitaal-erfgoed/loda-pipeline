import {
  readQueryFile,
  SparqlConstructReader,
  SparqlItemSelector,
  Stage,
  type Validator,
} from '@lde/pipeline';
import {applicationConfig, type PipelineConfig} from '../config.js';
import {
  reportDir,
  scanStageGroups,
  type StageDefinition,
  stageName,
} from '../pipeline/scan-stages.js';
import {createShaclValidator} from '../pipeline/validator.js';

export type StageGroupName = 'nde-schema-ap' | 'edm';

/**
 * The stages of a stage group as one chain: each stage reads the output of the
 * one before it, only the output of the last stage is written, and that output
 * is validated against the group's shapes.
 */
export async function createStages(
  pipelineConfig: PipelineConfig,
  groupName: StageGroupName,
): Promise<Stage[]> {
  const groups = await scanStageGroups(
    applicationConfig.getPath(applicationConfig.BASE_CONFIG_DIR),
    pipelineConfig.overrides?.map(dir => applicationConfig.getPath(dir)),
  );
  const group = groups.find(({name}) => name === groupName);
  if (!group || group.stages.length === 0) {
    throw new Error(
      `Pipeline ${pipelineConfig.name} has no ${groupName} stages`,
    );
  }

  const validator = createShaclValidator(
    group.shapesFile,
    reportDir(
      applicationConfig.getPath(applicationConfig.VALIDATION_OUTPUT_DIR),
      group.name,
    ),
  );
  const [first, ...rest] = group.stages;
  const last = rest.length === 0 ? first : rest[rest.length - 1];
  const chained = await Promise.all(
    rest.map(stageDef =>
      createStage(stageDef, {
        validator: stageDef === last ? validator : undefined,
      }),
    ),
  );

  return [
    await createStage(first, {
      validator: first === last ? validator : undefined,
      maxResults: pipelineConfig.maxResults,
      stages: chained,
    }),
  ];
}

async function createStage(
  stageDef: StageDefinition,
  {
    validator,
    maxResults,
    stages,
  }: {validator?: Validator; maxResults?: number; stages?: Stage[]},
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
    batchSize: applicationConfig.STAGE_BATCH_SIZE,
    maxConcurrency: applicationConfig.STAGE_MAX_CONCURRENCY,
    validation: validator && {validator, onInvalid: 'write'},
    ...(stages && stages.length > 0 ? {stages, chainOutput: 'last'} : {}),
  });
}
