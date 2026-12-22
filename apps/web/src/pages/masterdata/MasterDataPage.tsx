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
import { useI18n } from '../../i18n';

type Translate = (key: string, params?: Record<string, string | number>) => string;
const PARTNER_TYPES = ['ENTERPRISE', 'INDIVIDUAL'] as const;
const MATERIAL_TYPES = ['RAW', 'SEMI_FINISHED', 'FINISHED', 'SERVICE'] as const;
const TRACKING_TYPES = ['NONE', 'BATCH', 'SERIAL'] as const;
const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const;
const STATUS_CODES = ['ACTIVE', 'DISABLED'] as const;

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

function renderCustomInput(def: CustomFieldDefinition, t: Translate) {
  if (def.fieldType === 'SELECT') {
    return <Select allowClear options={(def.options ?? []).map((o) => ({ value: o, label: o }))} />;
  }
  if (def.fieldType === 'BOOLEAN') {
    return <Select allowClear options={[{ value: true, label: t('masterdata.yes') }, { value: false, label: t('masterdata.no') }]} />;
  }
  if (def.fieldType === 'DATE') return <Input type="date" />;
  return <Input maxLength={500} />;
}

function CustomFieldItems({ defs }: { defs: CustomFieldDefinition[] }) {
  const { t } = useI18n();
  if (!defs.length) return null;
  return (
    <>
      <div style={{ fontWeight: 600, margin: '4px 0 10px' }}>{t('masterdata.customFields')}</div>
      {defs.map((def) => (
        <Form.Item
          key={def.id}
          name={['customValues', def.fieldCode]}
          label={def.fieldName}
          rules={def.required ? [{ required: true, message: t('masterdata.required') }] : undefined}
        >
          {renderCustomInput(def, t)}
        </Form.Item>
      ))}
    </>
  );
}

function formatCustomValue(value: unknown, t: Translate): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? t('masterdata.yes') : t('masterdata.no');
  return String(value);
}

function customFieldColumn(defs: CustomFieldDefinition[], t: Translate) {
  if (!defs.length) return null;
  return {
    title: t('masterdata.customFields'),
    width: 220,
    render: (_: unknown, row: { customValues?: Record<string, unknown> }) => {
      const parts = defs
        .map((def) => ({ name: def.fieldName, value: row.customValues?.[def.fieldCode] }))
        .filter((x) => x.value !== undefined && x.value !== null && x.value !== '')
        .map((x) => `${x.name}: ${formatCustomValue(x.value, t)}`);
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


function StatusTag({ status }: { status: string }) {
  const { t } = useI18n();
  return (
    <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[status === 'ACTIVE' ? 'success' : 'neutral'] }}>
      {t(`masterdata.status.${status}`)}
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

function importTemplates(t: Translate): Record<'customers' | 'suppliers' | 'materials', { hint: string; example: Record<string, unknown>[] }> {
  return {
  customers: {
    hint: t('masterdata.import.hint.customers'),
    example: [
      { customerCode: 'C-IMPORT-001', customerName: '导入客户示例', customerType: 'ENTERPRISE', contactName: '张三', contactPhone: '13800000000', currency: 'CNY' },
    ],
  },
  suppliers: {
    hint: t('masterdata.import.hint.suppliers'),
    example: [{ supplierCode: 'S-IMPORT-001', supplierName: '导入供应商示例', supplierType: 'ENTERPRISE', riskLevel: 'LOW' }],
  },
  materials: {
    hint: t('masterdata.import.hint.materials'),
    example: [{ materialCode: 'M-IMPORT-001', materialName: '导入物料示例', materialType: 'RAW', uomCode: 'PCS', trackingType: 'NONE', standardPrice: '0', taxRate: '0' }],
  },
  };
}

function ImportModal({ kind, onClose }: { kind: 'customers' | 'suppliers' | 'materials'; onClose: () => void }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const template = importTemplates(t)[kind];
  const run = useMutation({
    mutationFn: () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(t('masterdata.import.badJson'));
      }
      if (!Array.isArray(parsed)) throw new Error(t('masterdata.import.notArray'));
      return masterdataApi.importItems(kind, parsed as Record<string, unknown>[]);
    },
    onSuccess: async (res) => {
      message.success(t('masterdata.import.success', { imported: res.imported, failed: res.failed }));
      await qc.invalidateQueries({ queryKey: ['masterdata'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof Error ? err.message : t('masterdata.import.failed')),
  });
  return (
    <Modal open title={t('masterdata.import.title')} width={680} okText={t('masterdata.import.ok')} confirmLoading={run.isPending} onOk={() => run.mutate()} onCancel={onClose} destroyOnHidden>
      <Alert type="info" showIcon style={{ marginBottom: 10 }} message={template.hint} />
      <Button size="small" style={{ marginBottom: 8 }} onClick={() => setText(JSON.stringify(template.example, null, 2))}>
        {t('masterdata.import.fillExample')}
      </Button>
      <Input.TextArea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('masterdata.import.placeholder')} />
    </Modal>
  );
}

function CustomerTab() {
  const { t } = useI18n();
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
      message.success(editing ? t('masterdata.customer.updated') : t('masterdata.customer.created'));
      setOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('masterdata.common.saveFailed')),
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
          placeholder={t('masterdata.customer.search')}
          allowClear
          style={{ width: 260 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div style={{ flex: 1 }} />
        <Button hidden={!canEdit} onClick={() => setImportOpen(true)}>
          {t('masterdata.common.import')}
        </Button>
        <Button hidden={!canEdit} type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          {t('masterdata.customer.new')}
        </Button>
      </div>
      <Table<CustomerItem>
        size="small"
        rowKey="id"
        loading={q.isLoading}
        dataSource={q.data?.items ?? []}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, onChange: setPage }}
        columns={[
          { title: t('masterdata.customer.code'), dataIndex: 'customerCode', width: 120 },
          { title: t('masterdata.customer.name'), dataIndex: 'customerName' },
          { title: t('masterdata.customer.type'), dataIndex: 'customerType', width: 90, render: (v: string) => t(`masterdata.partnerType.${v}`) },
          { title: t('masterdata.common.contact'), dataIndex: 'contactName', width: 90, render: (v: string | null) => v || '—' },
          { title: t('masterdata.common.phone'), dataIndex: 'contactPhone', width: 120, render: (v: string | null) => v || '—' },
          { title: t('masterdata.customer.creditLimit'), dataIndex: 'creditLimit', width: 110, align: 'right', className: 'num', render: decimalText },
          { title: t('masterdata.common.status'), dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
          ...(customFieldColumn(customDefs, t) ? [customFieldColumn(customDefs, t)!] : []),
          {
            title: t('masterdata.common.actions'),
            width: 110,
            render: (_: unknown, r: CustomerItem) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setAttachRow(r)}>{t('masterdata.common.attach')}</Button>
                {canEdit && <Button size="small" type="link" onClick={() => openEdit(r)}>{t('masterdata.common.edit')}</Button>}
              </Space>
            ),
          },
        ]}
      />
      <Modal open={open} title={editing ? t('masterdata.customer.modalEdit') : t('masterdata.customer.modalNew')} onOk={submit} confirmLoading={save.isPending} onCancel={() => setOpen(false)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}><Form.Item name="customerCode" label={t('masterdata.customer.code')} rules={[{ required: true, message: t('masterdata.required') }]}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="customerName" label={t('masterdata.customer.name')} rules={[{ required: true, message: t('masterdata.required') }]}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="customerType" label={t('masterdata.customer.type')}><Select options={PARTNER_TYPES.map((value) => ({ value, label: t(`masterdata.partnerType.${value}`) }))} /></Form.Item></Col>
            <Col span={12}><Form.Item name="creditLimit" label={t('masterdata.customer.creditLimit')}><Input placeholder={t('masterdata.customer.creditLimitPlaceholder')} /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="contactName" label={t('masterdata.common.contact')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="contactPhone" label={t('masterdata.common.phone')}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="email" label={t('masterdata.common.email')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="taxNo" label={t('masterdata.common.taxNo')}><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="address" label={t('masterdata.common.address')}><Input /></Form.Item>
          <CustomFieldItems defs={customDefs} />
          {editing && (
            <Form.Item name="status" label={t('masterdata.common.status')}>
              <Select options={STATUS_CODES.map((value) => ({ value, label: t(`masterdata.status.${value}`) }))} />
            </Form.Item>
          )}
        </Form>
      </Modal>
      {importOpen && <ImportModal kind="customers" onClose={() => setImportOpen(false)} />}
      {attachRow && (
        <AttachmentDrawer
          title={t('masterdata.attach.title', { code: attachRow.customerCode, name: attachRow.customerName })}
          entityType="customer"
          entityId={attachRow.id}
          onClose={() => setAttachRow(null)}
        />
      )}
    </div>
  );
}

function SupplierTab() {
  const { t } = useI18n();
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
      message.success(editing ? t('masterdata.supplier.updated') : t('masterdata.supplier.created'));
      setOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('masterdata.common.saveFailed')),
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
        <Input.Search placeholder={t('masterdata.supplier.search')} allowClear style={{ width: 260 }} onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
        <div style={{ flex: 1 }} />
        <Button hidden={!canEdit} onClick={() => setImportOpen(true)}>{t('masterdata.common.import')}</Button>
        <Button hidden={!canEdit} type="primary" icon={<PlusOutlined />} onClick={openCreate}>{t('masterdata.supplier.new')}</Button>
      </div>
      <Table<SupplierItem>
        size="small" rowKey="id" loading={q.isLoading} dataSource={q.data?.items ?? []}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, onChange: setPage }}
        columns={[
          { title: t('masterdata.supplier.code'), dataIndex: 'supplierCode', width: 120 },
          { title: t('masterdata.supplier.name'), dataIndex: 'supplierName' },
          { title: t('masterdata.supplier.type'), dataIndex: 'supplierType', width: 80, render: (v: string) => t(`masterdata.partnerType.${v}`) },
          { title: t('masterdata.common.contact'), dataIndex: 'contactName', width: 90, render: (v: string | null) => v || '—' },
          { title: t('masterdata.common.phone'), dataIndex: 'contactPhone', width: 120, render: (v: string | null) => v || '—' },
          { title: t('masterdata.supplier.risk'), dataIndex: 'riskLevel', width: 80, render: (v: string) => t(`masterdata.risk.${v}`) },
          { title: t('masterdata.common.status'), dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
          ...(customFieldColumn(customDefs, t) ? [customFieldColumn(customDefs, t)!] : []),
          {
            title: t('masterdata.common.actions'),
            width: 110,
            render: (_: unknown, r: SupplierItem) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setAttachRow(r)}>{t('masterdata.common.attach')}</Button>
                {canEdit && <Button size="small" type="link" onClick={() => openEdit(r)}>{t('masterdata.common.edit')}</Button>}
              </Space>
            ),
          },
        ]}
      />
      <Modal open={open} title={editing ? t('masterdata.supplier.modalEdit') : t('masterdata.supplier.modalNew')} onOk={submit} confirmLoading={save.isPending} onCancel={() => setOpen(false)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}><Form.Item name="supplierCode" label={t('masterdata.supplier.code')} rules={[{ required: true, message: t('masterdata.required') }]}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="supplierName" label={t('masterdata.supplier.name')} rules={[{ required: true, message: t('masterdata.required') }]}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="supplierType" label={t('masterdata.supplier.type')}><Select options={PARTNER_TYPES.map((value) => ({ value, label: t(`masterdata.partnerType.${value}`) }))} /></Form.Item></Col>
            <Col span={12}><Form.Item name="riskLevel" label={t('masterdata.supplier.risk')}><Select options={RISK_LEVELS.map((value) => ({ value, label: t(`masterdata.risk.${value}`) }))} /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="contactName" label={t('masterdata.common.contact')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="contactPhone" label={t('masterdata.common.phone')}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="email" label={t('masterdata.common.email')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="taxNo" label={t('masterdata.common.taxNo')}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="bankName" label={t('masterdata.supplier.bankName')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="bankAccount" label={t('masterdata.supplier.bankAccount')}><Input /></Form.Item></Col>
          </Row>
          <Form.Item name="address" label={t('masterdata.common.address')}><Input /></Form.Item>
          <CustomFieldItems defs={customDefs} />
          {editing && <Form.Item name="status" label={t('masterdata.common.status')}><Select options={STATUS_CODES.map((value) => ({ value, label: t(`masterdata.status.${value}`) }))} /></Form.Item>}
        </Form>
      </Modal>
      {importOpen && <ImportModal kind="suppliers" onClose={() => setImportOpen(false)} />}
      {attachRow && (
        <AttachmentDrawer
          title={t('masterdata.attach.title', { code: attachRow.supplierCode, name: attachRow.supplierName })}
          entityType="supplier"
          entityId={attachRow.id}
          onClose={() => setAttachRow(null)}
        />
      )}
    </div>
  );
}

function MaterialTab() {
  const { t } = useI18n();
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
      message.success(editing ? t('masterdata.material.updated') : t('masterdata.material.created'));
      setOpen(false);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('masterdata.common.saveFailed')),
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
        <Input.Search placeholder={t('masterdata.material.search')} allowClear style={{ width: 260 }} onSearch={(v) => { setPage(1); setKeyword(v.trim()); }} />
        <div style={{ flex: 1 }} />
        <Button hidden={!canEdit} onClick={() => setImportOpen(true)}>{t('masterdata.common.import')}</Button>
        <Button hidden={!canEdit} type="primary" icon={<PlusOutlined />} onClick={openCreate}>{t('masterdata.material.new')}</Button>
      </div>
      <Table<MaterialItem>
        size="small" rowKey="id" loading={q.isLoading} dataSource={q.data?.items ?? []}
        pagination={{ current: page, pageSize: 20, total: q.data?.total ?? 0, onChange: setPage }}
        columns={[
          { title: t('masterdata.material.code'), dataIndex: 'materialCode', width: 110 },
          { title: t('masterdata.material.name'), dataIndex: 'materialName' },
          { title: t('masterdata.material.type'), dataIndex: 'materialType', width: 90, render: (v: string) => t(`masterdata.materialType.${v}`) },
          { title: t('masterdata.material.spec'), dataIndex: 'spec', width: 120, render: (v: string | null) => v || '—' },
          { title: t('masterdata.material.unit'), dataIndex: 'uomCode', width: 60 },
          { title: t('masterdata.material.price'), dataIndex: 'standardPrice', width: 100, align: 'right', className: 'num', render: decimalText },
          { title: t('masterdata.common.status'), dataIndex: 'status', width: 80, render: (v: string) => <StatusTag status={v} /> },
          ...(customFieldColumn(customDefs, t) ? [customFieldColumn(customDefs, t)!] : []),
          {
            title: t('masterdata.common.actions'),
            width: 110,
            render: (_: unknown, r: MaterialItem) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setAttachRow(r)}>{t('masterdata.common.attach')}</Button>
                {canEdit && <Button size="small" type="link" onClick={() => openEdit(r)}>{t('masterdata.common.edit')}</Button>}
              </Space>
            ),
          },
        ]}
      />
      <Modal open={open} title={editing ? t('masterdata.material.modalEdit') : t('masterdata.material.modalNew')} onOk={submit} confirmLoading={save.isPending} onCancel={() => setOpen(false)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col span={12}><Form.Item name="materialCode" label={t('masterdata.material.code')} rules={[{ required: true, message: t('masterdata.required') }]}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="materialName" label={t('masterdata.material.name')} rules={[{ required: true, message: t('masterdata.required') }]}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="materialType" label={t('masterdata.material.materialType')}><Select options={MATERIAL_TYPES.map((value) => ({ value, label: t(`masterdata.materialType.${value}`) }))} /></Form.Item></Col>
            <Col span={8}><Form.Item name="uomCode" label={t('masterdata.material.unit')}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="trackingType" label={t('masterdata.material.tracking')}><Select options={TRACKING_TYPES.map((value) => ({ value, label: t(`masterdata.tracking.${value}`) }))} /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item name="spec" label={t('masterdata.material.spec')}><Input /></Form.Item></Col>
            <Col span={12}><Form.Item name="category" label={t('masterdata.material.category')}><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={8}><Form.Item name="standardPrice" label={t('masterdata.material.price')}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="taxRate" label={t('masterdata.material.taxRate')}><Input /></Form.Item></Col>
            <Col span={8}><Form.Item name="shelfLifeDays" label={t('masterdata.material.shelfLife')}><InputNumber style={{ width: '100%' }} min={0} /></Form.Item></Col>
          </Row>
          <Form.Item name="remark" label={t('common.remark')}><Input.TextArea rows={2} /></Form.Item>
          <CustomFieldItems defs={customDefs} />
          {editing && <Form.Item name="status" label={t('masterdata.common.status')}><Select options={STATUS_CODES.map((value) => ({ value, label: t(`masterdata.status.${value}`) }))} /></Form.Item>}
        </Form>
      </Modal>
      {importOpen && <ImportModal kind="materials" onClose={() => setImportOpen(false)} />}
      {attachRow && (
        <AttachmentDrawer
          title={t('masterdata.attach.title', { code: attachRow.materialCode, name: attachRow.materialName })}
          entityType="material"
          entityId={attachRow.id}
          onClose={() => setAttachRow(null)}
        />
      )}
    </div>
  );
}

export function MasterDataPage() {
  const { t } = useI18n();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const rights = new Set(me.data?.user.permissions);
  const customer = rights.has(PERMISSIONS.MASTERDATA_CUSTOMER_VIEW);
  const supplier = rights.has(PERMISSIONS.MASTERDATA_SUPPLIER_VIEW);
  const material = rights.has(PERMISSIONS.MASTERDATA_MATERIAL_VIEW);
  const c = useQuery({ queryKey: ['masterdata', 'customers', 'count'], queryFn: () => masterdataApi.customers({ size: 1 }), enabled: customer });
  const s = useQuery({ queryKey: ['masterdata', 'suppliers', 'count'], queryFn: () => masterdataApi.suppliers({ size: 1 }), enabled: supplier });
  const m = useQuery({ queryKey: ['masterdata', 'materials', 'count'], queryFn: () => masterdataApi.materials({ size: 1 }), enabled: material });
  const tabs = [
    { key: 'customers', label: t('masterdata.tab.customers'), children: <CustomerTab />, allowed: customer, total: c.data?.total },
    { key: 'suppliers', label: t('masterdata.tab.suppliers'), children: <SupplierTab />, allowed: supplier, total: s.data?.total },
    { key: 'materials', label: t('masterdata.tab.materials'), children: <MaterialTab />, allowed: material, total: m.data?.total },
  ].filter((tab) => tab.allowed);
  if (!tabs.length) return <Result status="403" title={t('masterdata.noPermission')} />;
  return <div>
    <div className="nx-heading"><Title level={4}>{t('masterdata.title')}</Title></div>
    <Row gutter={[16, 12]} style={{ marginBottom: 16 }}>
      {tabs.map((tab) => <Col span={24 / tabs.length} key={tab.key}><StatCard label={t('masterdata.tabTotal', { label: tab.label })} value={tab.total ?? '—'} /></Col>)}
    </Row>
    <Card size="small" className="nx-table"><Tabs items={tabs.map(({ key, label, children }) => ({ key, label, children }))} /></Card>
  </div>;
}
