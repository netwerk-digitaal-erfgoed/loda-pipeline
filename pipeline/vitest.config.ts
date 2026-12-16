import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      // Unit and smoke tests
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'test/**/smoke.test.ts'],
          env: {
            ROOT_DIR: fileURLToPath(new URL('..', import.meta.url)),
            LOG_LEVEL: 'warn',
          },
        },
      },
      // Longer running docker-dependent tests.
      {
        test: {
          name: 'e2e',
          include: ['test/**/e2e.test.ts', 'test/**/docker.test.ts'],
          fileParallelism: false,
          hookTimeout: 600_000,
          testTimeout: 60_000,
          env: {LOG_LEVEL: 'warn'},
        },
      },
    ],
  },
});
