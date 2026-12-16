import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Dataset, Distribution} from '@lde/dataset';
import {Client} from '@lde/dataset-registry-client';
import {
  type DatasetSelector,
  ManualDatasetSelection,
  RegistrySelector,
} from '@lde/pipeline';
import {Parser, Store} from 'n3';
import {readDatasetFile} from '../check/dataset-file.js';
import logger from '../logger.js';

const DCAT_PREFIX = 'http://www.w3.org/ns/dcat#';
const dcat = (term: string) => `${DCAT_PREFIX}${term}`;

export interface DatasetSelectorOptions {
  datasetIri: URL;
  registryEndpoint: URL;
  /** A local dataset description, used instead of the register when it lists distributions. */
  datasetDescriptionFile?: string;
  /** Whether the local description may list `file:` distributions. */
  allowLocalDistributions: boolean;
}

/**
 * Selects the dataset: from its local dataset description if that lists
 * distributions, otherwise from the dataset register.
 */
export async function createDatasetSelector({
  datasetIri,
  registryEndpoint,
  datasetDescriptionFile,
  allowLocalDistributions,
}: DatasetSelectorOptions): Promise<DatasetSelector> {
  // Check for a dataset.ttl with supplemental distributions.
  if (datasetDescriptionFile) {
    const distributions = await readLocalDistributions(
      datasetDescriptionFile,
      allowLocalDistributions,
    );

    if (distributions.length > 0) {
      logger.debug(
        `Found ${distributions.length} distributions in local dataset description`,
      );
      return new ManualDatasetSelection([
        new Dataset({iri: datasetIri, distributions}),
      ]);
    }
  }

  // Registry-backed dataset: use RegistrySelector filtered to this IRI.
  return new RegistrySelector({
    registry: new Client(registryEndpoint),
    criteria: {
      $id: datasetIri.toString(),
      distribution: {
        accessURL: {$filter: '!CONTAINS(STR(?value), "edm")'},
      },
    },
  });
}

export async function selectOne(
  datasetSelector: DatasetSelector,
): Promise<Dataset> {
  const datasets = await datasetSelector.select();
  if (datasets.total !== 1) {
    throw new Error(
      `Could not resolve uri to exactly one dataset, found ${datasets.total}.`,
    );
  }
  for await (const dataset of datasets) {
    return dataset;
  }
  throw new Error(`Reached unreachable statement`);
}

/**
 * Selects the dataset written by the check step. With an input file, that file
 * replaces the dataset's distributions; the queries still bind to its metadata.
 */
export async function createDatasetFileSelector(
  datasetFile: string,
  inputFile?: string,
): Promise<DatasetSelector> {
  const dataset = await readDatasetFile(datasetFile);
  return new ManualDatasetSelection([
    inputFile === undefined
      ? dataset
      : new Dataset({
          ...dataset,
          distributions: [Distribution.localFile(inputFile)],
        }),
  ]);
}

async function readLocalDistributions(
  ttlPath: string,
  allowLocalDistributions: boolean,
): Promise<Distribution[]> {
  let ttl: string;
  try {
    ttl = await readFile(ttlPath, 'utf-8');
  } catch {
    return [];
  }

  const store = new Store(
    new Parser({baseIRI: pathToFileURL(ttlPath).href}).parse(ttl),
  );

  return store
    .getQuads(null, dcat('distribution'), null, null)
    .flatMap(distQuad =>
      store
        .getQuads(distQuad.object, dcat('accessURL'), null, null)
        .map(urlQuad => {
          const url = new URL(urlQuad.object.value);
          if (url.protocol === 'file:') {
            if (!allowLocalDistributions) {
              throw new Error(
                `${url} points to a local file; set ALLOW_LOCAL_DISTRIBUTIONS=true to use it`,
              );
            }
            return Distribution.localFile(url.pathname);
          }
          const mediaType = store.getQuads(
            distQuad.object,
            dcat('mediaType'),
            null,
            null,
          )[0]?.object.value;
          return new Distribution(url, mediaType);
        }),
    );
}
