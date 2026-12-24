import {execFile} from 'node:child_process';
import {access, mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {DataFactory, Parser, Store} from 'n3';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {baseDir} from '../src/cli/options.js';
import {applicationConfig, getPipelineConfigs} from '../src/config/index.js';
import {STAGE_GROUPS} from '../src/pipeline/scan-stages.js';
import {createStages} from '../src/pipeline/stages.js';

const pipelineDir = fileURLToPath(new URL('..', import.meta.url));
const cliDir = path.join(pipelineDir, 'src/cli');

const commandFiles = (await readdir(cliDir))
  .filter(file => file.endsWith('.ts') && file !== 'index.ts')
  .map(file => path.join(cliDir, file));

const lazyModules = [
  ...new Set(
    (await Promise.all(commandFiles.map(file => readFile(file, 'utf-8'))))
      .flatMap(source =>
        [...source.matchAll(/await import\('([^']+)'\)/g)].map(
          ([, specifier]) => specifier,
        ),
      )
      .map(specifier =>
        path.resolve(cliDir, specifier).replace(/\.js$/, '.ts'),
      ),
  ),
].map(file => ({name: path.relative(pipelineDir, file), file}));

const pipelines = await getPipelineConfigs();

async function readStore(file: string): Promise<Store> {
  const parser = new Parser({baseIRI: pathToFileURL(file).href});
  return new Store(parser.parse(await readFile(file, 'utf-8')));
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}

describe('the CLI', () => {
  it('imports modules lazily', () => {
    expect(lazyModules.length).toBeGreaterThan(0);
  });

  it.each(lazyModules)('loads $name', async ({file}) => {
    await expect(import(pathToFileURL(file).href)).resolves.toBeDefined();
  });

  it('registers every command', async () => {
    const modules = await Promise.all(
      commandFiles.map(
        async file =>
          (await import(pathToFileURL(file).href)) as {
            command?: {name(): string};
          },
      ),
    );
    const names = modules.flatMap(({command}) =>
      command ? [command.name()] : [],
    );
    const {stdout} = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', 'src/cli/index.ts', '--help'],
      {cwd: pipelineDir},
    );

    expect(names).not.toHaveLength(0);
    expect(
      names.filter(name => !new RegExp(`^\\s+${name}\\b`, 'm').test(stdout)),
    ).toEqual([]);
  });
});

describe.each(STAGE_GROUPS)('the generic %s shapes', group => {
  it('parse as Turtle', async () => {
    const store = await readStore(path.join(baseDir(), group, 'shapes.ttl'));

    expect(store.size).toBeGreaterThan(0);
  });
});

describe.each(pipelines)('the $name pipeline', config => {
  let validationOutputDir: string;

  beforeAll(async () => {
    validationOutputDir = await mkdtemp(path.join(tmpdir(), 'loda-smoke-'));
  });

  afterAll(async () => {
    await rm(validationOutputDir, {recursive: true, force: true});
  });

  it('has its override directories', async () => {
    const dirs = [config.paths.pipelineDir];
    const present = await Promise.all(dirs.map(exists));

    expect(dirs.filter((_, index) => !present[index])).toEqual([]);
  });

  it.runIf(config.source.file !== undefined)(
    'has a dataset description with distributions',
    async () => {
      const store = await readStore(
        applicationConfig.getPath(config.source.file!),
      );

      expect(
        store.getObjects(
          null,
          DataFactory.namedNode('http://www.w3.org/ns/dcat#accessURL'),
          null,
        ),
      ).not.toHaveLength(0);
    },
  );

  it.each(STAGE_GROUPS)('builds its %s stages', async group => {
    const stages = await createStages({
      group,
      baseDir: baseDir(),
      overrideDirs: [config.paths.pipelineDir],
      validationOutputDir,
      batchSize: applicationConfig.STAGE_BATCH_SIZE,
      maxConcurrency: applicationConfig.STAGE_MAX_CONCURRENCY,
      maxResults: config.stages.maxResults,
    });

    expect(stages).not.toHaveLength(0);
  });
});
