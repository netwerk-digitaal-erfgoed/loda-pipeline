import {applicationConfig} from '../config.js';
import logger from '../logger.js';
import {upload as uploadFiles} from '../upload/upload.js';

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
