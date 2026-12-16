import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Distribution} from '@lde/dataset';
import {
  ImportResolver,
  SparqlDistributionResolver,
  type StageOutputResolver,
} from '@lde/pipeline';
import {createQlever, type Importer, type Server} from '@lde/sparql-qlever';
import {ExistingFileDownloader} from './downloader.js';

export interface QleverOptions {
  /** Where data dumps are downloaded and indexed. */
  importsDir: string;
  memoryGb: number;
  mode: 'docker' | 'native' | 'remote';
  /** The Docker image, used in `docker` mode. */
  image: string;
  /** Download data dumps again even when they are already downloaded. */
  forceDownload: boolean;
}

export async function createQleverResolvers({
  importsDir,
  memoryGb,
  mode,
  image,
  forceDownload,
}: QleverOptions): Promise<{
  distributionResolver: ImportResolver;
  stageOutputResolver: StageOutputResolver;
}> {
  // Set up QLever for importing data.
  await mkdir(importsDir, {recursive: true});

  const dataDir = resolve(importsDir);
  const qleverOptions = {
    dataDir,
    downloader: forceDownload ? undefined : new ExistingFileDownloader(dataDir),
    serverOptions: {
      'memory-max-size': `${memoryGb}G`,
    },
  };

  const qlever = createQlever(
    mode === 'docker'
      ? {
          ...qleverOptions,
          mode: 'docker',
          image,
          containerName: 'loda-qlever',
        }
      : {...qleverOptions, mode},
  );

  return {
    // Always import data dumps into QLever rather than using remote SPARQL endpoints.
    distributionResolver: new ImportResolver(new SparqlDistributionResolver(), {
      importer: qlever.importer,
      server: qlever.server,
      sources: ['dump'],
    }),
    stageOutputResolver: new QleverStageOutputResolver(
      qlever.importer,
      qlever.server,
    ),
  };
}

/**
 * Serves the output of a chained stage from the QLever that served the dataset,
 * by replacing its index: the next stage only reads the output of the one
 * before it.
 */
class QleverStageOutputResolver implements StageOutputResolver {
  constructor(
    private readonly importer: Importer,
    private readonly server: Server<unknown>,
  ) {}

  async resolve(outputPath: string): Promise<Distribution> {
    await this.server.stop();
    const result = await this.importer.import([
      Distribution.localFile(outputPath),
    ]);
    if (result.type !== 'successful') {
      throw new Error(
        `Importing the stage output ${outputPath} failed: ${result.type === 'failed' ? result.error : 'not supported'}`,
      );
    }
    await this.server.start();

    return Distribution.sparql(this.server.queryEndpoint);
  }

  async cleanup(): Promise<void> {
    // The distribution resolver stops the server.
  }
}
