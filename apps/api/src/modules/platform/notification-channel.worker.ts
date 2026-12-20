import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { NotificationChannelService } from './notification-channel.service';

/** 轮询待发送通知并投递到企业微信/钉钉/通用 Webhook（OPENAPI 生成模式下不启动）。 */
@Injectable()
export class NotificationChannelWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationChannelWorker.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly channelService: NotificationChannelService) {}

  onModuleInit(): void {
    if (process.env.NEXUS_OPENAPI_ONLY) return;
    this.timer = setInterval(() => {
      void this.channelService.dispatchAll().catch((err) => this.logger.warn(`dispatch tick failed: ${(err as Error).message}`));
    }, 5000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
