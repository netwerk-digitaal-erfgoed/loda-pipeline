import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {computePaths, type PipelineConfig} from '../config/index.js';
import {computePipelineVersion} from './version.js';

const uri = 'https://example.org/dataset';
const pipelineConfig: PipelineConfig = {
  name: 'example',
  source: {uri},
  stages: {bindings: {values: {}}},
  output: {
    description: {
      template: 'template',
      values: {createdDate: '2026-01-01'},
    },
  },
  paths: computePaths('pipeline', 'output', uri),
};
const image = 'image';

interface Case {
  description: string;
  change?: (dir: string) => Promise<void>;
  config?: PipelineConfig;
  image?: string;
  changed: boolean;
}

const cases: Case[] = [
  {description: 'nothing changed', changed: false},
  {
    description: 'a config file changed',
    change: dir =>
      writeFile(path.join(dir, 'edm', 'executor.rq'), 'CONSTRUCT {?s ?p ?o}'),
    changed: true,
  },
  {
    description: 'a config file was added',
    change: dir => writeFile(path.join(dir, 'edm', 'selector.rq'), 'SELECT *'),
    changed: true,
  },
  {
    description: 'a hidden file was added',
    change: dir => writeFile(path.join(dir, 'edm', '.executor.rq.swp'), 'swap'),
    changed: false,
  },
  {
    description: 'the pipeline config changed',
    config: {
      ...pipelineConfig,
      output: {
        description: {
          template: 'other-template',
          values: {createdDate: '2026-01-01'},
        },
      },
    },
    changed: true,
  },
  {
    description: 'the rdf2edm image changed',
    image: 'other-image',
    changed: true,
  },
];

describe('computePipelineVersion', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'provenance-'));
    await mkdir(path.join(dir, 'edm'));
    await writeFile(path.join(dir, 'edm', 'executor.rq'), 'CONSTRUCT {}');
  });

  afterEach(() => rm(dir, {recursive: true, force: true}));

  it.each(cases)(
    'version changed is $changed when $description',
    async ({change, config, image: newImage, changed}) => {
      const before = await computePipelineVersion(pipelineConfig, [dir], image);
      await change?.(dir);
      const after = await computePipelineVersion(
        config ?? pipelineConfig,
        [dir],
        newImage ?? image,
      );
      expect(after !== before).toBe(changed);
    },
  );
});
