import { Module } from '@nestjs/common';
import { AiScheduledTaskController } from './ai-scheduled-task.controller';
import { AiScheduledTaskService } from './ai-scheduled-task.service';

@Module({
  controllers: [AiScheduledTaskController],
  providers: [AiScheduledTaskService],
  exports: [AiScheduledTaskService],
})
export class AiScheduledTaskModule {}
