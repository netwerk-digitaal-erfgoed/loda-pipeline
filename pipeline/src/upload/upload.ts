import {createReadStream} from 'node:fs';
import {S3Client} from '@aws-sdk/client-s3';
import {Upload} from '@aws-sdk/lib-storage';
import type {Logger} from 'pino';
import {
  type DistributionFile,
  getDistributionFileName,
} from '../distribution.js';

export interface S3Options {
  endpoint: string;
  region: string;
  forcePathStyle: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export interface UploadOptions {
  /** Names the uploaded objects. */
  pipelineName: string;
  /** The local path of each published file. */
  paths: Record<DistributionFile, string>;
  bucket: string;
  s3: S3Options;
  dryRun: boolean;
  logger: Logger;
}

const uploads: {file: DistributionFile; contentType: string}[] = [
  {file: 'ntGz', contentType: 'application/n-triples+gzip'},
  {file: 'edmXmlZip', contentType: 'application/zip'},
  {file: 'description', contentType: 'text/turtle'},
];

export async function upload({
  pipelineName,
  paths,
  bucket,
  s3,
  dryRun,
  logger,
}: UploadOptions): Promise<void> {
  const objects = uploads.map(({file, contentType}) => ({
    path: paths[file],
    key: getDistributionFileName(pipelineName, file),
    contentType,
  }));

  if (dryRun) {
    for (const {path, key} of objects) {
      logger.info({path, bucket, key}, 'Would upload; pass --upload to upload');
    }
    return;
  }

  const client = createS3Client(s3);
  try {
    for (const {path, key, contentType} of objects) {
      logger.info({path, bucket, key}, 'Uploading');
      await new Upload({
        client,
        params: {
          Bucket: bucket,
          Key: key,
          Body: createReadStream(path),
          ContentType: contentType,
        },
      }).done();
    }
  } finally {
    client.destroy();
  }
}

function createS3Client({
  endpoint,
  region,
  forcePathStyle,
  accessKeyId,
  secretAccessKey,
}: S3Options): S3Client {
  return new S3Client({
    credentials:
      accessKeyId && secretAccessKey
        ? {accessKeyId, secretAccessKey}
        : undefined,
    endpoint,
    region,
    forcePathStyle,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}
