import { BadRequestException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { Decimal } from 'decimal.js';
import { ERROR_CODES } from '@nexus/shared';
import type { Database } from '../../db/client';
import { budget, budgetOccupation } from '../../db/schema';

/** 采购申请/订单占用预算：同一事务内锁预算行并累加 usedAmount。 */
export async function occupyBudget(
  tx: Database,
  tenantId: string,
  legalEntityId: string | null,
  budgetId: string,
  amount: string,
  description: string,
  occurredDate: string,
  actorId: string,
) {
  const [row] = await tx.select().from(budget)
    .where(and(eq(budget.tenantId, tenantId), eq(budget.id, budgetId)))
    .for('update');
  if (!row) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '预算不存在' });
  if (row.status !== 'ACTIVE') throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: '预算未生效，不能占用' });
  const amountDec = new Decimal(amount);
  const remaining = new Decimal(row.totalAmount).minus(row.usedAmount);
  if (amountDec.gt(remaining)) {
    throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message: `预算不足，可占用余额 ${remaining.toFixed(6)}` });
  }
  await tx.update(budget).set({ usedAmount: new Decimal(row.usedAmount).plus(amountDec).toFixed(6) })
    .where(eq(budget.id, budgetId));
  const [occupation] = await tx.insert(budgetOccupation).values({
    tenantId, legalEntityId, budgetId, amount: amountDec.toFixed(6), description,
    occurredDate, status: 'OCCUPIED', createdBy: actorId,
  }).returning();
  return occupation;
}
