import {PipelineConfig} from '../config/index.js';
import {
  createDatasetSelector,
  type DatasetSelectorOptions,
} from '../pipeline/dataset-selector.js';
import {
  createQleverResolvers,
  type QleverOptions,
} from '../pipeline/distribution-resolver.js';
import type {StageGroupName} from '../pipeline/scan-stages.js';
import {computePipelineVersion} from '../pipeline/version.js';
import {check} from './check.js';
import {writeDatasetFile} from './dataset-file.js';
import {detectGroups} from './detectStageGroups.js';
import {createProvenance} from './provenance.js';

export interface RunCheckOptions {
  pipelineName: string;
  dataset: DatasetSelectorOptions;
  /** Probes the dataset's distributions; no data is imported. */
  qlever: QleverOptions;
  /** Without a provenance directory, the dataset always needs processing. */
  provenanceDir: string | undefined;
  /** What the pipeline version is computed from. */
  version: {
    pipelineConfig: PipelineConfig;
    configDirs: string[];
    rdf2edmImage: string;
  };
  /** The pipeline's override directories, for its own stage groups. */
  overrideDirs: string[];
  /** Where to write the dataset metadata for the later steps. */
  datasetFile: string;
}

export type RunCheckResult =
  | {status: 'skipped'}
  | {
      status: 'ready';
      /** The stage groups the pipeline defines mappings for. */
      groups: StageGroupName[];
      sourceFingerprint: string | null;
      pipelineVersion: string;
    };

/**
 * Check whether the dataset needs processing. When it does, write its metadata
 * to the dataset file.
 */
export async function runCheck({
  pipelineName,
  dataset,
  qlever,
  provenanceDir,
  version,
  overrideDirs,
  datasetFile,
}: RunCheckOptions): Promise<RunCheckResult> {
  const [datasetSelector, {distributionResolver}, pipelineVersion, groups] =
    await Promise.all([
      createDatasetSelector(dataset),
      createQleverResolvers(qlever),
      computePipelineVersion(
        version.pipelineConfig,
        version.configDirs,
        version.rdf2edmImage,
      ),
      detectGroups(overrideDirs),
    ]);
  const checked = await check({
    datasetSelector,
    distributionResolver,
    provenanceStore: createProvenance(provenanceDir, pipelineName),
    pipelineVersion,
  });
  if (checked.status === 'skipped') {
    return {status: 'skipped'};
  }

  await writeDatasetFile(datasetFile, checked.dataset);
  return {
    status: 'ready',
    groups,
    sourceFingerprint: checked.sourceFingerprint,
    pipelineVersion: checked.pipelineVersion,
  };
}
