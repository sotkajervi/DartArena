// Debug logs, off by default. Calls are written as `logger.enabled && logger.log(...)`,
// so log messages aren't even built while logs are off.
export const logger = {
  enabled: false,
  log: () => {},
}

/**
 * Turns debug logs on with a log function (e.g. console.log), or off with null.
 */
export const setLogger = (log) => {
  logger.enabled = typeof log === 'function'
  logger.log = logger.enabled ? log : () => {}
}
