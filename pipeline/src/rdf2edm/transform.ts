import path from 'node:path';
import {shellQuote} from '@lde/task-runner';
import {DockerTaskRunner} from '@lde/task-runner-docker';
import {applicationConfig} from '../config.js';
import logger from '../logger.js';

const rdf2edmScript = '/app/crawler/rdf2edm.sh';

export interface Rdf2EdmOptions {
  /** The directory mounted into the container. */
  mountDir: string;
  /** The N-Triples file to convert, relative to {@link mountDir}. */
  inputFile: string;
  /** Where to write the zip of EDM XML records, relative to {@link mountDir}. */
  outputFile: string;
}

/**
 * Convert an N-Triples file of EDM data to a zip of EDM XML records with the
 * Europeana rdf2edm tool, run in the `RDF2EDM_IMAGE` Docker image.
 */
export async function rdf2edm({
  mountDir,
  inputFile,
  outputFile,
}: Rdf2EdmOptions): Promise<void> {
  const taskRunner = new DockerTaskRunner({
    image: applicationConfig.RDF2EDM_IMAGE,
    pullPolicy: 'missing',
    mountDir: path.resolve(mountDir),
  });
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
