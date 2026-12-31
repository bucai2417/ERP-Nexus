import { DeleteOutlined, PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Checkbox, Empty, Form, Input, Modal, Popconfirm, Result, Select, Space, Spin, Table, Tag, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { AttachmentsPanel, AttachmentDrawer } from '../../components/AttachmentsPanel';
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
  kind?: 'text' | 'textarea' | 'decimal' | 'int' | 'date' | 'select' | 'material' | 'warehouse' | 'bom' | 'project';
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
  'attendance-records': {
    title: t('ext.attendance-records'), subtitle: t('ext.attendance-records-sub'), entity: 'attendance-records', permission: 'hr',
    fields: [
      { name: 'employeeNo', label: t('ext.employee-no'), required: true },
      { name: 'employeeName', label: t('ext.name') },
      { name: 'workDate', label: t('ext.work-date'), kind: 'date', required: true },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'PRESENT', options: o([['PRESENT', t('ext.att-present'), 'success'], ['ABSENT', t('ext.att-absent'), 'danger'], ['LEAVE', t('ext.att-leave'), 'warning'], ['LATE', t('ext.att-late'), 'warning']]) },
      { name: 'workHours', label: t('ext.work-hours'), kind: 'decimal', defaultValue: '8' },
      { name: 'overtimeHours', label: t('ext.overtime-hours'), kind: 'decimal' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'payroll-records': {
    title: t('ext.payroll-records'), subtitle: t('ext.payroll-records-sub'), entity: 'payroll-records', permission: 'hr',
    fields: [
      { name: 'employeeNo', label: t('ext.employee-no'), required: true },
      { name: 'employeeName', label: t('ext.name') },
      { name: 'period', label: t('ext.period'), required: true },
      { name: 'baseSalary', label: t('ext.base-salary'), kind: 'decimal' },
      { name: 'allowance', label: t('ext.allowance'), kind: 'decimal' },
      { name: 'overtimePay', label: t('ext.overtime-pay'), kind: 'decimal' },
      { name: 'deduction', label: t('ext.deduction'), kind: 'decimal' },
      { name: 'socialInsurance', label: t('ext.social-insurance'), kind: 'decimal' },
      { name: 'tax', label: t('ext.tax'), kind: 'decimal' },
      { name: 'netPay', label: t('ext.net-pay'), kind: 'decimal' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'DRAFT', options: o([['DRAFT', t('ext.payroll-draft'), 'neutral'], ['PAID', t('ext.payroll-paid'), 'success']]) },
      { name: 'paidDate', label: t('ext.paid-date'), kind: 'date' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'performance-reviews': {
    title: t('ext.performance-reviews'), subtitle: t('ext.performance-reviews-sub'), entity: 'performance-reviews', permission: 'hr',
    fields: [
      { name: 'employeeNo', label: t('ext.employee-no'), required: true },
      { name: 'employeeName', label: t('ext.name') },
      { name: 'period', label: t('ext.period'), required: true },
      { name: 'score', label: t('ext.score'), kind: 'int' },
      { name: 'grade', label: t('ext.grade') },
      { name: 'reviewerName', label: t('ext.reviewer-name') },
      { name: 'reviewDate', label: t('ext.review-date'), kind: 'date' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'recruitment-requests': {
    title: t('ext.recruitment-requests'), subtitle: t('ext.recruitment-requests-sub'), entity: 'recruitment-requests', permission: 'hr',
    fields: [
      { name: 'requestNo', label: t('ext.request-no'), required: true },
      { name: 'position', label: t('ext.position'), required: true },
      { name: 'department', label: t('ext.department') },
      { name: 'headcount', label: t('ext.headcount'), kind: 'int', defaultValue: '1' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'OPEN', options: o([['OPEN', t('ext.recruitment-open'), 'success'], ['CLOSED', t('ext.recruitment-closed'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'recruitment-candidates': {
    title: t('ext.recruitment-candidates'), subtitle: t('ext.recruitment-candidates-sub'), entity: 'recruitment-candidates', permission: 'hr',
    fields: [
      { name: 'candidateName', label: t('ext.candidate-name'), required: true },
      { name: 'position', label: t('ext.position') },
      { name: 'phone', label: t('ext.phone') },
      { name: 'stage', label: t('ext.stage'), kind: 'select', defaultValue: 'APPLIED', options: o([['APPLIED', t('ext.stage-applied'), 'neutral'], ['INTERVIEW', t('ext.stage-interview'), 'info'], ['OFFERED', t('ext.stage-offered'), 'warning'], ['HIRED', t('ext.stage-hired'), 'success'], ['REJECTED', t('ext.stage-rejected'), 'danger']]) },
      { name: 'interviewDate', label: t('ext.interview-date'), kind: 'date' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'retail-members': {
    title: t('ext.retail-members'), subtitle: t('ext.retail-members-sub'), entity: 'retail-members', permission: 'retail',
    fields: [
      { name: 'memberNo', label: t('ext.member-no'), required: true },
      { name: 'memberName', label: t('ext.member-name'), required: true },
      { name: 'phone', label: t('ext.phone') },
      { name: 'level', label: t('ext.level'), kind: 'select', defaultValue: 'NORMAL', options: o([['NORMAL', t('ext.level-normal'), 'neutral'], ['SILVER', t('ext.level-silver'), 'info'], ['GOLD', t('ext.level-gold'), 'warning']]) },
      { name: 'points', label: t('ext.points'), kind: 'int' },
      { name: 'totalSpent', label: t('ext.total-spent'), kind: 'decimal' },
      { name: 'joinDate', label: t('ext.join-date'), kind: 'date' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'ACTIVE', options: o([['ACTIVE', t('ext.active'), 'success'], ['DISABLED', t('ext.disabled'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'pos-orders': {
    title: t('ext.pos-orders'), subtitle: t('ext.pos-orders-sub'), entity: 'pos-orders', permission: 'retail',
    fields: [
      { name: 'orderNo', label: t('ext.order-no'), required: true },
      { name: 'storeName', label: t('ext.store-name') },
      { name: 'memberName', label: t('ext.member-name') },
      { name: 'amount', label: t('ext.order-amount'), kind: 'decimal' },
      { name: 'paymentMethod', label: t('ext.payment-method'), kind: 'select', defaultValue: 'CASH', options: o([['CASH', t('ext.pay-cash'), 'neutral'], ['WECHAT', t('ext.pay-wechat'), 'success'], ['ALIPAY', t('ext.pay-alipay'), 'info'], ['CARD', t('ext.pay-card'), 'info']]) },
      { name: 'orderDate', label: t('ext.order-date'), kind: 'date' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'COMPLETED', options: o([['COMPLETED', t('ext.completed'), 'success'], ['REFUNDED', t('ext.refunded'), 'danger']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'retail-daily-closings': {
    title: t('ext.retail-daily-closings'), subtitle: t('ext.retail-daily-closings-sub'), entity: 'retail-daily-closings', permission: 'retail',
    fields: [
      { name: 'storeName', label: t('ext.store-name'), required: true },
      { name: 'closeDate', label: t('ext.close-date'), kind: 'date', required: true },
      { name: 'totalSales', label: t('ext.total-sales'), kind: 'decimal' },
      { name: 'totalRefund', label: t('ext.total-refund'), kind: 'decimal' },
      { name: 'cashTotal', label: t('ext.cash-total'), kind: 'decimal' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'OPEN', options: o([['OPEN', t('ext.closing-open'), 'warning'], ['CLOSED', t('ext.closing-closed'), 'success']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'project-tasks': {
    title: t('ext.project-tasks'), subtitle: t('ext.project-tasks-sub'), entity: 'project-tasks', permission: 'project',
    fields: [
      { name: 'projectId', label: t('ext.project'), kind: 'project', required: true },
      { name: 'taskName', label: t('ext.task-name'), required: true },
      { name: 'assignee', label: t('ext.assignee') },
      { name: 'startDate', label: t('ext.start-date'), kind: 'date' },
      { name: 'dueDate', label: t('ext.due-date'), kind: 'date' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'TODO', options: o([['TODO', t('ext.task-todo'), 'neutral'], ['IN_PROGRESS', t('ext.task-in-progress'), 'info'], ['DONE', t('ext.task-done'), 'success']]) },
      { name: 'progress', label: t('ext.progress'), kind: 'int' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'project-costs': {
    title: t('ext.project-costs'), subtitle: t('ext.project-costs-sub'), entity: 'project-costs', permission: 'project',
    fields: [
      { name: 'projectId', label: t('ext.project'), kind: 'project', required: true },
      { name: 'category', label: t('ext.cost-category'), kind: 'select', defaultValue: 'OTHER', options: o([['LABOR', t('ext.cost-labor'), 'info'], ['MATERIAL', t('ext.cost-material'), 'warning'], ['EXPENSE', t('ext.cost-expense'), 'neutral'], ['OTHER', t('ext.cost-other'), 'neutral']]) },
      { name: 'amount', label: t('ext.amount'), kind: 'decimal' },
      { name: 'costDate', label: t('ext.cost-date'), kind: 'date' },
      { name: 'description', label: t('ext.description') },
    ],
  },
  'saas-plans': {
    title: t('ext.saas-plans'), subtitle: t('ext.saas-plans-sub'), entity: 'saas-plans', permission: 'saas',
    fields: [
      { name: 'planCode', label: t('ext.plan-code'), required: true },
      { name: 'planName', label: t('ext.plan-name'), required: true },
      { name: 'monthlyPrice', label: t('ext.monthly-price'), kind: 'decimal' },
      { name: 'userLimit', label: t('ext.user-limit'), kind: 'int' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'ACTIVE', options: o([['ACTIVE', t('ext.plan-active'), 'success'], ['ARCHIVED', t('ext.plan-archived'), 'neutral']]) },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'saas-bills': {
    title: t('ext.saas-bills'), subtitle: t('ext.saas-bills-sub'), entity: 'saas-bills', permission: 'saas',
    fields: [
      { name: 'billNo', label: t('ext.bill-no'), required: true },
      { name: 'customerName', label: t('ext.customer-name') },
      { name: 'period', label: t('ext.period'), required: true },
      { name: 'amount', label: t('ext.amount'), kind: 'decimal' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'UNPAID', options: o([['UNPAID', t('ext.bill-unpaid'), 'warning'], ['PAID', t('ext.bill-paid'), 'success']]) },
      { name: 'dueDate', label: t('ext.due-date'), kind: 'date' },
      { name: 'remark', label: t('ext.remark'), kind: 'textarea', hideInTable: true },
    ],
  },
  'industry-plugins': {
    title: t('ext.industry-plugins'), subtitle: t('ext.industry-plugins-sub'), entity: 'industry-plugins', permission: 'plugin',
    fields: [
      { name: 'pluginCode', label: t('ext.plugin-code'), required: true },
      { name: 'pluginName', label: t('ext.plugin-name'), required: true },
      { name: 'category', label: t('ext.category') },
      { name: 'version', label: t('ext.version'), defaultValue: '1.0.0' },
      { name: 'status', label: t('ext.status'), kind: 'select', defaultValue: 'AVAILABLE', options: o([['AVAILABLE', t('ext.plugin-available'), 'info'], ['ENABLED', t('ext.plugin-enabled'), 'success'], ['DISABLED', t('ext.plugin-disabled'), 'neutral']]) },
      { name: 'description', label: t('ext.description'), kind: 'textarea', hideInTable: true },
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

/** 界面金额预览：应发 = 基本 + 津贴 + 加班 − 扣款；实发 = 应发 − 社保 − 个税，最终以服务端计算为准。 */
function payrollAmountsFrom(row: Record<string, unknown>) {
  const value = (key: string) => microValue(String(row[key] ?? '0')) ?? 0n;
  const gross = value('baseSalary') + value('allowance') + value('overtimePay') - value('deduction');
  const expectedNet = gross - value('socialInsurance') - value('tax');
  const net = value('netPay');
  return {
    gross: microText(gross),
    expectedNet: microText(expectedNet),
    net: microText(net),
    socialText: microText(value('socialInsurance')),
    taxText: microText(value('tax')),
    grossPositive: gross > 0n,
    netNonNegative: expectedNet >= 0n,
    netMatches: expectedNet === net,
  };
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
  const [savedId, setSavedId] = useState<string | null>(editing ? String(editing.id) : null);
  const formFields = config.fields.filter((f) => !f.hideInForm);
  const needsMaterials = formFields.some((f) => f.kind === 'material');
  const needsWarehouses = formFields.some((f) => f.kind === 'warehouse');
  const needsBoms = formFields.some((f) => f.kind === 'bom');
  const needsProjects = formFields.some((f) => f.kind === 'project');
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
  const projectsQ = useQuery({
    queryKey: ['extended', 'options', 'projects'],
    queryFn: () => extendedApi.list('projects', { page: 1, size: 100 }),
    enabled: needsProjects,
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
    onSuccess: async (saved) => {
      setSavedId(String(saved.id));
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
    if (f.kind === 'project') {
      return (projectsQ.data?.items ?? [])
        .map((p) => ({ value: String(p.id ?? ''), label: `${String(p.projectCode ?? '')} · ${String(p.projectName ?? '')}` }));
    }
    return undefined;
  };

  const fieldLoading = (f: UiField) => {
    if (f.kind === 'material') return materialsQ.isLoading;
    if (f.kind === 'warehouse') return warehousesQ.isLoading;
    if (f.kind === 'bom') return bomsQ.isLoading;
    if (f.kind === 'project') return projectsQ.isLoading;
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
    if (f.kind === 'select' || f.kind === 'material' || f.kind === 'warehouse' || f.kind === 'bom' || f.kind === 'project') {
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
      {objectType && savedId && (
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #F1F5F9' }}>
          <AttachmentsPanel entityType={objectType} entityId={savedId} />
        </div>
      )}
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

function AssetImpairmentModal({ asset, onClose }: { asset: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [impairmentDate, setImpairmentDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const impair = useMutation({
    mutationFn: () => extendedApi.impairAsset(String(asset.id), { impairmentDate, amount: amount.trim(), reason: reason.trim() }),
    onSuccess: async (result) => {
      message.success(t('ext.impairDone', { no: result.voucherNo }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'assets'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.impairFailed')),
  });
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(impairmentDate)
    && /^\d{1,14}(\.\d{1,6})?$/.test(amount.trim()) && Number(amount) > 0
    && reason.trim().length > 0;
  return (
    <Modal
      open
      title={t('ext.impairTitle', { code: String(asset.assetCode ?? '') })}
      onCancel={onClose}
      destroyOnHidden
      okText={t('ext.impairOk')}
      cancelText={t('common.back')}
      okButtonProps={{ loading: impair.isPending, disabled: !valid }}
      onOk={() => impair.mutate()}
    >
      <Alert type="warning" showIcon message={t('ext.impairHint')} style={{ marginBottom: 12 }} />
      <Form layout="vertical">
        <Form.Item label={t('ext.impairDate')} required>
          <Input type="date" value={impairmentDate} onChange={(e) => setImpairmentDate(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.impairAmount')} required>
          <Input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Form.Item>
        <Form.Item label={t('ext.impairReason')} required>
          <Input.TextArea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

interface OutputDraft {
  key: string;
  outputType: 'CO_PRODUCT' | 'BY_PRODUCT';
  productName: string;
  materialId?: string;
  quantity: string;
  allocatedCost: string;
}

function ProductionOutputsModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const orderId = String(order.id);
  const [rows, setRows] = useState<OutputDraft[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const outputsQ = useQuery({
    queryKey: ['extended', 'production-orders', orderId, 'outputs'],
    queryFn: () => extendedApi.productionOutputs(orderId),
  });
  const materialsQ = useQuery({
    queryKey: ['extended', 'options', 'materials'],
    queryFn: () => masterdataApi.materials({ page: 1, size: 100 }),
  });
  useEffect(() => {
    if (outputsQ.data && !hydrated) {
      setRows(outputsQ.data.items.map((item) => ({
        key: String(item.id),
        outputType: (item.outputType === 'BY_PRODUCT' ? 'BY_PRODUCT' : 'CO_PRODUCT') as 'CO_PRODUCT' | 'BY_PRODUCT',
        productName: String(item.productName ?? ''),
        materialId: item.materialId ? String(item.materialId) : undefined,
        quantity: String(item.quantity ?? '0'),
        allocatedCost: String(item.allocatedCost ?? '0'),
      })));
      setHydrated(true);
    }
  }, [outputsQ.data, hydrated]);
  const materialOptions = (materialsQ.data?.items ?? [])
    .filter((m) => m.status === 'ACTIVE' && m.materialType !== 'SERVICE')
    .map((m) => ({ value: m.id, label: `${m.materialCode} · ${m.materialName}` }));
  const save = useMutation({
    mutationFn: () => {
      const payload = rows.map((row) => ({
        outputType: row.outputType,
        productName: row.productName.trim(),
        materialId: row.materialId || undefined,
        quantity: row.quantity.trim(),
        allocatedCost: row.allocatedCost.trim() || '0',
      }));
      if (payload.some((row) => !row.productName)) throw new Error(t('ext.outputsFailed'));
      if (payload.some((row) => !/^\d{1,14}(\.\d{1,6})?$/.test(row.quantity) || !/[1-9]/.test(row.quantity))) {
        throw new Error(t('ext.outputsFailed'));
      }
      return extendedApi.replaceProductionOutputs(orderId, payload);
    },
    onSuccess: async (res) => {
      message.success(t('ext.outputsSaved', { n: res.outputs.length }));
      await qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('ext.outputsFailed')),
  });
  return (
    <Modal
      open
      title={t('ext.outputsTitle', { no: String(order.productionNo ?? '') })}
      width={900}
      onCancel={onClose}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>{t('common.close')}</Button>,
        <Button key="add" icon={<PlusOutlined />} onClick={() => setRows((prev) => [...prev, {
          key: `new-${Date.now()}-${prev.length}`, outputType: 'CO_PRODUCT', productName: '', quantity: '1', allocatedCost: '0',
        }])}>{t('ext.outputsAdd')}</Button>,
        <Button key="save" type="primary" loading={save.isPending} disabled={!hydrated} onClick={() => save.mutate()}>{t('common.save')}</Button>,
      ]}
    >
      <Alert type="info" showIcon message={t('ext.outputsHint')} style={{ marginBottom: 12 }} />
      {outputsQ.isError && <Alert type="error" showIcon message={t('ext.outputsFailed')} style={{ marginBottom: 12 }} />}
      <Table<OutputDraft>
        size="small"
        rowKey="key"
        loading={outputsQ.isLoading || !hydrated}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.outputsEmpty')} /> }}
        columns={[
          {
            title: t('ext.outputType'), width: 120,
            render: (_: unknown, row: OutputDraft) => (
              <Select
                style={{ width: '100%' }}
                value={row.outputType}
                options={[{ value: 'CO_PRODUCT', label: t('ext.outputType-co') }, { value: 'BY_PRODUCT', label: t('ext.outputType-by') }]}
                onChange={(value) => setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, outputType: value } : item)))}
              />
            ),
          },
          {
            title: t('ext.outputName'),
            render: (_: unknown, row: OutputDraft) => (
              <Input value={row.productName} maxLength={200} onChange={(e) => setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, productName: e.target.value } : item)))} />
            ),
          },
          {
            title: t('ext.outputMaterial'), width: 260,
            render: (_: unknown, row: OutputDraft) => (
              <Select
                style={{ width: '100%' }} allowClear showSearch optionFilterProp="label"
                value={row.materialId} options={materialOptions}
                onChange={(value) => setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, materialId: value } : item)))}
              />
            ),
          },
          {
            title: t('ext.outputQuantity'), width: 130,
            render: (_: unknown, row: OutputDraft) => (
              <Input className="num" inputMode="decimal" value={row.quantity} onChange={(e) => setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, quantity: e.target.value } : item)))} />
            ),
          },
          {
            title: t('ext.allocatedCost'), width: 130,
            render: (_: unknown, row: OutputDraft) => (
              <Input className="num" inputMode="decimal" value={row.allocatedCost} onChange={(e) => setRows((prev) => prev.map((item) => (item.key === row.key ? { ...item, allocatedCost: e.target.value } : item)))} />
            ),
          },
          {
            title: t('common.actions'), width: 50,
            render: (_: unknown, row: OutputDraft) => (
              <Button size="small" type="link" danger icon={<DeleteOutlined />} onClick={() => setRows((prev) => prev.filter((item) => item.key !== row.key))} />
            ),
          },
        ]}
      />
    </Modal>
  );
}

function ProductionReworkModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [cost, setCost] = useState('0');
  const [businessDate, setBusinessDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const rework = useMutation({
    mutationFn: () => extendedApi.recordProductionRework(String(order.id), { quantity: quantity.trim(), reason: reason.trim(), cost: cost.trim() || '0', businessDate }),
    onSuccess: async (result) => {
      message.success(t('ext.reworkSaved', { cost: result.reworkCost }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'production-orders'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.reworkFailed')),
  });
  const valid = /^\d{1,14}(\.\d{1,6})?$/.test(quantity.trim()) && reason.trim().length > 0 && /^\d{1,14}(\.\d{1,6})?$/.test(cost.trim() || '0');
  return (
    <Modal
      open title={t('ext.reworkTitle', { no: String(order.productionNo ?? '') })} onCancel={onClose} destroyOnHidden
      okText={t('common.save')} cancelText={t('common.back')}
      okButtonProps={{ loading: rework.isPending, disabled: !valid }} onOk={() => rework.mutate()}
    >
      <Form layout="vertical">
        <Form.Item label={t('ext.reworkQuantity')} required><Input className="num" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Form.Item>
        <Form.Item label={t('ext.reworkReason')} required><Input.TextArea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Form.Item>
        <Form.Item label={t('ext.reworkCost')}><Input className="num" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></Form.Item>
        <Form.Item label={t('ext.reworkDate')}><Input type="date" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} /></Form.Item>
      </Form>
    </Modal>
  );
}

function CostVarianceModal({ order, onClose }: { order: Record<string, unknown>; onClose: () => void }) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ['extended', 'production-orders', String(order.id), 'variance'],
    queryFn: () => extendedApi.productionCostVariance(String(order.id)),
  });
  const data = q.data;
  return (
    <Modal open title={t('ext.varianceTitle', { no: String(order.productionNo ?? '') })} footer={null} onCancel={onClose} destroyOnHidden width={760}>
      {q.isError && <Alert type="error" showIcon message={q.error instanceof ApiError ? q.error.message : t('ext.loadFailed')} />}
      {data && (
        <Table<{ k: string; label: string; value: string }>
          size="small"
          rowKey="k"
          pagination={false}
          dataSource={[
            { k: 'standard', label: t('ext.varianceStandard'), value: data.standardMaterialCost },
            { k: 'actual', label: t('ext.varianceActual'), value: data.actualMaterialCost },
            { k: 'variance', label: t('ext.varianceDiff'), value: data.materialVariance },
            { k: 'labor', label: t('ext.varianceLabor'), value: data.laborCost },
            { k: 'overhead', label: t('ext.varianceOverhead'), value: data.overheadCost },
            { k: 'rework', label: t('ext.varianceRework'), value: data.reworkCost },
            { k: 'total', label: t('ext.varianceTotal'), value: data.totalActualCost },
            { k: 'completed', label: t('ext.varianceCompleted'), value: data.completedCost },
            { k: 'unit', label: t('ext.varianceUnit'), value: data.unitCost },
          ]}
          columns={[
            { title: t('statement.column.item'), dataIndex: 'label' },
            { title: t('statement.column.amount'), dataIndex: 'value', align: 'right', className: 'num', render: decimalText },
            { title: '', width: 90, render: (_: unknown, row: { k: string }) => (row.k === 'variance'
              ? <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[data.unfavorable ? 'danger' : 'success'] }}>{data.unfavorable ? t('ext.varianceUnfavorable') : t('ext.varianceFavorable')}</Tag>
              : null) },
          ]}
        />
      )}
    </Modal>
  );
}

function ContractChangeModal({ contract, onClose }: { contract: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const contractId = String(contract.id);
  const [changeNo, setChangeNo] = useState('');
  const [changeDate, setChangeDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [changeAmount, setChangeAmount] = useState('');
  const [description, setDescription] = useState('');
  const changesQ = useQuery({ queryKey: ['extended', 'contracts', contractId, 'changes'], queryFn: () => extendedApi.contractChanges(contractId) });
  const add = useMutation({
    mutationFn: () => extendedApi.addContractChange(contractId, { changeNo: changeNo.trim(), changeDate, changeAmount: changeAmount.trim(), description: description.trim() || undefined }),
    onSuccess: async (res) => {
      message.success(t('ext.contractChangeSaved', { amount: String((res.contract as Record<string, unknown>).amount ?? '') }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'contracts'] }),
        qc.invalidateQueries({ queryKey: ['extended', 'contracts', contractId, 'changes'] }),
      ]);
      setChangeNo(''); setChangeAmount(''); setDescription('');
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.contractChangeFailed')),
  });
  const valid = changeNo.trim().length > 0 && /^-?\d{1,14}(\.\d{1,6})?$/.test(changeAmount.trim());
  return (
    <Modal open title={t('ext.contractChangeTitle', { code: String(contract.contractCode ?? '') })} width={800} onCancel={onClose} destroyOnHidden footer={null}>
      <div style={{ marginBottom: 8 }}>{t('ext.contractNewAmount')}: <b className="num">{decimalText(String(contract.amount ?? '0'))}</b></div>
      <Space wrap style={{ marginBottom: 8 }}>
        <Input placeholder={t('ext.contractChangeNo')} value={changeNo} onChange={(e) => setChangeNo(e.target.value)} style={{ width: 140 }} />
        <Input type="date" value={changeDate} onChange={(e) => setChangeDate(e.target.value)} style={{ width: 150 }} />
        <Input placeholder={t('ext.contractChangeAmount')} className="num" value={changeAmount} onChange={(e) => setChangeAmount(e.target.value)} style={{ width: 150 }} />
        <Input placeholder={t('ext.contractChangeDesc')} value={description} onChange={(e) => setDescription(e.target.value)} style={{ width: 220 }} />
        <Button type="primary" disabled={!valid} loading={add.isPending} onClick={() => add.mutate()}>{t('common.save')}</Button>
      </Space>
      <Table
        size="small" rowKey="id" loading={changesQ.isFetching} pagination={false}
        dataSource={changesQ.data?.items ?? []}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.contractChangeEmpty')} /> }}
        columns={[
          { title: t('ext.contractChangeNo'), dataIndex: 'changeNo' },
          { title: t('ext.contractChangeDate'), dataIndex: 'changeDate', width: 110 },
          { title: t('ext.contractChangeAmount'), dataIndex: 'changeAmount', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.contractChangeDesc'), dataIndex: 'description', ellipsis: true },
        ]}
      />
    </Modal>
  );
}

function BudgetOccupyModal({ budget, onClose }: { budget: Record<string, unknown>; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const budgetId = String(budget.id);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [occurredDate, setOccurredDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const listQ = useQuery({ queryKey: ['extended', 'budgets', budgetId, 'occupations'], queryFn: () => extendedApi.budgetOccupations(budgetId) });
  const occupy = useMutation({
    mutationFn: () => extendedApi.occupyBudget(budgetId, { amount: amount.trim(), description: description.trim() || undefined, occurredDate }),
    onSuccess: async () => {
      message.success(t('ext.budgetOccupySaved'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'budgets'] }),
        qc.invalidateQueries({ queryKey: ['extended', 'budgets', budgetId, 'occupations'] }),
      ]);
      setAmount(''); setDescription('');
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.budgetOccupyFailed')),
  });
  const release = useMutation({
    mutationFn: (id: string) => extendedApi.releaseBudgetOccupation(id),
    onSuccess: async () => {
      message.success(t('ext.budgetOccupySaved'));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'budgets'] }),
        qc.invalidateQueries({ queryKey: ['extended', 'budgets', budgetId, 'occupations'] }),
      ]);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.budgetOccupyFailed')),
  });
  const valid = /^\d{1,14}(\.\d{1,6})?$/.test(amount.trim()) && Number(amount) > 0;
  return (
    <Modal open title={t('ext.budgetOccupyTitle', { code: String(budget.budgetCode ?? '') })} width={820} onCancel={onClose} destroyOnHidden footer={null}>
      <div style={{ marginBottom: 8 }}>
        {t('ext.budgetRemaining')}: <b className="num">{decimalText(String(Number(budget.totalAmount ?? 0) - Number(budget.usedAmount ?? 0)))}</b>
      </div>
      <Space wrap style={{ marginBottom: 8 }}>
        <Input placeholder={t('ext.budgetOccupyAmount')} className="num" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 150 }} />
        <Input placeholder={t('ext.budgetOccupyDesc')} value={description} onChange={(e) => setDescription(e.target.value)} style={{ width: 220 }} />
        <Input type="date" value={occurredDate} onChange={(e) => setOccurredDate(e.target.value)} style={{ width: 150 }} />
        <Button type="primary" disabled={!valid} loading={occupy.isPending} onClick={() => occupy.mutate()}>{t('ext.budgetOccupyOk')}</Button>
      </Space>
      <Table
        size="small" rowKey="id" loading={listQ.isFetching} pagination={false}
        dataSource={listQ.data?.items ?? []}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} /> }}
        columns={[
          { title: t('ext.budgetOccupyAmount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
          { title: t('ext.budgetOccupyDesc'), dataIndex: 'description', ellipsis: true },
          { title: t('ext.budgetOccupyDate'), dataIndex: 'occurredDate', width: 110 },
          { title: t('ext.status'), dataIndex: 'status', width: 100 },
          {
            title: t('common.actions'), width: 80,
            render: (_: unknown, row: Record<string, unknown>) => row.status === 'OCCUPIED' ? (
              <Button size="small" type="link" loading={release.isPending} onClick={() => release.mutate(String(row.id))}>{t('common.delete')}</Button>
            ) : null,
          },
        ]}
      />
    </Modal>
  );
}

function ProjectSettlementModal({ project, onClose }: { project: Record<string, unknown>; onClose: () => void }) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ['extended', 'projects', String(project.id), 'settlement'],
    queryFn: () => extendedApi.projectSettlement(String(project.id)),
  });
  const data = q.data;
  return (
    <Modal open title={t('ext.projectSettlementTitle', { name: String(project.projectName ?? '') })} footer={null} onCancel={onClose} destroyOnHidden width={720}>
      {q.isError && <Alert type="error" showIcon message={q.error instanceof ApiError ? q.error.message : t('ext.loadFailed')} />}
      {data && (
        <>
          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 12 }}>
            <span>{t('ext.projectBudget')}: <b className="num">{decimalText(data.project.budgetAmount)}</b></span>
            <span>{t('ext.projectTotalCost')}: <b className="num">{decimalText(data.totalCost)}</b></span>
            <span>{t('ext.projectRemaining')}: <b className="num">{decimalText(data.remaining)}</b></span>
            <span>{t('ext.projectTasks')}: {data.taskCount} / {t('ext.projectTasksDone')}: {data.completedTaskCount}</span>
            {data.overBudget && <Tag color="red">{t('ext.projectOverBudget')}</Tag>}
          </div>
          <Table
            size="small" rowKey="category" pagination={false}
            dataSource={data.categories}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ext.projectCostEmpty')} /> }}
            columns={[
              { title: t('ext.cost-category'), dataIndex: 'category' },
              { title: t('ext.amount'), dataIndex: 'amount', align: 'right', className: 'num', render: decimalText },
            ]}
          />
        </>
      )}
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
          <dd className="num" style={{ color: '#1d4ed8', fontWeight: 600 }}>{decimalText(stockInQty)}</dd>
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

function PayrollActionModal({
  record,
  mode,
  onClose,
}: {
  record: Record<string, unknown>;
  mode: 'accrue' | 'pay';
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const id = String(record.id);
  const [paidDate, setPaidDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [voucherDate, setVoucherDate] = useState('');
  const amounts = payrollAmountsFrom(record);
  const amountValid = amounts.grossPositive && amounts.netNonNegative && amounts.netMatches;
  const action = useMutation({
    mutationFn: () => mode === 'accrue'
      ? extendedApi.accruePayroll(id, { voucherDate: voucherDate || undefined })
      : extendedApi.payPayroll(id, { paidDate, voucherDate: voucherDate || undefined }),
    onSuccess: async (result) => {
      message.success(t(mode === 'accrue' ? 'ext.payroll.accrued' : 'ext.payroll.paid', { no: result.voucherNo }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['extended', 'payroll-records'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ext.saveFailed')),
  });
  const dateValid = (mode === 'accrue' || /^\d{4}-\d{2}-\d{2}$/.test(paidDate))
    && (!voucherDate || /^\d{4}-\d{2}-\d{2}$/.test(voucherDate));
  const valid = amountValid && dateValid;
  const label = `${String(record.period ?? '')} · ${String(record.employeeName || record.employeeNo || '')}`;
  return (
    <Modal
      open
      title={t(mode === 'accrue' ? 'ext.payroll.accrueTitle' : 'ext.payroll.payTitle', { name: label })}
      onCancel={onClose}
      destroyOnHidden
      okText={t(mode === 'accrue' ? 'ext.payroll.accrueOk' : 'ext.payroll.payOk')}
      cancelText={t('common.cancel')}
      okButtonProps={{ loading: action.isPending, disabled: !valid }}
      onOk={() => action.mutate()}
    >
      <Alert type="info" showIcon message={t(mode === 'accrue' ? 'ext.payroll.accrueHint' : 'ext.payroll.payHint')} style={{ marginBottom: 12 }} />
      {!amountValid && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={!amounts.grossPositive
            ? t('ext.payroll.grossInvalid')
            : !amounts.netNonNegative
              ? t('ext.payroll.netNegative')
              : t('ext.payroll.amountInvalid', { expected: decimalText(amounts.expectedNet), actual: decimalText(amounts.net) })}
        />
      )}
      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginBottom: 12 }}>
        <span>{t('ext.payroll.gross')}: <b className="num">{decimalText(amounts.gross)}</b></span>
        <span>{t('ext.social-insurance')}: <b className="num">{decimalText(amounts.socialText)}</b></span>
        <span>{t('ext.tax')}: <b className="num">{decimalText(amounts.taxText)}</b></span>
        <span>{t('ext.payroll.net')}: <b className="num">{decimalText(amounts.net)}</b></span>
      </div>
      <div style={{ fontSize: 12, color: '#64748B', lineHeight: 1.8, marginBottom: 12 }}>
        {mode === 'accrue'
          ? t('ext.payroll.entryAccrue', { gross: decimalText(amounts.gross) })
          : t('ext.payroll.entryPay', {
            gross: decimalText(amounts.gross), net: decimalText(amounts.net),
            social: decimalText(amounts.socialText), tax: decimalText(amounts.taxText),
          })}
      </div>
      <Form layout="vertical">
        {mode === 'pay' && (
          <Form.Item label={t('ext.payroll.paidDate')} required>
            <Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          </Form.Item>
        )}
        <Form.Item
          label={t('ext.payroll.voucherDate')}
          extra={t(mode === 'accrue' ? 'ext.payroll.voucherDateAccrueHint' : 'ext.payroll.voucherDatePayHint')}
        >
          <Input type="date" value={voucherDate} onChange={(e) => setVoucherDate(e.target.value)} />
        </Form.Item>
      </Form>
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
  const [impairRow, setImpairRow] = useState<Record<string, unknown> | null>(null);
  const [outputsRow, setOutputsRow] = useState<Record<string, unknown> | null>(null);
  const [reworkRow, setReworkRow] = useState<Record<string, unknown> | null>(null);
  const [varianceRow, setVarianceRow] = useState<Record<string, unknown> | null>(null);
  const [contractChangeRow, setContractChangeRow] = useState<Record<string, unknown> | null>(null);
  const [budgetRow, setBudgetRow] = useState<Record<string, unknown> | null>(null);
  const [settlementRow, setSettlementRow] = useState<Record<string, unknown> | null>(null);
  const [payrollRow, setPayrollRow] = useState<{ row: Record<string, unknown>; mode: 'accrue' | 'pay' } | null>(null);
  const [payrollPeriod, setPayrollPeriod] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()).slice(0, 7));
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
  const payrollSummary = useQuery({
    queryKey: ['extended', 'payroll-records', 'summary', payrollPeriod],
    queryFn: () => extendedApi.payrollSummary(payrollPeriod || undefined),
    enabled: config.entity === 'payroll-records' && canView,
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
      {config.entity === 'payroll-records' && (
        <Card size="small" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <Space wrap>
              <Text strong>{t('ext.payroll.summaryTitle')}</Text>
              <Input
                type="month"
                allowClear
                value={payrollPeriod}
                placeholder={t('ext.payroll.allPeriods')}
                style={{ width: 150 }}
                onChange={(e) => setPayrollPeriod(e.target.value)}
              />
            </Space>
            {payrollSummary.isError ? (
              <Text type="danger">{payrollSummary.error instanceof ApiError ? payrollSummary.error.message : t('ext.loadFailed')}</Text>
            ) : payrollSummary.data && (
              <Space wrap size={16}>
                <span>{t('ext.payroll.headcount')}: <b className="num">{payrollSummary.data.count}</b></span>
                <span>{t('ext.payroll.accruedCount')}: <b className="num">{payrollSummary.data.accruedCount}</b></span>
                <span>{t('ext.payroll.paidCount')}: <b className="num">{payrollSummary.data.paidCount}</b></span>
                <span>{t('ext.payroll.grossTotal')}: <b className="num">{decimalText(payrollSummary.data.grossTotal)}</b></span>
                <span>{t('ext.payroll.socialTotal')}: <b className="num">{decimalText(payrollSummary.data.socialInsuranceTotal)}</b></span>
                <span>{t('ext.payroll.taxTotal')}: <b className="num">{decimalText(payrollSummary.data.taxTotal)}</b></span>
                <span>{t('ext.payroll.netTotal')}: <b className="num">{decimalText(payrollSummary.data.netTotal)}</b></span>
                <span>{t('ext.payroll.paidNetTotal')}: <b className="num">{decimalText(payrollSummary.data.paidNetTotal)}</b></span>
              </Space>
            )}
          </div>
        </Card>
      )}
      <Card size="small" className="nx-table">
        <div className="nx-page-toolbar">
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
              ...(config.entity === 'payroll-records' ? [
                {
                  title: t('ext.payroll.accrualVoucher'),
                  key: '__accrualVoucher',
                  width: 150,
                  render: (_: unknown, record: Record<string, unknown>) => record.accrualVoucherNo
                    ? <span className="num">{String(record.accrualVoucherNo)}</span>
                    : <Text type="secondary">{t('ext.payroll.notAccrued')}</Text>,
                },
                {
                  title: t('ext.payroll.paymentVoucher'),
                  key: '__paymentVoucher',
                  width: 150,
                  render: (_: unknown, record: Record<string, unknown>) => record.paymentVoucherNo
                    ? <span className="num">{String(record.paymentVoucherNo)}</span>
                    : '—',
                },
              ] : []),
              ...(customFieldColumn(customDefs, t) ? [customFieldColumn(customDefs, t)!] : []),
              {
                title: t('common.actions'),
                key: '__actions',
                fixed: 'right' as const,
                width: !canManage
                  ? 70
                  : config.entity === 'crm-leads'
                    ? 230
                    : config.entity === 'payroll-records'
                      ? 260
                      : config.entity === 'production-orders'
                      ? 460
                      : config.entity === 'boms'
                        ? 190
                        : config.entity === 'assets'
                          ? 260
                          : config.entity === 'inspections'
                            ? 210
                            : config.entity === 'contracts'
                              ? 210
                              : config.entity === 'budgets'
                                ? 200
                                : config.entity === 'projects'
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
                    {config.entity === 'production-orders' && canManage && record.status !== 'COMPLETED' && record.status !== 'CANCELLED' && (
                      <Button size="small" type="link" onClick={() => setOutputsRow(record)}>{t('ext.outputs')}</Button>
                    )}
                    {config.entity === 'production-orders' && canManage && canLedgerManage && record.status === 'IN_PROGRESS' && (
                      <Button size="small" type="link" onClick={() => setReworkRow(record)}>{t('ext.rework')}</Button>
                    )}
                    {config.entity === 'production-orders' && (
                      <Button size="small" type="link" onClick={() => setVarianceRow(record)}>{t('ext.variance')}</Button>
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
                    {config.entity === 'assets' && canManage && canLedgerManage && record.status !== 'DISPOSED' && (
                      <Button size="small" type="link" onClick={() => setImpairRow(record)}>
                        {t('ext.impair')}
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
                    {config.entity === 'contracts' && canManage && (
                      <Button size="small" type="link" onClick={() => setContractChangeRow(record)}>{t('ext.contractChanges')}</Button>
                    )}
                    {config.entity === 'budgets' && canManage && (
                      <Button size="small" type="link" onClick={() => setBudgetRow(record)}>{t('ext.budgetOccupy')}</Button>
                    )}
                    {config.entity === 'projects' && (
                      <Button size="small" type="link" onClick={() => setSettlementRow(record)}>{t('ext.projectSettlement')}</Button>
                    )}
                    {config.entity === 'payroll-records' && canManage && canLedgerManage && record.status !== 'PAID' && !record.accrued && (
                      <Button size="small" type="link" onClick={() => setPayrollRow({ row: record, mode: 'accrue' })}>
                        {t('ext.payroll.accrue')}
                      </Button>
                    )}
                    {config.entity === 'payroll-records' && canManage && canLedgerManage && record.status !== 'PAID' && Boolean(record.accrued) && (
                      <Button size="small" type="link" onClick={() => setPayrollRow({ row: record, mode: 'pay' })}>
                        {t('ext.payroll.pay')}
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
          onClose={() => { setEditing(undefined); setAttachRow(null); }}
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
      {impairRow && config.entity === 'assets' && (
        <AssetImpairmentModal asset={impairRow} onClose={() => setImpairRow(null)} />
      )}
      {outputsRow && config.entity === 'production-orders' && (
        <ProductionOutputsModal order={outputsRow} onClose={() => setOutputsRow(null)} />
      )}
      {reworkRow && config.entity === 'production-orders' && (
        <ProductionReworkModal order={reworkRow} onClose={() => setReworkRow(null)} />
      )}
      {varianceRow && config.entity === 'production-orders' && (
        <CostVarianceModal order={varianceRow} onClose={() => setVarianceRow(null)} />
      )}
      {contractChangeRow && config.entity === 'contracts' && (
        <ContractChangeModal contract={contractChangeRow} onClose={() => setContractChangeRow(null)} />
      )}
      {budgetRow && config.entity === 'budgets' && (
        <BudgetOccupyModal budget={budgetRow} onClose={() => setBudgetRow(null)} />
      )}
      {settlementRow && config.entity === 'projects' && (
        <ProjectSettlementModal project={settlementRow} onClose={() => setSettlementRow(null)} />
      )}
      {payrollRow && config.entity === 'payroll-records' && (
        <PayrollActionModal record={payrollRow.row} mode={payrollRow.mode} onClose={() => setPayrollRow(null)} />
      )}
    </div>
  );
}
