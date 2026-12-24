import {Command} from '@commander-js/extra-typings';
import {applicationConfig} from '../config/index.js';
import logger from '../logger.js';

export const command = new Command('upload')
  .description('Upload the distributions and description to S3')
  .requiredOption('--pipeline <name>', 'name of the pipeline in pipelines.yaml')
  .requiredOption('--file-nt <path-to-nt>', 'gzipped EDM N-Triples')
  .requiredOption('--file-xml <path-to-xml>', 'zipped EDM XML')
  .requiredOption('--description <path-to-description>', 'dataset description')
  .option('--dry-run', 'log what would be uploaded without uploading', false)
  .action(async options => {
    await upload({
      pipeline: options.pipeline,
      ntGzFile: options.fileNt,
      edmXmlZipFile: options.fileXml,
      descriptionFile: options.description,
      upload: !options.dryRun,
    });
  });

/** Upload the distributions and description; a dry run without `upload`. */
export async function upload({
  pipeline,
  ntGzFile,
  edmXmlZipFile,
  descriptionFile,
  upload: doUpload,
}: {
  pipeline: string;
  ntGzFile: string;
  edmXmlZipFile: string;
  descriptionFile: string;
  upload: boolean;
}): Promise<void> {
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {upload: uploadFiles} = await import('../upload/upload.js');

  await uploadFiles({
    pipelineName: pipeline,
    paths: {
      ntGz: ntGzFile,
      edmXmlZip: edmXmlZipFile,
      description: descriptionFile,
    },
    bucket: applicationConfig.S3_BUCKET,
    s3: {
      endpoint: applicationConfig.S3_ENDPOINT,
      region: applicationConfig.S3_REGION,
      forcePathStyle: applicationConfig.S3_FORCE_PATH_STYLE,
      accessKeyId: applicationConfig.S3_ACCESS_KEY_ID,
      secretAccessKey: applicationConfig.S3_SECRET_ACCESS_KEY,
    },
    dryRun: !doUpload,
    logger: logger.child({component: 'upload'}),
  });
}
