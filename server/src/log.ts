// One logger for the server (pino, the one Fastify uses): a JSON line per event, with a level and a time, so what the box
// keeps (journald, docker logs) can be filtered and searched. LOG_LEVEL=debug|info|warn|error|silent (default info).
import { pino } from 'pino';

export const log = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { app: 'outbreak' },
  timestamp: pino.stdTimeFunctions.isoTime,
});
/** A logger that tags every line with the part of the server it came from. */
export const part = (name: string) => log.child({ part: name });
