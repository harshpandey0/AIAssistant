import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError.js';
import type { AuthenticatedUser } from '../types/index.js';
import type { UserRole } from '../../config/constants.js';
import { isValidObjectId } from '../utils/sanitize.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export interface JwtTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: string[];
}

export function signAccessToken(user: AuthenticatedUser): string {
  const payload: JwtTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    permissions: user.permissions,
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AuthenticatedUser {
  const decoded = jwt.verify(token, env.JWT_SECRET) as JwtTokenPayload;
  if (!decoded || !decoded.sub || !decoded.email) {
    throw new UnauthorizedError('Invalid token payload', 'INVALID_TOKEN');
  }
  return {
    id: decoded.sub,
    email: decoded.email,
    name: decoded.name ?? decoded.email,
    role: decoded.role ?? 'user',
    permissions: Array.isArray(decoded.permissions) ? decoded.permissions : ['tools:use'],
  };
}

/**
 * Authentication middleware.
 * In production, JWT Bearer authentication is strictly mandatory.
 * In development, if DEV_AUTH_BYPASS=true, requests may supply `X-Dev-User-Id`
 * (or fall back to DEV_DEFAULT_USER_ID) when no Bearer token is present.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      next(new UnauthorizedError('Empty bearer token', 'INVALID_TOKEN'));
      return;
    }
    try {
      req.user = verifyAccessToken(token);
      next();
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        next(new UnauthorizedError('Access token has expired', 'TOKEN_EXPIRED'));
        return;
      }
      next(new UnauthorizedError('Invalid access token', 'INVALID_TOKEN'));
    }
    return;
  }

  // Strictly isolated development-only bypass (blocked in production by env validation too)
  if (env.NODE_ENV === 'development' && env.DEV_AUTH_BYPASS) {
    const devUserIdHeader = req.headers['x-dev-user-id'];
    const devUserId =
      typeof devUserIdHeader === 'string' && isValidObjectId(devUserIdHeader.trim())
        ? devUserIdHeader.trim()
        : env.DEV_DEFAULT_USER_ID;

    req.user = {
      id: devUserId,
      email: env.DEV_DEFAULT_USER_EMAIL,
      name: 'Development User',
      role: 'admin',
      permissions: ['*'],
    };
    next();
    return;
  }

  next(new UnauthorizedError('Authorization Bearer token is required', 'UNAUTHORIZED'));
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient role for this operation', 'INSUFFICIENT_ROLE'));
      return;
    }
    next();
  };
}

export function requireAuthUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new UnauthorizedError();
  }
  return req.user;
}

export function hasPermission(user: AuthenticatedUser, requiredPermissions: string[] = []): boolean {
  if (requiredPermissions.length === 0) return true;
  if (user.role === 'admin' || user.permissions.includes('*')) return true;
  return requiredPermissions.every((perm) => user.permissions.includes(perm));
}
