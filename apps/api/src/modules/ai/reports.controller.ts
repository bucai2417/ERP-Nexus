import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PERMISSIONS as P } from '@nexus/shared';
import { and, eq } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { RequirePermissions } from '../../common/permissions.decorator';
import type { Database } from '../../db/client';
import { invoice } from '../../db/schema';
import { withTenant } from '../../db/tenant-tx';
import { DATABASE } from '../platform/database.token';
import type { AuthenticatedRequest } from '../identity/session.guard';
import { has, orderMetric } from './metrics';

@ApiTags('reports')
@Controller('reports')
@RequirePermissions(P.REPORT_DASHBOARD_VIEW)
export class ReportsController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('orders')
  summary(@Req() req: AuthenticatedRequest) {
    const actor = req.session!;
    return withTenant(this.db, actor.tenantId, async tx => ({
      sales: has(actor, [P.SALES_ORDER_VIEW]) ? await orderMetric(tx, actor, 'sales') : null,
      purchase: has(actor, [P.PURCHASE_ORDER_VIEW]) ? await orderMetric(tx, actor, 'purchase') : null,
    }));
  }

  /** 增值税测算：按已开具发票的销项/进项税额汇总，按月份展示应纳/留抵。 */
  @Get('tax')
  tax(@Req() req: AuthenticatedRequest) {
    const actor = req.session!;
    return withTenant(this.db, actor.tenantId, async (tx) => {
      const rows = await tx
        .select({ invoiceType: invoice.invoiceType, taxAmount: invoice.taxAmount, invoiceDate: invoice.invoiceDate })
        .from(invoice)
        .where(and(eq(invoice.tenantId, actor.tenantId), eq(invoice.status, 'ISSUED')));
      let outputVat = new Decimal(0);
      let inputVat = new Decimal(0);
      const months = new Map<string, { output: Decimal; input: Decimal }>();
      for (const row of rows) {
        if (row.invoiceType === 'SALES') {
          outputVat = outputVat.plus(row.taxAmount);
          const key = row.invoiceDate.slice(0, 7);
          const bucket = months.get(key) ?? { output: new Decimal(0), input: new Decimal(0) };
          bucket.output = bucket.output.plus(row.taxAmount);
          months.set(key, bucket);
        } else {
          inputVat = inputVat.plus(row.taxAmount);
          const key = row.invoiceDate.slice(0, 7);
          const bucket = months.get(key) ?? { output: new Decimal(0), input: new Decimal(0) };
          bucket.input = bucket.input.plus(row.taxAmount);
          months.set(key, bucket);
        }
      }
      const net = outputVat.minus(inputVat);
      const monthly = [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-12)
        .map(([month, v]) => ({
          month,
          outputVat: v.output.toFixed(6),
          inputVat: v.input.toFixed(6),
          payable: v.output.minus(v.input).gt(0) ? v.output.minus(v.input).toFixed(6) : '0.000000',
        }));
      return {
        outputVat: outputVat.toFixed(6),
        inputVat: inputVat.toFixed(6),
        payable: net.gt(0) ? net.toFixed(6) : '0.000000',
        credit: net.lt(0) ? net.abs().toFixed(6) : '0.000000',
        monthly,
      };
    });
  }
}
