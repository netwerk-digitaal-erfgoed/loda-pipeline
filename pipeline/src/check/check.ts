import {
  type DatasetSelector,
  type DistributionResolver,
  NetworkError,
  type ProbeResultType,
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
  const dataset = await selectOne(datasetSelector).catch(error => {
    throw new Error('Selecting the dataset failed', {cause: error});
  });
  const [probed, stored] = await Promise.all([
    distributionResolver
      .probe(dataset, {
        onProbe: (distribution, result) => {
          const verdict = probeResultToVerdict(
            result,
            sourceFingerprint(distribution, result),
          );
          if (verdict) {
            logger.debug(
              {
                dataset: dataset.iri,
                distribution: distribution.accessUrl,
                verdict,
              },
              'Probed distribution',
            );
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
    throw new Error(
      `No importable distribution passed probing: ${describeProbeResults(probed.probeResults)}`,
    );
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

/** Why each distribution did not pass probing, or that it passed but is no data dump to import. */
function describeProbeResults(results: ProbeResultType[]): string {
  if (results.length === 0) {
    return 'the dataset has no distributions to probe';
  }
  return results
    .map(result => {
      if (result instanceof NetworkError) {
        return `${result.url}: ${result.message}`;
      }
      if (result.isSuccess()) {
        return `${result.url}: reachable, but not a data dump in a format that can be imported`;
      }
      return `${result.url}: ${result.failureReason ?? `HTTP ${result.statusCode}`}`;
    })
    .join('; ');
}
