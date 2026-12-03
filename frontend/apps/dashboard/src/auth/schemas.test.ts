import { describe, expect, it } from 'vitest';

import { mfaCodeSchema, signupSchema, verifyCodeSchema } from './schemas';
import { safeNext } from './useAuthSubmit';

describe('signup schema', () => {
  const valid = {
    name: 'Ada',
    email: ' Ada@Example.com ',
    password: 'long-enough-pw',
    confirm: 'long-enough-pw',
    terms: true,
  };

  it('normalises email and accepts a valid form', () => {
    expect(signupSchema.parse(valid).email).toBe('ada@example.com');
  });

  it('needs matching passwords, 10+ characters and the terms', () => {
    const issues = signupSchema.safeParse({
      ...valid,
      password: 'short',
      confirm: 'other',
      terms: false,
    }).error!.issues;
    const paths = issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['password', 'terms']));
    const mismatch = signupSchema.safeParse({ ...valid, confirm: 'different-pw' }).error!.issues;
    expect(mismatch[0]).toMatchObject({
      path: ['confirm'],
      message: 'The passwords do not match.',
    });
  });
});

describe('code schemas', () => {
  it('normalises email codes to ABCD-EFGH', () => {
    expect(verifyCodeSchema.parse({ code: 'abcd efgh' }).code).toBe('ABCD-EFGH');
    expect(verifyCodeSchema.parse({ code: 'ABCD-EFGH' }).code).toBe('ABCD-EFGH');
    expect(verifyCodeSchema.safeParse({ code: 'abc' }).success).toBe(false);
  });

  it('accepts authenticator and recovery codes', () => {
    expect(mfaCodeSchema.parse({ code: '123 456' }).code).toBe('123456');
    expect(mfaCodeSchema.safeParse({ code: 'a1b2c3d4' }).success).toBe(true);
    expect(mfaCodeSchema.safeParse({ code: '12' }).success).toBe(false);
  });
});

describe('safeNext', () => {
  it('only allows in-app paths', () => {
    expect(safeNext('/team')).toBe('/team');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('/auth/login')).toBe('/');
    expect(safeNext(null)).toBe('/');
  });
});
