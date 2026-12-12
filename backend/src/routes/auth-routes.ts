import { Router } from 'express';
import {
  changePasswordSchema,
  demoAuthSchema,
  loginSchema,
  profileUpdateSchema,
  registrationSchema,
} from '../schemas/http-schemas.js';
import { AuthError, type AuthService } from '../services/auth-service.js';
import { projectAccount } from '../services/projections.js';
import {
  isHttpsRequest,
  requireActiveSession,
  requireAdmin,
  requireSession,
  type RequestContext,
} from './middleware.js';

export function createAuthRouter(authService: AuthService, enableDemoAuth: boolean): Router {
  const router = Router();

  if (enableDemoAuth) {
    router.post('/demo', (req: RequestContext, res) => {
      const parsed = demoAuthSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select a demo workspace.' });
        return;
      }
      const { account, cookie } = authService.createDemoSession(
        parsed.data.role,
        req.sessionToken,
        isHttpsRequest(req)
      );
      res.setHeader('Set-Cookie', cookie);
      res.status(200).json(account);
    });
  }

  router.post('/auth/login', (req: RequestContext, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(401).json({ error: 'Check the username, password, and invitation link.' });
      return;
    }
    try {
      const { account, cookie } = authService.login(
        parsed.data,
        req.sessionToken,
        isHttpsRequest(req)
      );
      res.setHeader('Set-Cookie', cookie);
      res.status(200).json(account);
    } catch (error: unknown) {
      if (error instanceof AuthError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  router.post('/auth/logout', (req: RequestContext, res) => {
    const { cookie } = authService.endSession(req.sessionToken);
    res.setHeader('Set-Cookie', cookie);
    res.status(200).json({ ok: true });
  });

  router.get('/account/me', requireSession, (req: RequestContext, res) => {
    res.status(200).json(projectAccount(req.user!));
  });

  router.post('/auth/change-password', requireSession, (req: RequestContext, res) => {
    const user = req.user!;
    if (!user.firstLogin) {
      res.status(409).json({ error: 'There is no pending first-login password change.' });
      return;
    }
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Use a password between 12 and 128 characters.' });
      return;
    }
    const { account, cookie } = authService.changeFirstLoginPassword(
      user,
      parsed.data.password,
      isHttpsRequest(req)
    );
    res.setHeader('Set-Cookie', cookie);
    res.status(200).json(account);
  });

  router.patch('/account/me', requireActiveSession, (req: RequestContext, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid name and email address.' });
      return;
    }
    const updated = authService.updateProfile(req.user!, parsed.data);
    res.status(200).json(updated);
  });

  const handleRegister = (req: RequestContext, res: Parameters<Parameters<Router['post']>[1]>[1]) => {
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Check the username, email, display name, role, and sector.' });
      return;
    }
    try {
      const preview = authService.registerUser(parsed.data);
      res.status(201).json(preview);
    } catch (error: unknown) {
      if (error instanceof AuthError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      throw error;
    }
  };

  router.post('/auth/register', requireAdmin, handleRegister);
  router.post('/admin/invitations', requireAdmin, handleRegister);

  return router;
}
