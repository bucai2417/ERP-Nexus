import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import * as argon2 from 'argon2';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema';
import type { Database } from '../src/db/client';
import { hotp } from '../src/common/totp';
import { ERROR_CODES } from '@nexus/shared';
import { AuditService } from '../src/modules/platform/audit.service';
import { AuthService } from '../src/modules/identity/auth.service';

const db = drizzle(new PGlite(), { schema }) as unknown as Database;
const auth = new AuthService(db, new AuditService(db));

let tenantId = '';
let userId = '';
const PASSWORD = 'Mfa@123456';

function currentCode(secret: string): string {
  return hotp(secret, Math.floor(Date.now() / 1000 / 30));
}

beforeAll(async () => {
  await db.execute(sql`set row_security = off`);
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, '../migrations') });
  const [tenant] = await db.insert(schema.tenant).values({ tenantCode: 'MFA', tenantName: 'MFA 租户' }).returning();
  tenantId = tenant.id;
  userId = randomUUID();
  const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  await db.insert(schema.userAccount).values({
    id: userId, loginName: 'mfa_user', displayName: 'MFA 用户', passwordHash,
  });
  await db.insert(schema.userTenantMembership).values({ tenantId, userId });
}, 30000);

describe('MFA 两步验证（TOTP）', () => {
  it('绑定 → 启用 → 登录需动态码 → 停用后恢复普通登录', async () => {
    expect((await auth.mfaStatus(userId)).enabled).toBe(false);

    const setup = await auth.mfaSetup(tenantId, userId);
    expect(setup.secret.length).toBeGreaterThanOrEqual(16);
    expect(setup.otpauthUrl).toContain('otpauth://totp/');

    // 错误验证码不可启用
    await expect(auth.mfaEnable(tenantId, userId, '000000')).rejects.toMatchObject({ status: 400 });
    const enabled = await auth.mfaEnable(tenantId, userId, currentCode(setup.secret));
    expect(enabled.enabled).toBe(true);
    expect((await auth.mfaStatus(userId)).enabled).toBe(true);

    // 未带动态码 → AUTH_MFA_REQUIRED
    const noCode = await auth.login('mfa_user', PASSWORD).catch((e) => e);
    expect(noCode.getResponse()).toMatchObject({ code: ERROR_CODES.AUTH_MFA_REQUIRED });

    // 动态码错误 → AUTH_MFA_INVALID
    const valid = currentCode(setup.secret);
    const wrongCode = valid === '000000' ? '000001' : '000000';
    const badCode = await auth.login('mfa_user', PASSWORD, wrongCode).catch((e) => e);
    expect(badCode.getResponse()).toMatchObject({ code: ERROR_CODES.AUTH_MFA_INVALID });

    // 正确动态码可登录
    const ok = await auth.login('mfa_user', PASSWORD, currentCode(setup.secret));
    expect(ok.sid).toBeTruthy();

    // 停用后恢复普通登录
    await auth.mfaDisable(tenantId, userId, currentCode(setup.secret));
    expect((await auth.mfaStatus(userId)).enabled).toBe(false);
    const plain = await auth.login('mfa_user', PASSWORD);
    expect(plain.sid).toBeTruthy();
  });

  it('启用后重复 setup 被拦；停用需正确验证码，未启用不可停用', async () => {
    const setup = await auth.mfaSetup(tenantId, userId);
    await auth.mfaEnable(tenantId, userId, currentCode(setup.secret));
    await expect(auth.mfaSetup(tenantId, userId)).rejects.toMatchObject({ status: 400 });
    await expect(auth.mfaDisable(tenantId, userId, '000000')).rejects.toMatchObject({ status: 400 });
    const disabled = await auth.mfaDisable(tenantId, userId, currentCode(setup.secret));
    expect(disabled.enabled).toBe(false);
    await expect(auth.mfaDisable(tenantId, userId, '000000')).rejects.toMatchObject({ status: 400 });
  });
});
