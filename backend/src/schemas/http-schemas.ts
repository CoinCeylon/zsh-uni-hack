import { z } from 'zod';
import {
  DISPLAY_SECTORS,
  INDICATOR_TYPES,
  THREAT_CATEGORIES,
} from '../types/domain.js';

export const registrationSchema = z
  .object({
    username: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._-]{3,40}$/)
      .transform((value) => value.toLowerCase()),
    displayName: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(200),
    role: z.enum(['admin', 'analyst']),
    sector: z.enum(DISPLAY_SECTORS),
  })
  .strict();

export const profileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(200),
  })
  .strict();

export const loginSchema = z
  .object({
    username: z.string().min(1).max(40),
    password: z.string().min(1).max(128),
    invitation: z.string().max(128).optional(),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    password: z.string().min(12).max(128),
  })
  .strict();

export const demoAuthSchema = z
  .object({
    role: z.enum(['admin', 'analyst']),
  })
  .strict();

export const threatSubmitSchema = z
  .object({
    type: z.enum(INDICATOR_TYPES),
    value: z.string().trim().min(1).max(512),
    category: z.enum(THREAT_CATEGORIES),
    detectedAt: z.string().datetime({ offset: true }),
    sector: z.enum(DISPLAY_SECTORS).optional(),
    techniques: z
      .array(z.string().regex(/^T\d{4}(\.\d{3})?$/))
      .max(20)
      .optional(),
    proof: z.string().trim().min(1).max(65536),
  })
  .strict();

export const demoProofSchema = z
  .object({
    org: z.enum(['Bank A', 'Telco B', 'Hospital C']),
    type: z.enum(INDICATOR_TYPES),
    value: z.string().trim().min(1).max(512),
    category: z.enum(THREAT_CATEGORIES),
  })
  .strict();
