import { BadRequestException } from '@nestjs/common';
import { ERROR_CODES, type SalesOrderCreateInput } from '@nexus/shared';
import { Decimal } from 'decimal.js';
import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { material } from '../db/schema';

// 两个 NUMERIC(20,6) 相乘最多有 40 位有效数字，不能在按行舍入前丢精度。
const OrderDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const decimal20 = /^\d{1,14}(?:\.\d{1,6})?$/;
const decimal9 = /^\d{1,3}(?:\.\d{1,6})?$/;
const amountLimit = new OrderDecimal('100000000000000');

function invalid(message: string): never {
  throw new BadRequestException({ code: ERROR_CODES.VALIDATION_FAILED, message });
}

function decimal(value: unknown, field: string, pattern = decimal20) {
  if (typeof value !== 'string' || !pattern.test(value)) invalid(`${field}格式或精度不正确`);
  return new OrderDecimal(value);
}

export async function prepareOrderLines(tx: Database, tenantId: string, lines: SalesOrderCreateInput['lines']) {
  if (!lines.length || lines.length > 200) invalid('订单明细应为 1 至 200 行');
  let total = new OrderDecimal(0);
  let totalTax = new OrderDecimal(0);
  const items = lines.map((line, idx) => {
    const quantity = decimal(line.quantity, '数量');
    if (quantity.isZero()) invalid('数量必须大于零');
    const unitPrice = decimal(line.unitPrice, '单价');
    const taxRate = decimal(line.taxRate === undefined ? '0' : line.taxRate, '税率', decimal9);
    if (taxRate.gt(1)) invalid('税率应为 0 至 1 之间的小数');
    const amount = quantity.mul(unitPrice).toDecimalPlaces(6);
    const taxAmount = amount.mul(taxRate).toDecimalPlaces(6);
    total = total.plus(amount);
    totalTax = totalTax.plus(taxAmount);
    // 所有行均非负，逐行检查累计值同时覆盖行金额、税额及整单汇总溢出。
    if (total.gte(amountLimit) || totalTax.gte(amountLimit)) invalid('订单金额或税额超出允许范围');
    return {
      lineNo: idx + 1,
      materialId: line.materialId,
      quantity: quantity.toFixed(6),
      unitPrice: unitPrice.toFixed(6),
      taxRate: taxRate.toFixed(6),
      amount: amount.toFixed(6),
      taxAmount: taxAmount.toFixed(6),
      remark: line.remark || null,
    };
  });

  const ids = [...new Set(items.map((line) => line.materialId.toLowerCase()))];
  const active = await tx
    .select({ id: material.id })
    .from(material)
    .where(and(eq(material.tenantId, tenantId), inArray(material.id, ids), eq(material.status, 'ACTIVE')))
    .for('share');
  if (active.length !== ids.length) invalid('物料不存在或已停用');
  return { items, totalAmount: total.toFixed(6), taxAmount: totalTax.toFixed(6) };
}
