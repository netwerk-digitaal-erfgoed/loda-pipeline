import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {Dataset} from '@lde/dataset';
import {DataFactory, Parser, Store} from 'n3';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {generateDescription} from './generator.js';

const {namedNode, literal} = DataFactory;

const templateFile = fileURLToPath(
  new URL(
    '../../../pipelines/generic/datasetdescription.ttl.hbs',
    import.meta.url,
  ),
);

const rdf = (term: string) =>
  namedNode(`http://www.w3.org/1999/02/22-rdf-syntax-ns#${term}`);
const dcterms = (term: string) => namedNode(`http://purl.org/dc/terms/${term}`);
const dcat = (term: string) => namedNode(`http://www.w3.org/ns/dcat#${term}`);

describe('generateDescription', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'description-'));
  });

  afterEach(async () => {
    await rm(dir, {recursive: true});
  });

  it.each([
    {language: 'nl', expected: literal('nl')},
    {
      language: 'http://id.loc.gov/vocabulary/iso639-1/nl',
      expected: namedNode('http://id.loc.gov/vocabulary/iso639-1/nl'),
    },
  ])(
    'renders the template to Turtle with language $language',
    async ({language, expected}) => {
      const ntGz = path.join(dir, 'example.nt.gz');
      const edmXmlZip = path.join(dir, 'example.edmxml.zip');
      const outputPath = path.join(dir, 'description.ttl');
      await Promise.all([writeFile(ntGz, 'nt'), writeFile(edmXmlZip, 'xml')]);
      const queryFiles = [
        'https://example.org/queries/executor-1.rq',
        'https://example.org/queries/executor-2.rq',
      ];

      await generateDescription({
        dataset: new Dataset({
          iri: new URL('https://example.org/dataset'),
          title: {nl: 'Voorbeeld'},
          creator: [
            {iri: new URL('https://example.org/creator'), name: {nl: 'Maker'}},
          ],
          language: [language],
          distributions: [],
        }),
        id: 'example',
        overrides: {createdDate: '2026-12-01'},
        distributions: {
          nt: {path: ntGz, count: 42, url: 'https://example.org/example.nt.gz'},
          xml: {
            path: edmXmlZip,
            count: 5,
            url: 'https://example.org/example.edmxml.zip',
          },
        },
        queryFiles,
        templateFile,
        outputPath,
      });

      const store = new Store(
        new Parser({baseIRI: pathToFileURL(outputPath).href}).parse(
          await readFile(outputPath, 'utf-8'),
        ),
      );
      const dataset = namedNode('https://dc4eu.nl/id/datasets/example');
      const ntDistribution = namedNode(`${dataset.value}/dist-nt`);
      const xmlDistribution = namedNode(`${dataset.value}/dist-xml`);

      expect(store.getObjects(dataset, rdf('type'), null)).toEqual([
        dcat('Dataset'),
      ]);
      expect(store.getObjects(dataset, dcterms('title'), null)).toEqual([
        literal('Voorbeeld', 'en'),
      ]);
      expect(store.getObjects(dataset, dcterms('creator'), null)).toEqual([
        namedNode('https://example.org/creator'),
      ]);
      expect(store.getObjects(dataset, dcterms('language'), null)).toEqual([
        expected,
      ]);
      expect(store.getObjects(dataset, dcterms('source'), null)).toEqual([
        literal('https://example.org/dataset'),
      ]);
      expect(
        store
          .getObjects(dataset, dcat('distribution'), null)
          .map(distribution => distribution.value)
          .toSorted(),
      ).toEqual([ntDistribution.value, xmlDistribution.value]);
      expect(
        store.getObjects(ntDistribution, dcat('downloadURL'), null),
      ).toEqual([namedNode('https://example.org/example.nt.gz')]);
      expect(
        store.getObjects(ntDistribution, dcat('byteSize'), null)[0].value,
      ).toBe('2');
      expect(
        store.getObjects(xmlDistribution, dcterms('description'), null),
      ).toEqual([literal('Zipped distribution of 5 EDM XML files.', 'en')]);
      expect(
        store
          .getObjects(null, rdf('value'), null)
          .map(value => value.value)
          .toSorted(),
      ).toEqual(queryFiles);
    },
  );
});
