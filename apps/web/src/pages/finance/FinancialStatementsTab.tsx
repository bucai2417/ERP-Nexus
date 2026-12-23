import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Empty, Input, Row, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { financeApi, type BalanceSheetResult, type CashFlowResult, type IncomeStatementResult, type StatementLine } from '../../services/api';

const { Text } = Typography;

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

interface StatementRow {
  key: string;
  label: string;
  code?: string;
  amount: string;
  bold?: boolean;
}

function statementRows(lines: StatementLine[], prefix: string): StatementRow[] {
  return lines.map((line) => ({
    key: `${prefix}-${line.accountId}`,
    label: line.accountName,
    code: line.accountCode,
    amount: line.amount,
  }));
}

function StatementTable({ rows }: { rows: StatementRow[] }) {
  const { t } = useI18n();
  return (
    <Table<StatementRow>
      size="small"
      rowKey="key"
      pagination={false}
      dataSource={rows}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
      columns={[
        { title: t('statement.column.item'), dataIndex: 'label', render: (v: string, row) => row.bold ? <strong>{v}</strong> : v },
        { title: t('statement.column.code'), dataIndex: 'code', width: 90, render: (v?: string) => v ?? '—' },
        { title: t('statement.column.amount'), dataIndex: 'amount', width: 130, align: 'right', className: 'num', render: decimalText },
      ]}
    />
  );
}

function balanceSheetRows(data: BalanceSheetResult, t: (key: string) => string): StatementRow[] {
  return [
    ...statementRows(data.assets, 'asset'),
    { key: 'total-assets', label: t('statement.bs.totalAssets'), amount: data.totalAssets, bold: true },
    ...statementRows(data.liabilities, 'liability'),
    { key: 'total-liabilities', label: t('statement.bs.totalLiabilities'), amount: data.totalLiabilities, bold: true },
    ...statementRows(data.equity, 'equity'),
    { key: 'unclosed-profit', label: t('statement.bs.unclosedProfit'), amount: data.unclosedProfit },
    { key: 'total-equity', label: t('statement.bs.totalEquity'), amount: data.totalEquity, bold: true },
    { key: 'total-liabilities-equity', label: t('statement.bs.totalLiabilitiesAndEquity'), amount: data.totalLiabilitiesAndEquity, bold: true },
  ];
}

function incomeStatementRows(data: IncomeStatementResult, t: (key: string) => string): StatementRow[] {
  return [
    ...statementRows(data.revenue, 'revenue'),
    { key: 'total-revenue', label: t('statement.is.totalRevenue'), amount: data.totalRevenue, bold: true },
    ...statementRows(data.expense, 'expense'),
    { key: 'total-expense', label: t('statement.is.totalExpense'), amount: data.totalExpense, bold: true },
    { key: 'net-profit', label: t('statement.is.netProfit'), amount: data.netProfit, bold: true },
  ];
}

function cashFlowRows(data: CashFlowResult, t: (key: string) => string): StatementRow[] {
  return [
    { key: 'cf-operating-head', label: t('statement.cf.operating'), amount: '', bold: true },
    ...statementRows(data.operating, 'operating'),
    { key: 'cf-total-operating', label: t('statement.cf.totalOperating'), amount: data.totalOperating, bold: true },
    { key: 'cf-investing-head', label: t('statement.cf.investing'), amount: '', bold: true },
    ...statementRows(data.investing, 'investing'),
    { key: 'cf-total-investing', label: t('statement.cf.totalInvesting'), amount: data.totalInvesting, bold: true },
    { key: 'cf-financing-head', label: t('statement.cf.financing'), amount: '', bold: true },
    ...statementRows(data.financing, 'financing'),
    { key: 'cf-total-financing', label: t('statement.cf.totalFinancing'), amount: data.totalFinancing, bold: true },
    { key: 'cf-net', label: t('statement.cf.netCashFlow'), amount: data.netCashFlow, bold: true },
    { key: 'cf-opening', label: t('statement.cf.openingCash'), amount: data.openingCash },
    { key: 'cf-ending', label: t('statement.cf.endingCash'), amount: data.endingCash, bold: true },
  ];
}

export function FinancialStatementsTab() {
  const { t } = useI18n();
  const [period, setPeriod] = useState('');
  const bs = useQuery({
    queryKey: ['finance', 'balance-sheet', period],
    queryFn: () => financeApi.balanceSheet(period || undefined),
  });
  const income = useQuery({
    queryKey: ['finance', 'income-statement', period],
    queryFn: () => financeApi.incomeStatement(period || undefined),
  });
  const cash = useQuery({
    queryKey: ['finance', 'cash-flow', period],
    queryFn: () => financeApi.cashFlow(period || undefined),
  });
  const error = bs.error ?? income.error ?? cash.error;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <Space>
          <Input aria-label={t('statement.periodAria')} type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          <Button onClick={() => setPeriod('')}>{t('statement.allPeriods')}</Button>
        </Space>
        <Text type="secondary">{t('statement.note')}</Text>
      </div>
      {error && <Alert type="error" showIcon message={(error as Error).message} />}
      <Row gutter={16}>
        <Col xs={24} xl={12}>
          <Card
            size="small"
            title={`${t('statement.balanceSheet')}${bs.data?.asOfDate ? `（${bs.data.asOfDate}）` : ''}`}
            extra={bs.data ? (
              <Tag bordered={false} color={bs.data.balanced ? 'green' : 'red'}>
                {bs.data.balanced ? t('statement.balanced') : t('statement.unbalanced')}
              </Tag>
            ) : undefined}
          >
            <StatementTable rows={bs.data ? balanceSheetRows(bs.data, t) : []} />
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card size="small" title={`${t('statement.incomeStatement')}${period ? `（${period}）` : t('statement.allPeriodsTitle')}`}>
            <StatementTable rows={income.data ? incomeStatementRows(income.data, t) : []} />
          </Card>
        </Col>
      </Row>
      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col span={24}>
          <Card
            size="small"
            title={`${t('statement.cashFlow')}${period ? `（${period}）` : t('statement.allPeriodsTitle')}`}
            extra={cash.data ? (
              <Tag bordered={false} color={cash.data.reconciled ? 'green' : 'red'}>
                {cash.data.reconciled ? t('statement.cf.reconciled') : t('statement.cf.unreconciled')}
              </Tag>
            ) : undefined}
          >
            <StatementTable rows={cash.data ? cashFlowRows(cash.data, t) : []} />
            <Text type="secondary">{t('statement.cf.note')}</Text>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
