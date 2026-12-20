import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { describeContracts } from './openapi-contracts';

export function createOpenApiDocument(app: NestFastifyApplication) {
  const config = new DocumentBuilder()
    .setTitle('NEXUS ERP API')
    .setDescription('NEXUS ERP 开放接口文档（由 NestJS 控制器元数据自动生成）')
    .setVersion('1.0')
    .addCookieAuth('nx_sid', { type: 'apiKey', in: 'cookie', name: 'nx_sid' }, 'nx_sid')
    .addTag('sales', '销售订单')
    .addTag('purchase', '采购订单')
    .addTag('inventory', '库存')
    .addTag('reports', '经营报表')
    .addTag('ai', '智能助手')
    .addTag('finance', '财务')
    .addTag('expense', '费用报销')
    .addTag('audit', '审计')
    .addTag('auth', '认证')
    .addTag('identity', '身份与用户')
    .addTag('organization', '组织')
    .addTag('workflow', '工作流与审批')
    .addTag('masterdata', '主数据')
    .addTag('automation', '业务自动化')
    .build();
  return describeContracts(SwaggerModule.createDocument(app, config));
}
