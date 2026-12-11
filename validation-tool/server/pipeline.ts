import {type ChildProcess, spawn} from 'node:child_process';
import {rm} from 'node:fs/promises';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import type {Readable} from 'node:stream';
import type {RunScope, RunStatus, StageRun} from '../src/types.ts';

/** How many lines of the pipeline's log a run keeps. */
const LOG_LINES = 200;

/** How often a run tells its listeners about its progress, at most. */
const EMIT_INTERVAL_MS = 250;

const LOG_LEVELS: Record<number, string> = {
  10: 'trace',
  20: 'debug',
  30: 'info',
  40: 'warn',
  50: 'error',
  60: 'fatal',
};

/**
 * Runs a command of the pipeline's CLI at debug level, at which it logs every
 * event a run follows, and without provenance, so that it always processes the
 * dataset.
 */
function pipelineCli(repoDir: string, args: string[]): ChildProcess {
  return spawn(
    process.execPath,
    ['--import', 'tsx', 'pipeline/src/cli/index.ts', ...args],
    {
      cwd: repoDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ROOT_DIR: repoDir,
        LOG_LEVEL: 'debug',
        LOG_FORMAT: 'plain',
        PROVENANCE_DIR: '',
      },
    },
  );
}

/** One command of the pipeline's CLI. */
export interface CliStep {
  /** What the step does, shown while it runs. */
  phase: string;
  args: string[];
}

/** What a run does. */
export interface RunPlan {
  scope: RunScope;
  label: string;
  force: boolean;
  /** The commands of the pipeline's CLI, in order: a failing one ends the run. */
  steps: CliStep[];
  /** Whether to validate the source dump after the steps. */
  validateSource: boolean;
  /** Files that no longer match the output once the steps succeed, so that they are removed then. */
  staleFiles: string[];
  /** The labels of the stage groups, by name: the runs of the pipeline's transforms end with it. */
  groupLabels: Record<string, string>;
}

/** The source dump of a pipeline, and the shapes to validate it against. */
export interface SourceValidation {
  data: string;
  shapes: string;
  report: string;
}

/**
 * Runs one pipeline at a time, all of it or some of its stage groups, and
 * follows its run through the events it logs. Then validates the source dump
 * the pipeline downloaded.
 */
export class PipelineRunner {
  status?: RunStatus;
  private child?: ChildProcess;
  private stopRequested = false;
  private groupLabels: Record<string, string> = {};
  /** The label of the stage group that is running. */
  private group?: string;
  /** The last error the running step logged. */
  private lastError?: string;
  private emitTimer?: NodeJS.Timeout;
  private readonly listeners = new Set<(status: RunStatus) => void>();
  private readonly repoDir: string;
  private readonly onEnd: (pipeline: string) => void;
  private readonly findSource: (
    pipeline: string,
  ) => Promise<SourceValidation | undefined>;

  constructor(
    repoDir: string,
    onEnd: (pipeline: string) => void,
    findSource: (pipeline: string) => Promise<SourceValidation | undefined>,
  ) {
    this.repoDir = repoDir;
    this.onEnd = onEnd;
    this.findSource = findSource;
  }

  get running(): boolean {
    return (
      this.status?.state === 'running' || this.status?.state === 'stopping'
    );
  }

  start(pipeline: string, plan: RunPlan): void {
    if (this.running)
      throw new Error(`${this.status?.pipeline} is still running`);
    const status: RunStatus = {
      pipeline,
      scope: plan.scope,
      label: plan.label,
      force: plan.force,
      state: 'running',
      startedAt: new Date().toISOString(),
      stages: [],
      validations: [],
      errors: [],
      log: [],
    };
    this.status = status;
    this.stopRequested = false;
    this.groupLabels = plan.groupLabels;
    this.group = undefined;
    this.emit();

    this.execute(status, plan)
      .catch(error => {
        status.errors.push((error as Error).message);
        return false;
      })
      .then(succeeded => {
        status.state = this.stopRequested
          ? 'stopped'
          : succeeded
            ? 'succeeded'
            : 'failed';
        status.endedAt = new Date().toISOString();
        this.emit();
        this.onEnd(pipeline);
      });
  }

  /** Stops the run: the pipeline stops the QLever it started when it gets a SIGTERM. */
  stop(): boolean {
    if (!this.running || !this.status) return false;
    this.stopRequested = true;
    this.status.state = 'stopping';
    this.child?.kill('SIGTERM');
    this.emit();
    return true;
  }

  /** Runs the steps; validates the source dump also when a step fails, as it may have been downloaded. */
  private async execute(status: RunStatus, plan: RunPlan): Promise<boolean> {
    let succeeded = true;
    for (const step of plan.steps) {
      status.phase = step.phase;
      this.lastError = undefined;
      this.emit();
      const code = await this.wait(
        status,
        pipelineCli(this.repoDir, step.args),
      );
      status.exitCode = code ?? undefined;
      if (this.stopRequested) return false;
      if (code !== 0) {
        status.errors.push(
          this.lastError
            ? `${step.phase} failed: ${this.lastError}`
            : `${step.phase} failed with exit code ${code}`,
        );
        succeeded = false;
        break;
      }
    }
    if (succeeded) {
      await Promise.all(plan.staleFiles.map(file => rm(file, {force: true})));
    }
    if (!plan.validateSource) return succeeded;

    const validated = await this.validateSource(status);
    return succeeded && validated !== false;
  }

  /** Validates the source dump, if it is there: whether that succeeded, or undefined if there is no dump. */
  private async validateSource(
    status: RunStatus,
  ): Promise<boolean | undefined> {
    const source = await this.findSource(status.pipeline);
    if (!source || this.stopRequested) return undefined;
    status.phase = 'Validating the source dump';
    this.emit();
    // Runs as child process to avoid crashing the tool on OOM
    const child = spawn(
      process.execPath,
      ['scripts/validate.ts', source.data, source.shapes, source.report],
      {
        cwd: join(this.repoDir, 'validation-tool'),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const code = await this.wait(status, child);
    if (code === 0) return true;
    if (!this.stopRequested)
      status.errors.push(
        `Validating the source dump failed with exit code ${code}`,
      );
    return false;
  }

  /** Follows a child process's output in the log until it exits. */
  private wait(status: RunStatus, child: ChildProcess): Promise<number | null> {
    this.child = child;
    lines(child.stdout!, line => this.onLog(status, line));
    lines(child.stderr!, line => this.onLog(status, line));
    return new Promise(resolve => {
      child.on('error', error => status.errors.push(error.message));
      child.on('close', code => {
        this.child = undefined;
        resolve(code);
      });
    });
  }

  subscribe(listener: (status: RunStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private onEvent(status: RunStatus, event: PipelineEvent) {
    const group = this.group;
    const stage = (name: string): StageRun => {
      let found = status.stages.find(
        candidate => candidate.group === group && candidate.name === name,
      );
      if (!found) {
        found = {
          group,
          name,
          state: 'running',
          itemsProcessed: 0,
          quadsGenerated: 0,
        };
        status.stages.push(found);
      }
      return found;
    };

    switch (event.type) {
      case 'pipelineStart': {
        const name = Object.keys(this.groupLabels).find(candidate =>
          event.pipeline.endsWith(`-${candidate}`),
        );
        this.group = name ? this.groupLabels[name] : event.pipeline;
        status.phase = `Running ${this.group}`;
        break;
      }
      case 'datasetStart':
        status.phase = 'Resolving a distribution';
        break;
      case 'importStarted':
        status.phase = 'Importing the data dump';
        break;
      case 'importFailed':
        status.errors.push(`Importing failed: ${event.err.message}`);
        break;
      case 'distributionSelected':
        status.phase = 'Running stages';
        break;
      case 'stageStart':
        stage(event.stage);
        break;
      case 'stageProgress':
        Object.assign(stage(event.stage), {
          itemsProcessed: event.itemsProcessed,
          quadsGenerated: event.quadsGenerated,
        });
        break;
      case 'stageComplete':
        Object.assign(stage(event.stage), {
          state: 'complete',
          itemsProcessed: event.itemsProcessed,
          quadsGenerated: event.quadsGenerated,
          durationMs: event.durationMs,
        });
        break;
      case 'stageFailed':
        Object.assign(stage(event.stage), {
          state: 'failed',
          message: event.err.message,
        });
        break;
      case 'stageSkipped':
        Object.assign(stage(event.stage), {
          state: 'skipped',
          message: event.reason.message,
        });
        break;
      case 'datasetValidated':
        status.validations.push({group, ...event.report});
        break;
      case 'datasetSkipped':
        status.phase = `Skipped: ${event.reason.message}`;
        break;
      case 'datasetComplete':
        status.phase = group ? `Finished ${group}` : 'Done';
        break;
    }
    this.scheduleEmit();
  }

  private onLog(status: RunStatus, line: string) {
    const json = parseJson(line);
    const entry = json && isLogEntry(json) ? json : undefined;
    if (entry?.component === 'pipeline')
      this.onEvent(status, entry as unknown as PipelineEvent);
    if (entry && entry.level >= ERROR_LEVEL)
      this.lastError = errorMessage(entry);
    status.log.push(
      entry ? formatLog(entry) : json ? formatFields(json).join(' ') : line,
    );
    if (status.log.length > LOG_LINES)
      status.log.splice(0, status.log.length - LOG_LINES);
    this.scheduleEmit();
  }

  private scheduleEmit() {
    this.emitTimer ??= setTimeout(() => this.emit(), EMIT_INTERVAL_MS);
  }

  private emit() {
    clearTimeout(this.emitTimer);
    this.emitTimer = undefined;
    if (!this.status) return;
    for (const listener of this.listeners) listener(this.status);
  }
}

/** The events of the pipeline that a run follows, as the pipeline's LoggerReporter logs them. */
type PipelineEvent =
  | {type: 'pipelineStart'; pipeline: string}
  | {
      type:
        | 'datasetStart'
        | 'importStarted'
        | 'distributionSelected'
        | 'datasetComplete';
    }
  | {type: 'importFailed'; err: {message: string}}
  | {type: 'stageStart'; stage: string}
  | {
      type: 'stageProgress';
      stage: string;
      itemsProcessed: number;
      quadsGenerated: number;
    }
  | {
      type: 'stageComplete';
      stage: string;
      itemsProcessed: number;
      quadsGenerated: number;
      durationMs: number;
    }
  | {type: 'stageFailed'; stage: string; err: {message: string}}
  | {type: 'stageSkipped'; stage: string; reason: {message: string}}
  | {type: 'datasetSkipped'; reason: {message: string}}
  | {
      type: 'datasetValidated';
      report: {
        conforms: boolean;
        violations: number;
        quadsValidated: number;
        message?: string;
      };
    };

function lines(stream: Readable, onLine: (line: string) => void) {
  createInterface({input: stream, crlfDelay: Infinity}).on('line', line => {
    if (line.trim()) onLine(line);
  });
}

/** An entry of the pipeline's log, which pino writes as a line of JSON when it does not write to a terminal. */
interface LogEntry {
  level: number;
  time: number;
  msg?: string;
  component?: string;
  err?: {message: string};
  [field: string]: unknown;
}

/** The level from which a log entry is an error. */
const ERROR_LEVEL = 50;

/**
 * Fields a log line leaves out: those it shows otherwise, and those that every
 * event of a run repeats, as the tool runs one dataset at a time.
 */
const HIDDEN_FIELDS = new Set([
  'level',
  'time',
  'msg',
  'err',
  'pid',
  'hostname',
  'component',
  'type',
  'timestamp',
  'runId',
  'dataset',
]);

/** What an error entry says went wrong. */
function errorMessage(entry: LogEntry): string {
  return [entry.msg, entry.err?.message].filter(Boolean).join(': ');
}

function parseJson(line: string): Record<string, unknown> | undefined {
  try {
    const json = JSON.parse(line);
    return typeof json === 'object' && json !== null && !Array.isArray(json)
      ? json
      : undefined;
  } catch {
    return undefined;
  }
}

function isLogEntry(json: Record<string, unknown>): json is LogEntry {
  return typeof json.level === 'number' && typeof json.time === 'number';
}

/** A log entry as a line: its time, level and message, the error if it has one, and its other fields. */
function formatLog(entry: LogEntry): string {
  const fields = Object.fromEntries(
    Object.entries(entry).filter(([key]) => !HIDDEN_FIELDS.has(key)),
  );
  return [
    new Date(entry.time).toLocaleTimeString(),
    LOG_LEVELS[entry.level] ?? String(entry.level),
    errorMessage(entry),
    ...formatFields(fields),
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * An object's fields as `key=value` pairs, with nested fields under dotted
 * keys, sizes in bytes in MiB, and empty values left out.
 */
function formatFields(fields: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(fields).flatMap(([key, value]) => {
    const path = `${prefix}${key}`;
    if (value === null || value === undefined) return [];
    if (Array.isArray(value)) {
      return value.length === 0 ? [] : [`${path}=${JSON.stringify(value)}`];
    }
    if (typeof value === 'object') {
      return formatFields(value as Record<string, unknown>, `${path}.`);
    }
    if (typeof value === 'number' && key.endsWith('Bytes')) {
      return [`${path}=${Math.round(value / 1024 ** 2)}MiB`];
    }
    const text = String(value);
    return [
      `${path}=${text === '' || /\s/.test(text) ? JSON.stringify(text) : text}`,
    ];
  });
}
