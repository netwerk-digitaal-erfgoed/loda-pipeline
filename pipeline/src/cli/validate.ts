import {Command} from '@commander-js/extra-typings';
import logger from '../logger.js';

export const command = new Command('validate')
  .description(
    'Validate an RDF file against SHACL shapes; exits with 1 when it does not conform',
  )
  .requiredOption('--inputFile <inputFile>', 'RDF file to validate')
  .requiredOption('--shapesFile <shapesFile>', 'RDF file with the SHACL shapes')
  .requiredOption(
    '--outputFile <outputFile>',
    'where to write the validation report, as N-Triples',
  )
  .action(async options => {
    const conforms = await validate(options);
    if (!conforms) {
      process.exitCode = 1;
    }
  });

/** Validate a file and write the report; returns whether the file conforms. */
export async function validate({
  inputFile,
  shapesFile,
  outputFile,
}: {
  inputFile: string;
  shapesFile: string;
  outputFile: string;
}): Promise<boolean> {
  // Lazy load the import to avoid pulling in large modules in the CLI
  const {validateFile} = await import('../pipeline/validator.js');

  const report = await validateFile({
    inputFile,
    shapesFile,
    reportFile: outputFile,
  });
  logger.info(
    {
      inputFile,
      reportFile: outputFile,
      conforms: report.conforms,
      violations: report.violations,
      quadsValidated: report.quadsValidated,
    },
    'Validated',
  );
  return report.conforms;
}
