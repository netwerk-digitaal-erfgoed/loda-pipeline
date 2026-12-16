import {readdir} from 'node:fs/promises';
import path from 'node:path';
import {applicationConfig, PipelineConfig} from '../config.js';
import {StageGroupName} from '../transform/stages.js';

const stageGroupNames: StageGroupName[] = ['nde-schema-ap', 'edm'];

/**
 * The stage groups the pipeline has its own mappings for, in the order they
 * run: those with an executor query in one of its override directories.
 */
export async function detectGroups(
  pipelineConfig: PipelineConfig,
): Promise<StageGroupName[]> {
  const overrideDirs = (pipelineConfig.overrides ?? []).map(dir =>
    applicationConfig.getPath(dir),
  );
  const defined = await Promise.all(
    stageGroupNames.map(async group => {
      const files = await Promise.all(
        overrideDirs.map(dir =>
          readdir(path.join(dir, group)).catch(() => [] as string[]),
        ),
      );
      return files
        .flat()
        .some(file => file.startsWith('executor') && file.endsWith('.rq'));
    }),
  );
  return stageGroupNames.filter((_, index) => defined[index]);
}
