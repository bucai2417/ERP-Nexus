import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Col, Form, Input, InputNumber, Modal, Row, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useState } from 'react';
import {
  ApiError,
  customFieldApi,
  masterdataApi,
  type CustomerItem,
  type CustomFieldDefinition,
  type CustomFieldObjectType,
  type MaterialItem,
  type SupplierItem,
} from '../../services/api';
import { AttachmentDrawer } from '../../components/AttachmentsPanel';
import { PERMISSIONS } from '@nexus/shared';
import { authApi } from '../../services/api';
import { Alert, Result } from 'antd';
import { statusToneStyle } from '../../theme';

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : '');
}

function editable(row: CustomerItem | SupplierItem | MaterialItem) {
  const values = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? undefined]));
  delete values.bankAccount;
  return values;
}

function renderCustomInput(def: CustomFieldDefinition) {
  if (def.fieldType === 'SELECT') {
    return <Select allowClear options={(def.options ?? []).map((o) => ({ value: o, label: o }))} />;
  }
  if (def.fieldType === 'BOOLEAN') {
    return <Select allowClear options={[{ value: true, label: '是' }, { value: false, label: '否' }]} />;
  }
  if (def.fieldType === 'DATE') return <Input type="date" />;
  return <Input maxLength={500} />;
}

function CustomFieldItems({ defs }: { defs: CustomFieldDefinition[] }) {
  if (!defs.length) return null;
  return (
    <>
      <div style={{ fontWeight: 600, margin: '4px 0 10px' }}>自定义字段</div>
      {defs.map((def) => (
        <Form.Item
          key={def.id}
          name={['customValues', def.fieldCode]}
          label={def.fieldName}
          rules={def.required ? [{ required: true, message: '必填' }] : undefined}
        >
          {renderCustomInput(def)}
        </Form.Item>
      ))}
    </>
  );
}

function formatCustomValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
}

function customFieldColumn(defs: CustomFieldDefinition[]) {
  if (!defs.length) return null;
  return {
    title: '自定义字段',
    width: 220,
    render: (_: unknown, row: { customValues?: Record<string, unknown> }) => {
      const parts = defs
        .map((def) => ({ name: def.fieldName, value: row.customValues?.[def.fieldCode] }))
        .filter((x) => x.value !== undefined && x.value !== null && x.value !== '')
        .map((x) => `${x.name}: ${formatCustomValue(x.value)}`);
      return parts.length ? parts.join('；') : '—';
    },
  };
}

function useCustomFieldDefs(objectType: CustomFieldObjectType) {
  const q = useQuery({
    queryKey: ['customfields', 'definitions', objectType],
    queryFn: () => customFieldApi.definitions(objectType),
  });
  return (q.data?.items ?? []).filter((d) => d.enabled);
}

const { Title } = Typography;

const STATUS_LABEL: Record<string, string> = { ACTIVE: '启用', DISABLED: '已停用' };
const PARTNER_TYPE_LABEL: Record<string, string> = { ENTERPRISE: '企业', INDIVIDUAL: '个人' };
const MATERIAL_TYPE_LABEL: Record<string, string> = {
  RAW: '原材料',
  SEMI_FINISHED: '半成品',
  FINISHED: '成品',
  SERVICE: '服务',
};
const TRACKING_LABEL: Record<string, string> = { NONE: '无', BATCH: '批次', SERIAL: '序列号' };
const RISK_LABEL: Record<string, string> = { LOW: '低', MEDIUM: '中', HIGH: '高' };

function StatusTag({ status }: { status: string }) {
  return (
    <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[status === 'ACTIVE' ? 'success' : 'neutral'] }}>
      {STATUS_LABEL[status] ?? status}
    </Tag>
  );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <Card size="small" styles={{ body: { padding: '14px 20px' } }}>
      <div style={{ fontSize: 13, color: '#646A73' }}>{label}</div>
      <div className="num" style={{ fontSize: 24, fontWeight: 600, marginTop: 2 }}>
        {value}
      </div>
    </Card>
  );
}

const IMPORT_TEMPLATES: Record<'customers' | 'suppliers' | 'materials', { hint: string; example: Record<string, unknown>[] }> = {
  customers: {
    hint: '粘贴 JSON 数组：每项必填 customerCode、customerName；可选 customerType(ENTERPRISE/INDIVIDUAL)、contactName、contactPhone、email、currency、creditLimit；重复编码将跳过并计入错误清单。',
    example: [
      { customerCode: 'C-IMPORT-001', customerName: '导入客户示例', customerType: 'ENTERPRISE', contactName: '张三', contactPhone: '13800000000', currency: 'CNY' },
    ],
  },
  suppliers: {
    hint: '粘贴 JSON 数组：每项必填 supplierCode、supplierName；可选 supplierType、contactName、contactPhone、email、riskLevel(LOW/MEDIUM/HIGH)。',
    example: [{ supplierCode: 'S-IMPORT-001', supplierName: '导入供应商示例', supplierType: 'ENTERPRISE', riskLevel: 'LOW' }],
  },
  materials: {
    hint: '粘贴 JSON 数组：每项必填 materialCode、materialName；可选 materialType(RAW/SEMI_FINISHED/FINISHED/SERVICE)、uomCode、trackingType(NONE/BATCH/SERIAL)、standardPrice、taxRate、shelfLifeDays。',
    example: [{ materialCode: 'M-IMPORT-001', materialName: '导入物料示例', materialType: 'RAW', uomCode: 'PCS', trackingType: 'NONE', standardPrice: '0', taxRate: '0' }],
  },
};

function ImportModal({ kind, onClose }: { kind: 'customers' | 'suppliers' | 'materials'; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const template = IMPORT_TEMPLATES[kind];
  const run = useMutation({
    mutationFn: () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('请输入合法的 JSON 数组');
      }
      if (!Array.isArray(parsed)) throw new Error('JSON 根节点必须是数组');
      return masterdataApi.importItems(kind, parsed as Record<string, unknown>[]);
    },
    onSuccess: async (res) => {
      message.success(`导入完成：成功 ${res.imported} 条，失败 ${res.failed} 条`);
      await qc.invalidateQueries({ queryKey: ['masterdata'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : '导入失败'),
  });
  return (
    <Modal open title="批量导入（期初建账模板）" width={680} okText="开始导入" confirmLoading={run.isPending} onOk={() => run.mutate()} onCancel={onClose} destroyOnHidden>
      <Alert type="info" showIcon style={{ marginBottom: 10 }} message={template.hint} />
      <Button size="small" style={{ marginBottom: 8 }} onClick={() => setText(JSON.stringify(template.example, null, 2))}>
        填入示例 JSON
      </Button>
      <Input.TextArea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="粘贴 JSON 数组" />
    </Modal>
  );
}

function CustomerTab() {
  const manage = PERMISSIONS.MASTERDATA_CUSTOMER_MANAGE;
  const { message } = App.useApp();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const canEdit = new Set(me.data?.user.permissions).has(manage);
  const qc = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<CustomerItem | null>(null);
  const [attachRow, setAttachRow] = useState<CustomerItem | null>(null);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form] = Form.useForm();

  const q = useQuery({
    queryKey: ['masterdata', 'customers', page, keyword],
    queryFn: () => masterdataApi.customers({ page, size: 20, keyword }),
  });
  const customDefs = useCustomFieldDefs('customer');
  const invalidate = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['masterdata'] }),
    qc.invalidateQueries({ queryKey: ['customfields'] }),
  ]);
  const save = useMutation({
    mutationFn: async ({ body, customValues }: { body: Record<string, unknown>; customValues: Record<string, unknown> }) => {
      const row = editing ? await masterdataApi.updateCustomer(editing.id, body) : await masterdataApi.createCustomer(body);
      if (customDefs.length > 0) {
        const cleaned = Object.fromEntries(Object.entries(customValues ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
        await customFieldApi.setValues('customer', row.id, cleaned);
      }
      return row;
    },
    onSuccess: async () => {
      message.success(editing ? '客户已更新' : '客户已创建');
      setOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ customerType: 'ENTERPRISE', currency: 'CNY', creditLimit: '0' });
    setOpen(true);
  };
  const openEdit = async (r: CustomerItem) => {
    setEditing(r);
    form.resetFields();
    let customValues: Record<string, unknown> = {};
    if (customDefs.length > 0) {
      try {
        customValues = (await customFieldApi.values('customer', r.id)).values;
      } catch {
        customValues = {};
      }
    }
    form.setFieldsValue({ ...editable(r), customValues });
    setOpen(true);
  };
  const submit = async () => {
    const values = (await form.validateFields()) as Record<string, unknown> & { customValues?: Record<string, unknown> };
    const { customValues, ...body } = values;
    save.mutate({ body, customValues: customValues ?? {} });
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search
          placeholder="搜索客户编码 / 名称"
          allowClear
          style={{ width: 260 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div style={{ flex: 1 }} />
        <Button hidden={!canEdit} onClick={() => setImportOpen(true)}>
          批量导入
        </Button>
        <Button hidden={!canEdit} type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建客户
        </Button>
      </div>
      <Table<CustomerItem>
        size="small"
        rowKey="id"
        loading={q.isLoading}
        dataSource={q.data?.items ?? []}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, onChange: setPage }}
        columns={[
          { title: '客户编码', dataIndex: 'customerCode', width: 120 },
          { title: '客户名称', dataIndex: 'customerName' },
          { title: '客户类型', dataIndex: 'customerType', width: 90, render: (v: string) => PARTNER_TYPE_LABEL[v] ?? v },
          { title: '联系人', dataIndex: 'contactName', width: 90, render: (v: string | null) => v || '—' },
          { title: '联系电话', dataIndex: 'contactPhone', width: 120, render: (v: string | null) => v || '—' },
          { title: '信用额度', dataIndex: 'creditLimit', width: 110, align: 'right', className: 'num', render: decimalText },
          { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
          ...(customFieldColumn(customDefs) ? [customFieldColumn(customDefs)!] : []),
          {
            title: '操作',
            width: 110,
            render: (_: unknown, r: CustomerItem) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setAttachRow(r)}>附件</Button>
                {canEdit && <Button size="small" type="link" onClick={() => openEdit(r)}>编辑</Button>}
              </Space>
            ),
          },
        ]}
      />
      <Modal open={open} title={editing ? '编辑客户' : '新建客户'} onOk={submit} confirmLoading={save.isPending} onCancel={() => setOpen(false)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}><Form.Item name="customerCode" label="客户编码" rules={[{ required: true, message: '必填' }]}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="customerName" label="客户名称" rules={[{ required: true, message: '必填' }]}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="customerType" label="客户类型"><Select options={Object.entries(PARTNER_TYPE_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
            <Col span={12}><Form.Item name="creditLimit" label="信用额度"><Input placeholder="如 100000" /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="contactName" label="联系人"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="contactPhone" label="联系电话"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="email" label="邮箱"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="taxNo" label="税号"><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="address" label="地址"><Input /></Form.Item>
          <CustomFieldItems defs={customDefs} />
          {editing && (
            <Form.Item name="status" label="状态">
              <Select options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
          )}
        </Form>
      </Modal>
      {importOpen && <ImportModal kind="customers" onClose={() => setImportOpen(false)} />}
      {attachRow && (
        <AttachmentDrawer
          title={`附件 · ${attachRow.customerCode} ${attachRow.customerName}`}
          entityType="customer"
          entityId={attachRow.id}
          onClose={() => setAttachRow(null)}
        />
      )}
    </div>
  );
}

function SupplierTab() {
  const manage = PERMISSIONS.MASTERDATA_SUPPLIER_MANAGE;
  const { message } = App.useApp();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const canEdit = new Set(me.data?.user.permissions).has(manage);
  const qc = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<SupplierItem | null>(null);
  const [attachRow, setAttachRow] = useState<SupplierItem | null>(null);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form] = Form.useForm();

  const q = useQuery({
    queryKey: ['masterdata', 'suppliers', page, keyword],
    queryFn: () => masterdataApi.suppliers({ page, size: 20, keyword }),
  });
  const customDefs = useCustomFieldDefs('supplier');
  const invalidate = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['masterdata'] }),
    qc.invalidateQueries({ queryKey: ['customfields'] }),
  ]);
  const save = useMutation({
    mutationFn: async ({ body, customValues }: { body: Record<string, unknown>; customValues: Record<string, unknown> }) => {
      const row = editing ? await masterdataApi.updateSupplier(editing.id, body) : await masterdataApi.createSupplier(body);
      if (customDefs.length > 0) {
        const cleaned = Object.fromEntries(Object.entries(customValues ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
        await customFieldApi.setValues('supplier', row.id, cleaned);
      }
      return row;
    },
    onSuccess: async () => {
      message.success(editing ? '供应商已更新' : '供应商已创建');
      setOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ supplierType: 'ENTERPRISE', riskLevel: 'LOW' });
    setOpen(true);
  };
  const openEdit = async (r: SupplierItem) => {
    setEditing(r);
    form.resetFields();
    let customValues: Record<string, unknown> = {};
    if (customDefs.length > 0) {
      try {
        customValues = (await customFieldApi.values('supplier', r.id)).values;
      } catch {
        customValues = {};
      }
    }
    form.setFieldsValue({ ...editable(r), customValues });
    setOpen(true);
  };
  const submit = async () => {
    const values = (await form.validateFields()) as Record<string, unknown> & { customValues?: Record<string, unknown> };
    const { customValues, ...body } = values;
    save.mutate({ body, customValues: customValues ?? {} });
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search placeholder="搜索供应商编码 / 名称" allowClear style={{ width: 260 }} onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
        <div style={{ flex: 1 }} />
        <Button hidden={!canEdit} onClick={() => setImportOpen(true)}>批量导入</Button>
        <Button hidden={!canEdit} type="primary" icon={<PlusOutlined />} onClick={openCreate}>新建供应商</Button>
      </div>
      <Table<SupplierItem>
        size="small" rowKey="id" loading={q.isLoading} dataSource={q.data?.items ?? []}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, onChange: setPage }}
        columns={[
          { title: '供应商编码', dataIndex: 'supplierCode', width: 120 },
          { title: '供应商名称', dataIndex: 'supplierName' },
          { title: '类型', dataIndex: 'supplierType', width: 80, render: (v: string) => PARTNER_TYPE_LABEL[v] ?? v },
          { title: '联系人', dataIndex: 'contactName', width: 90, render: (v: string | null) => v || '—' },
          { title: '联系电话', dataIndex: 'contactPhone', width: 120, render: (v: string | null) => v || '—' },
          { title: '风险等级', dataIndex: 'riskLevel', width: 80, render: (v: string) => RISK_LABEL[v] ?? v },
          { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
          ...(customFieldColumn(customDefs) ? [customFieldColumn(customDefs)!] : []),
          {
            title: '操作',
            width: 110,
            render: (_: unknown, r: SupplierItem) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setAttachRow(r)}>附件</Button>
                {canEdit && <Button size="small" type="link" onClick={() => openEdit(r)}>编辑</Button>}
              </Space>
            ),
          },
        ]}
      />
      <Modal open={open} title={editing ? '编辑供应商' : '新建供应商'} onOk={submit} confirmLoading={save.isPending} onCancel={() => setOpen(false)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}><Form.Item name="supplierCode" label="供应商编码" rules={[{ required: true, message: '必填' }]}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="supplierName" label="供应商名称" rules={[{ required: true, message: '必填' }]}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="supplierType" label="类型"><Select options={Object.entries(PARTNER_TYPE_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
            <Col span={12}><Form.Item name="riskLevel" label="风险等级"><Select options={Object.entries(RISK_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="contactName" label="联系人"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="contactPhone" label="联系电话"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="email" label="邮箱"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="taxNo" label="税号"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="bankName" label="开户行"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="bankAccount" label="银行账号"><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="address" label="地址"><Input /></Form.Item>
          <CustomFieldItems defs={customDefs} />
          {editing && <Form.Item name="status" label="状态"><Select options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item>}
        </Form>
      </Modal>
      {importOpen && <ImportModal kind="suppliers" onClose={() => setImportOpen(false)} />}
      {attachRow && (
        <AttachmentDrawer
          title={`附件 · ${attachRow.supplierCode} ${attachRow.supplierName}`}
          entityType="supplier"
          entityId={attachRow.id}
          onClose={() => setAttachRow(null)}
        />
      )}
    </div>
  );
}

function MaterialTab() {
  const manage = PERMISSIONS.MASTERDATA_MATERIAL_MANAGE;
  const { message } = App.useApp();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const canEdit = new Set(me.data?.user.permissions).has(manage);
  const qc = useQueryClient();
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<MaterialItem | null>(null);
  const [attachRow, setAttachRow] = useState<MaterialItem | null>(null);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form] = Form.useForm();

  const q = useQuery({
    queryKey: ['masterdata', 'materials', page, keyword],
    queryFn: () => masterdataApi.materials({ page, size: 20, keyword }),
  });
  const customDefs = useCustomFieldDefs('material');
  const invalidate = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['masterdata'] }),
    qc.invalidateQueries({ queryKey: ['customfields'] }),
  ]);
  const save = useMutation({
    mutationFn: async ({ body, customValues }: { body: Record<string, unknown>; customValues: Record<string, unknown> }) => {
      const row = editing ? await masterdataApi.updateMaterial(editing.id, body) : await masterdataApi.createMaterial(body);
      if (customDefs.length > 0) {
        const cleaned = Object.fromEntries(Object.entries(customValues ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
        await customFieldApi.setValues('material', row.id, cleaned);
      }
      return row;
    },
    onSuccess: async () => {
      message.success(editing ? '物料已更新' : '物料已创建');
      setOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ materialType: 'RAW', uomCode: 'PCS', trackingType: 'NONE', standardPrice: '0', taxRate: '0' });
    setOpen(true);
  };
  const openEdit = async (r: MaterialItem) => {
    setEditing(r);
    form.resetFields();
    let customValues: Record<string, unknown> = {};
    if (customDefs.length > 0) {
      try {
        customValues = (await customFieldApi.values('material', r.id)).values;
      } catch {
        customValues = {};
      }
    }
    form.setFieldsValue({ ...editable(r), customValues });
    setOpen(true);
  };
  const submit = async () => {
    const values = (await form.validateFields()) as Record<string, unknown> & { customValues?: Record<string, unknown> };
    const { customValues, ...body } = values;
    save.mutate({ body, customValues: customValues ?? {} });
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search placeholder="搜索物料编码 / 名称" allowClear style={{ width: 260 }} onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
        <div style={{ flex: 1 }} />
        <Button hidden={!canEdit} onClick={() => setImportOpen(true)}>批量导入</Button>
        <Button hidden={!canEdit} type="primary" icon={<PlusOutlined />} onClick={openCreate}>新建物料</Button>
      </div>
      <Table<MaterialItem>
        size="small" rowKey="id" loading={q.isLoading} dataSource={q.data?.items ?? []}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, onChange: setPage }}
        columns={[
          { title: '物料编码', dataIndex: 'materialCode', width: 110 },
          { title: '物料名称', dataIndex: 'materialName' },
          { title: '类型', dataIndex: 'materialType', width: 90, render: (v: string) => MATERIAL_TYPE_LABEL[v] ?? v },
          { title: '规格', dataIndex: 'spec', width: 120, render: (v: string | null) => v || '—' },
          { title: '单位', dataIndex: 'uomCode', width: 60 },
          { title: '标准价', dataIndex: 'standardPrice', width: 100, align: 'right', className: 'num', render: decimalText },
          { title: '状态', dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
          ...(customFieldColumn(customDefs) ? [customFieldColumn(customDefs)!] : []),
          {
            title: '操作',
            width: 110,
            render: (_: unknown, r: MaterialItem) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setAttachRow(r)}>附件</Button>
                {canEdit && <Button size="small" type="link" onClick={() => openEdit(r)}>编辑</Button>}
              </Space>
            ),
          },
        ]}
      />
      <Modal open={open} title={editing ? '编辑物料' : '新建物料'} onOk={submit} confirmLoading={save.isPending} onCancel={() => setOpen(false)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}><Form.Item name="materialCode" label="物料编码" rules={[{ required: true, message: '必填' }]}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="materialName" label="物料名称" rules={[{ required: true, message: '必填' }]}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="materialType" label="物料类型"><Select options={Object.entries(MATERIAL_TYPE_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
            <Col span={8}><Form.Item name="uomCode" label="单位"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="trackingType" label="追踪方式"><Select options={Object.entries(TRACKING_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="spec" label="规格"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="category" label="分类"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="standardPrice" label="标准价"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="taxRate" label="税率"><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="shelfLifeDays" label="保质期（天）"><InputNumber style={{ width: '100%' }} min={0} /></Form.Item></Col>
          </Row>
          <Form.Item name="remark" label="备注"><Input.TextArea rows={2} /></Form.Item>
          <CustomFieldItems defs={customDefs} />
          {editing && <Form.Item name="status" label="状态"><Select options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} /></Form.Item>}
        </Form>
      </Modal>
      {importOpen && <ImportModal kind="materials" onClose={() => setImportOpen(false)} />}
      {attachRow && (
        <AttachmentDrawer
          title={`附件 · ${attachRow.materialCode} ${attachRow.materialName}`}
          entityType="material"
          entityId={attachRow.id}
          onClose={() => setAttachRow(null)}
        />
      )}
    </div>
  );
}

export function MasterDataPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const rights = new Set(me.data?.user.permissions);
  const customer = rights.has(PERMISSIONS.MASTERDATA_CUSTOMER_VIEW);
  const supplier = rights.has(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW);
  const material = rights.has(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const c = useQuery({ queryKey: ['masterdata', 'customers', 'count'], queryFn: () => masterdataApi.customers({ size: 1 }), enabled: customer });
  const s = useQuery({ queryKey: ['masterdata', 'suppliers', 'count'], queryFn: () => masterdataApi.suppliers({ size: 1 }), enabled: supplier });
  const m = useQuery({ queryKey: ['masterdata', 'materials', 'count'], queryFn: () => masterdataApi.materials({ size: 1 }), enabled: material });
  const tabs = [
    { key: 'customers', label: '客户', children: <CustomerTab />, allowed: customer, total: c.data?.total },
    { key: 'suppliers', label: '供应商', children: <SupplierTab />, allowed: supplier, total: s.data?.total },
    { key: 'materials', label: '物料', children: <MaterialTab />, allowed: material, total: m.data?.total },
  ].filter(t => t.allowed);
  if (!tabs.length) return <Result status="403" title="没有主数据查看权限" />;
  return <div>
    <div className="nx-heading"><Title level={4}>主数据中心</Title></div>
    <Row gutter={[16, 12]} style={{ marginBottom: 16 }}>
      {tabs.map(t => <Col span={24 / tabs.length} key={t.key}><StatCard label={`${t.label}总数`} value={t.total ?? '—'} /></Col>)}
    </Row>
    <Card size="small" className="nx-table"><Tabs items={tabs.map(({ key, label, children }) => ({ key, label, children }))} /></Card>
  </div>;
}
