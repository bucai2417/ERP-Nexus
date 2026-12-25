import { Injectable } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';

export interface AgentToolTransport {
  get(path: string, query: Record<string, unknown>, headers: Record<string, string>): Promise<{ status: number; body: unknown }>;
}

@Injectable()
export class FastifyInjectTransport implements AgentToolTransport {
  private app: NestFastifyApplication | null = null;

  setApplication(app: NestFastifyApplication) {
    this.app = app;
  }

  async get(path: string, query: Record<string, unknown>, headers: Record<string, string>) {
    if (!this.app) throw new Error('Fastify 应用尚未注入');
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
    }
    const qs = search.toString();
    const response = await this.app.getHttpAdapter().getInstance().inject({
      method: 'GET',
      url: `/api/v1${path}${qs ? `?${qs}` : ''}`,
      headers: { 'x-nexus-csrf': '1', ...headers },
    });
    let body: unknown = null;
    try {
      body = JSON.parse(response.body);
    } catch {
      body = response.body.slice(0, 1000);
    }
    return { status: response.statusCode, body };
  }
}
