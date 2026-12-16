import {stat} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import type {Distribution} from '@lde/dataset';
import {
  type DownloadOptions,
  type Downloader,
  type DownloadResult,
  LastModifiedDownloader,
} from '@lde/distribution-downloader';
import filenamifyUrl from 'filenamify-url';
import logger from '../logger.js';

/**
 * Downloads a data dump only when it is not downloaded yet: a file that is
 * already in the download directory is used as it is. Leaves the rest to a
 * {@link LastModifiedDownloader}.
 */
export class ExistingFileDownloader implements Downloader {
  private readonly downloader: LastModifiedDownloader;

  constructor(private readonly path: string) {
    this.downloader = new LastModifiedDownloader(path);
  }

  async download(
    distribution: Distribution,
    target?: string,
    options?: DownloadOptions,
  ): Promise<DownloadResult> {
    if (distribution.localPath === undefined) {
      const file = resolve(
        target ?? join(this.path, filenamifyUrl(distribution.accessUrl)),
      );
      if (await isDownloaded(file)) {
        logger.info(
          {file, distribution: distribution.accessUrl.toString()},
          'Using the data dump downloaded before',
        );
        return {path: file, headers: new Headers()};
      }
    }
    return this.downloader.download(distribution, target, options);
  }
}

async function isDownloaded(file: string): Promise<boolean> {
  try {
    return (await stat(file)).size > 1;
  } catch {
    return false;
  }
}
