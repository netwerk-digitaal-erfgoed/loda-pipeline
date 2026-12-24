import filenamifyUrl from 'filenamify-url';
import path from 'node:path';

function getOutputBaseName(datasetUri: string): string {
  return filenamifyUrl(new URL(datasetUri).toString(), {replacement: '-'});
}

export interface OutputFile {
  name: string;
  path: string;
  stage: StageKey;
  format: SupportedMediaTypes;
  compression?: SupportedCompressionTypes;
}

export interface PipelinePaths {
  pipelineDir: string;
  outputDir: string;
  sourceDescription: string;
  outputDescription: string;
  outputFiles: OutputFile[];
  getOutputFile(
    stage: StageKey,
    format: SupportedMediaTypes,
    compression?: SupportedCompressionTypes,
  ): OutputFile;
}

type StageKey = 'nde-schema-ap' | 'edm';

const mediaTypes = {
  'n-triples': {
    mediaType: 'application/n-triples',
    extension: 'nt',
  },
  'rdf+xml': {
    mediaType: 'application/rdf+xml',
    extension: 'xml',
  },
  turtle: {
    mediaType: 'text/turtle',
    extension: 'ttl',
  },
} as const;

type SupportedMediaTypes = keyof typeof mediaTypes;

const compressionTypeExtensions = {
  zip: 'zip',
  gzip: 'gz',
} as const;

type SupportedCompressionTypes = keyof typeof compressionTypeExtensions;

const calculateFileName = (
  baseName: string,
  stage: string,
  mediaType: SupportedMediaTypes,
  compressionType?: SupportedCompressionTypes,
) =>
  `${baseName}_${stage}.${mediaTypes[mediaType].extension}${compressionType ? '.' + compressionTypeExtensions[compressionType] : ''}`;

type DeclaredOutputFile = Omit<
  PipelinePaths['outputFiles'][number],
  'name' | 'path'
>;

const declaredOutputFiles: DeclaredOutputFile[] = [
  {
    stage: 'nde-schema-ap',
    format: 'n-triples',
  },
  {
    stage: 'edm',
    format: 'n-triples',
  },
  {
    stage: 'edm',
    format: 'n-triples',
    compression: 'gzip',
  },
  {
    stage: 'edm',
    format: 'rdf+xml',
    compression: 'zip',
  },
];

function getOutputFile(
  outputFiles: OutputFile[],
  stage: StageKey,
  format: SupportedMediaTypes,
  compression?: SupportedCompressionTypes,
): OutputFile {
  const file = outputFiles.find(
    output =>
      output.stage === stage &&
      output.format === format &&
      output.compression === compression,
  );
  if (!file) {
    throw new Error(
      `Failed to find ${stage}+${format}${compression ? '+' + compression : ''} output file declaration`,
    );
  }
  return file;
}

export function computePaths(
  pipelineDir: string,
  outputDir: string,
  datasetUri: string,
): PipelinePaths {
  const baseName = getOutputBaseName(datasetUri);

  const outputFiles = declaredOutputFiles.map(declared => {
    const name = calculateFileName(
      baseName,
      declared.stage,
      declared.format,
      declared.compression,
    );
    return {
      name,
      path: path.join(outputDir, name),
      ...declared,
    };
  });
  return {
    pipelineDir,
    outputDir,
    sourceDescription: path.join(outputDir, `${baseName}.dataset.json`),
    outputDescription: path.join(
      outputDir,
      `${baseName}.datasetdescription.ttl`,
    ),
    outputFiles,
    getOutputFile: (stage, format, compression) =>
      getOutputFile(outputFiles, stage, format, compression),
  };
}
