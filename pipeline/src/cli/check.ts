import {mkdir, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {Command} from '@commander-js/extra-typings';
import {
  applicationConfig,
  getPipelineConfig,
  getPipelineConfigs,
} from '../config.js';
import logger from '../logger.js';
import {
  baseDir,
  datasetOptions,
  overrideDirs,
  provenanceDir,
  qleverOptions,
} from './options.js';

export const command = new Command('check')
  .description(
    'Check whether the datasets need processing; writes a JSON array with the result per pipeline',
  )
  .option(
    '--pipeline <name>',
    'name of the pipeline in pipelines.yaml; all pipelines without',
  )
  .option('--outputFile <path>', 'file to write the results to as JSON')
  .action(async ({pipeline, outputFile}) => {
    const pipelines = pipeline
      ? [await getPipelineConfig(pipeline)]
      : await getPipelineConfigs();
    const results: CheckResult[] = [];
    for (const {name, output} of pipelines) {
      results.push(await checkOrFail(name, output.paths.dataset));
    }
    logger.debug({results}, 'Check results');
    if (outputFile) {
      await mkdir(dirname(outputFile), {recursive: true});
      await writeFile(outputFile, JSON.stringify(results));
    }
    logger.info(summarize(results, outputFile));
    if (pipeline && results[0].status === 'failed') {
      process.exitCode = 1;
    }
  });

/**
 * The check output of one pipeline, as the check command writes it.
 */
export type CheckResult = {
  pipeline: string;
  datasetFile: string;
  /** Empty unless the check failed. */
  error: string;
} & (CheckOutput | (Omit<CheckOutput, 'status'> & {status: 'failed'}));

function summarize(results: CheckResult[], outputFile?: string): string {
  const byStatus = (['ready', 'skipped', 'failed'] as const)
    .map(status => {
      const names = results
        .filter(result => result.status === status)
        .map(result => result.pipeline);
      return names.length ? `${status}: ${names.join(', ')}` : undefined;
    })
    .filter(Boolean)
    .join('; ');
  const written = outputFile ? `; results written to ${outputFile}` : '';
  return `Checked ${results.length} pipelines (${byStatus})${written}`;
}

async function checkOrFail(
  pipeline: string,
  datasetFile: string,
): Promise<CheckResult> {
  try {
    return {
      pipeline,
      datasetFile,
      error: '',
      ...(await check({pipeline, datasetFile})),
    };
  } catch (error) {
    logger.warn({err: error, pipeline}, 'Check failed');
    return {
      pipeline,
      datasetFile,
      status: 'failed',
      error: describeError(error),
      groups: '[]',
      sourceFingerprint: '',
      pipelineVersion: '',
    };
  }
}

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

/** The messages of an error and its causes, from outer to root. */
function describeError(error: unknown): string {
  const messages: string[] = [];
  for (let current = error; current !== undefined;) {
    if (!(current instanceof Error)) {
      messages.push(String(current));
      break;
    }
    const code = (current as NodeJS.ErrnoException).code;
    const message =
      current.message ||
      (current instanceof AggregateError
        ? describeError(current.errors[0])
        : code);
    if (message) {
      messages.push(message);
    }
    current = current.cause;
  }
  return messages.join(': ');
}
