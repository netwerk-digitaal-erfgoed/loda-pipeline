import {Command} from '@commander-js/extra-typings';
import {applicationConfig, getPipelineConfig} from '../config/index.js';
import {getDistributionUrl} from '../distribution.js';
import {baseDir} from './options.js';

export const command = new Command('describe')
  .description(
    'Generate the dataset description; needs the output of check, transform and rdf2edm',
  )
  .requiredOption('--pipeline <name>', 'name of the pipeline in pipelines.yaml')
  .option(
    '--datasetFile <path>',
    'dataset file written by check; paths default to the pipeline output',
  )
  .option('--ntFile <path>', 'EDM N-Triples')
  .option('--ntGzFile <path>', 'gzipped EDM N-Triples to write')
  .option('--edmXmlZipFile <path>', 'zipped EDM XML')
  .option('--descriptionFile <path>', 'dataset description to write')
  .action(async ({pipeline, ...files}) => {
    const {paths} = await getPipelineConfig(pipeline);
    await describe({
      pipeline,
      datasetFile: files.datasetFile ?? paths.sourceDescription,
      ntFile: files.ntFile ?? paths.getOutputFile('edm', 'n-triples').path,
      ntGzFile:
        files.ntGzFile ?? paths.getOutputFile('edm', 'n-triples', 'gzip').path,
      edmXmlZipFile:
        files.edmXmlZipFile ??
        paths.getOutputFile('edm', 'rdf+xml', 'zip').path,
      descriptionFile: files.descriptionFile ?? paths.outputDescription,
    });
  });

/**
 * Gzip the EDM N-Triples and describe the published distributions, from the
 * dataset metadata the check step wrote.
 */
export async function describe({
  pipeline,
  datasetFile,
  ntFile,
  ntGzFile,
  edmXmlZipFile,
  descriptionFile,
}: {
  pipeline: string;
  datasetFile: string;
  ntFile: string;
  ntGzFile: string;
  edmXmlZipFile: string;
  descriptionFile: string;
}): Promise<void> {
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {describe: describeDataset} = await import('../description/index.js');

  const pipelineConfig = await getPipelineConfig(pipeline);
  const url = (file: 'ntGz' | 'edmXmlZip') =>
    getDistributionUrl(applicationConfig.DISTRIBUTION_BASE, pipeline, file);
  await describeDataset({
    datasetFile,
    ntFile,
    ntGzFile,
    edmXmlZipFile,
    id: pipeline,
    overrides: pipelineConfig.output.description.values,
    urls: {ntGz: url('ntGz'), edmXmlZip: url('edmXmlZip')},
    queryFiles: {
      baseDir: baseDir(),
      overrideDirs: [pipelineConfig.paths.pipelineDir],
      rootDir: applicationConfig.ROOT_DIR,
      baseUrl: applicationConfig.QUERY_FILES_BASE,
    },
    templateFile: applicationConfig.getPath(
      applicationConfig.BASE_CONFIG_DIR,
      'datasetdescription.ttl.hbs',
    ),
    descriptionFile,
  });
}
