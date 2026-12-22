import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Public } from '../../common/public.decorator';
import { driver, type Database } from '../../db/client';
import { DATABASE } from '../platform/database.token';
import { t } from '../../common/i18n';

@Controller('health')
export class HealthController {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  @Public()
  @Get()
  async check(): Promise<{ status: string; driver: string; time: string }> {
    try {
      await this.database.execute(sql`select 1`);
    } catch {
      throw new ServiceUnavailableException(t('err.the-database-is-temporarily-unavailable'));
    }
    return { status: 'ok', driver, time: new Date().toISOString() };
  }
}
