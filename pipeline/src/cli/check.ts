import {runCheck} from '../check/index.js';
import {applicationConfig, getPipelineConfig} from '../config.js';
import {
  baseDir,
  datasetOptions,
  overrideDirs,
  provenanceDir,
  qleverOptions,
} from './options.js';

export interface CheckOutput {
  status: 'skipped' | 'ready';
  /** JSON array of the stage groups the pipeline defines mappings for. */
  groups: string;
  /** Empty when the source has no fingerprint. */
  sourceFingerprint: string;
  pipelineVersion: string;
}

/**
 * Check whether the dataset needs processing. When it does, write its metadata
 * to `datasetFile` for the later steps.
 */
export async function check({
  pipeline,
  datasetFile,
}: {
  pipeline: string;
  datasetFile: string;
}): Promise<CheckOutput> {
  const pipelineConfig = await getPipelineConfig(pipeline);
  const result = await runCheck({
    pipelineName: pipeline,
    dataset: datasetOptions(pipelineConfig),
    qlever: qleverOptions(),
    provenanceDir: provenanceDir(),
    version: {
      pipeline: {
        dataset: pipelineConfig.dataset,
        overrides: pipelineConfig.overrides,
      },
      configDirs: [baseDir(), ...overrideDirs(pipelineConfig)],
      rdf2edmImage: applicationConfig.RDF2EDM_IMAGE,
    },
    overrideDirs: overrideDirs(pipelineConfig),
    datasetFile,
  });
  if (result.status === 'skipped') {
    return {
      status: 'skipped',
      groups: '[]',
      sourceFingerprint: '',
      pipelineVersion: '',
    };
  }
  return {
    status: 'ready',
    groups: JSON.stringify(result.groups),
    sourceFingerprint: result.sourceFingerprint ?? '',
    pipelineVersion: result.pipelineVersion,
  };
}
