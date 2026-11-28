import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError, asyncHandler } from '../../middleware/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { generateStrongPassword, hashPassword, validatePasswordStrength, verifyPassword } from './password.js';
import { signAuthToken } from './token.js';

const router = Router();

const DEFAULT_USER_ID = 'marketlens-primary';
let activePasswordHashPromise: Promise<string> | null = null;

function getPasswordHash(): Promise<string> {
  if (!activePasswordHashPromise) {
    const initialPassword = env.AUTH_PASSWORD || 'MarketLenc@99181';
    activePasswordHashPromise = hashPassword(initialPassword);
  }
  return activePasswordHashPromise;
}

const loginSchema = z.object({
  loginId: z.string().trim().min(1, 'Login ID is required').max(120),
  password: z.string().min(1, 'Password is required').max(256),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(256),
  newPassword: z.string().min(10, 'New password must be at least 10 characters').max(256),
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: 'rate_limited',
        message: 'Too many login attempts. Please wait a few minutes and try again.',
      },
    });
  },
});

router.post(
  '/login',
  loginLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const { loginId, password } = req.body as z.infer<typeof loginSchema>;
    const expectedLoginId = env.AUTH_LOGIN_ID.trim() || 'marketlenc@5553';
    const passwordHash = await getPasswordHash();

    if (loginId !== expectedLoginId || !(await verifyPassword(password, passwordHash))) {
      throw new AppError(401, 'invalid_credentials', 'Invalid login ID or password');
    }

    const token = signAuthToken({
      id: DEFAULT_USER_ID,
      loginId: expectedLoginId,
      role: 'admin',
    });

    res.json({
      token,
      user: {
        id: DEFAULT_USER_ID,
        loginId: expectedLoginId,
        role: 'admin',
        lastLoginAt: new Date().toISOString(),
      },
    });
  }),
);

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.user!.id,
      loginId: req.user!.loginId,
      role: req.user!.role,
      lastLoginAt: null,
    },
  });
});

router.get('/generate-password', (_req, res) => {
  res.json({
    password: generateStrongPassword(16),
  });
});

router.post(
  '/change-password',
  requireAuth,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordSchema>;
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      throw new AppError(422, 'weak_password', strength.errors.join('. '), strength.errors);
    }

    const currentHash = await getPasswordHash();
    if (!(await verifyPassword(currentPassword, currentHash))) {
      throw new AppError(401, 'invalid_credentials', 'Current password is incorrect');
    }

    activePasswordHashPromise = hashPassword(newPassword);
    res.json({ ok: true, message: 'Password updated successfully' });
  }),
);

export default router;
