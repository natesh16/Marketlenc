import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../../models/User.js';
import { AppError, asyncHandler } from '../../middleware/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { generateStrongPassword, hashPassword, validatePasswordStrength, verifyPassword } from './password.js';
import { signAuthToken } from './token.js';

const router = Router();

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
    const user = await User.findOne({ loginId });

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new AppError(401, 'invalid_credentials', 'Invalid login ID or password');
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAuthToken({
      id: user._id.toString(),
      loginId: user.loginId,
      role: user.role,
    });

    res.json({
      token,
      user: {
        id: user._id.toString(),
        loginId: user.loginId,
        role: user.role,
        lastLoginAt: user.lastLoginAt,
      },
    });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user!.id).select('-passwordHash').lean();
    if (!user) {
      throw new AppError(401, 'unauthorized', 'User account not found');
    }
    res.json({
      user: {
        id: user._id.toString(),
        loginId: user.loginId,
        role: user.role,
        lastLoginAt: user.lastLoginAt ?? null,
      },
    });
  }),
);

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

    const user = await User.findById(req.user!.id);
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw new AppError(401, 'invalid_credentials', 'Current password is incorrect');
    }

    user.passwordHash = await hashPassword(newPassword);
    await user.save();

    res.json({ ok: true, message: 'Password updated successfully' });
  }),
);

export default router;
