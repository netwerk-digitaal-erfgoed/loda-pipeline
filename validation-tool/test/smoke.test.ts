import type {AddressInfo} from 'node:net';
import {fileURLToPath} from 'node:url';
import {createServer, type ViteDevServer} from 'vite';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';

const toolDir = fileURLToPath(new URL('..', import.meta.url));

describe('the validation tool', () => {
  let server: ViteDevServer;
  let baseUrl: string;

  beforeAll(async () => {
    server = await createServer({
      root: toolDir,
      configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
      logLevel: 'silent',
      server: {port: 0},
    });
    await server.listen();
    const {port} = server.httpServer!.address() as AddressInfo;
    baseUrl = `http://localhost:${port}`;
  });

  afterAll(async () => {
    await server?.close();
  });

  it('serves the app', async () => {
    const response = await fetch(baseUrl);

    expect(response.status).toBe(200);
  });

  it('lists the pipelines', async () => {
    const response = await fetch(`${baseUrl}/api/pipelines`);
    const pipelines = (await response.json()) as {name: string}[];

    expect(response.status).toBe(200);
    expect(pipelines).not.toHaveLength(0);
  });
});
