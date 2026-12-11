import {readFile} from 'node:fs/promises';
import path from 'node:path';
import envSchema, {type JSONSchemaType} from 'env-schema';
import filenamifyUrl from 'filenamify-url';
import yaml from 'yaml';
import * as z from 'zod';
import {
  type DistributionFile,
  getDistributionFileName,
} from './distribution.js';

const PipelineConfig = z.object({
  dataset: z
    .object({
      uri: z.url().describe('URI of the dataset in the dataset register'),
      file: z
        .string()
        .optional()
        .describe(
          'Path to a local dataset description, relative to ROOT_DIR, used instead of the dataset register',
        ),
      description: z
        .object({
          title: z.string().optional().describe('Title of the output dataset'),
          createdDate: z.iso
            .date()
            .optional()
            .describe('Creation date of the output dataset'),
          creator: z
            .object({
              uri: z.url().optional().describe('URI of the creator'),
              name: z.string().optional().describe('Name of the creator'),
            })
            .optional()
            .describe('Creator of the output dataset'),
          language: z
            .string()
            .regex(/^[a-z]{2}$/)
            .optional()
            .describe('Two-letter language code of the output dataset'),
        })
        .optional()
        .describe(
          'Overrides for the output dataset description, which otherwise comes from the source dataset',
        ),
    })
    .describe('The source dataset to transform'),
  overrides: z
    .array(z.string())
    .optional()
    .describe(
      'Directories with query files that override the generic ones, relative to ROOT_DIR',
    ),
  maxResults: z
    .number()
    .optional()
    .describe('Maximum number of selector results to process per stage'),
});

const PipelinesConfig = z.object({
  pipelines: z.record(z.string(), PipelineConfig),
});

type NamelessPipelineConfig = z.infer<typeof PipelineConfig>;

export type PipelineConfig = NamelessPipelineConfig & {
  name: string;
  output: OutputConfig;
};

export type OutputFile = 'nt' | DistributionFile | 'manifest';

export interface OutputConfig {
  dir: string;
  files: Record<OutputFile, string>;
  paths: Record<OutputFile, string>;
}

/** Mirrors `FileWriter.getFilename` of `@lde/pipeline`, without the extension. */
export function getOutputBaseName(datasetUri: string): string {
  return filenamifyUrl(new URL(datasetUri).toString(), {replacement: '-'});
}

export function createOutputConfig(
  dir: string,
  datasetUri: string,
): OutputConfig {
  const baseName = getOutputBaseName(datasetUri);
  const files: Record<OutputFile, string> = {
    nt: `${baseName}.nt`,
    ntGz: getDistributionFileName(baseName, 'ntGz'),
    edmXmlZip: getDistributionFileName(baseName, 'edmXmlZip'),
    description: getDistributionFileName(baseName, 'description'),
    manifest: `${baseName}.manifest.json`,
  };
  return {
    dir,
    files,
    paths: {
      nt: path.join(dir, files.nt),
      ntGz: path.join(dir, files.ntGz),
      edmXmlZip: path.join(dir, files.edmXmlZip),
      description: path.join(dir, files.description),
      manifest: path.join(dir, files.manifest),
    },
  };
}

/**
 * Global application configurations, regardless of pipeline.
 * @see {@link applicationConfigSchema} for default values if available
 */
export interface ApplicationConfig {
  /** Endpoint of the dataset register used for locating the dataset */
  REGISTRY_ENDPOINT: string;

  /** Root directory of the generic configurations */
  BASE_CONFIG_DIR: string;
  /** Root directory of the project, the directory that contains pipeline.yaml  */
  ROOT_DIR: string;
  /** Directory used by qlever to import and index data to */
  IMPORT_DIR: string;
  /** Directory used to emit the output to */
  OUTPUT_DIR: string;
  /** Directory for intermediate stage output */
  STAGE_OUTPUT_DIR: string;
  /** Directory for validation reports */
  VALIDATION_OUTPUT_DIR: string;
  /** Directory to write provenance to; provenance is not written when unset */
  PROVENANCE_DIR?: string;

  /** Allow distributions with local file URLs */
  ALLOW_LOCAL_DISTRIBUTIONS: boolean;

  /** Base URL at which the distribution files are published */
  DISTRIBUTION_BASE: string;
  /** Base URL used to link to the query files */
  QUERY_FILES_BASE: string;
  /** Log level */

  LOG_LEVEL: string;
  /** Log output format, either plain or pretty */
  LOG_FORMAT: string;

  /** S3 endpoint to upload to */
  S3_ENDPOINT: string;
  /** S3 region */
  S3_REGION: string;
  /** S3 bucket to upload to */
  S3_BUCKET: string;
  /** Use path-style S3 URLs instead of virtual-hosted style */
  S3_FORCE_PATH_STYLE: boolean;
  /** S3 access key ID */
  S3_ACCESS_KEY_ID?: string;
  /** S3 secret access key */
  S3_SECRET_ACCESS_KEY?: string;

  /** How QLever is run: docker, native or remote (sidecar) */
  QLEVER_ENV: 'docker' | 'native' | 'remote';
  /** QLever Docker image, used when QLEVER_ENV is docker */
  QLEVER_IMAGE: string;
  /** Memory available to QLever in GB */
  QLEVER_MEMORY_GB: number;

  /** How rdf2edm is run: docker or remote */
  RDF2EDM_ENV: 'docker' | 'remote';
  /** rdf2edm Docker image */
  RDF2EDM_IMAGE: string;
  /** Port of the remote rdf2edm agent */
  RDF2EDM_AGENT_PORT: number;

  /** Number of selector results per stage batch */
  STAGE_BATCH_SIZE: number;
  /** Maximum number of concurrent stage queries */
  STAGE_MAX_CONCURRENCY: number;

  getPath(...relative: string[]): string;
}

const applicationConfigSchema: JSONSchemaType<
  Omit<ApplicationConfig, 'getPath'>
> = {
  type: 'object',
  required: [],
  properties: {
    REGISTRY_ENDPOINT: {
      type: 'string',
      default:
        'https://triplestore.netwerkdigitaalerfgoed.nl/repositories/registry',
    },
    ROOT_DIR: {type: 'string', default: '.'},
    BASE_CONFIG_DIR: {type: 'string', default: 'pipelines/generic'},
    IMPORT_DIR: {type: 'string', default: 'imports'},
    OUTPUT_DIR: {type: 'string', default: 'output'},
    STAGE_OUTPUT_DIR: {type: 'string', default: 'output/stages'},
    VALIDATION_OUTPUT_DIR: {type: 'string', default: 'output/validation'},
    PROVENANCE_DIR: {type: 'string', nullable: true},
    ALLOW_LOCAL_DISTRIBUTIONS: {
      type: 'boolean',
      default: false,
    },
    DISTRIBUTION_BASE: {
      type: 'string',
      default: 'https://files.nde.nl/europeana',
    },
    QUERY_FILES_BASE: {
      type: 'string',
      default:
        'https://github.com/netwerk-digitaal-erfgoed/loda-pipeline/blob/main',
    },
    LOG_LEVEL: {type: 'string', default: 'info'},
    LOG_FORMAT: {type: 'string', enum: ['plain', 'pretty'], default: 'pretty'},
    S3_ENDPOINT: {type: 'string', default: 'https://objectstore.surf.nl'},
    S3_REGION: {type: 'string', default: 'default'},
    S3_BUCKET: {type: 'string', default: 'europeana'},
    S3_FORCE_PATH_STYLE: {type: 'boolean', default: true},
    S3_ACCESS_KEY_ID: {type: 'string', nullable: true},
    S3_SECRET_ACCESS_KEY: {type: 'string', nullable: true},
    QLEVER_ENV: {
      type: 'string',
      enum: ['docker', 'native', 'remote'],
      default: 'docker',
    },
    QLEVER_IMAGE: {type: 'string', default: 'adfreiburg/qlever:commit-a14e0a0'},
    QLEVER_MEMORY_GB: {type: 'integer', minimum: 1, default: 8},
    RDF2EDM_ENV: {
      type: 'string',
      enum: ['docker', 'remote'],
      default: 'docker',
    },
    RDF2EDM_IMAGE: {type: 'string', default: 'loda-rdf2edm'},
    RDF2EDM_AGENT_PORT: {type: 'integer', default: 7071},
    STAGE_BATCH_SIZE: {type: 'integer', minimum: 10, default: 2000},
    STAGE_MAX_CONCURRENCY: {type: 'integer', minimum: 1, default: 30},
  },
};

/** The application config, from the environment and the `.env` file in `envDir`. */
export function readApplicationConfig(
  envDir = process.env.ROOT_DIR ?? process.cwd(),
): ApplicationConfig {
  const config = envSchema<Omit<ApplicationConfig, 'getPath'>>({
    schema: applicationConfigSchema,
    dotenv: {path: path.join(envDir, '.env')},
  });
  return {
    ...config,
    getPath: (...relative: string[]) => path.join(config.ROOT_DIR, ...relative),
  };
}

export const applicationConfig = readApplicationConfig();

const getConfigFilePath = () => applicationConfig.getPath('pipelines.yaml');

export async function getPipelineConfigs(): Promise<PipelineConfig[]> {
  const configPath = getConfigFilePath();
  const configAll = await readFile(configPath, 'utf-8')
    .then(yaml.parse)
    .then(PipelinesConfig.parse);
  return Object.entries(configAll.pipelines).map(([name, config]) => ({
    name,
    ...config,
    output: createOutputConfig(
      applicationConfig.getPath(applicationConfig.OUTPUT_DIR),
      config.dataset.uri,
    ),
  }));
}

export async function getPipelineConfig(name: string): Promise<PipelineConfig> {
  const config = (await getPipelineConfigs()).find(
    config => config.name === name,
  );
  if (!config) {
    throw Error(`No pipeline config was found by the name ${name}`);
  }
  return config;
}
