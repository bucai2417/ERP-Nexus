const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

function prepare(directory) {
  const names = ['postgres_password', 'app_password', 'app_database_url', 'redis_password', 'redis_url', 'secret_key', 'initial_admin_password'];
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const existing = names.filter(name => fs.existsSync(path.join(directory, name)));
  if (existing.length && existing.length !== names.length) throw new Error('密钥目录不完整，请检查缺失文件；不会覆盖或重建已有密钥');
  if (existing.length) return { created: false, files: names };
  const secret = () => randomBytes(32).toString('base64url');
  const postgres = secret();
  const app = secret();
  const redis = secret();
  const values = {
    postgres_password: postgres,
    app_password: app,
    app_database_url: `postgres://nexus_app:${encodeURIComponent(app)}@postgres:5432/nexus`,
    redis_password: redis,
    redis_url: `redis://:${encodeURIComponent(redis)}@redis:6379/0`,
    secret_key: secret(),
    initial_admin_password: secret(),
  };
  // 宿主目录仅当前用户可访问；文件只读，使 Compose 挂载后非 root 应用也能读取。
  for (const name of names) fs.writeFileSync(path.join(directory, name), values[name], { flag: 'wx', mode: 0o444 });
  return { created: true, files: names };
}

module.exports = { prepare };
if (require.main === module) {
  try {
    const directory = path.resolve(__dirname, '../.data/deploy-secrets');
    const result = prepare(directory);
    console.log(result.created ? '生产密钥文件已生成；内容不会输出到终端。' : '生产密钥已存在，未覆盖。');
    console.log(`密钥目录：${directory}`);
    console.log('首次管理员密码请在受控环境读取 initial_admin_password 文件，并在登录后修改。');
    console.log('准备真实域名并设置 NEXUS_DOMAIN，然后按 README 启动生产 Compose。');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
