import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Col, Empty, Form, Input, Modal, Popconfirm, Row, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { useI18n } from '../../i18n';
import {
  ApiError,
  financeApi,
  type ConsolidationEliminationItem,
  type ConsolidationIntercompanyPair,
  type ConsolidationStatementLine,
} from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Text } = Typography;

function decimalText(value: string) {
  const sign = value.startsWith('-') ? '-' : '';
  const raw = sign ? value.slice(1) : value;
  const [whole, rest] = raw.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function currentPeriod() {
  return new Intl.DateTimeFormat('sv-SE').format(new Date()).slice(0, 7);
}

function StatementLinesTable({
  lines,
  totalLabel,
  total,
}: {
  lines: ConsolidationStatementLine[];
  totalLabel: string;
  total: string;
}) {
  const { t } = useI18n();
  return (
    <Table<ConsolidationStatementLine>
      size="small"
      rowKey="accountCode"
      pagination={false}
      dataSource={lines}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
      columns={[
        { title: t('statement.column.code'), dataIndex: 'accountCode', width: 86 },
        { title: t('statement.column.item'), dataIndex: 'accountName' },
        { title: t('statement.column.amount'), dataIndex: 'amount', width: 140, align: 'right', className: 'num', render: decimalText },
      ]}
      summary={() => (
        <Table.Summary.Row>
          <Table.Summary.Cell index={0} colSpan={2}><strong>{totalLabel}</strong></Table.Summary.Cell>
          <Table.Summary.Cell index={2} align="right"><strong className="num">{decimalText(total)}</strong></Table.Summary.Cell>
        </Table.Summary.Row>
      )}
    />
  );
}

function CreateEliminationModal({ period, onClose }: { period: string; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const create = useMutation({
    mutationFn: (values: { description: string; debitAccountCode: string; creditAccountCode: string; amount: string }) =>
      financeApi.createConsolidationElimination({ period, ...values }),
    onSuccess: async () => {
      message.success(t('consolidation.eliminations.created'));
      await qc.invalidateQueries({ queryKey: ['finance', 'consolidation'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('consolidation.eliminations.failed')),
  });
  return (
    <Modal
      open
      title={t('consolidation.eliminations.modalTitle')}
      okText={t('common.save')}
      cancelText={t('common.cancel')}
      onOk={form.submit}
      confirmLoading={create.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" onFinish={(values) => create.mutate(values)}>
        <Form.Item name="description" label={t('consolidation.eliminations.description')}
          rules={[{ required: true, whitespace: true, message: t('consolidation.eliminations.descriptionRequired') }]}>
          <Input maxLength={300} />
        </Form.Item>
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item name="debitAccountCode" label={t('consolidation.eliminations.debit')}
              rules={[{ required: true, whitespace: true, message: t('consolidation.eliminations.accountRequired') }]}>
              <Input maxLength={20} placeholder={t('consolidation.eliminations.accountPlaceholder')} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="creditAccountCode" label={t('consolidation.eliminations.credit')}
              rules={[{ required: true, whitespace: true, message: t('consolidation.eliminations.accountRequired') }]}>
              <Input maxLength={20} placeholder={t('consolidation.eliminations.accountPlaceholder')} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="amount" label={t('consolidation.eliminations.amount')}
          rules={[
            { required: true, message: t('consolidation.eliminations.amountRequired') },
            { pattern: /^(?=.*[1-9])\d{1,14}(\.\d{1,6})?$/, message: t('consolidation.eliminations.amountPattern') },
          ]}>
          <Input className="num" inputMode="decimal" />
        </Form.Item>
        <Text type="secondary">{t('consolidation.eliminations.hint')}</Text>
      </Form>
    </Modal>
  );
}

function PairLines({ pair }: { pair: ConsolidationIntercompanyPair }) {
  const { t } = useI18n();
  const table = (lines: ConsolidationStatementLine[], side: string) => (
    <div>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{side}</div>
      <Table<ConsolidationStatementLine>
        size="small"
        rowKey="accountCode"
        pagination={false}
        dataSource={lines}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
        columns={[
          { title: t('consolidation.intercompany.account'), dataIndex: 'accountCode', width: 80 },
          { title: t('statement.column.item'), dataIndex: 'accountName' },
          { title: t('consolidation.intercompany.amount'), dataIndex: 'amount', width: 120, align: 'right', className: 'num', render: decimalText },
        ]}
      />
    </div>
  );
  return (
    <Row gutter={12}>
      <Col span={12}>{table(pair.aLines, `${pair.entityA.entityCode} → ${pair.entityB.entityCode}`)}</Col>
      <Col span={12}>{table(pair.bLines, `${pair.entityB.entityCode} → ${pair.entityA.entityCode}`)}</Col>
    </Row>
  );
}

export function ConsolidationTab() {
  const { t } = useI18n();
  const { can } = usePermissions();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [period, setPeriod] = useState(currentPeriod());
  const [creating, setCreating] = useState(false);

  const report = useQuery({
    queryKey: ['finance', 'consolidation', 'report', period],
    queryFn: () => financeApi.consolidationReport(period),
  });
  const intercompany = useQuery({
    queryKey: ['finance', 'consolidation', 'intercompany', period],
    queryFn: () => financeApi.consolidationIntercompany(period),
  });
  const cashFlow = useQuery({
    queryKey: ['finance', 'consolidation', 'cash-flow', period],
    queryFn: () => financeApi.consolidationCashFlow(period),
  });
  const cf = cashFlow.data;
  const remove = useMutation({
    mutationFn: (id: string) => financeApi.deleteConsolidationElimination(id),
    onSuccess: async () => {
      message.success(t('consolidation.eliminations.deleted'));
      await qc.invalidateQueries({ queryKey: ['finance', 'consolidation'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('consolidation.eliminations.failed')),
  });
  const canManage = can(PERMISSIONS.FINANCE_CONSOLIDATION_MANAGE);
  const data = report.data;
  const inter = intercompany.data;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <Space>
          <Input aria-label={t('consolidation.periodAria')} type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </Space>
        <Text type="secondary">{t('consolidation.note')}</Text>
      </div>
      {report.error && <Alert type="error" showIcon message={(report.error as Error).message} style={{ marginBottom: 12 }} />}

      <Row gutter={12} style={{ marginBottom: 12 }}>
        <Col span={6}>
          <Card size="small">
            <Text type="secondary">{t('consolidation.stat.entities')}</Text>
            <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{data ? data.entities.length : '—'}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Text type="secondary">{t('consolidation.stat.preAssets')}</Text>
            <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{data ? decimalText(data.preElimination.totalAssets) : '—'}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Text type="secondary">{t('consolidation.stat.assets')}</Text>
            <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{data ? decimalText(data.consolidated.totalAssets) : '—'}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Text type="secondary">{t('consolidation.stat.netProfit')}</Text>
            <div className="num" style={{ fontSize: 22, fontWeight: 600 }}>{data ? decimalText(data.consolidated.netProfit) : '—'}</div>
          </Card>
        </Col>
      </Row>

      <Card size="small" title={t('consolidation.entityTable.title')} style={{ marginBottom: 12 }}>
        <Table
          size="small"
          rowKey="legalEntityId"
          loading={report.isFetching}
          pagination={false}
          dataSource={data?.entities ?? []}
          scroll={{ x: 1100 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('consolidation.entityTable.empty')} /> }}
          columns={[
            { title: t('consolidation.entityTable.entity'), dataIndex: 'entityCode', width: 90 },
            { title: t('consolidation.entityTable.entityName'), dataIndex: 'entityName', width: 160, ellipsis: true },
            { title: t('consolidation.entityTable.currency'), dataIndex: 'baseCurrency', width: 70 },
            { title: t('consolidation.entityTable.assets'), dataIndex: 'totalAssets', width: 120, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.entityTable.liabilities'), dataIndex: 'totalLiabilities', width: 120, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.entityTable.equity'), dataIndex: 'totalEquity', width: 120, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.entityTable.revenue'), dataIndex: 'totalRevenue', width: 110, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.entityTable.expense'), dataIndex: 'totalExpense', width: 110, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.entityTable.netProfit'), dataIndex: 'netProfit', width: 110, align: 'right', className: 'num', render: decimalText },
            {
              title: t('consolidation.entityTable.balanced'),
              dataIndex: 'balanced',
              width: 80,
              render: (v: boolean) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v ? 'success' : 'danger'] }}>
                  {v ? t('consolidation.balanced') : t('consolidation.unbalanced')}
                </Tag>
              ),
            },
          ]}
        />
      </Card>

      {data && (
        <Row gutter={12} style={{ marginBottom: 12 }}>
          <Col xs={24} xl={12}>
            <Card
              size="small"
              title={t('consolidation.statement.assets')}
              extra={
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[data.consolidated.balanced ? 'success' : 'danger'] }}>
                  {data.consolidated.balanced ? t('consolidation.balanced') : t('consolidation.unbalanced')}
                </Tag>
              }
            >
              <StatementLinesTable lines={data.consolidated.assets} totalLabel={t('consolidation.statement.totalAssets')} total={data.consolidated.totalAssets} />
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card size="small" title={t('consolidation.statement.liabilitiesEquity')}>
              <StatementLinesTable
                lines={[
                  ...data.consolidated.liabilities,
                  ...data.consolidated.equity,
                  { accountCode: '—', accountName: t('consolidation.statement.unclosedProfit'), amount: data.consolidated.unclosedProfit },
                ]}
                totalLabel={t('consolidation.statement.totalLiabilitiesAndEquity')}
                total={data.consolidated.totalLiabilitiesAndEquity}
              />
            </Card>
          </Col>
        </Row>
      )}

      {data && (
        <Row gutter={12} style={{ marginBottom: 12 }}>
          <Col xs={24} xl={12}>
            <Card size="small" title={t('consolidation.statement.income')}>
              <StatementLinesTable lines={data.consolidated.revenue} totalLabel={t('consolidation.statement.totalRevenue')} total={data.consolidated.totalRevenue} />
              <div style={{ height: 8 }} />
              <StatementLinesTable lines={data.consolidated.expense} totalLabel={t('consolidation.statement.totalExpense')} total={data.consolidated.totalExpense} />
              <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                <span>{t('consolidation.statement.netProfit')}</span>
                <span className="num">{decimalText(data.consolidated.netProfit)}</span>
              </div>
            </Card>
          </Col>
          <Col xs={24} xl={12}>
            <Card
              size="small"
              title={t('consolidation.eliminations.title')}
              extra={canManage ? <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>{t('consolidation.eliminations.add')}</Button> : undefined}
            >
              <Table<ConsolidationEliminationItem>
                size="small"
                rowKey="id"
                pagination={false}
                dataSource={data.eliminations}
                locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('consolidation.eliminations.empty')} /> }}
                columns={[
                  { title: t('consolidation.eliminations.description'), dataIndex: 'description', ellipsis: true },
                  { title: t('consolidation.eliminations.debit'), dataIndex: 'debitAccountCode', width: 150, render: (v: string, r) => `${v} ${r.debitAccountName ?? ''}`.trim() },
                  { title: t('consolidation.eliminations.credit'), dataIndex: 'creditAccountCode', width: 150, render: (v: string, r) => `${v} ${r.creditAccountName ?? ''}`.trim() },
                  { title: t('consolidation.eliminations.amount'), dataIndex: 'amount', width: 110, align: 'right', className: 'num', render: decimalText },
                  ...(canManage ? [{
                    title: t('common.actions'),
                    width: 70,
                    render: (_: unknown, r: ConsolidationEliminationItem) => (
                      <Popconfirm title={t('consolidation.eliminations.deleteConfirm')} okText={t('common.delete')} cancelText={t('common.cancel')} onConfirm={() => remove.mutate(r.id)}>
                        <Button size="small" type="link" danger loading={remove.isPending && remove.variables === r.id}>{t('common.delete')}</Button>
                      </Popconfirm>
                    ),
                  }] : []),
                ]}
              />
            </Card>
          </Col>
        </Row>
      )}

      <Card size="small" title={t('consolidation.intercompany.title')}>
        <Text type="secondary">{t('consolidation.intercompany.note')}</Text>
        {inter && (
          <div style={{ margin: '8px 0' }}>
            {t('consolidation.intercompany.summary', {
              total: inter.summary.pairCount,
              ok: inter.summary.reconciledCount,
              bad: inter.summary.unreconciledCount,
              diff: decimalText(inter.summary.differenceTotal),
            })}
          </div>
        )}
        {intercompany.error && <Alert type="error" showIcon message={(intercompany.error as Error).message} style={{ marginBottom: 8 }} />}
        <Table<ConsolidationIntercompanyPair>
          size="small"
          rowKey={(p) => `${p.entityA.id}|${p.entityB.id}`}
          loading={intercompany.isFetching}
          pagination={false}
          dataSource={inter?.pairs ?? []}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('consolidation.intercompany.empty')} /> }}
          expandable={{ expandedRowRender: (pair) => <PairLines pair={pair} /> }}
          columns={[
            { title: t('consolidation.intercompany.entityA'), dataIndex: ['entityA', 'entityName'], width: 150 },
            { title: t('consolidation.intercompany.entityB'), dataIndex: ['entityB', 'entityName'], width: 150 },
            { title: t('consolidation.intercompany.aBalance'), dataIndex: 'aBalance', width: 130, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.intercompany.bBalance'), dataIndex: 'bBalance', width: 130, align: 'right', className: 'num', render: decimalText },
            { title: t('consolidation.intercompany.difference'), dataIndex: 'difference', width: 130, align: 'right', className: 'num', render: decimalText },
            {
              title: t('consolidation.intercompany.status'),
              dataIndex: 'reconciled',
              width: 90,
              render: (v: boolean) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v ? 'success' : 'danger'] }}>
                  {v ? t('consolidation.intercompany.reconciled') : t('consolidation.intercompany.unreconciled')}
                </Tag>
              ),
            },
          ]}
        />
      </Card>

      <Card size="small" title={t('consolidation.cashFlow.title')} style={{ marginTop: 12 }}>
        <Text type="secondary">{t('consolidation.cashFlow.note')}</Text>
        {cashFlow.error && <Alert type="error" showIcon message={(cashFlow.error as Error).message} style={{ marginBottom: 8 }} />}
        {cf && (
          <>
            <Row gutter={12} style={{ marginTop: 8 }}>
              <Col xs={24} xl={8}>
                <Card size="small" title={t('consolidation.cashFlow.operating')}>
                  <StatementLinesTable lines={cf.operating} totalLabel={t('consolidation.cashFlow.total')} total={cf.totalOperating} />
                </Card>
              </Col>
              <Col xs={24} xl={8}>
                <Card size="small" title={t('consolidation.cashFlow.investing')}>
                  <StatementLinesTable lines={cf.investing} totalLabel={t('consolidation.cashFlow.total')} total={cf.totalInvesting} />
                </Card>
              </Col>
              <Col xs={24} xl={8}>
                <Card size="small" title={t('consolidation.cashFlow.financing')}>
                  <StatementLinesTable lines={cf.financing} totalLabel={t('consolidation.cashFlow.total')} total={cf.totalFinancing} />
                </Card>
              </Col>
            </Row>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' }}>
              <span>{t('consolidation.cashFlow.netCashFlow')}: <b className="num">{decimalText(cf.netCashFlow)}</b></span>
              <span>{t('consolidation.cashFlow.openingCash')}: <b className="num">{decimalText(cf.openingCash)}</b></span>
              <span>{t('consolidation.cashFlow.endingCash')}: <b className="num">{decimalText(cf.endingCash)}</b></span>
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[cf.reconciled ? 'success' : 'danger'] }}>
                {cf.reconciled ? t('consolidation.cashFlow.reconciled') : t('consolidation.cashFlow.unreconciled')}
              </Tag>
            </div>
            <Table
              size="small"
              rowKey="legalEntityId"
              pagination={false}
              dataSource={cf.entities}
              columns={[
                { title: t('consolidation.cashFlow.entity'), dataIndex: 'entityCode', width: 90 },
                { title: t('consolidation.entityTable.entityName'), dataIndex: 'entityName' },
                { title: t('consolidation.cashFlow.entityNet'), dataIndex: 'netCashFlow', align: 'right', className: 'num', render: decimalText },
              ]}
            />
          </>
        )}
      </Card>

      {creating && <CreateEliminationModal period={period} onClose={() => setCreating(false)} />}
    </div>
  );
}
