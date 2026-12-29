import { Module } from '@nestjs/common';
import { ExternalAgentController } from './external-agent.controller';
import { ExternalAgentService } from './external-agent.service';
import { AgentModule } from '../agent.module';

@Module({
  imports: [AgentModule],
  controllers: [ExternalAgentController],
  providers: [ExternalAgentService],
  exports: [ExternalAgentService],
})
export class ExternalAgentModule {}
