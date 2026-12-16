import {recordProcessed} from '../check/provenance.js';
import {getPipelineConfig} from '../config.js';
import {provenanceDir} from './options.js';

/**
 * Record that the dataset was processed and published. Takes the change
 * fields the check step reported; an empty fingerprint means it had none.
 */
export async function record({
  pipeline,
  sourceFingerprint,
  pipelineVersion,
}: {
  pipeline: string;
  sourceFingerprint: string;
  pipelineVersion: string;
}): Promise<void> {
  const pipelineConfig = await getPipelineConfig(pipeline);
  await recordProcessed({
    provenanceDir: provenanceDir(),
    pipelineName: pipeline,
    datasetIri: new URL(pipelineConfig.dataset.uri),
    sourceFingerprint: sourceFingerprint === '' ? null : sourceFingerprint,
    pipelineVersion,
  });
}
