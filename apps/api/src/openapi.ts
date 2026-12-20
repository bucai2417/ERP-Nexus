import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { createOpenApiDocument } from './openapi-document';

async function main(): Promise<void> {
  process.env.NEXUS_OPENAPI_ONLY = '1';
  process.env.SESSION_DRIVER = 'memory';
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false });
  app.setGlobalPrefix('api/v1');
  const document = createOpenApiDocument(app);
  const out = path.resolve(process.cwd(), '../../openapi.json');
  fs.writeFileSync(out, JSON.stringify(document, null, 2), 'utf8');
  console.log(`[openapi] wrote ${out} (${Object.keys(document.paths ?? {}).length} paths)`);
  await app.close();
  process.exit(0);
}

main().catch((err) => {
  console.error('[openapi] failed:', err);
  process.exit(1);
});
