import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';

export function requestTimeout(timeoutMs: number = env.REQUEST_TIMEOUT_MS) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Allow streaming SSE routes to manage their own timeouts/lifecycle
    if (req.path.endsWith('/stream')) {
      next();
      return;
    }

    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(504).json({
          success: false,
          error: {
            code: 'REQUEST_TIMEOUT',
            message: `Request timed out after ${timeoutMs}ms`,
          },
        });
      }
    }, timeoutMs);

    timer.unref?.();

    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}
