import net from 'node:net';
import tls from 'node:tls';

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string | null;
  password?: string | null;
  from: string;
  secure: boolean;
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:]+@[^\s@<>()[\]\\,;:]+\.[^\s@<>()[\]\\,;:]+$/;

export function isValidEmail(value: string): boolean {
  return value.length <= 200 && EMAIL_RE.test(value);
}

function headerSafe(value: string): string {
  return value.replace(/[\r\n]/g, ' ').trim();
}

function encodeHeader(value: string): string {
  const safe = headerSafe(value);
  return /^[\x20-\x7e]+$/.test(safe) ? safe : `=?UTF-8?B?${Buffer.from(safe, 'utf8').toString('base64')}?=`;
}

function buildMessage(config: SmtpConfig, to: string, subject: string, text: string): string {
  const boundary = `nexus-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const body = Buffer.from(text.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64')
    .replace(/.{1,76}/g, '$&\r\n').trim();
  return [
    `From: ${encodeHeader(config.from)}`,
    `To: ${headerSafe(to)}`,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    `Date: ${new Date().toUTCString()}`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

class SmtpSession {
  private buffer = '';
  private pendingLines: string[] = [];

  constructor(private socket: net.Socket | tls.TLSSocket) {}

  attach(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    this.buffer = '';
    this.pendingLines = [];
  }

  async readResponse(): Promise<{ code: number; lines: string[] }> {
    while (true) {
      const idx = this.buffer.indexOf('\r\n');
      if (idx !== -1) {
        const line = this.buffer.slice(0, idx);
        this.buffer = this.buffer.slice(idx + 2);
        this.pendingLines.push(line);
        if (line.length >= 4 && line[3] === ' ') {
          const code = Number(line.slice(0, 3));
          const lines = this.pendingLines;
          this.pendingLines = [];
          if (code >= 400) throw new Error(`SMTP ${code}: ${lines.join(' | ').slice(0, 200)}`);
          return { code, lines };
        }
        continue;
      }
      const chunk = await new Promise<Buffer>((resolve, reject) => {
        const onData = (d: Buffer) => { cleanup(); resolve(d); };
        const onErr = (e: Error) => { cleanup(); reject(e); };
        const onClose = () => { cleanup(); reject(new Error('SMTP 连接意外关闭')); };
        const cleanup = () => {
          this.socket.off('data', onData);
          this.socket.off('error', onErr);
          this.socket.off('close', onClose);
        };
        this.socket.once('data', onData);
        this.socket.once('error', onErr);
        this.socket.once('close', onClose);
      });
      this.buffer += chunk.toString('utf8');
    }
  }

  send(command: string) {
    this.socket.write(`${command}\r\n`);
    return this.readResponse();
  }

  async sendData(message: string) {
    this.socket.write(`${message.replace(/\r?\n/g, '\r\n')}\r\n.\r\n`);
    return this.readResponse();
  }
}

function connectTls(socket: net.Socket, host: string): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const tlsSocket = tls.connect({ socket, servername: host }, () => resolve(tlsSocket));
    tlsSocket.once('error', reject);
  });
}

/** 无外部依赖的最小 SMTP 客户端：支持 implicit TLS、STARTTLS 与 LOGIN/PLAIN 认证。 */
export async function sendSmtpMail(
  config: SmtpConfig,
  input: { to: string; subject: string; text: string },
  timeoutMs = 8000,
): Promise<void> {
  if (!isValidEmail(input.to)) throw new Error('收件人邮箱格式无效');
  if (!isValidEmail(config.from)) throw new Error('发件人邮箱格式无效');
  const host = config.host.trim();
  if (!host || !/^[a-z0-9.-]+$/i.test(host)) throw new Error('SMTP 服务器地址无效');
  const port = config.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP 端口无效');

  let socket: net.Socket | tls.TLSSocket = config.secure
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port });
  socket.setTimeout(timeoutMs, () => socket.destroy(new Error('SMTP 连接超时')));
  const session = new SmtpSession(socket);
  try {
    await session.readResponse();
    let hello = await session.send(`EHLO ${host.replace(/[^a-z0-9.-]/gi, '') || 'localhost'}`);
    const caps = hello.lines.join('\n').toUpperCase();
    if (!config.secure && caps.includes('STARTTLS')) {
      await session.send('STARTTLS');
      const tlsSocket = await connectTls(socket as net.Socket, host);
      tlsSocket.setTimeout(timeoutMs, () => tlsSocket.destroy(new Error('SMTP 连接超时')));
      socket = tlsSocket;
      session.attach(tlsSocket);
      hello = await session.send(`EHLO ${host.replace(/[^a-z0-9.-]/gi, '') || 'localhost'}`);
    }
    const helloCaps = hello.lines.join('\n').toUpperCase();
    if (config.user && config.password) {
      if (helloCaps.includes('AUTH LOGIN')) {
        await session.send(`AUTH LOGIN`);
        await session.send(Buffer.from(config.user, 'utf8').toString('base64'));
        await session.send(Buffer.from(config.password, 'utf8').toString('base64'));
      } else if (helloCaps.includes('AUTH PLAIN')) {
        const token = Buffer.from(`\0${config.user}\0${config.password}`, 'utf8').toString('base64');
        await session.send(`AUTH PLAIN ${token}`);
      } else {
        throw new Error('SMTP 服务器不支持认证，请检查配置');
      }
    }
    await session.send(`MAIL FROM:<${headerSafe(config.from)}>`);
    await session.send(`RCPT TO:<${headerSafe(input.to)}>`);
    await session.send('DATA');
    await session.sendData(buildMessage(config, input.to, input.subject, input.text));
  } finally {
    socket.destroy();
  }
}
