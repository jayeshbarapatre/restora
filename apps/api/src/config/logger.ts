import pino from 'pino';

export function createLogger(level: string, appName = 'restora-api') {
  return pino({
    name: appName,
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.password',
        '*.newPassword',
        '*.passwordHash',
        '*.refreshToken',
        '*.token',
        '*.jwt',
      ],
      censor: '[REDACTED]',
    },
  });
}

export type AppLogger = ReturnType<typeof createLogger>;
