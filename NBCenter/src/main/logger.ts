/**
 * NBCenter 最小日志（Winston 太复杂，Phase 2 先用控制台）
 * Phase 5 接入 @tnb/core/log/logger
 */
function fmt(level: string, module: string, args: unknown[]): string {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const head = `[${ts}] [${level.padEnd(5)}] [${module}]`;
  const body = args
    .map((a) => (a instanceof Error ? `${a.message}\n${a.stack ?? ''}` : typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ');
  return `${head} ${body}`;
}

export function createLogger(moduleName: string) {
  return {
    info: (...args: unknown[]) => console.log(fmt('INFO', moduleName, args)),
    warn: (...args: unknown[]) => console.warn(fmt('WARN', moduleName, args)),
    error: (...args: unknown[]) => console.error(fmt('ERROR', moduleName, args)),
    debug: (...args: unknown[]) => {
      if (process.env.TNB_LOG_LEVEL === 'debug') console.log(fmt('DEBUG', moduleName, args));
    },
  };
}
