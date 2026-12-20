import { describe, expect, it } from 'vitest';
import { loginSchema } from './schemas';
import { DOC_STATUS, DOC_STATUS_LABEL } from './constants';

describe('loginSchema', () => {
  it('accepts valid credentials', () => {
    expect(loginSchema.safeParse({ loginName: 'admin', password: 'Admin@123456' }).success).toBe(true);
  });

  it('rejects short password', () => {
    expect(loginSchema.safeParse({ loginName: 'admin', password: 'short' }).success).toBe(false);
  });
});

describe('doc status', () => {
  it('every status has a chinese label', () => {
    for (const s of Object.values(DOC_STATUS)) {
      expect(DOC_STATUS_LABEL[s]).toBeTruthy();
    }
  });
});
