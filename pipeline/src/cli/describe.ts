import {applicationConfig, getPipelineConfig} from '../config.js';
import {describe as describeDataset} from '../description/index.js';
import {getDistributionUrl} from '../distribution.js';
import {baseDir, overrideDirs} from './options.js';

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
  const pipelineConfig = await getPipelineConfig(pipeline);
  const url = (file: 'ntGz' | 'edmXmlZip') =>
    getDistributionUrl(applicationConfig.DISTRIBUTION_BASE, pipeline, file);
  await describeDataset({
    datasetFile,
    ntFile,
    ntGzFile,
    edmXmlZipFile,
    id: pipeline,
    overrides: pipelineConfig.dataset.description,
    urls: {ntGz: url('ntGz'), edmXmlZip: url('edmXmlZip')},
    queryFiles: {
      baseDir: baseDir(),
      overrideDirs: overrideDirs(pipelineConfig),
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
