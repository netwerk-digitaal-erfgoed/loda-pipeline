import {readFile, writeFile} from 'node:fs/promises';
import {Dataset} from '@lde/dataset';
import * as z from 'zod';

const LanguageMap = z.record(z.string(), z.string());

const Agent = z.object({iri: z.url(), name: LanguageMap});

const DatasetFile = z.object({
  iri: z.url(),
  title: LanguageMap,
  description: LanguageMap.optional(),
  language: z.array(z.string()),
  license: z.url().optional(),
  creator: z.array(Agent),
  publisher: Agent.optional(),
});

type DatasetFile = z.infer<typeof DatasetFile>;

/**
 * Write a dataset's metadata, without its distributions, for a later step to
 * read with {@link readDatasetFile}.
 */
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
  };
  await writeFile(path, JSON.stringify(data, null, 2));
}

/** Read a dataset written by {@link writeDatasetFile}; it has no distributions. */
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
    distributions: [],
  });
}
