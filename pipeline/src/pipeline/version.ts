import {createHash} from 'node:crypto';
import {glob, readFile} from 'node:fs/promises';
import path from 'node:path';

/**
 * A version of everything that determines the pipeline's output for a dataset:
 * the files in the config directories, the pipeline's own config and the
 * rdf2edm image. Opaque; only ever compared for equality.
 */
export async function computePipelineVersion(
  {dataset, overrides}: {dataset: unknown; overrides?: string[]},
  configDirs: string[],
  rdf2edmImage: string,
): Promise<string> {
  const hash = createHash('sha256');
  hash.update(JSON.stringify({dataset, overrides, rdf2edmImage}));
  for (const [index, dir] of configDirs.entries()) {
    const entries = await Array.fromAsync(
      glob('**/*', {cwd: dir, withFileTypes: true}),
    );
    const files = entries
      .filter(entry => entry.isFile())
      .map(entry => path.join(entry.parentPath, entry.name))
      .sort();
    for (const file of files) {
      hash.update(`\0${index}\0${path.relative(dir, file)}\0`);
      hash.update(await readFile(file));
    }
  }
  return hash.digest('hex');
}
