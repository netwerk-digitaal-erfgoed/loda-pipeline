import {readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {DataFactory, type Store} from 'n3';
import unzipper from 'unzipper';
import {beforeAll, describe, expect, it} from 'vitest';
import type {PipelineConfig} from '../src/config/index.js';
import {validateFile} from '../src/pipeline/validator.js';
import {
  describe as describeQuad,
  isSubject,
  readStore,
  reachable,
  recordRoots,
} from './graph.js';

const {namedNode, literal} = DataFactory;

const rootDir = fileURLToPath(new URL('./mock/root/', import.meta.url));
const shapesFile = (group: string) =>
  fileURLToPath(
    new URL(`../../pipelines/generic/${group}/shapes.ttl`, import.meta.url),
  );

const sdo = (term: string) => namedNode(`https://schema.org/${term}`);
const rdf = (term: string) =>
  namedNode(`http://www.w3.org/1999/02/22-rdf-syntax-ns#${term}`);
const dcterms = (term: string) => namedNode(`http://purl.org/dc/terms/${term}`);
const dcat = (term: string) => namedNode(`http://www.w3.org/ns/dcat#${term}`);
const edm = (term: string) =>
  namedNode(`http://www.europeana.eu/schemas/edm/${term}`);
const ore = (term: string) =>
  namedNode(`http://www.openarchives.org/ore/terms/${term}`);

const groups = ['nde-schema-ap', 'edm'] as const;
type Group = (typeof groups)[number];

describe('the toys pipeline on the mock root', () => {
  let config: PipelineConfig;
  let validationDir: string;
  let records: string[];
  const stores = {} as Record<'source' | Group, Store>;

  beforeAll(async () => {
    process.env.ROOT_DIR = rootDir;
    const {applicationConfig, getPipelineConfig} =
      await import('../src/config/index.js');
    const {run} = await import('../src/cli/run.js');

    await Promise.all(
      [applicationConfig.IMPORT_DIR, applicationConfig.OUTPUT_DIR].map(dir =>
        rm(applicationConfig.getPath(dir), {recursive: true, force: true}),
      ),
    );
    config = await getPipelineConfig('toys');
    validationDir = applicationConfig.getPath(
      applicationConfig.VALIDATION_OUTPUT_DIR,
    );

    await run({pipeline: 'toys', upload: false, local: true, force: false});

    [stores.source, stores['nde-schema-ap'], stores.edm] = await Promise.all([
      readStore(path.join(rootDir, 'pipelines/toys/houten-speelgoed.ttl')),
      readStore(config.paths.getOutputFile('nde-schema-ap', 'n-triples').path),
      readStore(config.paths.getOutputFile('edm', 'n-triples').path),
    ]);
    records = stores.source
      .getSubjects(rdf('type'), sdo('CreativeWork'), null)
      .map(subject => subject.value);
  });

  const outputFile = (group: Group) =>
    group === 'edm'
      ? config.paths.getOutputFile('edm', 'n-triples').path
      : config.paths.getOutputFile('nde-schema-ap', 'n-triples').path;

  it('reads records from the source', () => {
    expect(records.length).toBeGreaterThan(0);
  });

  describe.each(groups)('%s', group => {
    it('conforms to its shapes', async () => {
      const reportFile = path.join(validationDir, `smoke-${group}.nt`);
      const report = await validateFile({
        inputFile: outputFile(group),
        shapesFile: shapesFile(group),
        reportFile,
      });

      expect(report.quadsValidated).toBeGreaterThan(0);
      expect(report.conforms, `see ${reportFile}`).toBe(true);
    });

    it('keeps every record', () => {
      expect(
        records.filter(
          record => recordRoots(stores[group], record).length === 0,
        ),
      ).toEqual([]);
    });

    it('has no blank nodes', () => {
      const blank = stores[group]
        .getQuads(null, null, null, null)
        .filter(
          ({subject, object}) =>
            subject.termType === 'BlankNode' || object.termType === 'BlankNode',
        )
        .map(describeQuad);

      expect(blank).toEqual([]);
    });

    it('has only absolute web IRIs', () => {
      const iris = stores[group]
        .getQuads(null, null, null, null)
        .flatMap(({subject, predicate, object}) => [subject, predicate, object])
        .filter(term => term.termType === 'NamedNode')
        .map(term => term.value);

      expect(
        [...new Set(iris)].filter(iri => !/^https?:\/\/\S+$/.test(iri)),
      ).toEqual([]);
    });

    it('has no empty or padded literals', () => {
      const padded = stores[group]
        .getQuads(null, null, null, null)
        .filter(
          ({object}) =>
            object.termType === 'Literal' &&
            (object.value === '' || object.value !== object.value.trim()),
        )
        .map(describeQuad);

      expect(padded).toEqual([]);
    });

    it('describes only what a record reaches', () => {
      const store = stores[group];
      const reached = new Set(
        reachable(
          store,
          records.flatMap(record => recordRoots(store, record)),
        ).map(quad => quad.subject.value),
      );

      expect(
        store
          .getSubjects(null, null, null)
          .map(subject => subject.value)
          .filter(subject => !reached.has(subject)),
      ).toEqual([]);
    });

    it('describes every IRI it mints for a record', () => {
      const store = stores[group];
      const dangling = store
        .getQuads(null, null, null, null)
        .filter(
          ({object}) =>
            object.termType === 'NamedNode' &&
            records.some(record => object.value.startsWith(`${record}#`)) &&
            !isSubject(store, object),
        )
        .map(describeQuad);

      expect(dangling).toEqual([]);
    });
  });

  it('aggregates every ProvidedCHO once', () => {
    const store = stores.edm;
    const chos = store
      .getSubjects(rdf('type'), edm('ProvidedCHO'), null)
      .map(cho => cho.value);
    const aggregated = store
      .getSubjects(rdf('type'), ore('Aggregation'), null)
      .flatMap(aggregation =>
        store.getObjects(aggregation, edm('aggregatedCHO'), null),
      )
      .map(cho => cho.value);

    expect(chos).toHaveLength(records.length);
    expect(aggregated.toSorted()).toEqual(chos.toSorted());
  });

  it('converts every record to EDM XML', async () => {
    const zip = await unzipper.Open.file(
      config.paths.getOutputFile('edm', 'rdf+xml', 'zip').path,
    );
    const entries = zip.files.filter(
      entry => entry.type === 'File' && entry.path.endsWith('.edm.xml'),
    );
    const xml = await Promise.all(
      entries.map(async entry => (await entry.buffer()).toString('utf-8')),
    );

    expect(entries).toHaveLength(records.length);
    expect(
      records.filter(
        record => xml.filter(text => text.includes(`${record}#`)).length !== 1,
      ),
    ).toEqual([]);
  });

  it('gzips the EDM N-Triples', async () => {
    const [nt, ntGz] = await Promise.all([
      readFile(config.paths.getOutputFile('edm', 'n-triples').path),
      readFile(config.paths.getOutputFile('edm', 'n-triples', 'gzip').path),
    ]);

    expect(gunzipSync(ntGz).equals(nt)).toBe(true);
  });

  it('describes the published distributions', async () => {
    const description = await readStore(config.paths.outputDescription);
    const dataset = namedNode(`https://dc4eu.nl/id/datasets/${config.name}`);
    const numTriples = (
      await readFile(
        config.paths.getOutputFile('edm', 'n-triples').path,
        'utf-8',
      )
    )
      .split('\n')
      .filter(line => line.length > 0).length;

    expect(description.getObjects(dataset, rdf('type'), null)).toEqual([
      dcat('Dataset'),
    ]);
    expect(description.getObjects(dataset, dcterms('title'), null)).toEqual([
      literal(config.output.description.values.title!, 'en'),
    ]);
    expect(
      description.getObjects(dataset, dcat('distribution'), null),
    ).toHaveLength(2);
    expect(
      description.getObjects(
        namedNode(`${dataset.value}/dist-nt`),
        dcterms('description'),
        null,
      ),
    ).toEqual([
      literal(`Gzipped distribution of ${numTriples} N-triples.`, 'en'),
    ]);
    expect(
      description.getObjects(
        namedNode(`${dataset.value}/dist-xml`),
        dcterms('description'),
        null,
      ),
    ).toEqual([
      literal(`Zipped distribution of ${records.length} EDM XML files.`, 'en'),
    ]);
  });
});
