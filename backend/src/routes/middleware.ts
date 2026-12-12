import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { BackendConfig } from '../config/env.js';
import type { AuthService } from '../services/auth-service.js';
import type { AccountRecord } from '../types/domain.js';
import { extractCookieValue } from '../ws/alerts-ws.js';

export interface RequestContext extends Request {
  user?: AccountRecord;
  sessionToken?: string;
  trackingToken?: string;
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}

export function sameOriginGuard(config: BackendConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const fetchSite = req.headers['sec-fetch-site'];
    if (
      typeof fetchSite === 'string' &&
      fetchSite !== 'same-origin' &&
      fetchSite !== 'none'
    ) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const origin = req.headers.origin;
    const host = req.headers.host;
    if (typeof origin === 'string' && host) {
      const allowed = new Set([`http://${host}`, `https://${host}`]);
      if (config.corsOrigin) {
        for (const entry of config.corsOrigin.split(',')) {
          const trimmed = entry.trim();
          if (trimmed) allowed.add(trimmed);
        }
      }
      if (!allowed.has(origin)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }

    next();
  };
}

export function attachAuthContext(authService: AuthService) {
  return (req: RequestContext, _res: Response, next: NextFunction): void => {
    const sessionToken = extractCookieValue(req.headers.cookie, 'shield_session');
    if (sessionToken) {
      req.sessionToken = sessionToken;
      req.user = authService.getUserFromSessionToken(sessionToken);
    }

    const authHeader = req.headers.authorization;
    const match = typeof authHeader === 'string' ? /^Bearer ([\w-]+)$/.exec(authHeader) : null;
    if (match?.[1]) {
      req.trackingToken = match[1];
    }

    next();
  };
}

export function requireSession(req: RequestContext, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sign in to continue.' });
    return;
  }
  next();
}

export function requireActiveSession(req: RequestContext, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sign in to continue.' });
    return;
  }
  if (req.user.firstLogin) {
    res.status(403).json({ error: 'Change your initial password to continue.' });
    return;
  }
  next();
}

export function requireAdmin(req: RequestContext, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Sign in to continue.' });
    return;
  }
  if (req.user.firstLogin) {
    res.status(403).json({ error: 'Change your initial password to continue.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

export function createAuthRateLimiter(config: BackendConfig) {
  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMaxAuth,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Try again shortly.' },
  });
}

export function createSubmitRateLimiter(config: BackendConfig) {
  return rateLimit({
    windowMs: config.rateLimitWindowMs,
    max: config.rateLimitMaxSubmit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Submission rate limit exceeded. Try again shortly.' },
  });
}

export function isHttpsRequest(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-proto'];
  return req.secure || forwarded === 'https';
}
