import pino, {type LoggerOptions} from 'pino';
import {applicationConfig} from './config/index.js';

const transport: LoggerOptions['transport'] =
  applicationConfig.LOG_FORMAT === 'pretty'
    ? {target: 'pino-pretty', options: {colorize: true}}
    : undefined;

const logger = pino({
  level: applicationConfig.LOG_LEVEL,
  transport,
});

export default logger;
