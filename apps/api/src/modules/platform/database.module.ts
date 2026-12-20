import { Global, Module } from '@nestjs/common';
import { db } from '../../db/client';
import { DATABASE } from './database.token';

@Global()
@Module({
  providers: [{ provide: DATABASE, useValue: db }],
  exports: [DATABASE],
})
export class DatabaseModule {}
