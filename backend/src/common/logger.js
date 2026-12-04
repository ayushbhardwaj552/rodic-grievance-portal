import { env } from '../config/env.js';

function emit(level, event, meta = {}) {
  const entry = {
    level,
    event,
    instance: env.INSTANCE_ID,
    ...meta
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (event, meta) => emit('info', event, meta),
  warn: (event, meta) => emit('warn', event, meta),
  error: (event, meta) => emit('error', event, meta)
};
