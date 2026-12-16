import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {beforeAll, describe, expect, it} from 'vitest';

const run = promisify(execFile);
const rootDir = fileURLToPath(new URL('../../', import.meta.url));
const image = 'loda-pipeline:test';

const loadModules = `
import {readdir} from 'node:fs/promises';
const dir = '/app/pipeline/build';
const files = (await readdir(dir, {recursive: true})).filter(
  file =>
    file.endsWith('.js') && !file.endsWith('.test.js') && file !== 'cli/index.js',
);
for (const file of files) {
  await import(\`\${dir}/\${file}\`);
}
console.log(files.length);
`;

describe('the Docker image', () => {
  beforeAll(async () => {
    await run(
      'docker',
      ['build', '--file', 'pipeline/Dockerfile', '--tag', image, '.'],
      {cwd: rootDir, maxBuffer: 64 * 1024 ** 2},
    );
  });

  it('prints the CLI usage', async () => {
    const {stdout} = await run('docker', ['run', '--rm', image, '--help']);

    expect(stdout).toMatch(/^Usage: loda/m);
  });

  it('loads every module with only its production dependencies', async () => {
    const {stdout} = await run('docker', [
      'run',
      '--rm',
      '--entrypoint',
      'node',
      image,
      '--input-type=module',
      '--eval',
      loadModules,
    ]);

    expect(Number(stdout.trim())).toBeGreaterThan(0);
  });
});
