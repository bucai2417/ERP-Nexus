const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');
const apiDirectory = path.resolve(__dirname, '../apps/api');
const { Client } = createRequire(path.join(apiDirectory, 'package.json'))('pg');
const readSecret = name => fs.readFileSync(`/run/secrets/${name}`, 'utf8').replace(/\r?\n$/, '');
const literal = value => `'${value.replace(/'/g, "''")}'`;

async function main() {
  const password = readSecret('postgres_password');
  const appPassword = readSecret('app_password');
  const connection = new URL('postgres://postgres@postgres:5432/nexus');
  connection.password = password;
  const client = new Client({ connectionString: connection.href, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    const env = { ...process.env, DATABASE_URL: connection.href, NEXUS_ADMIN_PASSWORD: readSecret('initial_admin_password') };
    for (const script of ['dist/db/migrate.js', 'dist/db/seed.js']) {
      const result = spawnSync(process.execPath, [script], { cwd: apiDirectory, env, stdio: 'inherit' });
      if (result.error || result.status !== 0) throw new Error('数据库迁移或初始化失败，应用不会启动');
    }
    await client.query('BEGIN');
    const exists = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'nexus_app'");
    if (!exists.rowCount) await client.query('CREATE ROLE nexus_app LOGIN');
    await client.query(`ALTER ROLE nexus_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD ${literal(appPassword)}`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query('GRANT CONNECT ON DATABASE nexus TO nexus_app');
    await client.query('GRANT USAGE ON SCHEMA public TO nexus_app');
    await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nexus_app');
    await client.query('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nexus_app');
    await client.query('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nexus_app');
    await client.query('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO nexus_app');
    await client.query('GRANT EXECUTE ON FUNCTION public.resolve_portal_tenant(text) TO nexus_app');
    await client.query('COMMIT');
    console.log('生产迁移、初始化及普通应用账号授权完成；应用账号不是表 owner，不绕过 RLS。');
  } finally { await client.end(); }
}

main().catch(() => { console.error('生产数据库初始化失败；请检查数据库健康、迁移与权限日志。'); process.exitCode = 1; });
