import {Command} from '@commander-js/extra-typings';
import {applicationConfig, getPipelineConfig} from '../config.js';
import {
  baseDir,
  datasetOptions,
  overrideDirs,
  provenanceDir,
  qleverOptions,
} from './options.js';

export const command = new Command('check')
  .description(
    'Check whether the dataset needs processing; prints the result as JSON',
  )
  .requiredOption('--pipeline <name>', 'name of the pipeline in pipelines.yaml')
  .action(async ({pipeline}) => {
    const {paths} = (await getPipelineConfig(pipeline)).output;
    const output = await check({pipeline, datasetFile: paths.dataset});
    console.log(JSON.stringify(output));
  });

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
  local,
}: {
  pipeline: string;
  datasetFile: string;
  local?: boolean;
}): Promise<CheckOutput> {
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {runCheck} = await import('../check/index.js');

  const pipelineConfig = await getPipelineConfig(pipeline);
  const result = await runCheck({
    pipelineName: pipeline,
    dataset: datasetOptions(pipelineConfig, local),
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
