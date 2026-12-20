import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { formatOrderAmount, previewOrderAmounts } from '../../web/src/pages/orders/orderAmounts';

const Money = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

describe('订单实时金额预览', () => {
  it('逐行计算未税、税额和含税金额，保留六位小数', () => {
    const result = previewOrderAmounts([{ quantity: '2', unitPrice: '25.500001', taxRate: '0.13' }]);
    expect(result.lines[0]).toEqual({ amount: '51.000002', taxAmount: '6.630000', totalAmount: '57.630002' });
    expect(result.totals).toEqual(result.lines[0]);
    expect(formatOrderAmount('1234567.630002')).toBe('1,234,567.630002');
  });

  it('先逐行舍入再汇总，不采用浮点数或整单乘税率', () => {
    const input = { quantity: '0.000001', unitPrice: '0.5', taxRate: '0.5' };
    const result = previewOrderAmounts([input, input]);
    expect(result.lines[0]).toEqual({ amount: '0.000001', taxAmount: '0.000001', totalAmount: '0.000002' });
    expect(result.totals).toEqual({ amount: '0.000002', taxAmount: '0.000002', totalAmount: '0.000004' });
  });

  it('对齐服务端精度规则：高精度、零价格、最大输入和多个税率', () => {
    const cases = [
      { quantity: '99999999999999.999999', unitPrice: '0.000001', taxRate: '1' },
      { quantity: '3.123456', unitPrice: '7.654321', taxRate: '0.13' },
      { quantity: '100.000001', unitPrice: '0', taxRate: '0' },
      { quantity: '0.000001', unitPrice: '0.499999', taxRate: '0.999999' },
      { quantity: '0001.000001', unitPrice: '1.999999', taxRate: '0.06' },
    ];
    for (const input of cases) {
      const amount = new Money(input.quantity).times(input.unitPrice).toDecimalPlaces(6);
      const tax = amount.times(input.taxRate).toDecimalPlaces(6);
      expect(previewOrderAmounts([input]).totals).toEqual({
        amount: amount.toFixed(6), taxAmount: tax.toFixed(6), totalAmount: amount.plus(tax).toFixed(6),
      });
    }
  });

  it('字段不完整、非法数字或零数量时不显示整单假合计，但保留其他正确行', () => {
    const valid = { quantity: '2', unitPrice: '10', taxRate: '0' };
    for (const invalid of [undefined, {}, { ...valid, quantity: '0' }, { ...valid, quantity: '-1' },
      { ...valid, quantity: '1e3' }, { ...valid, unitPrice: '1.' }, { ...valid, unitPrice: '1,000' },
      { ...valid, taxRate: '1.000001' }, { ...valid, taxRate: '' }, { ...valid, quantity: '1.1234567' }]) {
      const result = previewOrderAmounts([valid, invalid]);
      expect(result.totals).toBeNull();
      expect(result.invalidLineCount).toBe(1);
      expect(result.lines[0]?.amount).toBe('20.000000');
      expect(result.lines[1]).toBeNull();
    }
    expect(previewOrderAmounts([]).totals).toBeNull();
  });

  it('删除和增加明细实时改变合计；未税金额或税额溢出时显式报告', () => {
    const valid = { quantity: '1', unitPrice: '99999999999999.999999', taxRate: '0' };
    expect(previewOrderAmounts([valid]).exceedsLimit).toBe(false);
    const overflow = previewOrderAmounts([valid, { quantity: '1', unitPrice: '0.000001', taxRate: '0' }]);
    expect(overflow.exceedsLimit).toBe(true);
    expect(overflow.totals).toBeNull();
    expect(previewOrderAmounts([valid]).totals?.amount).toBe('99999999999999.999999');
    expect(previewOrderAmounts([{ quantity: '99999999999999', unitPrice: '99999999999999', taxRate: '1' }]).exceedsLimit).toBe(true);
  });
});
