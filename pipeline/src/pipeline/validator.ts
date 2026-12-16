import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Dataset} from '@lde/dataset';
import {FileWriter, type ValidationReport} from '@lde/pipeline';
import {ShaclValidator} from '@lde/pipeline-shacl-validator';
import type {Quad} from '@rdfjs/types';
import {StreamParser} from 'n3';
import {OutputFileWriter} from './output-writer.js';

export function createShaclValidator(
  shapesPath: string,
  outputDir: string,
): ShaclValidator {
  return new ShaclValidator({
    shapesFile: resolve(shapesPath),
    reportWriters: [new FileWriter({outputDir})],
  });
}

/** The largest file {@link validateFile} reads, since it holds all of it in memory. */
export const MAX_VALIDATION_FILE_SIZE = 4 * 1024 ** 3;

/**
 * Validate an RDF file against SHACL shapes in one batch, so that every focus
 * node is validated with all its triples, and write the SHACL validation
 * report to a file. Throws for a file larger than
 * {@link MAX_VALIDATION_FILE_SIZE}.
 */
export async function validateFile({
  inputFile,
  shapesFile,
  reportFile,
}: {
  inputFile: string;
  shapesFile: string;
  reportFile: string;
}): Promise<ValidationReport> {
  const {size} = await stat(inputFile);
  if (size > MAX_VALIDATION_FILE_SIZE) {
    throw new Error(
      `${inputFile} is ${formatGiB(size)}, more than the ${formatGiB(MAX_VALIDATION_FILE_SIZE)} that can be validated in memory`,
    );
  }
  const validator = new ShaclValidator({
    shapesFile: resolve(shapesFile),
    reportWriters: [new OutputFileWriter(reportFile)],
  });
  const dataset = new Dataset({
    iri: pathToFileURL(resolve(inputFile)),
    distributions: [],
  });
  await validator.validate(await readQuads(inputFile), dataset);
  return validator.report(dataset);
}

function formatGiB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

async function readQuads(file: string): Promise<Quad[]> {
  const quads: Quad[] = [];
  for await (const quad of createReadStream(file).pipe(new StreamParser())) {
    quads.push(quad as Quad);
  }
  return quads;
}
