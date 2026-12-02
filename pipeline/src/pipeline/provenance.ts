import path from 'node:path';
import {FileProvenanceStore, type ProvenanceStore} from '@lde/pipeline';
import {applicationConfig, type PipelineConfig} from '../config.js';
import logger from '../logger.js';

/**
 * The provenance options for the pipeline, or none when no `PROVENANCE_DIR`
 * is configured.
 */
export async function createProvenance(
  pipelineConfig: PipelineConfig,
): Promise<ProvenanceStore | undefined> {
  if (!applicationConfig.PROVENANCE_DIR) {
    logger.info('No provenance directory is set; pipelines will always run');
    return undefined;
  }
  return new FileProvenanceStore({
    path: path.join(
      applicationConfig.getPath(applicationConfig.PROVENANCE_DIR),
      `${pipelineConfig.name}.json`,
    ),
  });
}
