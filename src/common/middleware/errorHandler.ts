import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError, NotFoundError } from '../errors/AppError.js';
import { createChildLogger } from '../../config/logger.js';
import { env } from '../../config/env.js';

const log = createChildLogger('errorHandler');

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (res.headersSent) {
    return;
  }

  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected internal error occurred';
  let details: unknown;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    code = 'DATABASE_VALIDATION_ERROR';
    message = 'Database validation failed';
    details = Object.values(err.errors).map((e) => ({
      path: e.path,
      message: e.message,
    }));
  } else if (err instanceof mongoose.Error.CastError) {
    statusCode = 400;
    code = 'INVALID_IDENTIFIER';
    message = `Invalid identifier for field "${err.path}"`;
  } else if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  ) {
    statusCode = 409;
    code = 'DUPLICATE_KEY';
    const keyValue = (err as { keyValue?: Record<string, unknown> }).keyValue;
    message = 'A resource with the same unique identifier already exists';
    details = keyValue ? { duplicateFields: Object.keys(keyValue) } : undefined;
  } else if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Malformed JSON payload';
  }

  if (statusCode >= 500) {
    log.error(
      {
        err: err instanceof Error ? { name: err.name, message: err.message, stack: env.NODE_ENV === 'production' ? undefined : err.stack } : err,
        method: req.method,
        url: req.originalUrl,
        requestId: req.id,
      },
      'Unhandled server error',
    );
  } else {
    log.warn(
      {
        code,
        statusCode,
        message,
        method: req.method,
        url: req.originalUrl,
        requestId: req.id,
      },
      'Request error',
    );
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      ...(req.id ? { requestId: req.id } : {}),
    },
  });
}
