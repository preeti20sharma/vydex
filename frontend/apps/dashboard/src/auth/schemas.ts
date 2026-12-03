import { z } from 'zod';

/** Mirrors the server rule (Django MinimumLengthValidator: 10). The server checks the rest. */
export const PASSWORD_MIN = 10;

// Trim and lower-case first, then validate (zod checks run before string transforms).
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'));
const password = z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`);

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password.'),
});

export const signupSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name.').max(150),
    email,
    password,
    confirm: z.string(),
    terms: z.boolean().refine((v) => v, 'Please accept the terms to continue.'),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'The passwords do not match.',
  });

export const newPasswordSchema = z
  .object({ password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'The passwords do not match.',
  });

export const forgotSchema = z.object({ email });

/** Email codes look like ABCD-EFGH; accept them typed in lower case or without the dash. */
export const verifyCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .refine((v) => v.length === 8, 'Enter the 8-character code from the email.')
    .transform((v) => `${v.slice(0, 4)}-${v.slice(4)}`),
});

/** An authenticator code (6 digits) or a recovery code (8 characters). */
export const mfaCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, ''))
    .refine((v) => /^\d{6}$/.test(v) || /^[A-Za-z0-9-]{8,}$/.test(v), 'Enter the 6-digit code.'),
});

export type LoginInput = z.input<typeof loginSchema>;
export type SignupInput = z.input<typeof signupSchema>;
