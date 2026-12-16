import type {PipelineEvent, Reporter} from '@lde/pipeline';

/**
 * Collects the errors of a pipeline run from its events, because
 * `Pipeline.run` resolves the same whether the dataset was processed or
 * failed.
 */
export class StatusAwareReporter implements Reporter {
  readonly errors: Error[] = [];
  private quadsGenerated = 0;

  onEvent(event: PipelineEvent): void {
    switch (event.type) {
      case 'stageComplete':
        this.quadsGenerated = event.quadsGenerated;
        break;
      case 'stageFailed':
        this.errors.push(event.error);
        break;
      case 'datasetSkipped':
        this.errors.push(event.error ?? new Error(event.reason.message));
        break;
      case 'selectionEmpty':
        this.errors.push(new Error(event.message));
        break;
    }
  }

  /** Throws when the run failed or generated no triples. */
  assertSucceeded(name: string): void {
    if (this.errors.length > 0) {
      throw new AggregateError(
        this.errors,
        `The ${name} pipeline failed with ${this.errors.length} error(s)`,
      );
    }
    if (this.quadsGenerated === 0) {
      throw new Error(`The ${name} pipeline generated no triples`);
    }
  }
}
