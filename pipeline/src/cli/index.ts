#!/usr/bin/env node
import {Command} from '@commander-js/extra-typings';
import logger from '../logger.js';
import {command as check} from './check.js';
import {command as describe} from './describe.js';
import {command as rdf2edm} from './rdf2edm.js';
import {command as record} from './record.js';
import {command as run} from './run.js';
import {command as transform} from './transform.js';
import {command as upload} from './upload.js';
import {command as validate} from './validate.js';

const program = new Command('loda')
  .description('Transform Dutch cultural heritage datasets into EDM')
  .showHelpAfterError()
  .addCommand(run)
  .addCommand(check)
  .addCommand(describe)
  .addCommand(rdf2edm)
  .addCommand(record)
  .addCommand(transform)
  .addCommand(validate)
  .addCommand(upload);

if (process.argv.length <= 2) {
  program.help();
}

try {
  await program.parseAsync();
} catch (error) {
  logger.error(error, 'Command failed');
  process.exitCode = 1;
}
