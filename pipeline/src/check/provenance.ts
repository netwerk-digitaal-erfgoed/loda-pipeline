import path from 'node:path';
import {FileProvenanceStore, type ProvenanceStore} from '@lde/pipeline';
import logger from '../logger.js';

/**
 * The provenance store for a pipeline in the provenance directory, or none
 * when there is no provenance directory.
 */
export function createProvenance(
  provenanceDir: string | undefined,
  pipelineName: string,
): ProvenanceStore | undefined {
  if (!provenanceDir) {
    logger.info('No provenance directory is set; pipelines will always run');
    return undefined;
  }
  return new FileProvenanceStore({
    path: path.join(provenanceDir, `${pipelineName}.json`),
  });
}

export interface RecordOptions {
  /** Without a provenance directory, nothing is recorded. */
  provenanceDir: string | undefined;
  pipelineName: string;
  datasetIri: URL;
  sourceFingerprint: string | null;
  pipelineVersion: string;
}

/**
 * Record that the dataset was processed and published, so the next check
 * skips it while its source and the pipeline are unchanged.
 */
export async function recordProcessed({
  provenanceDir,
  pipelineName,
  datasetIri,
  sourceFingerprint,
  pipelineVersion,
}: RecordOptions): Promise<void> {
  const provenance = createProvenance(provenanceDir, pipelineName);
  if (!provenance) {
    return;
  }
  await provenance.set(datasetIri, {
    sourceFingerprint,
    pipelineVersion,
    generatedAt: new Date().toISOString(),
    status: 'success',
  });
  logger.info(
    {
      pipeline: pipelineName,
      dataset: datasetIri.toString(),
      sourceFingerprint,
      pipelineVersion,
    },
    'Recorded provenance',
  );
}
