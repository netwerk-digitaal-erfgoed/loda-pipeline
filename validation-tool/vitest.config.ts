import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: {
      ROOT_DIR: fileURLToPath(new URL('..', import.meta.url)),
      LOG_LEVEL: 'warn',
    },
  },
});
