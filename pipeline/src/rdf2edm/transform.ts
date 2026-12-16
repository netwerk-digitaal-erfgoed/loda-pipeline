import path from 'node:path';
import {shellQuote, type TaskRunner} from '@lde/task-runner';
import {DockerTaskRunner} from '@lde/task-runner-docker';
import {HttpTaskRunner} from '@lde/task-runner-http';
import logger from '../logger.js';

const rdf2edmScript = '/app/crawler/rdf2edm.sh';

export interface Rdf2EdmOptions {
  /** Run rdf2edm in a Docker container, or through a remote task agent. */
  mode: 'docker' | 'remote';
  /** The rdf2edm Docker image, used in `docker` mode. */
  image: string;
  /** Port of the task agent, used in `remote` mode. */
  agentPort: number;
  /** The directory mounted into the container. */
  mountDir: string;
  /** The N-Triples file to convert, relative to {@link mountDir}. */
  inputFile: string;
  /** Where to write the zip of EDM XML records, relative to {@link mountDir}. */
  outputFile: string;
}

/**
 * Convert an N-Triples file of EDM data to a zip of EDM XML records with the
 * Europeana rdf2edm tool, run in a Docker container or through a task agent.
 */
export async function rdf2edm({
  mode,
  image,
  agentPort,
  mountDir,
  inputFile,
  outputFile,
}: Rdf2EdmOptions): Promise<void> {
  const taskRunner: TaskRunner<unknown> =
    mode === 'docker'
      ? new DockerTaskRunner({
          image,
          pullPolicy: 'missing',
          mountDir: path.resolve(mountDir),
        })
      : new HttpTaskRunner({port: agentPort, cwd: mountDir});
  logger.info({mountDir, inputFile, outputFile}, 'Converting to EDM XML');
  const task = await taskRunner.run(
    `${rdf2edmScript} -input_file ${shellQuote(inputFile)} -output_file ${shellQuote(`./${outputFile}`)}`,
  );
  const toolOutput = await taskRunner.wait(task);
  logger.debug(
    {mountDir, inputFile, outputFile, toolOutput},
    'Converted to EDM XML',
  );
}
