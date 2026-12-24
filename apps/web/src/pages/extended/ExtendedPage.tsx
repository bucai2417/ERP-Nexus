import { DeleteOutlined, PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Empty, Form, Input, Modal, Popconfirm, Result, Select, Space, Spin, Table, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { AttachmentDrawer } from '../../components/AttachmentsPanel';
import { CustomFieldItems, customFieldColumn, useCustomFieldDefs } from '../../components/customFieldUi';
import {
  ApiError, authApi, crmApi, customFieldApi, extendedApi, inventoryApi, masterdataApi,
  EXTENDED_ENTITY_OBJECT_TYPE, type AssetDepreciationDepartment, type AssetDepreciationItem, type BomLineItem,
  type CustomFieldDefinition, type CustomFieldObjectType, type ProductionIssuePreviewLine,
} from '../../services/api';
import { statusToneStyle } from '../../theme';
import { useI18n } from '../../i18n';

const { Title, Text } = Typography;

type Translate = (key: string, params?: Record<string, string | number>) => string;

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

const buildConfigs = (t: Translate): Record<string, UiConfig> => ({
  contracts: {
    title: t('ext.contract-management'), subtitle: t('ext.register-contracts-and-track-their-active-co'), entity: 'contracts', permission: 'contract',
    fields: [
      { name: 'contractCode', label: t('ext.contract-code'), required: true },
      { name: 'title', label: t('ext.contract-name'), required: true },
      { name: 'partyType', label: t('ext.counterparty-type'), kind: 'select', options: o([['CUSTOMER', t('ext.customer')], ['SUPPLIER', t('ext.supplier')]]), defaultValue: 'CUSTOMER' },
      { name: 'partyName', label: t('ext.counterparty-name') },
      { name: 'amount', label: t('ext.contract-amount'), kind: 'decimal' },
      { name: 'startDate', label: t('ext.start-date'), kind: 'date' },
      { name: 'endDate', label: t('ext.end-date'), kind: 'date' },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'DRAFT',
        options: o([['DRAFT', t('ext.draft'), 'neutral'], ['ACTIVE', t('ext.active'), 'success'], ['COMPLETED', t('ext.completed'), 'info'], ['TERMINATED', t('ext.terminated'), 'danger']]),
      },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  projects: {
    title: t('ext.project-management'), subtitle: t('ext.manage-project-schedule-budget-and-progress'), entity: 'projects', permission: 'project',
    fields: [
      { name: 'projectCode', label: t('ext.project-code'), required: true },
      { name: 'projectName', label: t('ext.project-name'), required: true },
      { name: 'managerName', label: t('ext.owner') },
      { name: 'startDate', label: t('ext.start-date'), kind: 'date' },
      { name: 'endDate', label: t('ext.end-date'), kind: 'date' },
      { name: 'budgetAmount', label: t('ext.budget-amount'), kind: 'decimal' },
      { name: 'progress', label: t('ext.progress'), kind: 'int' },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'PLANNING',
        options: o([['PLANNING', t('ext.planning'), 'neutral'], ['IN_PROGRESS', t('ext.in-progress'), 'info'], ['PAUSED', t('ext.paused'), 'warning'], ['COMPLETED', t('ext.completed'), 'success']]),
      },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  budgets: {
    title: t('ext.budget-management'), subtitle: t('ext.register-the-total-budget-and-the-used-amoun'), entity: 'budgets', permission: 'budget',
    fields: [
      { name: 'budgetCode', label: t('ext.budget-code'), required: true },
      { name: 'budgetName', label: t('ext.budget-name'), required: true },
      { name: 'fiscalYear', label: t('ext.fiscal-year'), kind: 'int', required: true },
      { name: 'totalAmount', label: t('ext.total-budget'), kind: 'decimal' },
      { name: 'usedAmount', label: t('ext.used-amount'), kind: 'decimal' },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'DRAFT',
        options: o([['DRAFT', t('ext.draft'), 'neutral'], ['ACTIVE', t('ext.active-2'), 'success'], ['CLOSED', t('ext.closed'), 'neutral']]),
      },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  inspections: {
    title: t('ext.quality-inspection'), subtitle: t('ext.incoming-in-process-and-outgoing-inspection-'), entity: 'inspections', permission: 'quality',
    fields: [
      { name: 'inspectionNo', label: t('ext.inspection-no'), required: true },
      { name: 'inspectionType', label: t('ext.inspection-type'), kind: 'select', defaultValue: 'IQC', options: o([['IQC', t('ext.incoming-inspection')], ['FQC', t('ext.in-process-inspection')], ['OQC', t('ext.outgoing-inspection')]]) },
      { name: 'materialId', label: t('ext.linked-material'), kind: 'material', hideInTable: true },
      { name: 'materialCode', label: t('ext.linked-material'), hideInForm: true },
      { name: 'materialName', label: t('ext.material-product') },
      { name: 'warehouseId', label: t('ext.receiving-warehouse'), kind: 'warehouse', hideInTable: true },
      { name: 'warehouseName', label: t('ext.receiving-warehouse'), hideInForm: true },
      { name: 'batchNo', label: t('ext.batch-no') },
      { name: 'quantity', label: t('ext.submitted-quantity'), kind: 'decimal' },
      { name: 'qualifiedQty', label: t('ext.qualified-quantity'), kind: 'decimal' },
      {
        name: 'result', label: t('ext.result'), kind: 'select', defaultValue: 'PENDING',
        options: o([['PENDING', t('ext.pending'), 'neutral'], ['PASS', t('ext.pass'), 'success'], ['FAIL', t('ext.fail'), 'danger'], ['CONCESSION', t('ext.concession'), 'warning']]),
      },
      { name: 'inspectorName', label: t('ext.inspector') },
      { name: 'inspectedDate', label: t('ext.inspection-date'), kind: 'date' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  assets: {
    title: t('ext.fixed-assets'), subtitle: t('ext.asset-cards-with-usage-status-and-custody-in'), entity: 'assets', permission: 'asset',
    fields: [
      { name: 'assetCode', label: t('ext.asset-code'), required: true },
      { name: 'assetName', label: t('ext.asset-name'), required: true },
      { name: 'category', label: t('ext.category') },
      { name: 'originalValue', label: t('ext.original-value'), kind: 'decimal' },
      { name: 'usefulLifeMonths', label: t('ext.useful-life-months'), kind: 'int' },
      { name: 'residualValue', label: t('ext.residual-value'), kind: 'decimal' },
      {
        name: 'depreciationMethod', label: t('ext.depreciation-method'), kind: 'select', defaultValue: 'STRAIGHT_LINE',
        options: o([['STRAIGHT_LINE', t('ext.method.straight-line'), 'neutral'], ['DOUBLE_DECLINING', t('ext.method.double-declining'), 'info'], ['SUM_OF_YEARS_DIGITS', t('ext.method.sum-of-years-digits'), 'warning']]),
      },
      { name: 'purchaseDate', label: t('ext.purchase-date'), kind: 'date' },
      { name: 'department', label: t('ext.using-department') },
      { name: 'custodian', label: t('ext.custodian') },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'IN_USE',
        options: o([['IN_USE', t('ext.in-use'), 'success'], ['IDLE', t('ext.idle'), 'warning'], ['DISPOSED', t('ext.disposed'), 'neutral']]),
      },
      { name: 'disposalDate', label: t('ext.disposal-date'), kind: 'date', hideInForm: true },
      { name: 'disposalAmount', label: t('ext.disposal-amount'), kind: 'decimal', hideInForm: true },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  employees: {
    title: t('ext.human-resources'), subtitle: t('ext.basic-employee-records-no-salary-or-other-se'), entity: 'employees', permission: 'hr',
    fields: [
      { name: 'employeeNo', label: t('ext.employee-no'), required: true },
      { name: 'employeeName', label: t('ext.name'), required: true },
      { name: 'department', label: t('ext.department') },
      { name: 'position', label: t('ext.position') },
      { name: 'phone', label: t('ext.phone') },
      { name: 'email', label: t('ext.email') },
      { name: 'hireDate', label: t('ext.hire-date'), kind: 'date' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'ACTIVE', options: o([['ACTIVE', t('ext.active-3'), 'success'], ['LEFT', t('ext.left'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  boms: {
    title: t('ext.bom'), subtitle: t('ext.product-recipes-and-versions-maintain-compon'), entity: 'boms', permission: 'manufacturing',
    fields: [
      { name: 'bomCode', label: t('ext.bom-code'), required: true },
      { name: 'productName', label: t('ext.product-name'), required: true },
      { name: 'version', label: t('ext.version'), defaultValue: 'V1' },
      { name: 'lineCount', label: t('ext.material-lines'), kind: 'int', hideInForm: true },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'ACTIVE',
        options: o([['DRAFT', t('ext.draft'), 'neutral'], ['ACTIVE', t('ext.active-2'), 'success'], ['DISABLED', t('ext.disabled'), 'neutral']]),
      },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'production-orders': {
    title: t('ext.production-orders'), subtitle: t('ext.release-production-orders-from-a-bom-issuing'), entity: 'production-orders', permission: 'manufacturing',
    fields: [
      { name: 'productionNo', label: t('ext.order-no'), required: true },
      { name: 'productName', label: t('ext.product-name'), required: true },
      { name: 'bomCode', label: t('ext.bom-code'), kind: 'bom' },
      { name: 'materialId', label: t('ext.finished-material'), kind: 'material', required: true, hideInTable: true },
      { name: 'materialName', label: t('ext.finished-material'), hideInForm: true },
      { name: 'warehouseId', label: t('ext.production-warehouse'), kind: 'warehouse', required: true, hideInTable: true },
      { name: 'warehouseName', label: t('ext.production-warehouse'), hideInForm: true },
      { name: 'quantity', label: t('ext.planned-quantity'), kind: 'decimal' },
      { name: 'issuedQty', label: t('ext.issued-quantity'), kind: 'decimal', hideInForm: true },
      { name: 'completedQty', label: t('ext.completed-quantity'), kind: 'decimal', hideInForm: true },
      { name: 'materialCost', label: t('ext.issued-cost'), kind: 'decimal', hideInForm: true },
      { name: 'laborCost', label: t('ext.laborCost'), kind: 'decimal', hideInForm: true },
      { name: 'overheadCost', label: t('ext.overheadCost'), kind: 'decimal', hideInForm: true },
      { name: 'completedCost', label: t('ext.completed-cost'), kind: 'decimal', hideInForm: true },
      { name: 'unitCost', label: t('ext.unit-cost'), kind: 'decimal', hideInForm: true },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'PLANNED', hideInForm: true,
        options: o([['PLANNED', t('ext.planned'), 'neutral'], ['IN_PROGRESS', t('ext.in-production'), 'info'], ['COMPLETED', t('ext.completed-2'), 'success'], ['CANCELLED', t('ext.cancelled'), 'danger']]),
      },
      { name: 'plannedStartDate', label: t('ext.planned-start'), kind: 'date' },
      { name: 'plannedEndDate', label: t('ext.planned-end'), kind: 'date' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  stores: {
    title: t('ext.retail-stores'), subtitle: t('ext.basic-store-information-and-operating-status'), entity: 'stores', permission: 'retail',
    fields: [
      { name: 'storeCode', label: t('ext.store-code'), required: true },
      { name: 'storeName', label: t('ext.store-name'), required: true },
      { name: 'address', label: t('ext.address') },
      { name: 'managerName', label: t('ext.store-manager') },
      { name: 'phone', label: t('ext.phone') },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'ACTIVE', options: o([['ACTIVE', t('ext.open'), 'success'], ['DISABLED', t('ext.disabled-2'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'ecommerce-orders': {
    title: t('ext.e-commerce-orders'), subtitle: t('ext.consolidated-multi-platform-e-commerce-order'), entity: 'ecommerce-orders', permission: 'ecommerce',
    fields: [
      { name: 'orderNo', label: t('ext.order-no-2'), required: true },
      { name: 'channel', label: t('ext.channel'), kind: 'select', defaultValue: 'OTHER', options: o([['TAOBAO', t('ext.taobao')], ['JD', t('ext.jd')], ['DOUYIN', t('ext.douyin')], ['OTHER', t('ext.other')]]) },
      { name: 'platformOrderNo', label: t('ext.platform-order-no') },
      { name: 'customerName', label: t('ext.buyer') },
      { name: 'amount', label: t('ext.order-amount'), kind: 'decimal' },
      { name: 'orderDate', label: t('ext.order-date'), kind: 'date' },
      {
        name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'PENDING',
        options: o([['PENDING', t('ext.awaiting-shipment'), 'warning'], ['SHIPPED', t('ext.shipped'), 'info'], ['COMPLETED', t('ext.completed'), 'success'], ['REFUNDED', t('ext.refunded'), 'danger']]),
      },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'crm-leads': {
    title: t('ext.lead-management'), subtitle: t('ext.register-and-follow-up-leads-then-convert-th'), entity: 'crm-leads', permission: 'crm',
    fields: [
      { name: 'leadCode', label: t('ext.lead-code'), required: true },
      { name: 'leadName', label: t('ext.lead-name'), required: true },
      { name: 'companyName', label: t('ext.company-name') },
      { name: 'contactName', label: t('ext.contact') },
      { name: 'phone', label: t('ext.phone') },
      { name: 'email', label: t('ext.email') },
      { name: 'source', label: t('ext.source'), kind: 'select', defaultValue: 'OTHER', options: o([['WALK_IN', t('ext.walk-in')], ['REFERRAL', t('ext.referral')], ['ONLINE', t('ext.online')], ['EXHIBITION', t('ext.exhibition')], ['OTHER', t('ext.other')]]) },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'NEW', options: o([['NEW', t('ext.new'), 'info'], ['CONTACTED', t('ext.contacted'), 'info'], ['QUALIFIED', t('ext.qualified'), 'warning'], ['CONVERTED', t('ext.converted'), 'success'], ['CLOSED', t('ext.closed'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'crm-opportunities': {
    title: t('ext.opportunity-management'), subtitle: t('ext.opportunity-stage-expected-amount-and-closin'), entity: 'crm-opportunities', permission: 'crm',
    fields: [
      { name: 'opportunityCode', label: t('ext.opportunity-code'), required: true },
      { name: 'opportunityName', label: t('ext.opportunity-name'), required: true },
      { name: 'customerName', label: t('ext.customer-name') },
      { name: 'amount', label: t('ext.expected-amount'), kind: 'decimal' },
      { name: 'stage', label: t('ext.stage'), kind: 'select', defaultValue: 'INITIAL', options: o([['INITIAL', t('ext.initial-contact'), 'neutral'], ['QUALIFICATION', t('ext.qualification'), 'info'], ['PROPOSAL', t('ext.proposal'), 'info'], ['NEGOTIATION', t('ext.negotiation'), 'warning'], ['WON', t('ext.won'), 'success'], ['LOST', t('ext.lost'), 'danger']]) },
      { name: 'expectedCloseDate', label: t('ext.expected-close-date'), kind: 'date' },
      { name: 'ownerName', label: t('ext.owner') },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'crm-activities': {
    title: t('ext.customer-activities'), subtitle: t('ext.follow-up-activity-records-such-as-visits-ca'), entity: 'crm-activities', permission: 'crm',
    fields: [
      { name: 'activityCode', label: t('ext.activity-code'), required: true },
      { name: 'activityType', label: t('ext.activity-type'), kind: 'select', defaultValue: 'CALL', options: o([['CALL', t('ext.phone')], ['VISIT', t('ext.visit')], ['EMAIL', t('ext.email-2')], ['MEETING', t('ext.meeting')], ['OTHER', t('ext.other')]]) },
      { name: 'subject', label: t('ext.subject'), required: true },
      { name: 'customerName', label: t('ext.customer-name') },
      { name: 'ownerName', label: t('ext.owner') },
      { name: 'activityDate', label: t('ext.activity-date'), kind: 'date' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'PLANNED', options: o([['PLANNED', t('ext.planned-2'), 'info'], ['DONE', t('ext.completed'), 'success'], ['CANCELLED', t('ext.cancelled'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
});

function decimalText(value: string) {
  const [whole, rest] = value.split('.');
  const fraction = rest?.replace(/0+$/, '');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}

const MICRO = 1_000_000n;
const DECIMAL_INPUT = /^\d{1,14}(?:\.\d{1,6})?$/;

function microValue(text: string): bigint | null {
  const value = text.trim();
  if (!DECIMAL_INPUT.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * MICRO + BigInt(fraction.padEnd(6, '0'));
}

function microText(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative ? '-' : ''}${abs / MICRO}.${(abs % MICRO).toString().padStart(6, '0')}`;
}

/** 仅用于界面金额预览，最终金额由服务端高精度计算。 */
function microMultiply(quantity: string, unitCost: string): string {
  const q = microValue(quantity);
  const c = microValue(unitCost);
  if (q === null || c === null) return '0.000000';
  return microText((q * c + MICRO / 2n) / MICRO);
}

function microSubtract(a: string, b: string): string {
  return microText((microValue(a) ?? 0n) - (microValue(b) ?? 0n));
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
  const { t } = useI18n();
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
      message.success(t(editing ? 'ext.recordUpdated' : 'ext.recordCreated'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', config.entity] }),
        qc.invalidateQueries({ queryKey: ['customfields'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.saveFailed')),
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
    if (config.entity === 'production-orders') {
      if ('materialId' in changed) {
        const mat = (materialsQ.data?.items ?? []).find((m) => m.id === changed.materialId);
        if (mat) form.setFieldValue('productName', mat.materialName);
      } else if ('bomCode' in changed) {
        const target = (bomsQ.data?.items ?? []).find((b) => String(b.bomCode) === changed.bomCode);
        if (target) form.setFieldValue('productName', String(target.productName ?? ''));
      }
      return;
    }
    if (config.entity === 'inspections' && 'materialId' in changed) {
      const mat = (materialsQ.data?.items ?? []).find((m) => m.id === changed.materialId);
      if (mat) form.setFieldValue('materialName', mat.materialName);
    }
  };

  const disposedInspection = config.entity === 'inspections' && Boolean(editing?.postedAt);

  const inputNode = (f: UiField, disabled = false) => {
    if (f.kind === 'select' || f.kind === 'material' || f.kind === 'warehouse' || f.kind === 'bom') {
      return (
        <Select
          disabled={disabled}
          options={fieldOptions(f)}
          showSearch
          optionFilterProp="label"
          allowClear={!f.required}
          loading={fieldLoading(f)}
        />
      );
    }
    if (f.kind === 'textarea') return <Input.TextArea disabled={disabled} rows={3} maxLength={1000} />;
    if (f.kind === 'date') return <Input disabled={disabled} type="date" />;
    if (f.kind === 'decimal' || f.kind === 'int') return <Input disabled={disabled} className="num" inputMode="decimal" />;
    return <Input disabled={disabled} maxLength={200} />;
  };

  return (
    <Modal
      open
      title={t(editing ? 'ext.editTitle' : 'ext.newTitle', { title: config.title })}
      width={720}
      okText={t('common.save')}
      onOk={form.submit}
      confirmLoading={save.isPending}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)} onValuesChange={handleValuesChange}>
        {disposedInspection && (
          <Alert type="info" showIcon message={t('ext.inspection-disposedReadonly')} style={{ marginBottom: 12 }} />
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 14 }}>
          {formFields.map((f) => (
            <Form.Item
              key={f.name}
              name={f.name}
              label={f.label}
              rules={[
                ...(f.required ? [{ required: true, message: t('ext.fieldRequired', { label: f.label }) }] : []),
                ...(f.kind === 'decimal'
                  ? [{ pattern: /^\d{1,14}(\.\d{1,6})?$/, message: t('ext.decimalPattern') }]
                  : []),
                ...(f.kind === 'int' ? [{ pattern: /^-?\d+$/, message: t('ext.intRequired') }] : []),
              ]}
              style={f.kind === 'textarea' ? { gridColumn: '1 / -1' } : undefined}
            >
              {inputNode(f, disposedInspection && f.name !== 'remark')}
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
  const { t } = useI18n();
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
      message.success(t('ext.depPosted', { no: result.voucherNo, amount: decimalText(result.totalAmount) }));
      setAllocation(result.departments);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'assets', 'depreciation'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.depPostFailed')),
  });
  const [allocation, setAllocation] = useState<AssetDepreciationDepartment[] | null>(null);
  return (
    <Modal open title={t('ext.depTitle')} width={1060} footer={null} onCancel={onClose} destroyOnHidden>
      <Space wrap style={{ marginBottom: 12 }}>
        <Input aria-label={t('ext.depPeriod')} type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        <Text type="secondary">{t('ext.depHint')}</Text>
      </Space>
      {q.error && (
        <Alert type="error" showIcon message={q.error instanceof ApiError ? q.error.message : t('ext.depFailed')} style={{ marginBottom: 12 }} />
      )}
      {allocation && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 12 }}
          message={t('ext.depAllocationTitle')}
          description={allocation.map((row) => `${row.department} ${decimalText(row.amount)}（${row.assetCount}）`).join('　')}
        />
      )}
      {data && (
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <span>{t('ext.depTotalOriginal')}：<b className="num">{decimalText(data.totalOriginalValue)}</b></span>
          <span>{t('ext.depTotalAccumulated')}：<b className="num">{decimalText(data.totalAccumulatedDepreciation)}</b></span>
          <span>{t('ext.depTotalNet')}：<b className="num">{decimalText(data.totalNetValue)}</b></span>
          <div style={{ flex: 1 }} />
          {data.posted ? (
            <Tag color="blue">{t('ext.depAlreadyPosted')}</Tag>
          ) : (
            <Popconfirm
              title={t('ext.depConfirm', { period })}
              description={t('ext.depConfirmDesc')}
              okText={t('ext.depOk')}
              cancelText={t('common.back')}
              onConfirm={() => post.mutate()}
            >
              <Button type="primary" loading={post.isPending}>{t('ext.depPost')}</Button>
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
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.depEmpty')} /> }}
        columns={[
          { title: t('ext.assetCode'), dataIndex: 'assetCode', width: 110 },
          { title: t('ext.assetName'), dataIndex: 'assetName' },
          { title: t('ext.using-department'), dataIndex: 'department', width: 110, render: (v: string | null) => v || '—' },
          { title: t('ext.depreciation-method'), dataIndex: 'depreciationMethod', width: 130, render: (v: string) => t(`ext.method.${String(v).toLowerCase().replace(/_/g, '-')}`) },
          { title: t('ext.originalValue'), dataIndex: 'originalValue', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.residual-value'), dataIndex: 'residualValue', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.purchaseDate'), dataIndex: 'purchaseDate', width: 100, render: (v: string | null) => v || '—' },
          { title: t('ext.usefulLifeMonths'), dataIndex: 'usefulLifeMonths', width: 80, align: 'right' },
          { title: t('ext.monthsUsed'), dataIndex: 'monthsUsed', width: 90, align: 'right' },
          { title: t('ext.monthlyDepreciation'), dataIndex: 'monthlyDepreciation', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.accumulatedDepreciation'), dataIndex: 'accumulatedDepreciation', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.netValue'), dataIndex: 'netValue', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.disposal-date'), dataIndex: 'disposalDate', width: 100, render: (v: string | null) => v || '—' },
        ]}
      />
    </Modal>
  );
}

function DisposalModal({ asset, onClose }: { asset: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [disposalDate, setDisposalDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [disposalAmount, setDisposalAmount] = useState('0');
  const [reason, setReason] = useState('');
  const dispose = useMutation({
    mutationFn: () => extendedApi.disposeAsset(String(asset.id), { disposalDate, disposalAmount: disposalAmount.trim() || '0', reason: reason.trim() }),
    onSuccess: async (result) => {
      message.success(t('ext.disposalPosted', { no: result.voucherNo, gain: decimalText(result.gainOrLoss) }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'assets'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.disposalFailed')),
  });
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(disposalDate) && reason.trim().length > 0;
  return (
    <Modal
      open
      title={t('ext.disposalTitle', { code: String(asset.assetCode ?? '') })}
      onCancel={onClose}
      destroyOnHidden
      okText={t('ext.disposalOk')}
      cancelText={t('common.back')}
      okButtonProps={{ loading: dispose.isPending, disabled: !valid }}
      onOk={() => dispose.mutate()}
    >
      <Alert type="warning" showIcon message={t('ext.disposalHint')} style={{ marginBottom: 12 }} />
      <Form layout="vertical">
        <Form.Item label={t('ext.disposal-date')} required>
          <Input type="date" value={disposalDate} onChange={(e) => setDisposalDate(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.disposal-amount')} extra={t('ext.disposalAmountHint')}>
          <Input value={disposalAmount} onChange={(e) => setDisposalAmount(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.disposalReason')} required>
          <Input.TextArea maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Form.Item>
      </Form>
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
  const { t } = useI18n();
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
      if (payload.some((row) => !row.materialId)) throw new Error(t('ext.bomSelectMaterial'));
      if (payload.some((row) => !/^\d{1,14}(\.\d{1,6})?$/.test(row.quantity) || !/[1-9]/.test(row.quantity))) {
        throw new Error(t('ext.bomQtyPattern'));
      }
      const seen = new Set<string>();
      for (const row of payload) {
        if (seen.has(row.materialId)) throw new Error(t('ext.bomDuplicate'));
        seen.add(row.materialId);
      }
      return extendedApi.replaceBomLines(bomId, payload);
    },
    onSuccess: async (res) => {
      message.success(t('ext.bomSaved', { n: res.items.length }));
      await qc.invalidateQueries({ queryKey: ['extended', 'boms'] });
      onClose();
    },
    onError: (err) =>
      message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('ext.saveFailed')),
  });

  return (
    <Modal
      open
      title={t('ext.bomLinesTitle', { code: String(bom.bomCode ?? ''), name: String(bom.productName ?? '') })}
      width={900}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>{t('common.close')}</Button>,
        ...(canManage
          ? [
              <Button
                key="add"
                icon={<PlusOutlined />}
                onClick={() => setRows((prev) => [...prev, { key: `new-${Date.now()}-${prev.length}`, quantity: '1' }])}
              >
                {t('ext.bomAddLine')}
              </Button>,
              <Button
                key="save"
                type="primary"
                loading={save.isPending}
                disabled={!hydrated}
                onClick={() => save.mutate()}
              >
                {t('ext.bomSaveLines')}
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
          message={linesQ.error instanceof ApiError ? linesQ.error.message : t('ext.bomLoadFailed') }
        />
      )}
      {canManage ? (
        <Table<BomRowDraft>
          size="small"
          rowKey="key"
          loading={linesQ.isLoading || !hydrated}
          dataSource={rows}
          pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.bomEmptyDraft')} /> }}
          columns={[
            { title: t('ext.lineNo'), width: 60, render: (_: unknown, _r: BomRowDraft, index: number) => index + 1 },
            {
              title: t('inventory.column.material'),
              width: 300,
              render: (_: unknown, row: BomRowDraft) => (
                <Select
                  style={{ width: '100%' }}
                  showSearch
                  optionFilterProp="label"
                  placeholder={t('ext.selectMaterial')}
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
              title: t('ext.unitUsage'),
              width: 140,
              render: (_: unknown, row: BomRowDraft) => (
                <Input
                  className="num"
                  inputMode="decimal"
                  placeholder={t('ext.unitUsagePlaceholder')}
                  value={row.quantity ?? ''}
                  onChange={(e) =>
                    setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, quantity: e.target.value } : item)))
                  }
                />
              ),
            },
            {
              title: t('common.remark'),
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
              title: t('common.actions'),
              width: 84,
              render: (_: unknown, row: BomRowDraft) => (
                <Button
                  size="small"
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setRows((prev) => prev.filter((item) => item.key !== row.key))}
                >
                  {t('common.delete')}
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
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.bomEmpty')} /> }}
          columns={[
            { title: t('ext.lineNo'), dataIndex: 'lineNo', width: 60 },
            { title: t('inventory.column.materialCode'), dataIndex: 'materialCode', width: 120 },
            { title: t('inventory.column.materialName'), dataIndex: 'materialName' },
            { title: t('inventory.column.unit'), dataIndex: 'uomCode', width: 70 },
            { title: t('ext.unitUsage'), dataIndex: 'quantity', align: 'right', className: 'num', render: decimalText },
            { title: t('common.remark'), dataIndex: 'remark', render: (v: string | null) => v || '—' },
          ]}
        />
      )}
    </Modal>
  );
}

function IssueModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const orderId = String(order.id);
  const [batchMap, setBatchMap] = useState<Record<string, string>>({});
  const [businessDate, setBusinessDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [issueQty, setIssueQty] = useState('');
  const preview = useQuery({
    queryKey: ['extended', 'production-orders', orderId, 'issue-preview'],
    queryFn: () => extendedApi.productionIssuePreview(orderId),
  });
  const data = preview.data;
  const remaining = Number(data?.order.remainingQty ?? 0);
  const basis = issueQty.trim() === '' ? remaining : Number(issueQty);
  const basisValid = Number.isFinite(basis) && basis > 0 && basis <= remaining;
  const lineQty = (unitQuantity: string, fallback: string) =>
    issueQty.trim() === '' ? fallback : (Number(unitQuantity) * basis).toFixed(6);
  const missingBatch = (data?.lines ?? []).filter(
    (line) => line.trackingType && line.trackingType !== 'NONE' && !batchMap[line.materialId],
  );
  const blockedReason = !data
    ? ''
    : data.bom.status !== 'ACTIVE'
      ? t('ext.issueBomInactive')
      : data.lines.length === 0
        ? t('ext.issueBomEmpty')
        : !data.warehouseId
          ? t('ext.issueNoWarehouse')
          : remaining <= 0
            ? t('ext.issueNothingLeft')
            : '';
  const issue = useMutation({
    mutationFn: () =>
      extendedApi.issueProductionOrder(orderId, {
        quantity: issueQty.trim() || undefined,
        businessDate: businessDate || undefined,
        batches: Object.entries(batchMap)
          .filter(([, batchNo]) => batchNo)
          .map(([materialId, batchNo]) => ({ materialId, batchNo })),
      }),
    onSuccess: async (res) => {
      message.success(t('ext.issueDone', { n: res.issuedLineCount, cost: decimalText(res.materialCost) }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.issueFailed')),
  });

  return (
    <Modal
      open
      title={t('ext.issueTitle', { no: String(order.productionNo ?? '') })}
      width={920}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>{t('common.cancel')}</Button>,
        <Button
          key="ok"
          type="primary"
          loading={issue.isPending}
          disabled={!data || Boolean(blockedReason) || missingBatch.length > 0 || !basisValid}
          onClick={() => issue.mutate()}
        >
          {t('ext.issueConfirm')}
        </Button>,
      ]}
    >
      {preview.isError && (
        <Alert
          type="error"
          showIcon
          message={preview.error instanceof ApiError ? preview.error.message : t('ext.issueLoadFailed') }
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
            message={t('ext.issueHint', { warehouse: data.warehouseName ?? '—', qty: decimalText(data.order.quantity) })}
            description={t('ext.issueProgress', { issued: decimalText(data.order.issuedQty), remaining: decimalText(data.order.remainingQty) })}
          />
          <Space style={{ marginBottom: 12 }} wrap>
            <span>{t('ext.issueDate')}</span>
            <Input
              type="date"
              aria-label={t('ext.issueDate')}
              value={businessDate}
              onChange={(e) => setBusinessDate(e.target.value)}
              style={{ width: 160 }}
            />
            <span>{t('ext.issueBasisQty')}</span>
            <Input
              aria-label={t('ext.issueBasisQty')}
              placeholder={decimalText(data.order.remainingQty)}
              value={issueQty}
              onChange={(e) => setIssueQty(e.target.value)}
              style={{ width: 140 }}
            />
            {!basisValid && <Text type="danger">{t('ext.issueBasisInvalid', { remaining: decimalText(data.order.remainingQty) })}</Text>}
            {missingBatch.length > 0 && (
              <Text type="warning">{t('ext.issueBatchWarning')}</Text>
            )}
          </Space>
          <Table<ProductionIssuePreviewLine>
            size="small"
            rowKey="lineId"
            dataSource={data.lines}
            pagination={false}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.issueBomEmpty')} /> }}
            columns={[
              { title: t('ext.lineNo'), dataIndex: 'lineNo', width: 56 },
              {
                title: t('inventory.column.material'),
                render: (_: unknown, line: ProductionIssuePreviewLine) => (
                  <span>
                    {line.materialCode ?? '—'} · {line.materialName ?? t('ext.unknownMaterial')}
                    {line.materialStatus && line.materialStatus !== 'ACTIVE' && (
                      <Tag color="red" style={{ marginLeft: 6 }}>{t('ext.tagDisabled')}</Tag>
                    )}
                  </span>
                ),
              },
              {
                title: t('ext.unitUsage'),
                dataIndex: 'unitQuantity',
                align: 'right',
                className: 'num',
                render: decimalText,
                width: 90,
              },
              {
                title: t('ext.issueQty'),
                align: 'right',
                className: 'num',
                render: (_: unknown, line: ProductionIssuePreviewLine) => <b>{decimalText(lineQty(line.unitQuantity, line.requiredQty))}</b>,
                width: 110,
              },
              { title: t('inventory.column.unit'), dataIndex: 'uomCode', width: 64, render: (v: string | null) => v ?? '—' },
              {
                title: t('ext.batchOrSerial'),
                width: 240,
                render: (_: unknown, line: ProductionIssuePreviewLine) => {
                  if (!line.trackingType || line.trackingType === 'NONE') {
                    return <Text type="secondary">{t('ext.noBatchNeeded')}</Text>;
                  }
                  if (line.batches.length === 0) {
                    return <Text type="danger">{t('ext.noBatchStock')}</Text>;
                  }
                  return (
                    <Select
                      style={{ width: 220 }}
                      placeholder={t('ext.selectBatch')}
                      value={batchMap[line.materialId]}
                      options={line.batches.map((batch) => ({
                        value: batch.batchNo,
                        label: t('ext.batchOption', { no: batch.batchNo, qty: decimalText(batch.quantity) }),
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
  const { t } = useI18n();
  const qc = useQueryClient();
  const orderId = String(order.id);
  const planned = Number(order.quantity ?? 0);
  const completedBefore = Number(order.completedQty ?? 0);
  const remaining = Math.max(0, planned - completedBefore);
  const [quantity, setQuantity] = useState(String(order.completedQty ? remaining : planned));
  const [final, setFinal] = useState(false);
  const [businessDate, setBusinessDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const tracking = String(order.materialTrackingType ?? 'NONE');
  const needBatch = tracking === 'BATCH' || tracking === 'SERIAL';
  const complete = useMutation({
    mutationFn: () => {
      const qty = quantity.trim();
      if (!/^\d{1,14}(\.\d{1,6})?$/.test(qty) || !/[1-9]/.test(qty)) {
        throw new Error(t('ext.completeQtyPattern'));
      }
      if (Number(qty) > remaining) {
        throw new Error(t('ext.completeExceedsRemaining', { remaining: decimalText(remaining.toFixed(6)) }));
      }
      if (needBatch && !batchNo.trim()) {
        throw new Error(t('ext.completeBatchRequired', { kind: t(tracking === 'SERIAL' ? 'ext.serialNo' : 'ext.batchNo') }));
      }
      return extendedApi.completeProductionOrder(orderId, {
        quantity: qty,
        final,
        businessDate: businessDate || undefined,
        batchNo: batchNo.trim() || undefined,
        expiryDate: expiryDate || undefined,
      });
    },
    onSuccess: async (res) => {
      message.success(t('ext.completeDone', { cost: decimalText(res.completedCost), unitCost: decimalText(res.unitCost) }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) =>
      message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('ext.completeFailed')),
  });

  return (
    <Modal
      open
      title={t('ext.completeTitle', { no: String(order.productionNo ?? '') })}
      width={560}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>{t('common.cancel')}</Button>,
        <Button key="ok" type="primary" loading={complete.isPending} onClick={() => complete.mutate()}>{t('ext.completeConfirm')}</Button>,
      ]}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 14 }}
        message={t('ext.completeHint', { material: String(order.materialName ?? order.productName ?? ''), warehouse: String(order.warehouseName ?? '—') })}
        description={t('ext.completeProgress', { completed: decimalText(completedBefore.toFixed(6)), remaining: decimalText(remaining.toFixed(6)) })}
      />
      <Form layout="vertical">
        <Form.Item label={t('ext.completedQty')} required>
          <Input className="num" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Form.Item>
        <Form.Item extra={t('ext.completeFinalHint')}>
          <Checkbox checked={final} onChange={(e) => setFinal(e.target.checked)}>{t('ext.completeFinal')}</Checkbox>
        </Form.Item>
        <Form.Item label={t('ext.completedDate')}>
          <Input type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
        </Form.Item>
        <Form.Item label={t(tracking === 'SERIAL' ? 'ext.serialNo' : 'ext.batchNo')} required={needBatch}>
          <Input
            maxLength={100}
            value={batchNo}
            placeholder={t(needBatch ? 'ext.completeBatchPlaceholder' : 'ext.optional')}
            onChange={(e) => setBatchNo(e.target.value)}
          />
        </Form.Item>
        <Form.Item label={t('ext.expiryDateOptional')}>
          <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function ProductionCostModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const orderId = String(order.id);
  const [laborCost, setLaborCost] = useState('');
  const [overheadCost, setOverheadCost] = useState('');
  const [businessDate, setBusinessDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [remark, setRemark] = useState('');
  const record = useMutation({
    mutationFn: () =>
      extendedApi.recordProductionCost(orderId, {
        laborCost: laborCost.trim() || undefined,
        overheadCost: overheadCost.trim() || undefined,
        businessDate: businessDate || undefined,
        remark: remark.trim() || undefined,
      }),
    onSuccess: async (res) => {
      message.success(t('ext.costDone', { no: res.voucherNo }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.costFailed')),
  });
  const valid = /[1-9]/.test(laborCost.trim()) || /[1-9]/.test(overheadCost.trim());
  return (
    <Modal
      open
      title={t('ext.costTitle', { no: String(order.productionNo ?? '') })}
      onCancel={onClose}
      destroyOnHidden
      okText={t('ext.costConfirm')}
      cancelText={t('common.cancel')}
      okButtonProps={{ loading: record.isPending, disabled: !valid }}
      onOk={() => record.mutate()}
    >
      <Alert type="info" showIcon message={t('ext.costHint')} style={{ marginBottom: 12 }} />
      <Form layout="vertical">
        <Form.Item label={t('ext.laborCost')} extra={t('ext.costAccumulated', { amount: decimalText(String(order.laborCost ?? '0')) })}>
          <Input className="num" inputMode="decimal" value={laborCost} onChange={(e) => setLaborCost(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.overheadCost')} extra={t('ext.costAccumulated', { amount: decimalText(String(order.overheadCost ?? '0')) })}>
          <Input className="num" inputMode="decimal" value={overheadCost} onChange={(e) => setOverheadCost(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.issueDate')}>
          <Input type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.remark')}>
          <Input.TextArea maxLength={1000} rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

const INSPECTION_RESULT_KEY: Record<string, string> = {
  PENDING: 'ext.pending', PASS: 'ext.pass', FAIL: 'ext.fail', CONCESSION: 'ext.concession',
};
const INSPECTION_RESULT_TONE: Record<string, string> = {
  PENDING: 'neutral', PASS: 'success', FAIL: 'danger', CONCESSION: 'warning',
};

function InspectionDisposeModal({ inspection, onClose }: { inspection: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const inspectionId = String(inspection.id);
  const failed = inspection.result === 'FAIL';
  const quantity = String(inspection.quantity ?? '0');
  const qualifiedQty = String(inspection.qualifiedQty ?? '0');
  const stockInQty = failed ? '0.000000' : qualifiedQty;
  const rejectedQty = microSubtract(quantity, qualifiedQty);
  const [dispositionDate, setDispositionDate] = useState(() =>
    typeof inspection.inspectedDate === 'string' && inspection.inspectedDate
      ? inspection.inspectedDate
      : new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [unitCost, setUnitCost] = useState<string | null>(null);
  const [remark, setRemark] = useState('');
  const materialsQ = useQuery({
    queryKey: ['extended', 'options', 'materials'],
    queryFn: () => masterdataApi.materials({ page: 1, size: 100 }),
  });
  const warehousesQ = useQuery({
    queryKey: ['extended', 'options', 'warehouses'],
    queryFn: () => inventoryApi.warehouses({ page: 1, size: 100 }),
  });
  const material = (materialsQ.data?.items ?? []).find((m) => m.id === inspection.materialId);
  const warehouse = (warehousesQ.data?.items ?? []).find((w) => w.id === inspection.warehouseId);
  const standardPrice = material?.standardPrice ?? '0';
  const effectiveUnitCost = unitCost === null ? standardPrice : unitCost.trim();
  const amount = failed ? '0.000000' : microMultiply(stockInQty, effectiveUnitCost || '0');
  const missingRefs = !inspection.materialId || !inspection.warehouseId;
  const missingMaterial = !materialsQ.isLoading && Boolean(inspection.materialId) && !material;
  const missingWarehouse = !warehousesQ.isLoading && Boolean(inspection.warehouseId) && !warehouse;
  const missingBatch = material?.trackingType !== 'NONE' && !inspection.batchNo;
  const costValid = failed || effectiveUnitCost === '' || DECIMAL_INPUT.test(effectiveUnitCost);
  const valid = Boolean(dispositionDate) && costValid && !missingRefs && !missingMaterial && !missingWarehouse && !missingBatch;
  const resultText = t(INSPECTION_RESULT_KEY[String(inspection.result)] ?? 'ext.pending');
  const resultTone = statusToneStyle[INSPECTION_RESULT_TONE[String(inspection.result)] ?? 'neutral'];
  const materialLabel = material ? `${material.materialCode} · ${material.materialName}` : String(inspection.materialName ?? '—') || '—';
  const warehouseLabel = warehouse ? `${warehouse.warehouseCode} · ${warehouse.warehouseName}` : '—';

  const dispose = useMutation({
    mutationFn: () => extendedApi.disposeInspection(inspectionId, {
      dispositionDate,
      unitCost: failed ? undefined : (unitCost === null ? undefined : unitCost.trim() || undefined),
      remark: remark.trim() || undefined,
    }),
    onSuccess: async (res) => {
      if (res.stockInQty !== '0.000000') {
        message.success(t('ext.inspection-dispose.success', { qty: decimalText(res.stockInQty), amount: decimalText(res.inventoryAmount) }));
      } else {
        message.success(t('ext.inspection-dispose.successNoStock'));
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'inspections'] }),
        qc.invalidateQueries({ queryKey: ['inventory'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.saveFailed')),
  });

  return (
    <Modal
      open
      title={t('ext.inspection-dispose.title', { no: String(inspection.inspectionNo ?? '') })}
      width={760}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><SafetyCertificateOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{resultText} · {String(inspection.inspectionNo ?? '')}</div>
          {failed ? t('ext.inspection-dispose.failNotice') : t('ext.inspection-dispose.lead')}
        </div>
      </div>
      <div className="nx-modal-section" style={{ marginTop: 14 }}>
        <div className="nx-modal-section-title">
          {t('ext.inspection-dispose.summary')}
          <span className="nx-modal-section-extra">{String(inspection.inspectionType ?? '')}{inspection.batchNo ? ` · ${t('ext.inspection-dispose.batch')} ${String(inspection.batchNo)}` : ''}</span>
        </div>
        <dl className="nx-modal-kv" style={{ gridTemplateColumns: '88px minmax(0, 1fr) 88px minmax(0, 1fr)' }}>
          <dt>{t('ext.inspection-dispose.material')}</dt>
          <dd>{materialLabel}</dd>
          <dt>{t('ext.inspection-dispose.result')}</dt>
          <dd><Tag style={{ margin: 0, border: 'none', ...resultTone }}>{resultText}</Tag></dd>
          <dt>{t('ext.inspection-dispose.warehouse')}</dt>
          <dd>{warehouseLabel}</dd>
          <dt>{t('ext.inspection-dispose.batch')}</dt>
          <dd>{inspection.batchNo ? String(inspection.batchNo) : '—'}</dd>
          <dt>{t('ext.inspection-dispose.quantity')}</dt>
          <dd className="num">{decimalText(quantity)}</dd>
          <dt>{t('ext.inspection-dispose.qualified')}</dt>
          <dd className="num">{decimalText(qualifiedQty)}</dd>
          <dt>{t('ext.inspection-dispose.rejected')}</dt>
          <dd className="num">{decimalText(rejectedQty)}</dd>
          <dt>{t('ext.inspection-dispose.stockIn')}</dt>
          <dd className="num" style={{ color: '#4338ca', fontWeight: 700 }}>{decimalText(stockInQty)}</dd>
        </dl>
      </div>
      <div className="nx-modal-section">
        <div className="nx-modal-section-title">{t('ext.inspection-dispose.form')}</div>
        <Form layout="vertical">
          <div style={{ display: 'grid', gridTemplateColumns: failed ? '1fr' : 'repeat(2, minmax(0, 1fr))', columnGap: 14 }}>
            <Form.Item label={t('ext.inspection-dispose.date')} required>
              <Input type="date" value={dispositionDate} onChange={(e) => setDispositionDate(e.target.value)} />
            </Form.Item>
            {!failed && (
              <Form.Item
                label={t('ext.inspection-dispose.unitCost')}
                extra={t('ext.inspection-dispose.unitCostExtra', { price: decimalText(standardPrice) })}
              >
                <Input
                  className="num"
                  inputMode="decimal"
                  value={unitCost ?? ''}
                  placeholder={decimalText(standardPrice)}
                  status={costValid ? undefined : 'error'}
                  onChange={(e) => setUnitCost(e.target.value)}
                />
              </Form.Item>
            )}
          </div>
          {!failed && (
            <div className="nx-inspection-total">
              <span>{t('ext.inspection-dispose.amount')}</span>
              <strong className="num">{decimalText(amount)}</strong>
            </div>
          )}
          <Form.Item label={t('ext.remark')}>
            <Input.TextArea maxLength={1000} rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} />
          </Form.Item>
        </Form>
      </div>
      {missingRefs && <Alert type="warning" showIcon message={t('ext.inspection-dispose.missingRefs')} style={{ marginTop: 12 }} />}
      {missingMaterial && <Alert type="error" showIcon message={t('ext.inspection-dispose.noMaterial')} style={{ marginTop: 12 }} />}
      {missingWarehouse && <Alert type="error" showIcon message={t('ext.inspection-dispose.noWarehouse')} style={{ marginTop: 12 }} />}
      {missingBatch && <Alert type="warning" showIcon message={t('ext.inspection-dispose.batchExtra')} style={{ marginTop: 12 }} />}
      {dispose.error && (
        <Alert type="error" showIcon style={{ marginTop: 12 }}
          message={dispose.error instanceof ApiError ? dispose.error.message : t('ext.saveFailed')} />
      )}
      <div className="nx-modal-actions">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="primary" icon={<SafetyCertificateOutlined />} loading={dispose.isPending} disabled={!valid} onClick={() => dispose.mutate()}>
          {t('ext.inspection-dispose.confirm')}
        </Button>
      </div>
    </Modal>
  );
}

export function ExtendedPage({ entity }: { entity: string }) {
  const { t } = useI18n();
  const config = buildConfigs(t)[entity];
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const isAdmin = (me.data?.user.roles ?? []).includes('ADMIN');
  const canView = isAdmin || permissions.has(`${config.permission}:view`);
  const canManage = isAdmin || permissions.has(`${config.permission}:manage`);
  const canStockManage = isAdmin || permissions.has(PERMISSIONS.INVENTORY_STOCK_MANAGE);
  const canLedgerManage = isAdmin || permissions.has(PERMISSIONS.FINANCE_LEDGER_MANAGE);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<string>();
  const [editing, setEditing] = useState<Record<string, unknown> | null | undefined>(undefined);
  const [attachRow, setAttachRow] = useState<Record<string, unknown> | null>(null);
  const [bomRow, setBomRow] = useState<Record<string, unknown> | null>(null);
  const [issueRow, setIssueRow] = useState<Record<string, unknown> | null>(null);
  const [completeRow, setCompleteRow] = useState<Record<string, unknown> | null>(null);
  const [disposeRow, setDisposeRow] = useState<Record<string, unknown> | null>(null);
  const [costRow, setCostRow] = useState<Record<string, unknown> | null>(null);
  const [inspectionRow, setInspectionRow] = useState<Record<string, unknown> | null>(null);
  const [depOpen, setDepOpen] = useState(false);
  const objectType = EXTENDED_ENTITY_OBJECT_TYPE[config.entity];
  const customDefs = useCustomFieldDefs(objectType);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const cancelOrder = useMutation({
    mutationFn: (id: string) => extendedApi.update('production-orders', id, { status: 'CANCELLED' }),
    onSuccess: async () => {
      message.success(t('ext.orderCancelled'));
      await qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.orderCancelFailed')),
  });
  const convertLead = useMutation({
    mutationFn: (id: string) => crmApi.convertLead(id),
    onSuccess: async (c) => {
      message.success(t('ext.leadConverted', { code: c.customerCode, name: c.customerName }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', config.entity] }),
        qc.invalidateQueries({ queryKey: ['masterdata'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.convertFailed')),
  });

  const statusField = config.fields.find((f) => f.name === 'status' || f.name === 'stage');
  const list = useQuery({
    queryKey: ['extended', config.entity, page, keyword, status],
    queryFn: () => extendedApi.list(config.entity, { page, size: 20, keyword, status }),
    enabled: canView,
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title={t('ext.noPermission')} />;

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
            <Button onClick={() => setDepOpen(true)}>{t('ext.depCalc')}</Button>
          )}
          {canManage && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>
              {t('ext.create')}
            </Button>
          )}
        </Space>
      </div>
      <Card size="small" className="nx-table">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <Input.Search
            placeholder={t('ext.search')}
            allowClear
            style={{ width: 260 }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }}
          />
          {statusField?.options && (
            <Select
              allowClear
              placeholder={t('ext.allStatus')}
              style={{ width: 130 }}
              value={status}
              options={statusField.options.map((x) => ({ value: x.value, label: x.label }))}
              onChange={(v) => { setPage(1); setStatus(v); }}
            />
          )}
        </div>
        {list.isError ? (
          <Alert type="error" showIcon message={list.error instanceof ApiError ? list.error.message : t('ext.loadFailed')} />
        ) : (
          <Table<Record<string, unknown>>
            size="small"
            rowKey="id"
            loading={list.isFetching}
            dataSource={list.data?.items ?? []}
            scroll={{ x: 'max-content' }}
            pagination={{ current: page, pageSize: 20, total: list.data?.total ?? 0, showSizeChanger: false, onChange: setPage, showTotal: (n) => t('common.total', { n }) }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.emptyRecords', { title: config.title })} /> }}
            columns={[
              ...tableFields.map((f) => ({
                title: f.label,
                dataIndex: f.name,
                key: f.name,
                render: (value: unknown) => renderCell(f, value),
              })),
              ...(customFieldColumn(customDefs, t) ? [customFieldColumn(customDefs, t)!] : []),
              {
                title: t('common.actions'),
                key: '__actions',
                fixed: 'right' as const,
                width: !canManage
                  ? 70
                  : config.entity === 'crm-leads'
                    ? 230
                    : config.entity === 'production-orders'
                      ? 300
                      : config.entity === 'boms' || config.entity === 'assets'
                        ? 190
                        : config.entity === 'inspections'
                          ? 210
                          : 130,
                render: (_: unknown, record: Record<string, unknown>) => (
                  <Space size={0}>
                    {config.entity === 'boms' && (
                      <Button size="small" type="link" onClick={() => setBomRow(record)}>
                        {t('ext.bomLines')}
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && canStockManage && (record.status === 'PLANNED' || record.status === 'IN_PROGRESS') && (
                      <Button size="small" type="link" onClick={() => setIssueRow(record)}>
                        {t('ext.issue')}
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && canStockManage && record.status === 'IN_PROGRESS' && (
                      <Button size="small" type="link" onClick={() => setCompleteRow(record)}>
                        {t('ext.complete')}
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && canLedgerManage && record.status === 'IN_PROGRESS' && (
                      <Button size="small" type="link" onClick={() => setCostRow(record)}>
                        {t('ext.cost')}
                      </Button>
                    )}
                    {config.entity === 'production-orders' && canManage && record.status === 'PLANNED' && (
                      <Popconfirm
                        title={t('ext.cancelOrderConfirm')}
                        okText={t('ext.cancelOrderOk')}
                        cancelText={t('ext.cancelOrderCancel')}
                        onConfirm={() => cancelOrder.mutate(String(record.id))}
                      >
                        <Button
                          size="small"
                          type="link"
                          danger
                          loading={cancelOrder.isPending && cancelOrder.variables === String(record.id)}
                        >
                          {t('ext.cancelOrder')}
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
                        {t('ext.convertLead')}
                      </Button>
                    )}
                    {config.entity === 'assets' && canManage && canLedgerManage && record.status !== 'DISPOSED' && (
                      <Button size="small" type="link" onClick={() => setDisposeRow(record)}>
                        {t('ext.dispose')}
                      </Button>
                    )}
                    {config.entity === 'inspections' && Boolean(record.postedAt) && (
                      <Tag style={{ margin: '0 6px', border: 'none', ...statusToneStyle.success }}>{t('ext.inspection-disposed')}</Tag>
                    )}
                    {config.entity === 'inspections' && !record.postedAt && record.result !== 'PENDING' && canManage && canStockManage && (
                      <Button size="small" type="link" onClick={() => setInspectionRow(record)}>
                        {t('ext.inspection-dispose')}
                      </Button>
                    )}
                    {canManage && (
                      <Button size="small" type="link" onClick={() => setEditing(record)}>
                        {t('common.edit')}
                      </Button>
                    )}
                    <Button size="small" type="link" onClick={() => setAttachRow(record)}>
                      {t('ext.attachments')}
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
          title={t('ext.attachmentsTitle', { title: config.title, no: String(attachRow[config.fields[0]?.name ?? ''] ?? '') })}
          entityType={objectType}
          entityId={String(attachRow.id)}
          onClose={() => setAttachRow(null)}
        />
      )}
      {depOpen && config.entity === 'assets' && (
        <DepreciationModal onClose={() => setDepOpen(false)} />
      )}
      {disposeRow && config.entity === 'assets' && (
        <DisposalModal asset={disposeRow} onClose={() => setDisposeRow(null)} />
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
      {costRow && config.entity === 'production-orders' && (
        <ProductionCostModal order={costRow} onClose={() => setCostRow(null)} />
      )}
      {inspectionRow && config.entity === 'inspections' && (
        <InspectionDisposeModal inspection={inspectionRow} onClose={() => setInspectionRow(null)} />
      )}
    </div>
  );
}
