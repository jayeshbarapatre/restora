import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import type { ApiErrorResponse } from '@restora/shared-types';
import { ZodError } from 'zod';
import { AppError } from '../common/errors.js';
import type { AppLogger } from '../config/logger.js';

export function createErrorHandler(logger: AppLogger, isProduction: boolean) {
  return (
    err: unknown,
    req: Request,
    res: Response,
    _next: NextFunction
  ): void => {
    const requestId = req.requestId ?? res.locals.requestId ?? 'unknown';

    if (err instanceof AppError) {
      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
          requestId,
        },
      };
      if (err.statusCode >= 500) {
        logger.error({ err, requestId, path: req.originalUrl }, err.message);
      } else {
        logger.warn({ code: err.code, statusCode: err.statusCode, requestId, path: req.originalUrl }, err.message);
      }
      res.status(err.statusCode).json(body);
      return;
    }

    if (err instanceof ZodError) {
      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: err.flatten(),
          requestId,
        },
      };
      res.status(400).json(body);
      return;
    }

    if (err instanceof SyntaxError && 'body' in err) {
      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Malformed JSON request body',
          requestId,
        },
      };
      res.status(400).json(body);
      return;
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        const body: ApiErrorResponse = {
          success: false,
          error: {
            code: 'CONFLICT',
            message: 'A record with the supplied unique identifier already exists',
            details: { target: err.meta?.target },
            requestId,
          },
        };
        res.status(409).json(body);
        return;
      }
      if (err.code === 'P2003' || err.code === 'P2025') {
        const body: ApiErrorResponse = {
          success: false,
          error: {
            code: 'RESOURCE_NOT_FOUND',
            message: 'Referenced record was not found or violates relational integrity',
            requestId,
          },
        };
        res.status(404).json(body);
        return;
      }
    }

    logger.error({ err, requestId, path: req.originalUrl }, 'Unhandled API exception');
    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: isProduction
          ? 'An unexpected error occurred'
          : err instanceof Error
          ? err.message
          : 'An unexpected error occurred',
        requestId,
      },
    };
    res.status(500).json(body);
  };
}
