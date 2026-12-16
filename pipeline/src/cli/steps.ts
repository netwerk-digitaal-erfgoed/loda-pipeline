import {createReadStream, createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {createGzip} from 'node:zlib';
import unzipper from 'unzipper';
import {load} from '../check/check.js';
import {readDatasetFile, writeDatasetFile} from '../check/dataset-file.js';
import {detectGroups} from '../check/detectStageGroups.js';
import {createProvenance} from '../check/provenance.js';
import {getPipelineConfig} from '../config.js';
import {generateDescription} from '../description/generator.js';
import logger from '../logger.js';
import {rdf2edm} from '../rdf2edm/transform.js';
import {transform} from '../transform/pipeline.js';
import type {StageGroupName} from '../transform/stages.js';
import {upload} from '../upload/upload.js';

/*
 * The steps of the workflow. Each runs on its own, as a separate Argo task
 * would: it takes only strings (parameters and paths on the shared volume),
 * loads what else it needs itself, communicates through files, and returns
 * only strings (output parameters). A failing step throws, as a failing task
 * exits non-zero.
 */

export interface CheckOutput {
  status: 'skipped' | 'ready';
  /** JSON array of the stage groups the pipeline defines mappings for. */
  groups: string;
  sourceFingerprint: string;
  pipelineVersion: string;
}

/**
 * Check whether the dataset needs processing. When it does, write its metadata
 * to `datasetFile` for the describe step.
 */
export async function checkStep({
  pipeline: name,
  datasetFile,
}: {
  pipeline: string;
  datasetFile: string;
}): Promise<CheckOutput> {
  const pipelineConfig = await getPipelineConfig(name);
  const checked = await load(pipelineConfig);
  if (checked.status === 'failed') {
    throw new Error(checked.reason);
  }
  if (checked.status === 'skipped') {
    return {
      status: 'skipped',
      groups: '[]',
      sourceFingerprint: '',
      pipelineVersion: '',
    };
  }

  await writeDatasetFile(datasetFile, checked.dataset);
  return {
    status: 'ready',
    groups: JSON.stringify(await detectGroups(pipelineConfig)),
    sourceFingerprint: checked.sourceFingerprint ?? '',
    pipelineVersion: checked.pipelineVersion,
  };
}

/** Run one stage group, from the dataset's own data dump or an input file. */
export async function transformStep({
  pipeline: name,
  stage,
  inputFile,
  outputFile,
}: {
  pipeline: string;
  stage: StageGroupName;
  inputFile?: string;
  outputFile: string;
}): Promise<void> {
  const result = await transform(await getPipelineConfig(name), {
    stage,
    inputFile,
    outputFile,
  });
  if (result.status === 'succeeded') {
    return;
  }
  throw new AggregateError(
    result.errors,
    result.errors.length === 0
      ? `The ${stage} pipeline generated no triples`
      : `The ${stage} pipeline failed with ${result.errors.length} error(s)`,
  );
}

/** Convert EDM N-Triples to EDM XML; a separate container in Argo. */
export async function rdf2edmStep(options: {
  mountDir: string;
  inputFile: string;
  outputFile: string;
}): Promise<void> {
  await rdf2edm(options);
}

/**
 * Gzip the EDM N-Triples and describe the published distributions, from the
 * dataset metadata the check step wrote.
 */
export async function describeStep({
  pipeline: name,
  datasetFile,
  ntFile,
  ntGzFile,
  edmXmlZipFile,
  descriptionFile,
}: {
  pipeline: string;
  datasetFile: string;
  ntFile: string;
  ntGzFile: string;
  edmXmlZipFile: string;
  descriptionFile: string;
}): Promise<void> {
  const [pipelineConfig, dataset, numTriples, numRecords] = await Promise.all([
    getPipelineConfig(name),
    readDatasetFile(datasetFile),
    gzip(ntFile, ntGzFile),
    countZipEntries(edmXmlZipFile, '.edm.xml'),
  ]);
  await generateDescription({
    dataset,
    distributions: {
      nt: {path: ntGzFile, count: numTriples},
      xml: {path: edmXmlZipFile, count: numRecords},
    },
    pipelineConfig,
    outputPath: descriptionFile,
  });
}

/** Upload the distributions and description; a dry run without `upload`. */
export async function uploadStep({
  pipeline: name,
  upload: doUpload,
}: {
  pipeline: string;
  upload: boolean;
}): Promise<void> {
  await upload(await getPipelineConfig(name), {
    dryRun: !doUpload,
    logger: logger.child({component: 'upload'}),
  });
}

/**
 * Record that the dataset was processed and published, so the next check
 * skips it while its source and the pipeline are unchanged. Takes the change
 * fields the check step reported; an empty fingerprint means it had none.
 */
export async function recordStep({
  pipeline: name,
  sourceFingerprint,
  pipelineVersion,
}: {
  pipeline: string;
  sourceFingerprint: string;
  pipelineVersion: string;
}): Promise<void> {
  const pipelineConfig = await getPipelineConfig(name);
  const provenanceStore = await createProvenance(pipelineConfig);
  if (!provenanceStore) {
    return;
  }
  await provenanceStore.set(new URL(pipelineConfig.dataset.uri), {
    sourceFingerprint: sourceFingerprint === '' ? null : sourceFingerprint,
    pipelineVersion,
    generatedAt: new Date().toISOString(),
    status: 'success',
  });
}

/** Gzip a file of N-Triples, returning the number of triples in it. */
async function gzip(input: string, output: string): Promise<number> {
  let lines = 0;
  await pipeline(
    createReadStream(input),
    async function* (source: AsyncIterable<Buffer>) {
      for await (const chunk of source) {
        for (
          let i = chunk.indexOf(0x0a);
          i !== -1;
          i = chunk.indexOf(0x0a, i + 1)
        ) {
          lines++;
        }
        yield chunk;
      }
    },
    createGzip(),
    createWriteStream(output),
  );
  return lines;
}

async function countZipEntries(file: string, suffix: string): Promise<number> {
  const directory = await unzipper.Open.file(file);
  return directory.files.filter(
    entry => entry.type === 'File' && entry.path.endsWith(suffix),
  ).length;
}
