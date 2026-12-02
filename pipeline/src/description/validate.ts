import {stat} from 'node:fs/promises';
import {PipelineConfig} from '../config.js';
import {readManifest, RunManifest} from './manifest.js';
import {join} from 'node:path';

/**
 * Verifies whether the pipeline succeeded by checking the produced artifacts
 */
export async function verifyPipelineOutput(
  {output}: PipelineConfig,
  notBefore: Date,
) {
  // Verify the manifest exists and is created after the run started
  const manifest = await assertManifestNotStale(
    output.paths.manifest,
    notBefore,
  );

  // Assert output file exist and sizes match with what is recorded in the manifest
  await assertOutputsUnchanged(manifest, output.dir);
}

export async function assertManifestNotStale(
  manifestPath: string,
  notBefore: Date,
): Promise<RunManifest> {
  let manifest;
  try {
    manifest = await readManifest(manifestPath);
  } catch (error: unknown) {
    throw new Error(
      'Failed to read manifest, this likely means a pipeline stage failed',
      {cause: error},
    );
  }

  if (notBefore && new Date(manifest.run.completedAt) < notBefore) {
    throw new Error(
      `${manifestPath} is from run ${manifest.run.id} at ${manifest.run.completedAt}, not from this run`,
    );
  }
  return manifest;
}

/**
 * Crude check on whether the output files match those that are recorded in the manifest
 * by comparing file sizes.
 */
export async function assertOutputsUnchanged(
  manifest: RunManifest,
  outputDir: string,
): Promise<void> {
  for (const output of Object.values(manifest.outputs)) {
    const filePath = join(outputDir, output.file);
    let size;
    try {
      const fileStat = await stat(filePath);
      size = fileStat.size;
    } catch (err: unknown) {
      throw new Error(`Could not stat output file at ${filePath}`, {
        cause: err,
      });
    }

    if (size !== output.numBytes) {
      throw new Error(
        `${output.file} is ${size} bytes, but run ${manifest.run.id} recorded ${output.numBytes}`,
      );
    }
  }
}
