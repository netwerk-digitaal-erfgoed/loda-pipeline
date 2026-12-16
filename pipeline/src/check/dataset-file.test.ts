import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Dataset, Distribution} from '@lde/dataset';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {readDatasetFile, writeDatasetFile} from './dataset-file.js';

describe('dataset file', () => {
  let dir: string;
  let file: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'dataset-file-'));
    file = path.join(dir, 'dataset.json');
  });

  afterEach(async () => {
    await rm(dir, {recursive: true});
  });

  it('keeps the distributions', async () => {
    const remote = new Distribution(
      new URL('https://example.org/dump.nt.gz'),
      'https://www.iana.org/assignments/media-types/application/n-triples',
      [new URL('https://example.org/profile')],
    );
    remote.byteSize = 1234;
    remote.compressFormat =
      'https://www.iana.org/assignments/media-types/application/gzip';
    remote.lastModified = new Date('2026-12-01T10:00:00.000Z');
    const local = Distribution.localFile(path.join(dir, 'dump.ttl'));

    await writeDatasetFile(
      file,
      new Dataset({
        iri: new URL('https://example.org/dataset'),
        title: {nl: 'Voorbeeld'},
        distributions: [remote, local],
      }),
    );
    const [readRemote, readLocal] = (await readDatasetFile(file)).distributions;

    expect(readRemote.accessUrl).toEqual(remote.accessUrl);
    expect(readRemote.mediaType).toBe(remote.mediaType);
    expect(readRemote.conformsTo).toEqual(remote.conformsTo);
    expect(readRemote.byteSize).toBe(remote.byteSize);
    expect(readRemote.compressFormat).toBe(remote.compressFormat);
    expect(readRemote.lastModified).toEqual(remote.lastModified);
    expect(readRemote.localPath).toBeUndefined();
    expect(readLocal.localPath).toBe(local.localPath);
    expect(readLocal.mediaType).toBe(local.mediaType);
  });

  it('creates the directory it writes to', async () => {
    const nested = path.join(dir, 'output', 'dataset.json');

    await writeDatasetFile(
      nested,
      new Dataset({
        iri: new URL('https://example.org/dataset'),
        distributions: [],
      }),
    );

    expect((await readDatasetFile(nested)).iri).toEqual(
      new URL('https://example.org/dataset'),
    );
  });
});
