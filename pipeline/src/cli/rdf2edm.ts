import {Command, Option} from '@commander-js/extra-typings';
import {applicationConfig, getPipelineConfig} from '../config/index.js';

export const command = new Command('rdf2edm')
  .description(
    'Convert EDM N-Triples to EDM XML, from the pipeline output or from explicit paths',
  )
  .usage(
    '--pipeline <name> | --mountDir <mountDir> --inputFile <inputFile> --outputFile <outputFile>',
  )
  .addOption(
    new Option(
      '--pipeline <name>',
      'name of the pipeline in pipelines.yaml, to derive the paths from',
    ).conflicts(['mountDir', 'inputFile', 'outputFile']),
  )
  .option('--mountDir <mountDir>', 'directory the files are relative to')
  .option('--inputFile <inputFile>', 'EDM N-Triples file')
  .option('--outputFile <outputFile>', 'EDM XML zip file to write')
  .action(async (options, cmd) => {
    if (options.pipeline !== undefined) {
      const {outputDir, getOutputFile} = (
        await getPipelineConfig(options.pipeline)
      ).paths;
      await rdf2edm({
        mountDir: outputDir,
        inputFile: getOutputFile('edm', 'n-triples').name,
        outputFile: getOutputFile('edm', 'rdf+xml', 'zip').name,
      });
      return;
    }
    const {mountDir, inputFile, outputFile} = options;
    if (
      mountDir === undefined ||
      inputFile === undefined ||
      outputFile === undefined
    ) {
      return cmd.error(
        'error: pass either --pipeline, or --mountDir, --inputFile and --outputFile',
      );
    }
    await rdf2edm({mountDir, inputFile, outputFile});
  });

/**
 * Convert EDM N-Triples to EDM XML; a separate container in Argo. The files
 * are relative to `mountDir`.
 */
export async function rdf2edm(options: {
  mountDir: string;
  inputFile: string;
  outputFile: string;
}): Promise<void> {
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {rdf2edm: convertToEdmXml} = await import('../rdf2edm/transform.js');

  await convertToEdmXml({
    mode: applicationConfig.RDF2EDM_ENV,
    image: applicationConfig.RDF2EDM_IMAGE,
    agentPort: applicationConfig.RDF2EDM_AGENT_PORT,
    ...options,
  });
}
