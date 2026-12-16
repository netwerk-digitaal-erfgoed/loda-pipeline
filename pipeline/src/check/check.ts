import {
  type DatasetSelector,
  type DistributionResolver,
  type ProvenanceStore,
  shouldReprocess,
  sourceFingerprint,
} from '@lde/pipeline';
import {Dataset, Distribution} from '@lde/dataset';
import {probeResultToVerdict} from '@lde/distribution-health';
import logger from '../logger.js';
import {selectOne} from '../pipeline/dataset-selector.js';

export type CheckResult =
  | {dataset: Dataset; status: 'skipped'}
  | {
      dataset: Dataset;
      status: 'ready';
      distribution: Distribution;
      sourceFingerprint: string | null;
      pipelineVersion: string;
    };

export interface CheckOptions {
  datasetSelector: DatasetSelector;
  /** Probes the dataset's distributions; never asked to resolve one. */
  distributionResolver: DistributionResolver;
  /** Without a store, the dataset always needs processing. */
  provenanceStore?: ProvenanceStore;
  pipelineVersion: string;
}

/**
 * Select the dataset and decide, from its probed data dump and the provenance
 * of the last run, whether it needs processing. Throws when no importable
 * data dump passed probing.
 */
export async function check({
  datasetSelector,
  distributionResolver,
  provenanceStore,
  pipelineVersion,
}: CheckOptions): Promise<CheckResult> {
  const dataset = await selectOne(datasetSelector);
  const [probed, stored] = await Promise.all([
    distributionResolver
      .probe(dataset, {
        onProbe: (distribution, result) => {
          const verdict = probeResultToVerdict(
            result,
            sourceFingerprint(distribution, result),
          );
          if (verdict) {
            logger.debug({
              message: 'Probed distribution',
              dataset: dataset.iri,
              distribution: distribution.accessUrl,
              verdict,
            });
          }
        },
      })
      .catch(error => {
        throw new Error('Distribution probing failed', {cause: error});
      }),
    provenanceStore?.get(dataset.iri) ?? null,
  ]);

  const {source} = probed;
  if (!source) {
    throw new Error('No importable distribution passed probing');
  }

  // TODO: note that the probed distribution may not always be the distribution of choice by the qlever importer
  // Fix would be to provide a list of format candidates to the probe, or ordered list of preference.
  const fingerprint = sourceFingerprint(
    source.distribution,
    source.probeResult,
  );
  if (
    provenanceStore &&
    !shouldReprocess({sourceFingerprint: fingerprint, pipelineVersion}, stored)
  ) {
    return {dataset, status: 'skipped'};
  }

  return {
    dataset,
    status: 'ready',
    distribution: source.distribution,
    sourceFingerprint: fingerprint,
    pipelineVersion,
  };
}
