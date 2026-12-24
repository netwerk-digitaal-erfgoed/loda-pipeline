import {Command} from '@commander-js/extra-typings';
import {getPipelineConfig} from '../config/index.js';
import {provenanceDir} from './options.js';

export const command = new Command('record')
  .description('Create or update the provenance record of the dataset')
  .requiredOption('--pipeline <name>', 'name of the pipeline in pipelines.yaml')
  .requiredOption(
    '--fingerprint <fingerprint>',
    'source fingerprint reported by check; empty when it had none',
  )
  .requiredOption(
    '--pipelineVersion <pipelineVersion>',
    'pipeline version reported by check',
  )
  .action(async options => {
    await record({
      pipeline: options.pipeline,
      sourceFingerprint: options.fingerprint,
      pipelineVersion: options.pipelineVersion,
    });
  });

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
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {recordProcessed} = await import('../check/provenance.js');

  const pipelineConfig = await getPipelineConfig(pipeline);
  await recordProcessed({
    provenanceDir: provenanceDir(),
    pipelineName: pipeline,
    datasetIri: new URL(pipelineConfig.source.uri),
    sourceFingerprint: sourceFingerprint === '' ? null : sourceFingerprint,
    pipelineVersion,
  });
}
