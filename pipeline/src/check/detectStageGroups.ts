import path from 'node:path';
import {
  existingDirs,
  scanStages,
  STAGE_GROUPS,
  type StageGroupName,
} from '../pipeline/scan-stages.js';

/**
 * The stage groups a pipeline has its own mappings for, in the order they
 * run: those with a stage in one of its override directories.
 */
export async function detectGroups(
  overrideDirs: string[],
): Promise<StageGroupName[]> {
  const defined = await Promise.all(
    STAGE_GROUPS.map(async group => {
      const [first, ...rest] = await existingDirs(
        overrideDirs.map(dir => path.join(dir, group)),
      );
      return first !== undefined && (await scanStages(first, rest)).length > 0;
    }),
  );
  return STAGE_GROUPS.filter((_, index) => defined[index]);
}
