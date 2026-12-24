import {readFile} from 'node:fs/promises';
import path from 'node:path';
import yaml from 'yaml';
import * as z from 'zod';
import {applicationConfig} from './application.js';
import deepmerge from 'deepmerge';
import logger from '../logger.js';
import {ZodError} from 'zod';
import {computePaths, type PipelinePaths} from './paths.js';

const SourceConfig = z.object({
  uri: z.url().describe('URI of the dataset in the dataset register'),
  file: z
    .string()
    .nonempty()
    .optional()
    .describe(
      'Path to a local dataset description, relative to ROOT_DIR, used instead of the dataset register',
    ),
});

const StagesConfig = z.object({
  maxResults: z
    .number()
    .optional()
    .describe('Maximum number of selector results to process per stage'),
  bindings: z
    .object({
      values: z.record(
        z.string().nonempty(),
        z.union([z.string(), z.number()]),
      ),
    })
    .describe('Custom bindings to inject into all construct queries'),
});

const OutputConfig = z.object({
  description: z.object({
    template: z.string().nonempty(),
    values: z
      .object({
        title: z.string().optional().describe('Title of the output dataset'),
        createdDate: z.iso
          .date()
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
      .catchall(z.union([z.string().nonempty(), z.number()])),
  }),
});

const PipelineConfig = z.object({
  source: SourceConfig,
  stages: StagesConfig,
  output: OutputConfig,
});

export type PipelineConfig = z.infer<typeof PipelineConfig> & {
  name: string;
  paths: PipelinePaths;
};

async function getConfigFilePaths(): Promise<{
  base: string;
  configs: Record<string, string>;
}> {
  const base = applicationConfig.getPath('pipelines/generic/config.yaml');
  const configPaths = await applicationConfig.glob(
    'pipelines/!(generic)/config.yaml',
  );
  const configs = configPaths.reduce<Record<string, string>>(
    (configs, configPath) => {
      const name = path.basename(path.dirname(configPath));
      if (!name) {
        throw new Error(
          `Could not determine pipeline name from path ${configPath}`,
        );
      }
      configs[name] = configPath;
      return configs;
    },
    {},
  );
  return {
    base,
    configs,
  };
}

async function readYaml(filePath: string): Promise<Record<string, unknown>> {
  const text = await readFile(filePath, 'utf-8');
  // Turn empty fields (interpreted as null) into undefined
  return yaml.parse(text, (_key, value) => value ?? undefined);
}

async function parsePipelineConfig(
  name: string,
  configPath: string,
  baseConfig: Partial<unknown>,
): Promise<PipelineConfig> {
  const pipelineConfig = await readYaml(configPath);
  const config = PipelineConfig.parse(deepmerge(baseConfig, pipelineConfig));
  return {
    name,
    ...config,
    paths: computePaths(
      path.dirname(configPath),
      applicationConfig.getPath(applicationConfig.OUTPUT_DIR),
      config.source.uri,
    ),
  };
}

export async function getPipelineConfigs(): Promise<PipelineConfig[]> {
  const paths = await getConfigFilePaths();
  logger.debug(
    {paths},
    `Detected ${Object.keys(paths.configs).length} pipeline configurations`,
  );
  const baseConfig = await readYaml(paths.base);

  return Promise.all(
    Object.entries(paths.configs).map(async ([name, configPath]) => {
      return parsePipelineConfig(name, configPath, baseConfig).catch(error => {
        if (error instanceof ZodError) {
          throw new Error(`Failed to parse ${name} config at ${configPath}`, {
            cause: error,
          });
        }
        throw new Error(`Failed to read ${name} config at ${configPath}`, {
          cause: error,
        });
      });
    }),
  );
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
