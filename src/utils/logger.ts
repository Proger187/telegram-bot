/**
 * Minimal logger with consistent prefixes.
 *
 * Usage:
 *   import { createLogger } from '../utils/logger';
 *   const log = createLogger('order.flow');
 *   log.info('Order created', orderId);
 *   log.error('Failed to notify', err);
 */

export type Logger = {
  debug: (...args: unknown[]) => void;
  info:  (...args: unknown[]) => void;
  warn:  (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
};

const isDev = process.env['NODE_ENV'] !== 'production';

function timestamp(): string {
  return new Date().toISOString();
}

function fmt(level: string, prefix: string, args: unknown[]): [string, ...unknown[]] {
  return [`${timestamp()} ${level} [${prefix}]`, ...args];
}

export function createLogger(prefix: string): Logger {
  return {
    debug: (...args) => {
      if (isDev) console.debug(...fmt('DEBUG', prefix, args));
    },
    info:  (...args) => console.info(...fmt('INFO ', prefix, args)),
    warn:  (...args) => console.warn(...fmt('WARN ', prefix, args)),
    error: (...args) => console.error(...fmt('ERROR', prefix, args)),
  };
}

/** Root logger for bootstrap / top-level messages. */
export const log = createLogger('app');
