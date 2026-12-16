import {applicationConfig} from '../config.js';
import {rdf2edm as convertToEdmXml} from '../rdf2edm/transform.js';

/**
 * Convert EDM N-Triples to EDM XML; a separate container in Argo. The files
 * are relative to `mountDir`.
 */
export async function rdf2edm(options: {
  mountDir: string;
  inputFile: string;
  outputFile: string;
}): Promise<void> {
  await convertToEdmXml({image: applicationConfig.RDF2EDM_IMAGE, ...options});
}
