import { useI18n } from '../../i18n';
import { CloudDownloadOutlined, PlusOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App, Button, Card, Flex, Form, Input, Modal, Result, Select, Space, Switch, Table, Tabs, Tag, Typography,
} from 'antd';
import { useState } from 'react';
import {
  ApiError, dataApi, downloadCsv,
  type DataSourceItem, type DataSourceRunItem,
} from '../../services/api';
import { usePermissions } from '../../hooks/usePermissions';
import { statusToneStyle } from '../../theme';
import { BackupPanel } from './BackupPanel';

const { Title, Text } = Typography;

const EXPORT_OPTIONS: { key: string; labelKey: string; need: string; descKey: string }[] = [
  { key: 'customers', labelKey: 'data.export.customers', need: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW, descKey: 'data.export.customersDesc' },
  { key: 'suppliers', labelKey: 'data.export.suppliers', need: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW, descKey: 'data.export.suppliersDesc' },
  { key: 'materials', labelKey: 'data.export.materials', need: PERMISSIONS.MASTERDATA_MATERIAL_VIEW, descKey: 'data.export.materialsDesc' },
  { key: 'sales-orders', labelKey: 'data.export.salesOrders', need: PERMISSIONS.SALES_ORDER_VIEW, descKey: 'data.export.salesOrdersDesc' },
  { key: 'purchase-orders', labelKey: 'data.export.purchaseOrders', need: PERMISSIONS.PURCHASE_ORDER_VIEW, descKey: 'data.export.purchaseOrdersDesc' },
  { key: 'inventory-balances', labelKey: 'data.export.inventoryBalances', need: PERMISSIONS.INVENTORY_STOCK_VIEW, descKey: 'data.export.inventoryBalancesDesc' },
  { key: 'journal-entries', labelKey: 'data.export.journalEntries', need: PERMISSIONS.FINANCE_LEDGER_VIEW, descKey: 'data.export.journalEntriesDesc' },
];

const TARGET_CODES = ['customers', 'suppliers', 'materials'];
const SOURCE_TYPE_CODES = ['REST_JSON', 'CSV_URL'];
const AUTH_CODES = ['NONE', 'API_KEY', 'BEARER'];

function SourceModal({ source, onClose }: { source: DataSourceItem | null | undefined; onClose: () => void }) {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const body = { ...values, authToken: values.authToken ? String(values.authToken) : undefined };
      return source ? dataApi.updateSource(source.id, body) : dataApi.createSource({ ...body, authToken: body.authToken ?? '' });
    },
    onSuccess: async (row) => {
      message.success(source ? t('data.sourceUpdated', { name: row.name }) : t('data.sourceCreated', { code: row.code }));
      await qc.invalidateQueries({ queryKey: ['data'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('data.saveFailed')),
  });
  const handleOk = async () => {
    const values = await form.validateFields();
    if (source) delete values.code;
    save.mutate(values);
  };
  return (
    <Modal
      open
      title={t(source ? 'data.sourceEditTitle' : 'data.sourceNewTitle', { code: source?.code ?? '' })}
      width={640}
      okText={t('common.save')}
      confirmLoading={save.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={source ?? { sourceType: 'REST_JSON', authType: 'NONE', targetKind: 'customers', enabled: true }}
      >
        <Flex gap={12} wrap>
          <div style={{ width: 170 }}>
            <Form.Item name="code" label={t('data.sourceCode')} rules={[{ required: true, message: t('data.required') }, { pattern: /^[A-Za-z0-9_-]+$/, message: t('data.codePattern') }]}>
              <Input placeholder={t('data.codePlaceholder')} disabled={Boolean(source)} maxLength={50} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="name" label={t('data.name')} rules={[{ required: true, whitespace: true, message: t('data.required') }]}>
              <Input maxLength={100} placeholder={t('data.namePlaceholder')} />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ width: 190 }}>
            <Form.Item name="sourceType" label={t('data.sourceType')} rules={[{ required: true }]}>
              <Select options={SOURCE_TYPE_CODES.map((value) => ({ value, label: t('data.sourceType.' + value) }))} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 260 }}>
            <Form.Item
              name="url"
              label={t('data.url')}
              rules={[{ required: true, message: t('data.required') }, { type: 'url', message: t('data.urlInvalid') }, { pattern: /^https?:\/\//i, message: t('data.urlScheme') }]}
            >
              <Input placeholder="https://example.com/api/customers" maxLength={500} />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ width: 190 }}>
            <Form.Item name="targetKind" label={t('data.targetKind')} rules={[{ required: true }]}>
              <Select options={TARGET_CODES.map((value) => ({ value, label: t('data.target.' + value) }))} />
            </Form.Item>
          </div>
          <div style={{ width: 160 }}>
            <Form.Item name="authType" label={t('data.authType')} rules={[{ required: true }]}>
              <Select options={AUTH_CODES.map((value) => ({ value, label: t('data.auth.' + value) }))} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item
              name="authToken"
              label={t('data.token')}
              extra={t(source?.hasToken ? 'data.tokenSaved' : 'data.tokenHint')}
            >
              <Input.Password placeholder={t('data.optional')} maxLength={500} autoComplete="new-password" />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} align="center" wrap>
          <Form.Item name="enabled" label={t('data.enabled')} valuePropName="checked">
            <Switch />
          </Form.Item>
          <div style={{ flex: 1, minWidth: 220 }}>
            <Form.Item name="remark" label={t('common.remark')}>
              <Input maxLength={1000} placeholder={t('data.optional')} />
            </Form.Item>
          </div>
        </Flex>
      </Form>
    </Modal>
  );
}

function RunsModal({ source, onClose }: { source: DataSourceItem; onClose: () => void }) {
  const { t, locale } = useI18n();
  const runs = useQuery({ queryKey: ['data', 'runs', source.id], queryFn: () => dataApi.runs(source.id) });
  return (
    <Modal open title={t('data.runsTitle', { name: source.name })} width={760} footer={null} onCancel={onClose} destroyOnHidden>
      <Table<DataSourceRunItem>
        size="small"
        rowKey="id"
        loading={runs.isLoading}
        dataSource={runs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: t('data.noRuns') }}
        columns={[
          { title: t('data.column.time'), dataIndex: 'createdAt', width: 170, render: (v: string) => new Date(v).toLocaleString(locale, { hour12: false }) },
          {
            title: t('common.status'),
            dataIndex: 'status',
            width: 90,
            render: (v: string) => (
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'SUCCESS' ? 'success' : 'danger'] }}>
                {t(v === 'SUCCESS' ? 'data.runSuccess' : 'data.runFailed')}
              </Tag>
            ),
          },
          { title: t('data.column.fetched'), dataIndex: 'fetched', width: 70, align: 'right', className: 'num' },
          { title: t('data.column.imported'), dataIndex: 'imported', width: 70, align: 'right', className: 'num' },
          { title: t('data.column.failed'), dataIndex: 'failed', width: 70, align: 'right', className: 'num' },
          { title: t('data.column.message'), dataIndex: 'message', render: (v: string | null) => v || '—' },
        ]}
      />
    </Modal>
  );
}

export function DataPage() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const { me, can } = usePermissions();
  const canView = can(PERMISSIONS.DATA_VIEW);
  const canExport = can(PERMISSIONS.DATA_EXPORT);
  const canManage = can(PERMISSIONS.DATA_MANAGE);
  const [tab, setTab] = useState('overview');
  const [sourceModal, setSourceModal] = useState<DataSourceItem | null | undefined>(undefined);
  const [runsSource, setRunsSource] = useState<DataSourceItem | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  const overview = useQuery({ queryKey: ['data', 'overview'], queryFn: dataApi.overview, enabled: canView });
  const sources = useQuery({ queryKey: ['data', 'sources'], queryFn: dataApi.sources, enabled: canView });

  const test = useMutation({
    mutationFn: (id: string) => dataApi.testSource(id),
    onSuccess: (res) => {
      if (res.ok) message.success(t('data.testOk', { n: res.count ?? 0 }));
      else message.error(t('data.testFail', { error: res.error ?? t('data.unknownError') }));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('data.testFailed')),
  });
  const sync = useMutation({
    mutationFn: (id: string) => dataApi.syncSource(id),
    onSuccess: async (res) => {
      if (res.run.status === 'SUCCESS') {
        message.success(t('data.syncDone', { fetched: res.run.fetched, imported: res.run.imported, failed: res.run.failed }));
      } else {
        message.error(t('data.syncFail', { message: res.run.message ?? t('data.unknownError') }));
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['data'] }),
        qc.invalidateQueries({ queryKey: ['masterdata'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('data.syncFailed')),
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title={t('data.noPermission')} />;

  const doExport = async (key: string, label: string) => {
    setExporting(key);
    try {
      const filename = await downloadCsv(key);
      message.success(t('data.exported', { label, filename }));
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('data.exportFailed'));
    } finally {
      setExporting(null);
    }
  };

  const o = overview.data;
  const stats: { label: string; value: number | undefined }[] = [
    { label: t('data.stat.customers'), value: o?.customers },
    { label: t('data.stat.suppliers'), value: o?.suppliers },
    { label: t('data.stat.materials'), value: o?.materials },
    { label: t('data.stat.salesOrders'), value: o?.salesOrders },
    { label: t('data.stat.purchaseOrders'), value: o?.purchaseOrders },
    { label: t('data.stat.inventoryBalances'), value: o?.inventoryBalances },
    { label: t('data.stat.journalEntries'), value: o?.journalEntries },
  ];
  const visibleExports = EXPORT_OPTIONS.filter((item) => can(item.need));

  const sourceColumns = [
    { title: t('data.column.code'), dataIndex: 'code', width: 140 },
    { title: t('data.name'), dataIndex: 'name' },
    { title: t('data.column.format'), dataIndex: 'sourceType', width: 130, render: (v: string) => (SOURCE_TYPE_CODES.includes(v) ? t('data.sourceType.' + v) : v) },
    { title: t('data.column.target'), dataIndex: 'targetKind', width: 120, render: (v: string) => (TARGET_CODES.includes(v) ? t('data.target.' + v) : v) },
    { title: t('data.column.url'), dataIndex: 'url', ellipsis: true },
    {
      title: t('data.column.auth'),
      dataIndex: 'authType',
      width: 120,
      render: (v: string, r: DataSourceItem) => `${AUTH_CODES.includes(v) ? t('data.auth.' + v) : v}${r.hasToken ? t('data.tokenConfigured') : ''}`,
    },
    {
      title: t('common.status'),
      dataIndex: 'enabled',
      width: 80,
      render: (v: boolean) => (
        <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v ? 'success' : 'neutral'] }}>{t(v ? 'data.statusEnabled' : 'data.statusDisabled')}</Tag>
      ),
    },
    ...(canManage
      ? [{
          title: t('common.actions'),
          width: 250,
          render: (_: unknown, r: DataSourceItem) => (
            <Space size={0}>
              <Button size="small" type="link" loading={test.isPending && test.variables === r.id} onClick={() => test.mutate(r.id)}>
                {t('data.testConnection')}
              </Button>
              <Button size="small" type="link" loading={sync.isPending && sync.variables === r.id} onClick={() => sync.mutate(r.id)}>
                {t('data.syncImport')}
              </Button>
              <Button size="small" type="link" onClick={() => setRunsSource(r)}>
                {t('data.logs')}
              </Button>
              <Button size="small" type="link" onClick={() => setSourceModal(r)}>
                {t('common.edit')}
              </Button>
            </Space>
          ),
        }]
      : [{ title: t('common.actions'), width: 80, render: (_: unknown, r: DataSourceItem) => <Button size="small" type="link" onClick={() => setRunsSource(r)}>{t('data.logs')}</Button> }]),
  ];

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>{t('data.title')}</Title>
          <Text type="secondary">{t('data.subtitle')}</Text>
        </div>
      </div>

      <Card size="small">
        <Tabs className="nx-subtabs"
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'overview',
              label: t('data.tab.overview'),
              children: (
                <Flex vertical gap={16}>
                  <div className="nx-metrics" style={{ marginBottom: 0 }}>
                    {stats.map((s) => (
                      <div className="nx-stat" key={s.label}>
                        <div className="nx-stat-top">
                          <span className="nx-stat-label">{s.label}</span>
                        </div>
                        <div className="nx-stat-value">{s.value ?? '—'}</div>
                        <div className="nx-stat-sub">{t('data.statSub')}</div>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <Text strong>{t('data.exportTitle')}</Text>
                      {!canExport && <Tag bordered={false}>{t('data.needExportPermission')}</Tag>}
                    </div>
                    <Table
                      size="small"
                      rowKey="key"
                      pagination={false}
                      dataSource={visibleExports}
                      locale={{ emptyText: t('data.noExportable') }}
                      columns={[
                        { title: t('data.column.entity'), dataIndex: 'labelKey', width: 140, render: (v: string) => t(v) },
                        { title: t('data.column.fields'), dataIndex: 'descKey', render: (v: string) => t(v) },
                        {
                          title: t('common.actions'),
                          width: 140,
                          render: (_: unknown, r: (typeof EXPORT_OPTIONS)[number]) =>
                            canExport ? (
                              <Button
                                size="small"
                                icon={<CloudDownloadOutlined />}
                                loading={exporting === r.key}
                                onClick={() => void doExport(r.key, t(r.labelKey))}
                              >
                                {t('data.exportCsv')}
                              </Button>
                            ) : null,
                        },
                      ]}
                    />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {t('data.exportHint')}
                    </Text>
                  </div>
                </Flex>
              ),
            },
            {
              key: 'sources',
              label: t('data.tab.sources'),
              children: (
                <>
                  <Flex justify="space-between" wrap gap={8} style={{ marginBottom: 12 }}>
                    <Text type="secondary">
                      {t('data.sourcesHint')}
                    </Text>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setSourceModal(null)}>
                        {t('data.sourceNewTitle')}
                      </Button>
                    )}
                  </Flex>
                  <Table<DataSourceItem>
                    size="small"
                    rowKey="id"
                    loading={sources.isLoading}
                    dataSource={sources.data?.items ?? []}
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                    locale={{ emptyText: t('data.noSources') }}
                    columns={sourceColumns}
                  />
                </>
              ),
            },
            ...(can(PERMISSIONS.BACKUP_MANAGE)
              ? [{ key: 'backup', label: t('data.tab.backup'), children: <BackupPanel /> }]
              : []),
          ]}
        />
      </Card>

      {sourceModal !== undefined && <SourceModal source={sourceModal} onClose={() => setSourceModal(undefined)} />}
      {runsSource && <RunsModal source={runsSource} onClose={() => setRunsSource(null)} />}
    </div>
  );
}
