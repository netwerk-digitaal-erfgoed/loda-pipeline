import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {Dataset, Distribution} from '@lde/dataset';
import * as z from 'zod';

const LanguageMap = z.record(z.string(), z.string());

const Agent = z.object({iri: z.url(), name: LanguageMap});

const DistributionEntry = z.union([
  z.object({localPath: z.string()}),
  z.object({
    accessUrl: z.url(),
    mediaType: z.string().optional(),
    conformsTo: z.array(z.url()),
    byteSize: z.number().optional(),
    compressFormat: z.string().optional(),
    lastModified: z.iso.datetime().optional(),
    namedGraph: z.string().optional(),
    subjectFilter: z.string().optional(),
  }),
]);

type DistributionEntry = z.infer<typeof DistributionEntry>;

const DatasetFile = z.object({
  iri: z.url(),
  title: LanguageMap,
  description: LanguageMap.optional(),
  language: z.array(z.string()),
  license: z.url().optional(),
  creator: z.array(Agent),
  publisher: Agent.optional(),
  distributions: z.array(DistributionEntry),
});

type DatasetFile = z.infer<typeof DatasetFile>;

/** Write a dataset, for a later step to read with {@link readDatasetFile}. */
export async function writeDatasetFile(
  path: string,
  dataset: Dataset,
): Promise<void> {
  const data: DatasetFile = {
    iri: dataset.iri.href,
    title: dataset.title,
    description: dataset.description,
    language: dataset.language,
    license: dataset.license?.href,
    creator: dataset.creator.map(creator => ({
      iri: creator.iri.href,
      name: creator.name,
    })),
    publisher: dataset.publisher && {
      iri: dataset.publisher.iri.href,
      name: dataset.publisher.name,
    },
    distributions: dataset.distributions.map(toDistributionEntry),
  };
  await mkdir(dirname(path), {recursive: true});
  await writeFile(path, JSON.stringify(data, null, 2));
}

/** Read a dataset written by {@link writeDatasetFile}. */
export async function readDatasetFile(path: string): Promise<Dataset> {
  const data = DatasetFile.parse(JSON.parse(await readFile(path, 'utf-8')));
  return new Dataset({
    iri: new URL(data.iri),
    title: data.title,
    description: data.description,
    language: data.language,
    license: data.license === undefined ? undefined : new URL(data.license),
    creator: data.creator.map(creator => ({
      iri: new URL(creator.iri),
      name: creator.name,
    })),
    publisher: data.publisher && {
      iri: new URL(data.publisher.iri),
      name: data.publisher.name,
    },
    distributions: data.distributions.map(fromDistributionEntry),
  });
}

function toDistributionEntry(distribution: Distribution): DistributionEntry {
  if (distribution.localPath !== undefined) {
    return {localPath: distribution.localPath};
  }
  return {
    accessUrl: distribution.accessUrl.href,
    mediaType: distribution.mediaType,
    conformsTo: distribution.conformsTo.map(url => url.href),
    byteSize: distribution.byteSize,
    compressFormat: distribution.compressFormat,
    lastModified: distribution.lastModified?.toISOString(),
    namedGraph: distribution.namedGraph,
    subjectFilter: distribution.subjectFilter,
  };
}

function fromDistributionEntry(entry: DistributionEntry): Distribution {
  if ('localPath' in entry) {
    return Distribution.localFile(entry.localPath);
  }
  const distribution = new Distribution(
    new URL(entry.accessUrl),
    entry.mediaType,
    entry.conformsTo.map(url => new URL(url)),
  );
  distribution.byteSize = entry.byteSize;
  distribution.compressFormat = entry.compressFormat;
  distribution.lastModified =
    entry.lastModified === undefined ? undefined : new Date(entry.lastModified);
  distribution.namedGraph = entry.namedGraph;
  distribution.subjectFilter = entry.subjectFilter;
  return distribution;
}
