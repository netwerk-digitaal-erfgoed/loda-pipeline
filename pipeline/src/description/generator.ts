import {readFile, stat, writeFile} from 'node:fs/promises';
import {relative, sep} from 'node:path';
import type {Dataset} from '@lde/dataset';
import handlebars from 'handlebars';
import * as z from 'zod';
import {scanStageGroups} from '../pipeline/scan-stages.js';

interface DistributionMetadata {
  /** Path of the distribution file. */
  path: string;
  /** Triples in the N-Triples distribution, records in the EDM XML one. */
  count: number;
  /** Where the distribution is published. */
  url: string;
}

/** Values that replace those taken from the source dataset. */
export interface DescriptionOverrides {
  title?: string;
  createdDate?: string;
  creator?: {uri?: string; name?: string};
  language?: string;
}

interface GenerateDescriptionOptions {
  /** The source dataset the distributions were generated from. */
  dataset: Dataset;
  /** Identifies the output dataset. */
  id: string;
  overrides?: DescriptionOverrides;
  distributions: {
    /** Gzipped N-Triples. */
    nt: DistributionMetadata;
    /** Zip of EDM XML records. */
    xml: DistributionMetadata;
  };
  /** Published URLs of the query files that transformed the data. */
  queryFiles: string[];
  /** The Handlebars template of the description. */
  templateFile: string;
  /** Where to write the description. */
  outputPath: string;
}

const DistributionValues = z.object({
  numTriples: z.int().positive(),
  numBytes: z.int().positive(),
  contentUrl: z.url(),
});

const DatasetDescriptionData = z.object({
  dataset: z.object({
    id: z.string(),
    title: z.string(),
    creator: z.object({
      uri: z.url(),
      name: z.string(),
    }),
    createdDate: z.iso.date(),
    language: z.union([
      z.object({code: z.string().regex(/^[a-z]{2}$/)}),
      z.object({iri: z.url()}),
    ]),
    sourceDataset: z.url(),
  }),
  distribution: z.object({
    createdDate: z.iso.date(),
    createdDateTime: z.iso.datetime(),
    queryFiles: z.array(z.url({protocol: /^https$/})),
    nt: DistributionValues,
    xml: DistributionValues,
  }),
});

type DatasetDescriptionData = z.infer<typeof DatasetDescriptionData>;

/**
 * Render the description of the output dataset from the template and write it
 * to the output path.
 */
export async function generateDescription({
  dataset,
  id,
  overrides,
  distributions,
  queryFiles,
  templateFile,
  outputPath,
}: GenerateDescriptionOptions): Promise<void> {
  const [template, nt, xml] = await Promise.all([
    readFile(templateFile, 'utf-8'),
    toDistributionValues(distributions.nt),
    toDistributionValues(distributions.xml),
  ]);

  const createdDateTime = new Date().toISOString();
  const data = DatasetDescriptionData.parse({
    dataset: toDatasetValues(dataset, id, overrides),
    distribution: {
      createdDate: createdDateTime.slice(0, 10),
      createdDateTime,
      queryFiles,
      nt,
      xml,
    },
  });

  await writeFile(
    outputPath,
    handlebars.compile(template, {noEscape: true})(data),
  );
}

function toDatasetValues(
  dataset: Dataset,
  id: string,
  overrides?: DescriptionOverrides,
): Partial<DatasetDescriptionData['dataset']> {
  return {
    id,
    title: overrides?.title ?? dataset.title['nl'],
    creator: {
      uri: overrides?.creator?.uri ?? dataset.creator[0]?.iri.href,
      name: overrides?.creator?.name ?? dataset.creator[0]?.name['nl'],
    },
    createdDate: overrides?.createdDate,
    language: toLanguageValue(overrides?.language ?? dataset.language[0]),
    sourceDataset: dataset.iri.href,
  };
}

function toLanguageValue(
  language: string | undefined,
): DatasetDescriptionData['dataset']['language'] | undefined {
  if (!language) {
    return undefined;
  }
  return URL.canParse(language) ? {iri: language} : {code: language};
}

async function toDistributionValues({
  path,
  count,
  url,
}: DistributionMetadata): Promise<z.infer<typeof DistributionValues>> {
  return {
    numTriples: count,
    numBytes: (await stat(path)).size,
    contentUrl: url,
  };
}

export interface QueryFileOptions {
  /** The base config directory, with a directory per stage group. */
  baseDir: string;
  overrideDirs: string[];
  /** The directory the published paths are relative to. */
  rootDir: string;
  /** Where the query files are published. */
  baseUrl: string;
}

/**
 * The published URLs of the query files of every stage group: their paths
 * relative to `rootDir`, resolved against `baseUrl`.
 */
export async function getQueryFileUrls({
  baseDir,
  overrideDirs,
  rootDir,
  baseUrl,
}: QueryFileOptions): Promise<string[]> {
  const stageGroups = await scanStageGroups(baseDir, overrideDirs);
  const files = new Set(
    stageGroups.flatMap(group =>
      group.stages.flatMap(stage => [
        ...(stage.selectorFile ? [stage.selectorFile] : []),
        ...stage.executorFiles,
      ]),
    ),
  );
  const base = baseUrl.replace(/\/?$/, '/');
  return [...files].map(
    file => new URL(relative(rootDir, file).split(sep).join('/'), base).href,
  );
}
