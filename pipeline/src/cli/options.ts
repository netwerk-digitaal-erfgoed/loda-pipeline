import {applicationConfig, type PipelineConfig} from '../config.js';
import type {DatasetSelectorOptions} from '../pipeline/dataset-selector.js';
import type {QleverOptions} from '../pipeline/distribution-resolver.js';

/*
 * Options derived from the configuration that more than one step needs.
 * Relative paths in the configuration are resolved against `ROOT_DIR` here.
 */

export function baseDir(): string {
  return applicationConfig.getPath(applicationConfig.BASE_CONFIG_DIR);
}

export function overrideDirs(pipelineConfig: PipelineConfig): string[] {
  return (pipelineConfig.overrides ?? []).map(dir =>
    applicationConfig.getPath(dir),
  );
}

export function qleverOptions(forceDownload = false): QleverOptions {
  return {
    importsDir: applicationConfig.getPath(applicationConfig.IMPORT_DIR),
    memoryGb: applicationConfig.QLEVER_MEMORY_GB,
    mode: applicationConfig.QLEVER_ENV,
    image: applicationConfig.QLEVER_IMAGE,
    forceDownload,
  };
}

export function datasetOptions(
  pipelineConfig: PipelineConfig,
  local = false,
): DatasetSelectorOptions {
  return {
    datasetIri: new URL(pipelineConfig.dataset.uri),
    registryEndpoint: new URL(applicationConfig.REGISTRY_ENDPOINT),
    datasetDescriptionFile: pipelineConfig.dataset.file
      ? applicationConfig.getPath(pipelineConfig.dataset.file)
      : undefined,
    allowLocalDistributions:
      local || applicationConfig.ALLOW_LOCAL_DISTRIBUTIONS,
  };
}

export function provenanceDir(): string | undefined {
  return applicationConfig.PROVENANCE_DIR
    ? applicationConfig.getPath(applicationConfig.PROVENANCE_DIR)
    : undefined;
}
