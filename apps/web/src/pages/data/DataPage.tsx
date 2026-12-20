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

const EXPORT_OPTIONS: { key: string; label: string; need: string; desc: string }[] = [
  { key: 'customers', label: '客户', need: PERMISSIONS.MASTERDATA_CUSTOMER_VIEW, desc: '客户编码、名称、联系人、信用额度' },
  { key: 'suppliers', label: '供应商', need: PERMISSIONS.MASTERDATA_SUPPLIER_VIEW, desc: '供应商编码、名称、联系人、风险等级' },
  { key: 'materials', label: '物料', need: PERMISSIONS.MASTERDATA_MATERIAL_VIEW, desc: '物料编码、名称、类型、规格、标准价' },
  { key: 'sales-orders', label: '销售订单', need: PERMISSIONS.SALES_ORDER_VIEW, desc: '订单号、客户、状态、金额（遵循部门数据范围）' },
  { key: 'purchase-orders', label: '采购订单', need: PERMISSIONS.PURCHASE_ORDER_VIEW, desc: '订单号、供应商、状态、金额（遵循部门数据范围）' },
  { key: 'inventory-balances', label: '库存余额', need: PERMISSIONS.INVENTORY_STOCK_VIEW, desc: '仓库、物料、结存、预留数量' },
  { key: 'journal-entries', label: '记账凭证', need: PERMISSIONS.FINANCE_LEDGER_VIEW, desc: '凭证号、日期、摘要、借贷合计' },
];

const TARGET_LABEL: Record<string, string> = { customers: '客户主数据', suppliers: '供应商主数据', materials: '物料主数据' };
const SOURCE_TYPE_LABEL: Record<string, string> = { REST_JSON: 'REST JSON 接口', CSV_URL: 'CSV 文件地址' };
const AUTH_LABEL: Record<string, string> = { NONE: '无需认证', API_KEY: 'API Key', BEARER: 'Bearer Token' };

function SourceModal({ source, onClose }: { source: DataSourceItem | null | undefined; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const body = { ...values, authToken: values.authToken ? String(values.authToken) : undefined };
      return source ? dataApi.updateSource(source.id, body) : dataApi.createSource({ ...body, authToken: body.authToken ?? '' });
    },
    onSuccess: async (row) => {
      message.success(source ? `数据源 ${row.name} 已更新` : `数据源 ${row.code} 已创建`);
      await qc.invalidateQueries({ queryKey: ['data'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });
  const handleOk = async () => {
    const values = await form.validateFields();
    if (source) delete values.code;
    save.mutate(values);
  };
  return (
    <Modal
      open
      title={source ? `编辑数据源 · ${source.code}` : '新建数据源'}
      width={640}
      okText="保存"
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
            <Form.Item name="code" label="数据源编码" rules={[{ required: true, message: '必填' }, { pattern: /^[A-Za-z0-9_-]+$/, message: '仅字母数字下划线连字符' }]}>
              <Input placeholder="如 ERP-CUSTOMERS" disabled={Boolean(source)} maxLength={50} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true, message: '必填' }]}>
              <Input maxLength={100} placeholder="如 外部 CRM 客户接口" />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ width: 190 }}>
            <Form.Item name="sourceType" label="数据格式" rules={[{ required: true }]}>
              <Select options={Object.entries(SOURCE_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 260 }}>
            <Form.Item
              name="url"
              label="数据地址"
              rules={[{ required: true, message: '必填' }, { type: 'url', message: '请输入合法 URL' }, { pattern: /^https?:\/\//i, message: '仅支持 http/https' }]}
            >
              <Input placeholder="https://example.com/api/customers" maxLength={500} />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} wrap>
          <div style={{ width: 190 }}>
            <Form.Item name="targetKind" label="导入目标" rules={[{ required: true }]}>
              <Select options={Object.entries(TARGET_LABEL).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
          </div>
          <div style={{ width: 160 }}>
            <Form.Item name="authType" label="认证方式" rules={[{ required: true }]}>
              <Select options={Object.entries(AUTH_LABEL).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Form.Item
              name="authToken"
              label="令牌 / 密钥"
              extra={source?.hasToken ? '已保存令牌，留空保持不变；填写则覆盖。' : '认证方式非“无需认证”时填写；保存后不再回显。'}
            >
              <Input.Password placeholder="可选" maxLength={500} autoComplete="new-password" />
            </Form.Item>
          </div>
        </Flex>
        <Flex gap={12} align="center" wrap>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
          <div style={{ flex: 1, minWidth: 220 }}>
            <Form.Item name="remark" label="备注">
              <Input maxLength={1000} placeholder="可选" />
            </Form.Item>
          </div>
        </Flex>
      </Form>
    </Modal>
  );
}

function RunsModal({ source, onClose }: { source: DataSourceItem; onClose: () => void }) {
  const runs = useQuery({ queryKey: ['data', 'runs', source.id], queryFn: () => dataApi.runs(source.id) });
  return (
    <Modal open title={`运行日志 · ${source.name}`} width={760} footer={null} onCancel={onClose} destroyOnHidden>
      <Table<DataSourceRunItem>
        size="small"
        rowKey="id"
        loading={runs.isLoading}
        dataSource={runs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: '暂无同步记录' }}
        columns={[
          { title: '时间', dataIndex: 'createdAt', width: 170, render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }) },
          {
            title: '状态',
            dataIndex: 'status',
            width: 90,
            render: (v: string) => (
              <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'SUCCESS' ? 'success' : 'danger'] }}>
                {v === 'SUCCESS' ? '成功' : '失败'}
              </Tag>
            ),
          },
          { title: '抓取', dataIndex: 'fetched', width: 70, align: 'right', className: 'num' },
          { title: '导入', dataIndex: 'imported', width: 70, align: 'right', className: 'num' },
          { title: '失败', dataIndex: 'failed', width: 70, align: 'right', className: 'num' },
          { title: '信息', dataIndex: 'message', render: (v: string | null) => v || '—' },
        ]}
      />
    </Modal>
  );
}

export function DataPage() {
  const { message } = App.useApp();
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
      if (res.ok) message.success(`连接成功，获取 ${res.count ?? 0} 条数据`);
      else message.error(`连接失败：${res.error ?? '未知错误'}`);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '测试失败'),
  });
  const sync = useMutation({
    mutationFn: (id: string) => dataApi.syncSource(id),
    onSuccess: async (res) => {
      if (res.run.status === 'SUCCESS') {
        message.success(`同步完成：抓取 ${res.run.fetched} 条，导入 ${res.run.imported} 条，失败 ${res.run.failed} 条`);
      } else {
        message.error(`同步失败：${res.run.message ?? '未知错误'}`);
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['data'] }),
        qc.invalidateQueries({ queryKey: ['masterdata'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '同步失败'),
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title="没有数据管理查看权限" />;

  const doExport = async (key: string, label: string) => {
    setExporting(key);
    try {
      const filename = await downloadCsv(key);
      message.success(`已导出 ${label}：${filename}`);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : '导出失败');
    } finally {
      setExporting(null);
    }
  };

  const o = overview.data;
  const stats: { label: string; value: number | undefined }[] = [
    { label: '客户', value: o?.customers },
    { label: '供应商', value: o?.suppliers },
    { label: '物料', value: o?.materials },
    { label: '销售订单', value: o?.salesOrders },
    { label: '采购订单', value: o?.purchaseOrders },
    { label: '库存结存记录', value: o?.inventoryBalances },
    { label: '记账凭证', value: o?.journalEntries },
  ];
  const visibleExports = EXPORT_OPTIONS.filter((item) => can(item.need));

  const sourceColumns = [
    { title: '编码', dataIndex: 'code', width: 140 },
    { title: '名称', dataIndex: 'name' },
    { title: '格式', dataIndex: 'sourceType', width: 130, render: (v: string) => SOURCE_TYPE_LABEL[v] ?? v },
    { title: '导入目标', dataIndex: 'targetKind', width: 120, render: (v: string) => TARGET_LABEL[v] ?? v },
    { title: '地址', dataIndex: 'url', ellipsis: true },
    {
      title: '认证',
      dataIndex: 'authType',
      width: 120,
      render: (v: string, r: DataSourceItem) => `${AUTH_LABEL[v] ?? v}${r.hasToken ? '（已配置令牌）' : ''}`,
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 80,
      render: (v: boolean) => (
        <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v ? 'success' : 'neutral'] }}>{v ? '启用' : '停用'}</Tag>
      ),
    },
    ...(canManage
      ? [{
          title: '操作',
          width: 250,
          render: (_: unknown, r: DataSourceItem) => (
            <Space size={0}>
              <Button size="small" type="link" loading={test.isPending && test.variables === r.id} onClick={() => test.mutate(r.id)}>
                测试连接
              </Button>
              <Button size="small" type="link" loading={sync.isPending && sync.variables === r.id} onClick={() => sync.mutate(r.id)}>
                同步导入
              </Button>
              <Button size="small" type="link" onClick={() => setRunsSource(r)}>
                日志
              </Button>
              <Button size="small" type="link" onClick={() => setSourceModal(r)}>
                编辑
              </Button>
            </Space>
          ),
        }]
      : [{ title: '操作', width: 80, render: (_: unknown, r: DataSourceItem) => <Button size="small" type="link" onClick={() => setRunsSource(r)}>日志</Button> }]),
  ];

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>数据管理</Title>
          <Text type="secondary">数据概览、CSV 导出（遵循权限与数据范围并记录审计）与外部数据源对接（REST JSON / CSV 地址拉取并导入主数据）。</Text>
        </div>
      </div>

      <Card size="small">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'overview',
              label: '概览与导出',
              children: (
                <Flex vertical gap={16}>
                  <div className="nx-metrics" style={{ marginBottom: 0 }}>
                    {stats.map((s) => (
                      <div className="nx-stat" key={s.label}>
                        <div className="nx-stat-top">
                          <span className="nx-stat-label">{s.label}</span>
                        </div>
                        <div className="nx-stat-value">{s.value ?? '—'}</div>
                        <div className="nx-stat-sub">当前租户记录数</div>
                      </div>
                    ))}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <Text strong>数据导出（CSV）</Text>
                      {!canExport && <Tag bordered={false}>需要「数据导出」权限</Tag>}
                    </div>
                    <Table
                      size="small"
                      rowKey="key"
                      pagination={false}
                      dataSource={visibleExports}
                      locale={{ emptyText: '暂无可导出的实体（需要对应模块的查看权限）' }}
                      columns={[
                        { title: '实体', dataIndex: 'label', width: 140 },
                        { title: '导出字段', dataIndex: 'desc' },
                        {
                          title: '操作',
                          width: 140,
                          render: (_: unknown, r: (typeof EXPORT_OPTIONS)[number]) =>
                            canExport ? (
                              <Button
                                size="small"
                                icon={<CloudDownloadOutlined />}
                                loading={exporting === r.key}
                                onClick={() => void doExport(r.key, r.label)}
                              >
                                导出 CSV
                              </Button>
                            ) : null,
                        },
                      ]}
                    />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      导出遵循当前账号的权限与部门数据范围；每次导出写入审计日志（data.export）。
                    </Text>
                  </div>
                </Flex>
              ),
            },
            {
              key: 'sources',
              label: '数据源对接',
              children: (
                <>
                  <Flex justify="space-between" wrap gap={8} style={{ marginBottom: 12 }}>
                    <Text type="secondary">
                      配置外部 REST JSON 接口或 CSV 文件地址，拉取后按目标实体（客户 / 供应商 / 物料）逐条校验导入；令牌保存后不回显。
                    </Text>
                    {canManage && (
                      <Button type="primary" icon={<PlusOutlined />} onClick={() => setSourceModal(null)}>
                        新建数据源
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
                    locale={{ emptyText: '暂无数据源，点击「新建数据源」接入外部数据' }}
                    columns={sourceColumns}
                  />
                </>
              ),
            },
            ...(can(PERMISSIONS.BACKUP_MANAGE)
              ? [{ key: 'backup', label: '备份与恢复', children: <BackupPanel /> }]
              : []),
          ]}
        />
      </Card>

      {sourceModal !== undefined && <SourceModal source={sourceModal} onClose={() => setSourceModal(undefined)} />}
      {runsSource && <RunsModal source={runsSource} onClose={() => setRunsSource(null)} />}
    </div>
  );
}
