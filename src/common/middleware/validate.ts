import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { ValidationError } from '../errors/AppError.js';
import { stripMongoOperators } from '../utils/sanitize.js';

export interface ValidationSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

declare global {
  namespace Express {
    interface Request {
      validatedQuery?: Record<string, unknown>;
      validatedParams?: Record<string, string>;
    }
  }
}

function formatZodIssues(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || 'root',
    message: issue.message,
    code: issue.code,
  }));
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) {
        const sanitizedBody = stripMongoOperators(req.body ?? {});
        const parsed = schemas.body.safeParse(sanitizedBody);
        if (!parsed.success) {
          throw new ValidationError('Invalid request body', formatZodIssues(parsed.error));
        }
        req.body = parsed.data;
      }

      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query ?? {});
        if (!parsed.success) {
          throw new ValidationError('Invalid query parameters', formatZodIssues(parsed.error));
        }
        req.validatedQuery = parsed.data as Record<string, unknown>;
      }

      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params ?? {});
        if (!parsed.success) {
          throw new ValidationError('Invalid path parameters', formatZodIssues(parsed.error));
        }
        req.validatedParams = parsed.data as Record<string, string>;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
