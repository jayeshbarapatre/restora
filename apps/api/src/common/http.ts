import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ApiMeta, ApiSuccessResponse, ClientPlatform } from '@restora/shared-types';
import { ValidationError } from './errors.js';

export function getRouteParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new ValidationError(`Missing or invalid route parameter: ${name}`);
  }
  return value;
}

export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  data: T,
  extraMeta?: Partial<ApiMeta>
): void {
  const payload: ApiSuccessResponse<T> = {
    success: true,
    data,
    meta: {
      requestId: res.locals.requestId ?? 'unknown',
      timestamp: new Date().toISOString(),
      ...extraMeta,
    },
  };
  res.status(statusCode).json(payload);
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

export interface RequestAuditMeta {
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  clientPlatform: ClientPlatform;
}

export function extractRequestMeta(req: Request): RequestAuditMeta {
  const rawPlatform = req.header('X-Client-Platform');
  const clientPlatform: ClientPlatform =
    rawPlatform === 'MOBILE_APP' ||
    rawPlatform === 'CUSTOMER_PWA' ||
    rawPlatform === 'WORKER'
      ? rawPlatform
      : 'ADMIN_WEB';

  return {
    ipAddress: req.ip ?? req.socket.remoteAddress ?? null,
    userAgent: req.header('user-agent')?.slice(0, 480) ?? null,
    correlationId: req.requestId ?? null,
    clientPlatform,
  };
}
