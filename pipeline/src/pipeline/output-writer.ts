import {rename} from 'node:fs/promises';
import path from 'node:path';
import {
  FileWriter,
  type RunContext,
  type RunWriter,
  type Writer,
} from '@lde/pipeline';

/**
 * Writes N-Triples to a given path. A {@link FileWriter} names its file after
 * the dataset IRI, so this moves the file to the path once a dataset has been
 * processed successfully.
 */
export class OutputFileWriter implements Writer {
  private readonly fileWriter: FileWriter;

  constructor(private readonly outputPath: string) {
    this.fileWriter = new FileWriter({outputDir: path.dirname(outputPath)});
  }

  async openRun(context: RunContext): Promise<RunWriter> {
    const run = await this.fileWriter.openRun(context);
    return {
      write: (dataset, quads) => run.write(dataset, quads),
      reset: dataset => run.reset(dataset),
      commit: () => run.commit(),
      abort: error => run.abort(error),
      flush: async (dataset, outcome) => {
        await run.flush(dataset, outcome);
        if (outcome === 'success') {
          await rename(this.fileWriter.getOutputPath(dataset), this.outputPath);
        }
      },
    };
  }
}
