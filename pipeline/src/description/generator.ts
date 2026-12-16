import {readFile, stat, writeFile} from 'node:fs/promises';
import {relative, sep} from 'node:path';
import type {Dataset} from '@lde/dataset';
import handlebars from 'handlebars';
import * as z from 'zod';
import {applicationConfig, type PipelineConfig} from '../config.js';
import {getDistributionUrl} from '../distribution.js';
import {scanStageGroups} from '../pipeline/scan-stages.js';

export interface DistributionMetadata {
  /** Path of the distribution file. */
  path: string;
  /** Triples in the N-Triples distribution, records in the EDM XML one. */
  count: number;
}

export interface GenerateDescriptionOptions {
  /** The source dataset the distributions were generated from. */
  dataset: Dataset;
  distributions: {
    /** Gzipped N-Triples. */
    nt: DistributionMetadata;
    /** Zip of EDM XML records. */
    xml: DistributionMetadata;
  };
  pipelineConfig: PipelineConfig;
  /** Where to write the description. */
  outputPath: string;
  /** When the distributions were created. @default now */
  createdAt?: Date;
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
 * Render the description of the pipeline's output dataset from the
 * `datasetdescription.ttl.hbs` template in the base config directory and write
 * it to the output path.
 */
export async function generateDescription({
  dataset,
  distributions,
  pipelineConfig,
  outputPath,
  createdAt = new Date(),
}: GenerateDescriptionOptions): Promise<void> {
  const [template, queryFiles, nt, xml] = await Promise.all([
    readFile(
      applicationConfig.getPath(
        applicationConfig.BASE_CONFIG_DIR,
        'datasetdescription.ttl.hbs',
      ),
      'utf-8',
    ),
    getQueryFiles(pipelineConfig.overrides),
    toDistributionValues(pipelineConfig, distributions.nt, 'ntGz'),
    toDistributionValues(pipelineConfig, distributions.xml, 'edmXmlZip'),
  ]);

  const createdDateTime = createdAt.toISOString();
  const data = DatasetDescriptionData.parse({
    dataset: toDatasetValues(dataset, pipelineConfig),
    distribution: {
      createdDate: createdDateTime.slice(0, 10),
      createdDateTime,
      queryFiles,
      nt,
      xml,
    },
  } satisfies DatasetDescriptionData);

  await writeFile(
    outputPath,
    handlebars.compile(template, {noEscape: true})(data),
  );
}

function toDatasetValues(
  dataset: Dataset,
  pipelineConfig: PipelineConfig,
): DatasetDescriptionData['dataset'] {
  const configured = pipelineConfig.dataset.description;

  return DatasetDescriptionData.shape.dataset.parse({
    id: pipelineConfig.name,
    title: configured?.title ?? dataset.title['nl'],
    creator: {
      uri: configured?.creator?.uri ?? dataset.creator[0]?.iri.href,
      name: configured?.creator?.name ?? dataset.creator[0]?.name['nl'],
    },
    createdDate: configured?.createdDate,
    language: toLanguageValue(configured?.language ?? dataset.language[0]),
    sourceDataset: dataset.iri.href,
  } satisfies Partial<DatasetDescriptionData['dataset']>);
}

function toLanguageValue(
  language: string | undefined,
): DatasetDescriptionData['dataset']['language'] | undefined {
  if (!language) {
    return undefined;
  }
  return URL.canParse(language) ? {iri: language} : {code: language};
}

async function toDistributionValues(
  pipelineConfig: PipelineConfig,
  {path, count}: DistributionMetadata,
  file: 'ntGz' | 'edmXmlZip',
): Promise<z.infer<typeof DistributionValues>> {
  return {
    numTriples: count,
    numBytes: (await stat(path)).size,
    contentUrl: getDistributionUrl(
      applicationConfig.DISTRIBUTION_BASE,
      pipelineConfig.name,
      file,
    ),
  };
}

/** The published URLs of the query files of every stage group. */
async function getQueryFiles(overrides?: string[]): Promise<string[]> {
  const stageGroups = await scanStageGroups(
    applicationConfig.getPath(applicationConfig.BASE_CONFIG_DIR),
    overrides?.map(dir => applicationConfig.getPath(dir)),
  );
  const files = new Set(
    stageGroups.flatMap(group =>
      group.stages.flatMap(stage => [
        ...(stage.selectorFile ? [stage.selectorFile] : []),
        ...stage.executorFiles,
      ]),
    ),
  );
  const base = applicationConfig.QUERY_FILES_BASE.replace(/\/?$/, '/');
  return [...files].map(
    file =>
      new URL(
        relative(applicationConfig.ROOT_DIR, file).split(sep).join('/'),
        base,
      ).href,
  );
}
