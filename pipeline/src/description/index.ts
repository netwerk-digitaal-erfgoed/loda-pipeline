import {createReadStream, createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {createGzip} from 'node:zlib';
import unzipper from 'unzipper';
import {readDatasetFile} from '../check/dataset-file.js';
import {
  generateDescription,
  GenerateDescriptionOptions,
  getQueryFileUrls,
  type QueryFileOptions,
} from './generator.js';

export interface DescribeOptions {
  /** The dataset metadata the check step wrote. */
  datasetFile: string;
  /** The EDM N-Triples, gzipped to {@link ntGzFile}. */
  ntFile: string;
  ntGzFile: string;
  edmXmlZipFile: string;
  /** Identifies the output dataset. */
  id: string;
  overrides?: GenerateDescriptionOptions['overrides'];
  /** Where the distributions are published. */
  urls: {ntGz: string; edmXmlZip: string};
  queryFiles: QueryFileOptions;
  /** The Handlebars template of the description. */
  templateFile: string;
  /** Where to write the description. */
  descriptionFile: string;
}

/**
 * Gzip the EDM N-Triples and describe the published distributions, from the
 * dataset metadata the check step wrote.
 */
export async function describe({
  datasetFile,
  ntFile,
  ntGzFile,
  edmXmlZipFile,
  id,
  overrides,
  urls,
  queryFiles,
  templateFile,
  descriptionFile,
}: DescribeOptions): Promise<void> {
  const [dataset, queryFileUrls, numTriples, numRecords] = await Promise.all([
    readDatasetFile(datasetFile),
    getQueryFileUrls(queryFiles),
    gzip(ntFile, ntGzFile),
    countZipEntries(edmXmlZipFile, '.edm.xml'),
  ]);
  await generateDescription({
    dataset,
    id,
    overrides,
    distributions: {
      nt: {path: ntGzFile, count: numTriples, url: urls.ntGz},
      xml: {path: edmXmlZipFile, count: numRecords, url: urls.edmXmlZip},
    },
    queryFiles: queryFileUrls,
    templateFile,
    outputPath: descriptionFile,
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
