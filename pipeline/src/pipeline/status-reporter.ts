import type {PipelineEvent, Reporter} from '@lde/pipeline';

export type PipelineStatus = 'succeeded' | 'failed' | 'skipped';

/**
 * Derives the outcome of a pipeline run from its events, because
 * `Pipeline.run` resolves the same whether the dataset was processed, failed
 * or was skipped as unchanged.
 */
export class StatusAwareReporter implements Reporter {
  readonly errors: Error[] = [];
  private quadsGenerated = 0;
  private skippedUnchanged = false;

  onEvent(event: PipelineEvent): void {
    switch (event.type) {
      case 'stageComplete':
        this.quadsGenerated = event.quadsGenerated;
        break;
      case 'stageFailed':
        this.errors.push(event.error);
        break;
      case 'datasetSkipped':
        if (event.reason.code === 'unchanged') {
          this.skippedUnchanged = true;
        } else {
          this.errors.push(event.error ?? new Error(event.reason.message));
        }
        break;
      case 'selectionEmpty':
        this.errors.push(new Error(event.message));
        break;
    }
  }

  get status(): PipelineStatus {
    if (this.errors.length > 0) {
      return 'failed';
    }
    if (this.skippedUnchanged) {
      return 'skipped';
    }
    return this.quadsGenerated > 0 ? 'succeeded' : 'failed';
  }
}
