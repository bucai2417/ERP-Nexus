import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Empty, Input, Row, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { financeApi, type BalanceSheetResult, type IncomeStatementResult, type StatementLine } from '../../services/api';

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
  return (
    <Table<StatementRow>
      size="small"
      rowKey="key"
      pagination={false}
      dataSource={rows}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" /> }}
      columns={[
        { title: '项目', dataIndex: 'label', render: (v: string, row) => row.bold ? <strong>{v}</strong> : v },
        { title: '科目编码', dataIndex: 'code', width: 90, render: (v?: string) => v ?? '—' },
        { title: '金额', dataIndex: 'amount', width: 130, align: 'right', className: 'num', render: decimalText },
      ]}
    />
  );
}

function balanceSheetRows(data: BalanceSheetResult): StatementRow[] {
  return [
    ...statementRows(data.assets, 'asset'),
    { key: 'total-assets', label: '资产合计', amount: data.totalAssets, bold: true },
    ...statementRows(data.liabilities, 'liability'),
    { key: 'total-liabilities', label: '负债合计', amount: data.totalLiabilities, bold: true },
    ...statementRows(data.equity, 'equity'),
    { key: 'unclosed-profit', label: '未结转损益', amount: data.unclosedProfit },
    { key: 'total-equity', label: '所有者权益合计', amount: data.totalEquity, bold: true },
    { key: 'total-liabilities-equity', label: '负债和所有者权益总计', amount: data.totalLiabilitiesAndEquity, bold: true },
  ];
}

function incomeStatementRows(data: IncomeStatementResult): StatementRow[] {
  return [
    ...statementRows(data.revenue, 'revenue'),
    { key: 'total-revenue', label: '营业收入合计', amount: data.totalRevenue, bold: true },
    ...statementRows(data.expense, 'expense'),
    { key: 'total-expense', label: '费用合计', amount: data.totalExpense, bold: true },
    { key: 'net-profit', label: '净利润', amount: data.netProfit, bold: true },
  ];
}

export function FinancialStatementsTab() {
  const [period, setPeriod] = useState('');
  const bs = useQuery({
    queryKey: ['finance', 'balance-sheet', period],
    queryFn: () => financeApi.balanceSheet(period || undefined),
  });
  const income = useQuery({
    queryKey: ['finance', 'income-statement', period],
    queryFn: () => financeApi.incomeStatement(period || undefined),
  });
  const error = bs.error ?? income.error;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <Space>
          <Input aria-label="财务报表会计期间" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          <Button onClick={() => setPeriod('')}>全部期间</Button>
        </Space>
        <Text type="secondary">按已过账凭证汇总；资产负债表含未结转损益，平衡校验自动计算。</Text>
      </div>
      {error && <Alert type="error" showIcon message={(error as Error).message} />}
      <Row gutter={16}>
        <Col xs={24} xl={12}>
          <Card
            size="small"
            title={`资产负债表${bs.data?.asOfDate ? `（${bs.data.asOfDate}）` : ''}`}
            extra={bs.data ? (
              <Tag bordered={false} color={bs.data.balanced ? 'green' : 'red'}>
                {bs.data.balanced ? '平衡' : '不平衡'}
              </Tag>
            ) : undefined}
          >
            <StatementTable rows={bs.data ? balanceSheetRows(bs.data) : []} />
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card size="small" title={`利润表${period ? `（${period}）` : '（全部期间）'}`}>
            <StatementTable rows={income.data ? incomeStatementRows(income.data) : []} />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
