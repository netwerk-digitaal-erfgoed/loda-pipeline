import {
  DatasetSelector,
  ImportResolver,
  ProbedDistributions,
  ProvenanceStore,
  shouldReprocess,
  sourceFingerprint,
} from '@lde/pipeline';
import {Dataset, Distribution} from '@lde/dataset';
import {probeResultToVerdict} from '@lde/distribution-health';
import {applicationConfig, PipelineConfig} from '../config.js';
import logger from '../logger.js';
import {
  createDatasetSelector,
  selectOne,
} from '../pipeline/dataset-selector.js';
import {createQleverResolvers} from '../pipeline/distribution-resolver.js';
import {createProvenance} from './provenance.js';
import {computePipelineVersion} from '../pipeline/version.js';

export type PipelineLoadResult =
  | {dataset: Dataset; status: 'skipped'}
  | {dataset: Dataset; status: 'failed'; reason: string}
  | {
      dataset: Dataset;
      status: 'ready';
      distribution: Distribution;
      sourceFingerprint: string | null;
      pipelineVersion: string;
    };

class PipelineChecker {
  constructor(
    private readonly pipelineConfig: PipelineConfig,
    private readonly datasetSelector: DatasetSelector,
    private readonly distributionResolver: ImportResolver,
    private readonly provenanceStore?: ProvenanceStore,
  ) {}

  async check(): Promise<PipelineLoadResult> {
    const dataset = await selectOne(this.datasetSelector);
    const {source} = await this.probe(dataset);
    if (!source) {
      return {
        dataset,
        status: 'failed',
        reason: 'No importable distribution passed probing',
      };
    }

    // TODO: note that the probed distribution may not always be the distribution of choice by the qlever importer
    // Fix would be to provide a list of format candidates to the probe, or ordered list of preference.
    const fingerprint = sourceFingerprint(
      source.distribution,
      source.probeResult,
    );
    const pipelineVersion = await this.pipelineVersion();
    if (!(await this.shouldReprocess(fingerprint, pipelineVersion))) {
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

  private async probe(dataset: Dataset): Promise<ProbedDistributions> {
    try {
      return await this.distributionResolver.probe(dataset, {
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
      });
    } catch (error) {
      throw new Error('Distribution probing failed', {cause: error});
    }
  }

  private pipelineVersion(): Promise<string> {
    return computePipelineVersion(
      this.pipelineConfig,
      [
        applicationConfig.BASE_CONFIG_DIR,
        ...(this.pipelineConfig.overrides ?? []),
      ].map(dir => applicationConfig.getPath(dir)),
      applicationConfig.RDF2EDM_IMAGE,
    );
  }

  private async shouldReprocess(
    fingerprint: string | null,
    pipelineVersion: string,
  ): Promise<boolean> {
    if (!this.provenanceStore) {
      return true;
    }

    const stored = await this.provenanceStore.get(
      new URL(this.pipelineConfig.dataset.uri),
    );
    return shouldReprocess(
      {sourceFingerprint: fingerprint, pipelineVersion},
      stored,
    );
  }
}

/**
 * Select the pipeline's dataset and decide, from its probed data dump and the
 * provenance of the last run, whether it needs processing.
 */
export async function load(
  pipelineConfig: PipelineConfig,
): Promise<PipelineLoadResult> {
  const {distributionResolver} = await createQleverResolvers(
    applicationConfig.getPath(applicationConfig.IMPORT_DIR),
    applicationConfig.QLEVER_MEMORY_GB,
    applicationConfig.QLEVER_ENV,
    applicationConfig.QLEVER_IMAGE,
  );
  const loader = new PipelineChecker(
    pipelineConfig,
    await createDatasetSelector(
      new URL(pipelineConfig.dataset.uri),
      new URL(applicationConfig.REGISTRY_ENDPOINT),
      pipelineConfig.dataset.file
        ? applicationConfig.getPath(pipelineConfig.dataset.file)
        : undefined,
    ),
    distributionResolver,
    await createProvenance(pipelineConfig),
  );
  return loader.check();
}
