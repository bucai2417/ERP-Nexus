const scale = 1_000_000n;
const limit = 100_000_000_000_000n * scale;
const decimalPattern = /^\d{1,14}(?:\.\d{1,6})?$/;
const ratePattern = /^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/;

interface AmountInput {
  quantity?: string;
  unitPrice?: string;
  taxRate?: string;
}

export interface OrderAmounts {
  amount: string;
  taxAmount: string;
  totalAmount: string;
}

function toMicro(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0'));
}

function fromMicro(value: bigint): string {
  return `${value / scale}.${(value % scale).toString().padStart(6, '0')}`;
}

function amounts(amount: bigint, taxAmount: bigint): OrderAmounts {
  return {
    amount: fromMicro(amount),
    taxAmount: fromMicro(taxAmount),
    totalAmount: fromMicro(amount + taxAmount),
  };
}

export function previewOrderAmounts(inputs: readonly (AmountInput | undefined)[]) {
  let sum = 0n;
  let taxSum = 0n;
  let invalidLineCount = 0;
  const lines = inputs.map(input => {
    if (!input || typeof input.quantity !== 'string' || typeof input.unitPrice !== 'string'
      || typeof input.taxRate !== 'string' || !decimalPattern.test(input.quantity)
      || !decimalPattern.test(input.unitPrice) || !ratePattern.test(input.taxRate)) {
      invalidLineCount += 1;
      return null;
    }
    const quantity = toMicro(input.quantity);
    if (quantity === 0n) {
      invalidLineCount += 1;
      return null;
    }
    // 与服务端一致：先舍入每行未税金额，再据此舍入税额（非负数 ROUND_HALF_UP）。
    const amount = (quantity * toMicro(input.unitPrice) + scale / 2n) / scale;
    const taxAmount = (amount * toMicro(input.taxRate) + scale / 2n) / scale;
    sum += amount;
    taxSum += taxAmount;
    return amounts(amount, taxAmount);
  });
  const exceedsLimit = sum >= limit || taxSum >= limit;
  return {
    lines,
    invalidLineCount,
    exceedsLimit,
    totals: inputs.length > 0 && invalidLineCount === 0 && !exceedsLimit ? amounts(sum, taxSum) : null,
  };
}

export function formatOrderAmount(value: string): string {
  const [whole, fraction] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}
