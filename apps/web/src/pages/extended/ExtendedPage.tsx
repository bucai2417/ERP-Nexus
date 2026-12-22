import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Empty, Form, Input, Modal, Popconfirm, Result, Select, Space, Spin, Table, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { AttachmentDrawer } from '../../components/AttachmentsPanel';
import { CustomFieldItems, customFieldColumn, useCustomFieldDefs } from '../../components/customFieldUi';
import {
  ApiError, authApi, crmApi, customFieldApi, extendedApi, inventoryApi, masterdataApi,
  EXTENDED_ENTITY_OBJECT_TYPE, type AssetDepreciationItem, type BomLineItem, type CustomFieldDefinition,
  type CustomFieldObjectType, type ProductionIssuePreviewLine,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { useI18n } from '../../i18n';

const { Title, Text } = Typography;

interface Option {
  value: string;
  label: string;
  tone?: string;
}
interface UiField {
  name: string;
  label: string;
  kind?: 'text' | 'textarea' | 'decimal' | 'int' | 'date' | 'select' | 'material' | 'warehouse' | 'bom';
  required?: boolean;
  options?: Option[];
  defaultValue?: string;
  hideInTable?: boolean;
  hideInForm?: boolean;
  width?: number;
}
interface UiConfig {
  title: string;
  subtitle?: string;
  entity: string;
  permission: string;
  fields: UiField[];
}

const o = (pairs: [string, string, string?][]): Option[] =>
  pairs.map(([value, label, tone]) => ({ value, label, ...(tone ? { tone } : {}) }));

const CONFIGS: Record<string, UiConfig> = {
  contracts: {
    title: '合同管理', subtitle: '登记合同并跟踪生效、完成与终止状态。', entity: 'contracts', permission: 'contract',
    fields: [
      { name: 'contractCode', label: '合同编码', required: true },
      { name: 'title', label: '合同名称', required: true },
      { name: 'partyType', label: '相对方类型', kind: 'select', options: o([['CUSTOMER', '客户'], ['SUPPLIER', '供应商']]), defaultValue: 'CUSTOMER' },
      { name: 'partyName', label: '相对方名称' },
      { name: 'amount', label: '合同金额', kind: 'decimal' },
      { name: 'startDate', label: '开始日期', kind: 'date' },
      { name: 'endDate', label: '结束日期', kind: 'date' },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'DRAFT',
        options: o([['DRAFT', '草稿', 'neutral'], ['ACTIVE', '生效中', 'success'], ['COMPLETED', '已完成', 'info'], ['TERMINATED', '已终止', 'danger']]),
      },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  projects: {
    title: '项目管理', subtitle: '管理项目周期、预算与进度。', entity: 'projects', permission: 'project',
    fields: [
      { name: 'projectCode', label: '项目编码', required: true },
      { name: 'projectName', label: '项目名称', required: true },
      { name: 'managerName', label: '负责人' },
      { name: 'startDate', label: '开始日期', kind: 'date' },
      { name: 'endDate', label: '结束日期', kind: 'date' },
      { name: 'budgetAmount', label: '预算金额', kind: 'decimal' },
      { name: 'progress', label: '进度(%)', kind: 'int' },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'PLANNING',
        options: o([['PLANNING', '规划中', 'neutral'], ['IN_PROGRESS', '进行中', 'info'], ['PAUSED', '已暂停', 'warning'], ['COMPLETED', '已完成', 'success']]),
      },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  budgets: {
    title: '预算管理', subtitle: '按年度登记预算总额与已用金额。', entity: 'budgets', permission: 'budget',
    fields: [
      { name: 'budgetCode', label: '预算编码', required: true },
      { name: 'budgetName', label: '预算名称', required: true },
      { name: 'fiscalYear', label: '预算年度', kind: 'int', required: true },
      { name: 'totalAmount', label: '预算总额', kind: 'decimal' },
      { name: 'usedAmount', label: '已用金额', kind: 'decimal' },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'DRAFT',
        options: o([['DRAFT', '草稿', 'neutral'], ['ACTIVE', '生效', 'success'], ['CLOSED', '已关闭', 'neutral']]),
      },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  inspections: {
    title: '质量检验', subtitle: '来料 / 过程 / 出货检验记录与判定。', entity: 'inspections', permission: 'quality',
    fields: [
      { name: 'inspectionNo', label: '检验单号', required: true },
      { name: 'inspectionType', label: '检验类型', kind: 'select', defaultValue: 'IQC', options: o([['IQC', '来料检验'], ['FQC', '过程检验'], ['OQC', '出货检验']]) },
      { name: 'materialName', label: '物料/产品' },
      { name: 'batchNo', label: '批次号' },
      { name: 'quantity', label: '送检数量', kind: 'decimal' },
      { name: 'qualifiedQty', label: '合格数量', kind: 'decimal' },
      {
        name: 'result', label: '判定', kind: 'select', defaultValue: 'PENDING',
        options: o([['PENDING', '待判定', 'neutral'], ['PASS', '合格', 'success'], ['FAIL', '不合格', 'danger'], ['CONCESSION', '让步接收', 'warning']]),
      },
      { name: 'inspectorName', label: '检验员' },
      { name: 'inspectedDate', label: '检验日期', kind: 'date' },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  assets: {
    title: '固定资产', subtitle: '资产卡片登记、使用状态与保管信息。', entity: 'assets', permission: 'asset',
    fields: [
      { name: 'assetCode', label: '资产编码', required: true },
      { name: 'assetName', label: '资产名称', required: true },
      { name: 'category', label: '类别' },
      { name: 'originalValue', label: '原值', kind: 'decimal' },
      { name: 'usefulLifeMonths', label: '使用月数', kind: 'int' },
      { name: 'purchaseDate', label: '购置日期', kind: 'date' },
      { name: 'department', label: '使用部门' },
      { name: 'custodian', label: '保管人' },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'IN_USE',
        options: o([['IN_USE', '在用', 'success'], ['IDLE', '闲置', 'warning'], ['DISPOSED', '已处置', 'neutral']]),
      },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  employees: {
    title: '人力资源', subtitle: '员工基础档案（不含薪酬等敏感信息）。', entity: 'employees', permission: 'hr',
    fields: [
      { name: 'employeeNo', label: '工号', required: true },
      { name: 'employeeName', label: '姓名', required: true },
      { name: 'department', label: '部门' },
      { name: 'position', label: '岗位' },
      { name: 'phone', label: '电话' },
      { name: 'email', label: '邮箱' },
      { name: 'hireDate', label: '入职日期', kind: 'date' },
      { name: 'status', label: '状态', kind: 'select', defaultValue: 'ACTIVE', options: o([['ACTIVE', '在职', 'success'], ['LEFT', '离职', 'neutral']]) },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  boms: {
    title: 'BOM 物料清单', subtitle: '产品配方与版本管理，维护组成物料与单位用量后可供生产领料。', entity: 'boms', permission: 'manufacturing',
    fields: [
      { name: 'bomCode', label: 'BOM 编码', required: true },
      { name: 'productName', label: '产品名称', required: true },
      { name: 'version', label: '版本', defaultValue: 'V1' },
      { name: 'lineCount', label: '物料行数', kind: 'int', hideInForm: true },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'ACTIVE',
        options: o([['DRAFT', '草稿', 'neutral'], ['ACTIVE', '生效', 'success'], ['DISABLED', '停用', 'neutral']]),
      },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  'production-orders': {
    title: '生产工单', subtitle: '按 BOM 下达生产工单；领料自动扣减原料库存，完工入库自动增加产成品库存。', entity: 'production-orders', permission: 'manufacturing',
    fields: [
      { name: 'productionNo', label: '工单号', required: true },
      { name: 'productName', label: '产品名称', required: true },
      { name: 'bomCode', label: 'BOM 编码', kind: 'bom' },
      { name: 'materialId', label: '产成品物料', kind: 'material', required: true, hideInTable: true },
      { name: 'materialName', label: '产成品物料', hideInForm: true },
      { name: 'warehouseId', label: '生产仓库', kind: 'warehouse', required: true, hideInTable: true },
      { name: 'warehouseName', label: '生产仓库', hideInForm: true },
      { name: 'quantity', label: '计划数量', kind: 'decimal' },
      { name: 'completedQty', label: '完工数量', kind: 'decimal', hideInForm: true },
      { name: 'materialCost', label: '领料成本', kind: 'decimal', hideInForm: true },
      { name: 'completedCost', label: '完工成本', kind: 'decimal', hideInForm: true },
      { name: 'unitCost', label: '单位成本', kind: 'decimal', hideInForm: true },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'PLANNED', hideInForm: true,
        options: o([['PLANNED', '已计划', 'neutral'], ['IN_PROGRESS', '生产中', 'info'], ['COMPLETED', '已完工', 'success'], ['CANCELLED', '已取消', 'danger']]),
      },
      { name: 'plannedStartDate', label: '计划开工', kind: 'date' },
      { name: 'plannedEndDate', label: '计划完工', kind: 'date' },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  stores: {
    title: '零售门店', subtitle: '零售门店基础信息与营业状态。', entity: 'stores', permission: 'retail',
    fields: [
      { name: 'storeCode', label: '门店编码', required: true },
      { name: 'storeName', label: '门店名称', required: true },
      { name: 'address', label: '地址' },
      { name: 'managerName', label: '店长' },
      { name: 'phone', label: '电话' },
      { name: 'status', label: '状态', kind: 'select', defaultValue: 'ACTIVE', options: o([['ACTIVE', '营业中', 'success'], ['DISABLED', '已停用', 'neutral']]) },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  'ecommerce-orders': {
    title: '电商订单', subtitle: '多平台电商订单汇总与履约状态。', entity: 'ecommerce-orders', permission: 'ecommerce',
    fields: [
      { name: 'orderNo', label: '订单号', required: true },
      { name: 'channel', label: '渠道', kind: 'select', defaultValue: 'OTHER', options: o([['TAOBAO', '淘宝'], ['JD', '京东'], ['DOUYIN', '抖音'], ['OTHER', '其他']]) },
      { name: 'platformOrderNo', label: '平台单号' },
      { name: 'customerName', label: '买家' },
      { name: 'amount', label: '订单金额', kind: 'decimal' },
      { name: 'orderDate', label: '下单日期', kind: 'date' },
      {
        name: 'status', label: '状态', kind: 'select', defaultValue: 'PENDING',
        options: o([['PENDING', '待发货', 'warning'], ['SHIPPED', '已发货', 'info'], ['COMPLETED', '已完成', 'success'], ['REFUNDED', '已退款', 'danger']]),
      },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  'crm-leads': {
    title: '线索管理', subtitle: '线索登记、跟进与转化为客户主数据。', entity: 'crm-leads', permission: 'crm',
    fields: [
      { name: 'leadCode', label: '线索编码', required: true },
      { name: 'leadName', label: '线索名称', required: true },
      { name: 'companyName', label: '公司名称' },
      { name: 'contactName', label: '联系人' },
      { name: 'phone', label: '电话' },
      { name: 'email', label: '邮箱' },
      { name: 'source', label: '来源', kind: 'select', defaultValue: 'OTHER', options: o([['WALK_IN', '主动上门'], ['REFERRAL', '转介绍'], ['ONLINE', '线上'], ['EXHIBITION', '展会'], ['OTHER', '其他']]) },
      { name: 'status', label: '状态', kind: 'select', defaultValue: 'NEW', options: o([['NEW', '新建', 'info'], ['CONTACTED', '已联系', 'info'], ['QUALIFIED', '已确认意向', 'warning'], ['CONVERTED', '已转化为客户', 'success'], ['CLOSED', '已关闭', 'neutral']]) },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  'crm-opportunities': {
    title: '商机管理', subtitle: '商机阶段、预计成交金额与日期。', entity: 'crm-opportunities', permission: 'crm',
    fields: [
      { name: 'opportunityCode', label: '商机编码', required: true },
      { name: 'opportunityName', label: '商机名称', required: true },
      { name: 'customerName', label: '客户名称' },
      { name: 'amount', label: '预计金额', kind: 'decimal' },
      { name: 'stage', label: '阶段', kind: 'select', defaultValue: 'INITIAL', options: o([['INITIAL', '初步接触', 'neutral'], ['QUALIFICATION', '需求确认', 'info'], ['PROPOSAL', '方案报价', 'info'], ['NEGOTIATION', '商务谈判', 'warning'], ['WON', '赢单', 'success'], ['LOST', '输单', 'danger']]) },
      { name: 'expectedCloseDate', label: '预计成交日期', kind: 'date' },
      { name: 'ownerName', label: '负责人' },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
  'crm-activities': {
    title: '客户活动', subtitle: '拜访、电话、会议等跟进活动记录。', entity: 'crm-activities', permission: 'crm',
    fields: [
      { name: 'activityCode', label: '活动编码', required: true },
      { name: 'activityType', label: '活动类型', kind: 'select', defaultValue: 'CALL', options: o([['CALL', '电话'], ['VISIT', '拜访'], ['EMAIL', '邮件'], ['MEETING', '会议'], ['OTHER', '其他']]) },
      { name: 'subject', label: '主题', required: true },
      { name: 'customerName', label: '客户名称' },
      { name: 'ownerName', label: '负责人' },
      { name: 'activityDate', label: '活动日期', kind: 'date' },
      { name: 'status', label: '状态', kind: 'select', defaultValue: 'PLANNED', options: o([['PLANNED', '计划中', 'info'], ['DONE', '已完成', 'success'], ['CANCELLED', '已取消', 'neutral']]) },
      { name: 'remark', label: '备注', kind: 'textarea', hideInTable: true },
    ],
  },
};

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

function renderCell(field: UiField, value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (field.kind === 'select') {
    const opt = field.options?.find((x) => x.value === value);
    if (opt?.tone) {
      return <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[opt.tone] }}>{opt.label}</Tag>;
    }
    return opt?.label ?? String(value);
  }
  if (field.kind === 'decimal') return decimalText(String(value));
  return String(value);
}

function RecordModal({
  config,
  editing,
  objectType,
  customDefs,
  onClose,
}: {
  config: UiConfig;
  editing: Record<string, unknown> | null;
  objectType?: CustomFieldObjectType;
  customDefs: CustomFieldDefinition[];
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const formFields = config.fields.filter((f) => !f.hideInForm);
  const needsMaterials = formFields.some((f) => f.kind === 'material');
  const needsWarehouses = formFields.some((f) => f.kind === 'warehouse');
  const needsBoms = formFields.some((f) => f.kind === 'bom');
  const materialsQ = useQuery({
    queryKey: ['extended', 'options', 'materials'],
    queryFn: () => masterdataApi.materials({ page: 1, size: 100 }),
    enabled: needsMaterials,
  });
  const warehousesQ = useQuery({
    queryKey: ['extended', 'options', 'warehouses'],
    queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }),
    enabled: needsWarehouses,
  });
  const bomsQ = useQuery({
    queryKey: ['extended', 'options', 'boms'],
    queryFn: () => extendedApi.list('boms', { page: 1, size: 100 }),
    enabled: needsBoms,
  });
  const save = useMutation({
    mutationFn: async (values: Record<string, unknown>) => {
      const body: Record<string, unknown> = {};
      for (const f of formFields) {
        const v = values[f.name];
        if (v !== undefined && v !== null && v !== '') body[f.name] = v;
      }
      const customValues = (values.customValues ?? {}) as Record<string, unknown>;
      const saved = editing
        ? await extendedApi.update(config.entity, String(editing.id), body)
        : await extendedApi.create(config.entity, body);
      if (objectType && customDefs.length > 0) {
        const cleaned = Object.fromEntries(
          Object.entries(customValues).filter(([, v]) => v !== undefined && v !== null && v !== ''),
        );
        await customFieldApi.setValues(objectType, String(saved.id), cleaned);
      }
      return saved;
    },
    onSuccess: async () => {
      message.success(editing ? '记录已更新' : '记录已创建');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', config.entity] }),
        qc.invalidateQueries({ queryKey: ['customfields'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  const initial: Record<string, unknown> = {};
  if (editing) {
    for (const f of formFields) {
      if (editing[f.name] !== null && editing[f.name] !== undefined) initial[f.name] = editing[f.name];
    }
    if (editing.customValues && typeof editing.customValues === 'object') {
      initial.customValues = editing.customValues;
    }
  } else {
    for (const f of formFields) {
      if (f.defaultValue !== undefined) initial[f.name] = f.defaultValue;
    }
  }

  const fieldOptions = (f: UiField): Option[] | undefined => {
    if (f.kind === 'select') return f.options;
    if (f.kind === 'material') {
      return (materialsQ.data?.items ?? [])
        .filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
        .map((m) => ({ value: m.id, label: `${m.materialCode} · ${m.materialName}` }));
    }
    if (f.kind === 'warehouse') {
      return (warehousesQ.data?.items ?? [])
        .filter((w) => w.status === 'ACTIVE')
        .map((w) => ({ value: w.id, label: `${w.warehouseCode} · ${w.warehouseName}` }));
    }
    if (f.kind === 'bom') {
      return (bomsQ.data?.items ?? [])
        .filter((b) => b.status === 'ACTIVE')
        .map((b) => ({ value: String(b.bomCode ?? ''), label: `${String(b.bomCode ?? '')} · ${String(b.productName ?? '')}` }));
    }
    return undefined;
  };

  const fieldLoading = (f: UiField) => {
    if (f.kind === 'material') return materialsQ.isLoading;
    if (f.kind === 'warehouse') return warehousesQ.isLoading;
    if (f.kind === 'bom') return bomsQ.isLoading;
    return false;
  };

  const handleValuesChange = (changed: Record<string, unknown>) => {
    if (config.entity !== 'production-orders') return;
    if ('materialId' in changed) {
      const mat = (materialsQ.data?.items ?? []).find((m) => m.id === changed.materialId);
      if (mat) form.setFieldValue('productName', mat.materialName);
    } else if ('bomCode' in changed) {
      const target = (bomsQ.data?.items ?? []).find((b) => String(b.bomCode) === changed.bomCode);
      if (target) form.setFieldValue('productName', String(target.productName ?? ''));
    }
  };

  const inputNode = (f: UiField) => {
    if (f.kind === 'select' || f.kind === 'material' || f.kind === 'warehouse' || f.kind === 'bom') {
      return (
        <Select
          options={fieldOptions(f)}
          showSearch
          optionFilterProp="label"
          allowClear={!f.required}
          loading={fieldLoading(f)}
        />
      );
    }
    if (f.kind === 'textarea') return <Input.TextArea rows={3} maxLength={1000} />;
    if (f.kind === 'date') return <Input type="date" />;
    if (f.kind === 'decimal' || f.kind === 'int') return <Input className="num" inputMode="decimal" />;
    return <Input maxLength={200} />;
  };

  return (
    <Modal
      open
      title={editing ? `编辑 · ${config.title}` : `新建 · ${config.title}`}
      width={720}
      okText="保存"
      onOk={form.submit}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)} onValuesChange={handleValuesChange}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 14 }}>
          {formFields.map((f) => (
            <Form.Item
              key={f.name}
              name={f.name}
              label={f.label}
              rules={[
                ...(f.required ? [{ required: true, message: `请填写${f.label}` }] : []),
                ...(f.kind === 'decimal'
                  ? [{ pattern: /^\d{1,14}(\.\d{1,6})?$/, message: '非负数字，最多 6 位小数' }]
                  : []),
                ...(f.kind === 'int' ? [{ pattern: /^-?\d+$/, message: '请输入整数' }] : []),
              ]}
              style={f.kind === 'textarea' ? { gridColumn: '1 / -1' } : undefined}
            >
              {inputNode(f)}
            </Form.Item>
          ))}
        </div>
        <CustomFieldItems defs={customDefs} />
      </Form>
    </Modal>
  );
}

function DepreciationModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [period, setPeriod] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()).slice(0, 7));
  const q = useQuery({
    queryKey: ['extended', 'assets', 'depreciation', period],
    queryFn: () => extendedApi.assetDepreciation(period),
    enabled: /^\d{4}-\d{2}$/.test(period),
  });
  const data = q.data;
  const post = useMutation({
    mutationFn: () => extendedApi.postAssetDepreciation(period),
    onSuccess: async (result) => {
      message.success(`已生成折旧凭证 ${result.voucherNo}，金额 ${decimalText(result.totalAmount)}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'assets', 'depreciation'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '折旧入账失败'),
  });
  return (
    <Modal open title="固定资产折旧试算" width={1060} footer={null} onCancel={onClose} destroyOnHidden>
      <Space wrap style={{ marginBottom: 12 }}>
        <Input aria-label="折旧期间" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        <Text type="secondary">直线法、无残值，购入次月起计提，月折旧额 = 原值 / 使用月数（保留 6 位小数）。</Text>
      </Space>
      {q.error && (
        <Alert type="error" showIcon message={q.error instanceof ApiError ? q.error.message : '折旧试算失败'} style={{ marginBottom: 12 }} />
      )}
      {data && (
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <span>原值合计：<b className="num">{decimalText(data.totalOriginalValue)}</b></span>
          <span>累计折旧合计：<b className="num">{decimalText(data.totalAccumulatedDepreciation)}</b></span>
          <span>净值合计：<b className="num">{decimalText(data.totalNetValue)}</b></span>
          <div style={{ flex: 1 }} />
          {data.posted ? (
            <Tag color="blue">该期间已生成折旧凭证</Tag>
          ) : (
            <Popconfirm
              title={`确认对 ${period} 计提折旧并生成记账凭证？`}
              description="按本期累计折旧减去上期累计折旧入账，同一期间只能入账一次。"
              okText="生成折旧凭证"
              cancelText="返回"
              onConfirm={() => post.mutate()}
            >
              <Button type="primary" loading={post.isPending}>折旧入账</Button>
            </Popconfirm>
          )}
        </div>
      )}
      <Table<AssetDepreciationItem>
        size="small"
        rowKey="id"
        loading={q.isFetching}
        dataSource={data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无固定资产" /> }}
        columns={[
          { title: '资产编码', dataIndex: 'assetCode', width: 110 },
          { title: '资产名称', dataIndex: 'assetName' },
          { title: '原值', dataIndex: 'originalValue', align: 'right', className: 'num', render: decimalText },
          { title: '购置日期', dataIndex: 'purchaseDate', width: 100, render: (v: string | null) => v || '—' },
          { title: '使用月数', dataIndex: 'usefulLifeMonths', width: 80, align: 'right' },
          { title: '已折旧月数', dataIndex: 'monthsUsed', width: 90, align: 'right' },
          { title: '月折旧额', dataIndex: 'monthlyDepreciation', align: 'right', className: 'num', render: decimalText },
          { title: '累计折旧', dataIndex: 'accumulatedDepreciation', align: 'right', className: 'num', render: decimalText },
          { title: '净值', dataIndex: 'netValue', align: 'right', className: 'num', render: decimalText },
        ]}
      />
    </Modal>
  );
}

interface BomRowDraft {
  key: string;
  materialId?: string;
  quantity?: string;
  remark?: string;
}

function BomLinesModal({ bom, canManage, onClose }: { bom: Record<string, unknown>; canManage: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const bomId = String(bom.id);
  const [rows, setRows] = useState<BomRowDraft[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const linesQ = useQuery({
    queryKey: ['extended', 'boms', bomId, 'lines'],
    queryFn: () => extendedApi.bomLines(bomId),
  });
  const materialsQ = useQuery({
    queryKey: ['extended', 'options', 'materials'],
    queryFn: () => masterdataApi.materials({ page: 1, size: 100 }),
    enabled: canManage,
  });

  useEffect(() => {
    if (linesQ.data && !hydrated) {
      setRows(
        linesQ.data.items.map((line) => ({
          key: line.id,
          materialId: line.materialId,
          quantity: line.quantity,
          remark: line.remark ?? '',
        })),
      );
      setHydrated(true);
    }
  }, [linesQ.data, hydrated]);

  const materialOptions = (materialsQ.data?.items ?? [])
    .filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
    .map((m) => ({ value: m.id, label: `${m.materialCode} · ${m.materialName}` }));

  const save = useMutation({
    mutationFn: () => {
      const payload = rows
        .filter((row) => row.materialId || (row.quantity ?? '').trim() || (row.remark ?? '').trim())
        .map((row) => ({
          materialId: row.materialId ?? '',
          quantity: (row.quantity ?? '').trim(),
          remark: (row.remark ?? '').trim(),
        }));
      if (payload.some((row) => !row.materialId)) throw new Error('请为每一行选择物料');
      if (payload.some((row) => !/^\d{1,14}(\.\d{1,6})?$/.test(row.quantity) || !/[1-9]/.test(row.quantity))) {
        throw new Error('单位用量应为大于 0 的数字，最多 6 位小数');
      }
      const seen = new Set<string>();
      for (const row of payload) {
        if (seen.has(row.materialId)) throw new Error('同一物料不能重复出现在 BOM 明细中');
        seen.add(row.materialId);
      }
      return extendedApi.replaceBomLines(bomId, payload);
    },
    onSuccess: async (res) => {
      message.success(`BOM 物料明细已保存（${res.items.length} 行）`);
      await qc.invalidateQueries({ queryKey: ['extended', 'boms'] });
      onClose();
    },
    onError: (err) =>
      message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '保存失败'),
  });

  return (
    <Modal
      open
      title={`BOM 物料明细 · ${String(bom.bomCode ?? '')} ${String(bom.productName ?? '')}`}
      width={900}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>关闭</Button>,
        ...(canManage
          ? [
              <Button
                key="add"
                icon={<PlusOutlined />}
                onClick={() => setRows((prev) => [...prev, { key: `new-${Date.now()}-${prev.length}`, quantity: '1' }])}
              >
                添加物料
              </Button>,
              <Button
                key="save"
                type="primary"
                loading={save.isPending}
                disabled={!hydrated}
                onClick={() => save.mutate()}
              >
                保存明细
              </Button>,
            ]
          : []),
      ]}
    >
      {linesQ.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={linesQ.error instanceof ApiError ? linesQ.error.message : '加载 BOM 明细失败'}
        />
      )}
      {canManage ? (
        <Table<BomRowDraft>
          size="small"
          rowKey="key"
          loading={linesQ.isLoading || !hydrated}
          dataSource={rows}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无物料明细，点击「添加物料」开始配置" /> }}
          columns={[
            { title: '行号', width: 60, render: (_: unknown, _r: BomRowDraft, index: number) => index + 1 },
            {
              title: '物料',
              width: 300,
              render: (_: unknown, row: BomRowDraft) => (
                <Select
                  style={{ width: '100%' }}
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择物料"
                  value={row.materialId}
                  options={materialOptions}
                  loading={materialsQ.isLoading}
                  onChange={(value) =>
                    setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, materialId: value } : item)))
                  }
                />
              ),
            },
            {
              title: '单位用量',
              width: 140,
              render: (_: unknown, row: BomRowDraft) => (
                <Input
                  className="num"
                  inputMode="decimal"
                  placeholder="每单位产品用量"
                  value={row.quantity ?? ''}
                  onChange={(e) =>
                    setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, quantity: e.target.value } : item)))
                  }
                />
              ),
            },
            {
              title: '备注',
              render: (_: unknown, row: BomRowDraft) => (
                <Input
                  maxLength={1000}
                  value={row.remark ?? ''}
                  onChange={(e) =>
                    setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, remark: e.target.value } : item)))
                  }
                />
              ),
            },
            {
              title: '操作',
              width: 84,
              render: (_: unknown, row: BomRowDraft) => (
                <Button
                  size="small"
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setRows((prev) => prev.filter((item) => item.key !== row.key))}
                >
                  删除
                </Button>
              ),
            },
          ]}
        />
      ) : (
        <Table<BomLineItem>
          size="small"
          rowKey="id"
          loading={linesQ.isLoading}
          dataSource={linesQ.data?.items ?? []}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无物料明细" /> }}
          columns={[
            { title: '行号', dataIndex: 'lineNo', width: 60 },
            { title: '物料编码', dataIndex: 'materialCode', width: 120 },
            { title: '物料名称', dataIndex: 'materialName' },
            { title: '单位', dataIndex: 'uomCode', width: 70 },
            { title: '单位用量', dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
            { title: '备注', dataIndex: 'remark', render: (v: string | null) => v || '—' },
          ]}
        />
      )}
    </Modal>
  );
}

function IssueModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const orderId = String(order.id);
  const [batchMap, setBatchMap] = useState<Record<string, string>>({});
  const [businessDate, setBusinessDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const preview = useQuery({
    queryKey: ['extended', 'production-orders', orderId, 'issue-preview'],
    queryFn: () => extendedApi.productionIssuePreview(orderId),
  });
  const data = preview.data;
  const missingBatch = (data?.lines ?? []).filter(
    (line) => line.trackingType && line.trackingType !== 'NONE' && !batchMap[line.materialId],
  );
  const blockedReason = !data
    ? ''
    : data.bom.status !== 'ACTIVE'
      ? 'BOM 未生效或已停用，无法领料'
      : data.lines.length === 0
        ? 'BOM 未配置物料明细，请先维护 BOM 物料清单'
        : !data.warehouseId
          ? '工单未指定生产仓库，无法领料'
          : '';
  const issue = useMutation({
    mutationFn: () =>
      extendedApi.issueProductionOrder(orderId, {
        businessDate: businessDate || undefined,
        batches: Object.entries(batchMap)
          .filter(([, batchNo]) => batchNo)
          .map(([materialId, batchNo]) => ({ materialId, batchNo })),
      }),
    onSuccess: async (res) => {
      message.success(`领料完成：已按 ${res.issuedLineCount} 条 BOM 明细生成库存出库流水，领料成本 ${decimalText(res.materialCost)}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '领料失败'),
  });

  return (
    <Modal
      open
      title={`生产领料 · ${String(order.productionNo ?? '')}`}
      width={920}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>取消</Button>,
        <Button
          key="ok"
          type="primary"
          loading={issue.isPending}
          disabled={!data || Boolean(blockedReason) || missingBatch.length > 0}
          onClick={() => issue.mutate()}
        >
          确认领料
        </Button>,
      ]}
    >
      {preview.isError && (
        <Alert
          type="error"
          showIcon
          message={preview.error instanceof ApiError ? preview.error.message : '加载领料清单失败'}
        />
      )}
      {blockedReason && <Alert type="warning" showIcon message={blockedReason} style={{ marginBottom: 12 }} />}
      {preview.isLoading && (
        <div style={{ padding: '32px 0', textAlign: 'center' }}>
          <Spin />
        </div>
      )}
      {data && (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={`将从仓库「${data.warehouseName ?? '—'}」按 BOM 单位用量 × 计划数量 ${decimalText(data.order.quantity)} 领用下列物料，每个 BOM 行生成一条生产领料出库流水。`}
          />
          <Space style={{ marginBottom: 12 }} wrap>
            <span>领料日期</span>
            <Input
              type="date"
              aria-label="领料日期"
              value={businessDate}
              onChange={(e) => setBusinessDate(e.target.value)}
              style={{ width: 160 }}
            />
            {missingBatch.length > 0 && (
              <Text type="warning">批次/序列号物料需选择批次后才能领料</Text>
            )}
          </Space>
          <Table<ProductionIssuePreviewLine>
            size="small"
            rowKey="lineId"
            dataSource={data.lines}
            pagination={false}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="BOM 尚未配置物料明细" /> }}
            columns={[
              { title: '行号', dataIndex: 'lineNo', width: 56 },
              {
                title: '物料',
                render: (_: unknown, line: ProductionIssuePreviewLine) => (
                  <span>
                    {line.materialCode ?? '—'} · {line.materialName ?? '未知物料'}
                    {line.materialStatus && line.materialStatus !== 'ACTIVE' && (
                      <Tag color="red" style={{ marginLeft: 6 }}>已停用</Tag>
                    )}
                  </span>
                ),
              },
              {
                title: '单位用量',
                dataIndex: 'unitQuantity',
                align: 'right',
                className: 'num',
                render: decimalText,
                width: 90,
              },
              {
                title: '领用数量',
                align: 'right',
                className: 'num',
                render: (_: unknown, line: ProductionIssuePreviewLine) => <b>{decimalText(line.requiredQty)}</b>,
                width: 110,
              },
              { title: '单位', dataIndex: 'uomCode', width: 64, render: (v: string | null) => v ?? '—' },
              {
                title: '批次 / 序列号',
                width: 240,
                render: (_: unknown, line: ProductionIssuePreviewLine) => {
                  if (!line.trackingType || line.trackingType === 'NONE') {
                    return <Text type="secondary">无需批次</Text>;
                  }
                  if (line.batches.length === 0) {
                    return <Text type="danger">该物料暂无可用批次库存</Text>;
                  }
                  return (
                    <Select
                      style={{ width: 220 }}
                      placeholder="选择出库批次"
                      value={batchMap[line.materialId]}
                      options={line.batches.map((batch) => ({
                        value: batch.batchNo,
                        label: `${batch.batchNo}（可用 ${decimalText(batch.quantity)}）`,
                      }))}
                      onChange={(value) => setBatchMap((prev) => ({ ...prev, [line.materialId]: value }))}
                    />
                  );
                },
              },
            ]}
          />
        </>
      )}
    </Modal>
  );
}

function CompleteModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const orderId = String(order.id);
  const [quantity, setQuantity] = useState(String(order.quantity ?? ''));
  const [businessDate, setBusinessDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const tracking = String(order.materialTrackingType ?? 'NONE');
  const needBatch = tracking === 'BATCH' || tracking === 'SERIAL';
  const complete = useMutation({
    mutationFn: () => {
      const qty = quantity.trim();
      if (!/^\d{1,14}(\.\d{1,6})?$/.test(qty) || !/[1-9]/.test(qty)) {
        throw new Error('完工数量必须大于 0 且最多 6 位小数');
      }
      if (needBatch && !batchNo.trim()) {
        throw new Error(`产成品物料需${tracking === 'SERIAL' ? '序列号' : '批次号'}，请填写`);
      }
      return extendedApi.completeProductionOrder(orderId, {
        quantity: qty,
        businessDate: businessDate || undefined,
        batchNo: batchNo.trim() || undefined,
        expiryDate: expiryDate || undefined,
      });
    },
    onSuccess: async (res) => {
      message.success(`完工入库完成：完工成本 ${decimalText(res.completedCost)}，单位成本 ${decimalText(res.unitCost)}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) =>
      message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '完工入库失败'),
  });

  return (
    <Modal
      open
      title={`完工入库 · ${String(order.productionNo ?? '')}`}
      width={560}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>取消</Button>,
        <Button key="ok" type="primary" loading={complete.isPending} onClick={() => complete.mutate()}>确认入库</Button>,
      ]}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 14 }}
        message={`产成品「${String(order.materialName ?? order.productName ?? '')}」将入库到仓库「${String(order.warehouseName ?? '—')}」，并生成生产入库流水。`}
      />
      <Form layout="vertical">
        <Form.Item label="完工数量" required>
          <Input className="num" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Form.Item>
        <Form.Item label="完工日期">
          <Input type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
        </Form.Item>
        <Form.Item label={tracking === 'SERIAL' ? '序列号' : '批次号'} required={needBatch}>
          <Input
            maxLength={100}
            value={batchNo}
            placeholder={needBatch ? '必填：产成品批次/序列号' : '可选'}
            onChange={(e) => setBatchNo(e.target.value)}
          />
        </Form.Item>
        <Form.Item label="有效期（可选）">
          <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function ExtendedPage({ entity }: { entity: string }) {
  const { t } = useI18n();
  const config = CONFIGS[entity];
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const isAdmin = (me.data?.user.roles ?? []).includes('ADMIN');
  const canView = isAdmin || permissions.has(`${config.permission}:view`);
  const canManage = isAdmin || permissions.has(`${config.permission}:manage`);
  const canStockManage = isAdmin || permissions.has(PERMISSIONS.INVENTORY_STOCK_MANAGE);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [editing, setEditing] = useState<Record<string, unknown> | null | undefined>(undefined);
  const [attachRow, setAttachRow] = useState<Record<string, unknown> | null>(null);
  const [bomRow, setBomRow] = useState<Record<string, unknown> | null>(null);
  const [issueRow, setIssueRow] = useState<Record<string, unknown> | null>(null);
  const [completeRow, setCompleteRow] = useState<Record<string, unknown> | null>(null);
  const [depOpen, setDepOpen] = useState(false);
  const objectType = EXTENDED_ENTITY_OBJECT_TYPE[config.entity];
  const customDefs = useCustomFieldDefs(objectType);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const cancelOrder = useMutation({
    mutationFn: (id: string) => extendedApi.update('production-orders', id, { status: 'CANCELLED' }),
    onSuccess: async () => {
      message.success('生产工单已取消');
      await qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '取消工单失败'),
  });
  const convertLead = useMutation({
    mutationFn: (id: string) => crmApi.convertLead(id),
    onSuccess: async (c) => {
      message.success(`已转化为客户：${c.customerCode} ${c.customerName}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', config.entity] }),
        qc.invalidateQueries({ queryKey: ['masterdata'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '转化失败'),
  });

  const statusField = config.fields.find((f) => f.name === 'status' || f.name === 'stage');
  const list = useQuery({
    queryKey: ['extended', config.entity, page, keyword, status],
    queryFn: () => extendedApi.list(config.entity, { page, size: 20, keyword, status }),
    enabled: canView,
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title="没有该模块查看权限" />;

  const tableFields = config.fields.filter((f) => !f.hideInTable);

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4}>{config.title}</Title>
          {config.subtitle && <Text type="secondary" style={{ fontSize: 13 }}>{config.subtitle}</Text>}
        </div>
        <Space>
          {config.entity === 'assets' && (
            <Button onClick={() => setDepOpen(true)}>折旧试算</Button>
          )}
          {canManage && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
              新建
            </Button>
          )}
        </Space>
      </div>
      <Card size="small" className="nx-table">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <Input.Search
            placeholder="搜索编码 / 名称"
            allowClear
            style={{ width: 260 }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }}
          />
          {statusField?.options && (
            <Select
              allowClear
              placeholder="全部状态"
              style={{ width: 130 }}
              value={status}
              options={statusField.options.map((x) => ({ value: x.value, label: x.label }))}
              onChange={(v) => { setPage(1); setStatus(v); }}
            />
          )}
        </div>
        {list.isError ? (
          <Alert type="error" showIcon message={list.error instanceof ApiError ? list.error.message : '加载失败'} />
        ) : (
          <Table<Record<string, unknown>>
            size="small"
            rowKey="id"
            loading={list.isFetching}
            dataSource={list.data?.items ?? []}
            scroll={{ x: 'max-content' }}
            pagination={{ current: page, pageSize: 20, total: list.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => `共 ${n} 条` }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`暂无${config.title}记录`} /> }}
            columns={[
              ...tableFields.map((f) => ({
                title: f.label,
                dataIndex: f.name,
                key: f.name,
                render: (value: unknown) => renderCell(f, value),
              })),
              ...(customFieldColumn(customDefs, t) ? [customFieldColumn(customDefs, t)!] : []),
              {
                title: '操作',
                key: '__actions',
                fixed: 'right' as const,
                width: !canManage
                  ? 70
                  : config.entity === 'crm-leads'
                    ? 230
                    : config.entity === 'production-orders'
                      ? 300
                      : config.entity === 'boms'
                        ? 190
                        : 130,
                render: (_: unknown, record: Record<string, unknown>) => (
                  <Space size={0}>
                    {config.entity === 'boms' && (
                      <Button size="small" type="link" onClick={() => setBomRow(record)}>
                        物料明细
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && canStockManage && record.status === 'PLANNED' && (
                      <Button size="small" type="link" onClick={() => setIssueRow(record)}>
                        领料
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && canStockManage && record.status === 'IN_PROGRESS' && (
                      <Button size="small" type="link" onClick={() => setCompleteRow(record)}>
                        完工入库
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && record.status === 'PLANNED' && (
                      <Popconfirm
                        title="确认取消该生产工单？"
                        okText="确认取消"
                        cancelText="再想想"
                        onConfirm={() => cancelOrder.mutate(String(record.id))}
                      >
                        <Button
                          size="small"
                          type="link"
                          danger
                          loading={cancelOrder.isPending && cancelOrder.variables === String(record.id)}
                        >
                          取消工单
                        </Button>
                      </Popconfirm>
                    )}
                    {canManage && config.entity === 'crm-leads' && record.status !== 'CONVERTED' && (
                      <Button
                        size="small"
                        type="link"
                        loading={convertLead.isPending && convertLead.variables === String(record.id)}
                        onClick={() => convertLead.mutate(String(record.id))}
                      >
                        转化客户
                      </Button>
                    )}
                    {canManage && (
                      <Button size="small" type="link" onClick={() => setEditing(record)}>
                        编辑
                      </Button>
                    )}
                    <Button size="small" type="link" onClick={() => setAttachRow(record)}>
                      附件
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        )}
      </Card>
      {editing !== undefined && (
        <RecordModal
          config={config}
          editing={editing}
          objectType={objectType}
          customDefs={customDefs}
          onClose={() => setEditing(undefined)}
        />
      )}
      {attachRow && objectType && (
        <AttachmentDrawer
          title={`附件 · ${config.title} · ${String(attachRow[config.fields[0]?.name ?? ''] ?? '')}`}
          entityType={objectType}
          entityId={String(attachRow.id)}
          onClose={() => setAttachRow(null)}
        />
      )}
      {depOpen && config.entity === 'assets' && (
        <DepreciationModal onClose={() => setDepOpen(false)} />
      )}
      {bomRow && config.entity === 'boms' && (
        <BomLinesModal bom={bomRow} canManage={canManage} onClose={() => setBomRow(null)} />
      )}
      {issueRow && config.entity === 'production-orders' && (
        <IssueModal order={issueRow} onClose={() => setIssueRow(null)} />
      )}
      {completeRow && config.entity === 'production-orders' && (
        <CompleteModal order={completeRow} onClose={() => setCompleteRow(null)} />
      )}
    </div>
  );
}
