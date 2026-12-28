import { ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Result,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../hooks/usePermissions';
import { useI18n } from '../i18n';
import { ApiError, identityApi, salesApi } from '../services/api';
import { gapApi, rowsOf } from '../services/workbenchApi';

const { Title, Text } = Typography;
const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());
const textOf = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));

const EXT_ENTITIES = [
  'asset-transfers',
  'asset-counts',
  'asset-repairs',
  'shift-schedules',
  'leave-requests',
  'project-milestones',
  'project-timesheets',
  'retail-promotions',
  'ecommerce-reconciliations',
  'portal-asns',
];

export function OperationsWorkbenchPage() {
  const { t } = useI18n();
  const { can } = usePermissions();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [modal, setModal] = useState<string | null>(null);
  const [form] = Form.useForm<Record<string, unknown>>();
  const [entity, setEntity] = useState(EXT_ENTITIES[0]);
  const [tokenValue, setTokenValue] = useState<string | null>(null);
  const [secretTarget, setSecretTarget] = useState<string | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<string | null>(null);
  const [quoteSelected, setQuoteSelected] = useState<string | null>(null);
  const [routingTarget, setRoutingTarget] = useState<string | null>(null);
  const [serialTarget, setSerialTarget] = useState<string | null>(null);
  const [priceListTarget, setPriceListTarget] = useState<string | null>(null);
  const [marginTarget, setMarginTarget] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [marginResult, setMarginResult] = useState<Record<string, unknown> | null>(null);
  const invalidate = () => qc.invalidateQueries({ queryKey: ['owb'] });
  const useOwb = (key: string | unknown[], fn: () => Promise<unknown>, enabled = true) =>
    useQuery({ queryKey: ['owb', key], queryFn: fn, enabled });
  const action = (fn: (v: Record<string, unknown>) => Promise<unknown>, done?: (data: unknown) => void) =>
    useMutation({
      mutationFn: fn,
      onSuccess: async (data) => {
        message.success(t('ow.success'));
        setModal(null);
        form.resetFields();
        await invalidate();
        done?.(data);
      },
      onError: (err) => message.error(err instanceof ApiError ? err.message : t('ow.failed')),
    });
  const simpleAction = (fn: () => Promise<unknown>, done?: (data: unknown) => void) =>
    useMutation({
      mutationFn: fn,
      onSuccess: async (data) => {
        message.success(t('ow.success'));
        await invalidate();
        done?.(data);
      },
      onError: (err) => message.error(err instanceof ApiError ? err.message : t('ow.failed')),
    });

  const canPurchase = can(PERMISSIONS.PURCHASE_ORDER_VIEW);
  const canMfg = can('manufacturing:view');
  const canStock = can(PERMISSIONS.INVENTORY_STOCK_VIEW);
  const canSales = can(PERMISSIONS.SALES_ORDER_VIEW);
  const canPlatform = can(PERMISSIONS.PLATFORM_TENANT_MANAGE);
  const canAuthView = canPlatform;
  const canRole = can(PERMISSIONS.IDENTITY_ROLE_MANAGE);
  const canView = canPurchase || canMfg || canStock || canSales || canPlatform || canRole;

  const inquiries = useOwb('inquiries', () => gapApi.inquiries(), canPurchase);
  const evaluations = useOwb('evaluations', () => gapApi.supplierEvaluations(), canPurchase);
  const workCenters = useOwb('workCenters', () => gapApi.workCenters(), canMfg);
  const routings = useOwb('routings', () => gapApi.routings(), canMfg);
  const reports = useOwb('reports', () => gapApi.productionReports(), canMfg);
  const locations = useOwb('locations', () => gapApi.locations(), canStock);
  const serials = useOwb('serials', () => gapApi.serials({}), canStock);
  const priceLists = useOwb('priceLists', () => gapApi.priceLists(), canSales);
  const discountPolicies = useOwb('discountPolicies', () => gapApi.discountPolicies(), canSales);
  const salesOrders = useOwb('salesOrders', () => salesApi.orders({ size: 50 }), canSales);
  const tokens = useOwb('tokens', () => gapApi.apiTokens(), canPlatform);
  const ssoConfigs = useOwb('ssoConfigs', () => gapApi.ssoConfigsDetail(), canPlatform);
  const ssoProviders = useOwb('ssoProviders', () => gapApi.ssoProviders(), canAuthView);
  const roles = useOwb('roles', () => identityApi.roles(), canRole);
  const extRows = useOwb(['ext', entity], () => gapApi.extendedList(entity), true);

  const createInquiry = action(async (v) => gapApi.createInquiry({
    title: String(v.title),
    deadline: v.deadline ? String(v.deadline).slice(0, 10) : null,
    lines: [{ materialId: String(v.materialId), quantity: String(v.quantity) }],
  }));
  const createEvaluation = action(async (v) => gapApi.createSupplierEvaluation({
    supplierId: String(v.supplierId), period: String(v.period),
    qualityScore: String(v.qualityScore), deliveryScore: String(v.deliveryScore), serviceScore: String(v.serviceScore),
  }));
  const createWorkCenter = action(async (v) => gapApi.createWorkCenter({
    workCenterCode: String(v.workCenterCode), workCenterName: String(v.workCenterName),
    dailyCapacityHours: v.dailyCapacityHours ? String(v.dailyCapacityHours) : undefined,
  }));
  const createRouting = action(async (v) => gapApi.createRouting({
    routingCode: String(v.routingCode), routingName: String(v.routingName),
  }));
  const createReport = action(async (v) => gapApi.createProductionReport({
    productionOrderId: String(v.productionOrderId), reportDate: String(v.reportDate || today()), quantity: String(v.quantity),
  }));
  const createLocation = action(async (v) => gapApi.createLocation({
    warehouseId: String(v.warehouseId), locationCode: String(v.locationCode), locationName: String(v.locationName),
  }));
  const createSerial = action(async (v) => gapApi.createSerial({
    warehouseId: String(v.warehouseId), materialId: String(v.materialId), serialNo: String(v.serialNo),
  }));
  const createPriceList = action(async (v) => gapApi.createPriceList({ name: String(v.name) }));
  const createPolicy = action(async (v) => gapApi.createDiscountPolicy({
    name: String(v.name), discountRate: String(v.discountRate), minMarginRate: String(v.minMarginRate),
  }));
  const createToken = action(async (v) => gapApi.createApiToken({
    userId: String(v.userId), name: String(v.name), scopes: v.scopes ? String(v.scopes).split(',').map((s) => s.trim()) : null,
  }), (data) => setTokenValue(String((data as { token?: string })?.token ?? '')));
  const revokeToken = action(async (v: Record<string, unknown>) => gapApi.revokeApiToken(String(v.id)));
  const createSso = action(async (v) => gapApi.createSsoConfig({
    name: String(v.name), providerType: String(v.providerType ?? 'OIDC'),
    issuer: v.issuer ? String(v.issuer) : undefined,
    clientId: v.clientId ? String(v.clientId) : undefined,
    authorizationUrl: v.authorizationUrl ? String(v.authorizationUrl) : undefined,
    tokenUrl: v.tokenUrl ? String(v.tokenUrl) : undefined,
    userinfoUrl: v.userinfoUrl ? String(v.userinfoUrl) : undefined,
    redirectUri: v.redirectUri ? String(v.redirectUri) : undefined,
    samlEntityId: v.samlEntityId ? String(v.samlEntityId) : undefined,
    samlSsoUrl: v.samlSsoUrl ? String(v.samlSsoUrl) : undefined,
    samlCertificate: v.samlCertificate ? String(v.samlCertificate) : undefined,
    autoCreateUser: Boolean(v.autoCreateUser),
    enabled: Boolean(v.enabled),
  }));
  const saveSsoSecret = action(async (v) => gapApi.saveSsoSecret(String(secretTarget), v.clientSecret ? String(v.clientSecret) : null));
  const createExt = action(async (v) => gapApi.extendedCreate(entity, v));

  const openInquiry = async (id: string) => {
    setQuoteTarget(id);
    try { setDetail(await gapApi.inquiry(id)); } catch (err) { message.error(err instanceof ApiError ? err.message : t('ow.failed')); }
  };
  const addQuote = action(async (v) => gapApi.addQuote(String(quoteTarget), {
    supplierId: String(v.supplierId), unitPrice: String(v.unitPrice),
    leadTimeDays: v.leadTimeDays ? Number(v.leadTimeDays) : undefined,
    validUntil: v.validUntil ? String(v.validUntil).slice(0, 10) : null,
  }), () => { if (quoteTarget) void openInquiry(quoteTarget); });
  const selectQuote = simpleAction(() => gapApi.selectQuote(String(quoteSelected)), () => {
    if (quoteTarget) void openInquiry(quoteTarget);
  });
  const addRoutingOp = action(async (v) => gapApi.addRoutingOperation(String(routingTarget), {
    sequence: Number(v.sequence), operationName: String(v.operationName),
    workCenterId: v.workCenterId ? String(v.workCenterId) : null,
    setupMinutes: v.setupMinutes ? Number(v.setupMinutes) : undefined,
    runMinutesPerUnit: v.runMinutesPerUnit ? String(v.runMinutesPerUnit) : undefined,
  }));
  const updateSerial = action(async (v) => gapApi.updateSerial(String(serialTarget), {
    status: String(v.status), outboundDate: v.outboundDate ? String(v.outboundDate).slice(0, 10) : null,
  }));
  const addPriceItem = action(async (v: Record<string, unknown>) => gapApi.addPriceListItem(String(priceListTarget), {
    materialId: String(v.materialId), unitPrice: String(v.unitPrice),
    minQty: v.minQty ? String(v.minQty) : undefined,
  }));
  const evaluateMargin = simpleAction(() => gapApi.evaluateMargin(String(marginTarget)), (data) => setMarginResult(data as Record<string, unknown>));
  const approveMargin = simpleAction(() => gapApi.approveMargin(String(marginTarget), {}), () => {
    setMarginResult(null);
    void qc.invalidateQueries({ queryKey: ['owb', 'salesOrders'] });
  });
  const openRoleScope = async (id: string) => {
    setScopeTarget(id);
    try {
      const scope = await gapApi.roleScope(id);
      form.setFieldsValue({ scopeType: String(scope.scopeType ?? 'ALL') });
      setModal('roleScope');
    } catch (err) { message.error(err instanceof ApiError ? err.message : t('ow.failed')); }
  };
  const updateSsoConfig = action(async (v) => gapApi.updateSsoConfig(String(ssoEditTarget), {
    name: v.name ? String(v.name) : undefined,
    issuer: v.issuer ? String(v.issuer) : undefined,
    clientId: v.clientId ? String(v.clientId) : undefined,
    enabled: v.enabled !== undefined ? Boolean(v.enabled) : undefined,
    autoCreateUser: v.autoCreateUser !== undefined ? Boolean(v.autoCreateUser) : undefined,
  }), () => setSsoEditTarget(null));
  const openCalendar = async (id: string) => {
    setCalendarTarget(id);
    try { setDetail(await gapApi.workCenterCalendar(id)); } catch (err) { message.error(err instanceof ApiError ? err.message : t('ow.failed')); }
  };
  const saveCalendar = action(async (v) => gapApi.saveWorkCenterCalendar(String(calendarTarget), {
    calendarDate: String(v.calendarDate || today()).slice(0, 10),
    capacityHours: v.capacityHours ? String(v.capacityHours) : undefined,
    isWorking: v.isWorking !== undefined ? Boolean(v.isWorking) : true,
  }), () => { if (calendarTarget) void openCalendar(calendarTarget); });
  const updateRoleScope = action(async (v) => gapApi.updateRoleScope(String(scopeTarget), {
    scopeType: String(v.scopeType),
    ...(v.scopeConfig ? { scopeConfig: JSON.parse(String(v.scopeConfig)) as Record<string, unknown> } : {}),
  }), () => setScopeTarget(null));
  const [scopeTarget, setScopeTarget] = useState<string | null>(null);
  const [ssoEditTarget, setSsoEditTarget] = useState<string | null>(null);
  const [calendarTarget, setCalendarTarget] = useState<string | null>(null);

  if (!canView) return <Result status="403" title={t('ow.noPermission')} />;

  const tabItems = [
    canPurchase && {
      key: 'inquiries',
      label: t('ow.tab.inquiries'),
      children: (
        <Card size="small">
          <Space style={{ marginBottom: 8 }}>
            <Button type="primary" onClick={() => { form.resetFields(); setModal('inquiry'); }}>{t('ow.create')}</Button>
            <Button icon={<ReloadOutlined />} onClick={() => void invalidate()}>{t('ow.refresh')}</Button>
          </Space>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={inquiries.isFetching} dataSource={rowsOf(inquiries.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ow.empty')} /> }}
            columns={[
              { title: t('ow.code'), dataIndex: 'inquiryNo' },
              { title: t('ow.titleField'), dataIndex: 'title' },
              { title: t('ow.deadline'), dataIndex: 'deadline', render: (v) => textOf(v) },
              { title: t('fw.status'), dataIndex: 'status', render: (v) => <Tag>{textOf(v)}</Tag> },
              ...(can(PERMISSIONS.PURCHASE_ORDER_CREATE) ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => void openInquiry(String(id))}>{t('ow.quotes')}</Button> }] : []),
            ]}
          />
          <Text type="secondary">{t('ow.tab.evaluations')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={evaluations.isFetching} dataSource={rowsOf(evaluations.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('ow.supplier'), dataIndex: 'supplierId' },
              { title: t('fw.period'), dataIndex: 'period' },
              { title: 'Quality', dataIndex: 'qualityScore' },
              { title: 'Delivery', dataIndex: 'deliveryScore' },
            ]}
          />
          {can(PERMISSIONS.PURCHASE_ORDER_CREATE) && <Button onClick={() => { form.resetFields(); setModal('evaluation'); }}>{t('ow.create')}</Button>}
          {quoteTarget && detail && (
            <Card size="small" title={`${t('ow.quotes')} · ${textOf(detail.inquiryNo)}`} style={{ marginTop: 12 }}>
              <Space style={{ marginBottom: 8 }}>
                {can(PERMISSIONS.PURCHASE_ORDER_CREATE) && <Button type="primary" onClick={() => { form.resetFields(); setModal('quote'); }}>{t('ow.addQuote')}</Button>}
                <Button onClick={() => { setDetail(null); setQuoteTarget(null); }}>{t('common.cancel')}</Button>
              </Space>
              <Table<Record<string, unknown>> size="small" rowKey="id" pagination={false}
                dataSource={rowsOf(detail.quotes as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
                columns={[
                  { title: t('ow.unitPrice'), dataIndex: 'unitPrice' },
                  { title: t('ow.supplier'), dataIndex: 'supplierId', render: (v) => textOf(v) },
                  { title: 'Selected', dataIndex: 'selected', render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'YES' : 'NO'}</Tag> },
                  ...(can(PERMISSIONS.PURCHASE_ORDER_CREATE) ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => { setQuoteSelected(String(id)); selectQuote.mutate(); }}>{t('ow.selectQuote')}</Button> }] : []),
                ]}
              />
            </Card>
          )}
        </Card>
      ),
    },
    canMfg && {
      key: 'workCenters',
      label: t('ow.tab.workCenters'),
      children: (
        <Card size="small">
          <Space style={{ marginBottom: 8 }}>
            <Button type="primary" onClick={() => { form.resetFields(); setModal('workCenter'); }}>{t('ow.create')}</Button>
          </Space>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={workCenters.isFetching} dataSource={rowsOf(workCenters.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('fw.code'), dataIndex: 'workCenterCode' },
              { title: t('ow.workCenter'), dataIndex: 'workCenterName' },
              { title: t('ow.capacityHours'), dataIndex: 'dailyCapacityHours' },
              { title: t('fw.status'), dataIndex: 'status' },
              ...(can('manufacturing:manage') ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => void openCalendar(String(id))}>{t('ow.calendarDate')}</Button> }] : []),
            ]}
          />
          {calendarTarget && detail && (
            <Card size="small" title={t('ow.calendarDate')} style={{ marginTop: 12 }}>
              <Space style={{ marginBottom: 8 }}>
                <Button type="primary" onClick={() => { form.resetFields(); setModal('calendar'); }}>{t('ow.modal.calendar')}</Button>
                <Button onClick={() => { setCalendarTarget(null); setDetail(null); }}>{t('common.cancel')}</Button>
              </Space>
              <Table<Record<string, unknown>> size="small" rowKey="id" pagination={false}
                dataSource={rowsOf(detail as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
                columns={[
                  { title: t('ow.calendarDate'), dataIndex: 'calendarDate' },
                  { title: t('ow.capacityHours'), dataIndex: 'capacityHours' },
                  { title: t('fw.status'), dataIndex: 'isWorking', render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'ON' : 'OFF'}</Tag> },
                ]}
              />
            </Card>
          )}
          <Text type="secondary">{t('ow.tab.routings')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={routings.isFetching} dataSource={rowsOf(routings.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('fw.code'), dataIndex: 'routingCode' },
              { title: t('ow.routing'), dataIndex: 'routingName' },
              { title: 'Version', dataIndex: 'version' },
              ...(can('manufacturing:manage') ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => { setRoutingTarget(String(id)); form.resetFields(); setModal('routingOp'); }}>{t('ow.operation')}</Button> }] : []),
            ]}
          />
          {can('manufacturing:manage') && <Button onClick={() => { form.resetFields(); setModal('routing'); }}>{t('ow.create')}</Button>}
        </Card>
      ),
    },
    canMfg && {
      key: 'reports',
      label: t('ow.tab.reports'),
      children: (
        <Card size="small">
          {can('manufacturing:manage') && <Button type="primary" style={{ marginBottom: 8 }} onClick={() => { form.resetFields(); setModal('report'); }}>{t('ow.create')}</Button>}
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={reports.isFetching} dataSource={rowsOf(reports.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('ow.reportDate'), dataIndex: 'reportDate' },
              { title: t('ow.quantity'), dataIndex: 'quantity' },
              { title: t('ow.qualifiedQty'), dataIndex: 'qualifiedQty' },
              { title: t('ow.workHours'), dataIndex: 'workHours', render: (v) => textOf(v) },
            ]}
          />
        </Card>
      ),
    },
    canStock && {
      key: 'locations',
      label: t('ow.tab.locations'),
      children: (
        <Card size="small">
          <Space style={{ marginBottom: 8 }}>
            {can(PERMISSIONS.INVENTORY_STOCK_MANAGE) && <Button type="primary" onClick={() => { form.resetFields(); setModal('location'); }}>{t('ow.location')}</Button>}
            {can(PERMISSIONS.INVENTORY_STOCK_MANAGE) && <Button onClick={() => { form.resetFields(); setModal('serial'); }}>{t('ow.serialNo')}</Button>}
          </Space>
          <Text type="secondary">{t('ow.location')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={locations.isFetching} dataSource={rowsOf(locations.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[{ title: t('fw.code'), dataIndex: 'locationCode' }, { title: t('fw.name'), dataIndex: 'locationName' }, { title: 'Zone', dataIndex: 'zone', render: (v) => textOf(v) }]}
          />
          <Text type="secondary">{t('ow.serialNo')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={serials.isFetching} dataSource={rowsOf(serials.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('ow.serialNo'), dataIndex: 'serialNo' },
              { title: t('fw.status'), dataIndex: 'status', render: (v) => <Tag>{textOf(v)}</Tag> },
              ...(can(PERMISSIONS.INVENTORY_STOCK_MANAGE) ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => { setSerialTarget(String(id)); form.resetFields(); setModal('serialUpdate'); }}>{t('fw.edit')}</Button> }] : []),
            ]}
          />
        </Card>
      ),
    },
    canSales && {
      key: 'prices',
      label: t('ow.tab.prices'),
      children: (
        <Card size="small">
          <Space style={{ marginBottom: 8 }}>
            {can(PERMISSIONS.SALES_ORDER_CREATE) && <Button type="primary" onClick={() => { form.resetFields(); setModal('priceList'); }}>{t('ow.create')}</Button>}
            {can(PERMISSIONS.SALES_ORDER_CREATE) && <Button onClick={() => { form.resetFields(); setModal('policy'); }}>{t('ow.discountRate')}</Button>}
          </Space>
          <Text type="secondary">{t('fw.name')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={priceLists.isFetching} dataSource={rowsOf(priceLists.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('fw.name'), dataIndex: 'name' },
              { title: t('fw.currency'), dataIndex: 'currency' },
              { title: t('ow.validFrom'), dataIndex: 'validFrom', render: (v) => textOf(v) },
              ...(can(PERMISSIONS.SALES_ORDER_CREATE) ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => { setPriceListTarget(String(id)); form.resetFields(); setModal('priceItem'); }}>{t('ow.unitPrice')}</Button> }] : []),
            ]}
          />
          <Text type="secondary">{t('ow.discountRate')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={discountPolicies.isFetching} dataSource={rowsOf(discountPolicies.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[{ title: t('fw.name'), dataIndex: 'name' }, { title: t('ow.discountRate'), dataIndex: 'discountRate' }, { title: t('ow.minMarginRate'), dataIndex: 'minMarginRate' }]}
          />
          {marginResult && (
            <Alert type={Number(marginResult.requiresMarginApproval) ? 'warning' : 'success'} showIcon style={{ marginTop: 12 }}
              message={`${t('ow.minMarginRate')}: ${textOf(marginResult.grossMarginRate)} / ${textOf(marginResult.minMarginRate)}`}
              action={can(PERMISSIONS.SALES_ORDER_APPROVE) && Number(marginResult.requiresMarginApproval)
                ? <Button size="small" type="primary" loading={approveMargin.isPending} onClick={() => approveMargin.mutate()}>{t('ow.approveMargin')}</Button> : undefined}
            />
          )}
          <Text type="secondary">{t('ow.marginCheck')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={salesOrders.isFetching} dataSource={rowsOf(salesOrders.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 640 }} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('ow.code'), dataIndex: 'orderNo' },
              { title: t('fw.status'), dataIndex: 'status' },
              { title: t('ow.minMarginRate'), dataIndex: 'grossMarginRate', render: (v) => textOf(v) },
              ...(can(PERMISSIONS.SALES_ORDER_VIEW) ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" loading={evaluateMargin.isPending} onClick={() => { setMarginTarget(String(id)); evaluateMargin.mutate(); }}>{t('ow.marginCheck')}</Button> }] : []),
            ]}
          />
        </Card>
      ),
    },
    canPlatform && {
      key: 'platform',
      label: t('ow.tab.platform'),
      children: (
        <Card size="small">
          {tokenValue && <Alert type="success" showIcon closable style={{ marginBottom: 12 }} message={t('ow.tokenCreated', { token: tokenValue })} />}
          <Space style={{ marginBottom: 8 }}>
            <Button type="primary" onClick={() => { form.resetFields(); setModal('token'); }}>{t('ow.createToken')}</Button>
            <Button onClick={() => { form.setFieldsValue({ providerType: 'OIDC', autoCreateUser: true }); setModal('sso'); }}>{t('ow.create')}</Button>
          </Space>
          {canAuthView && <>
          <Text type="secondary">{t('ow.ssoProviders')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={ssoProviders.isFetching} dataSource={rowsOf(ssoProviders.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} pagination={false}
            columns={[
              { title: t('fw.name'), dataIndex: 'name' },
              { title: 'Protocol', dataIndex: 'providerType', render: (v) => <Tag>{textOf(v)}</Tag> },
              { title: 'Issuer / EntityId', dataIndex: 'issuer', render: (v) => textOf(v) },
              { title: 'Login', dataIndex: 'loginUrl', render: (v) => v ? <Button size="small" type="link" href={String(v)}>{t('ow.ssoLogin')}</Button> : '—' },
            ]}
          />
          </>}
          <Text type="secondary">{t('ow.ssoProviders')} · Config</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={ssoConfigs.isFetching} dataSource={rowsOf(ssoConfigs.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} pagination={false}
            columns={[
              { title: t('fw.name'), dataIndex: 'name' },
              { title: 'Protocol', dataIndex: 'providerType', render: (v) => <Tag>{textOf(v)}</Tag> },
              { title: 'Client', dataIndex: 'clientId', render: (v) => textOf(v) },
              { title: 'Secret', dataIndex: 'hasClientSecret', render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'SET' : 'NONE'}</Tag> },
              { title: 'IdP Cert', dataIndex: 'hasSamlCertificate', render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'SET' : 'NONE'}</Tag> },
              { title: t('fw.status'), dataIndex: 'enabled', render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'ON' : 'OFF'}</Tag> },
              { title: t('fw.actions'), dataIndex: 'id', render: (v) => <Space size={0}>
                <Button size="small" type="link" onClick={() => { setSecretTarget(String(v)); form.resetFields(); }}>Secret</Button>
                <Button size="small" type="link" onClick={() => { setSsoEditTarget(String(v)); form.resetFields(); setModal('ssoEdit'); }}>{t('fw.edit')}</Button>
              </Space> },
            ]}
          />
          <Text type="secondary">{t('ow.apiTokens')}</Text>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={tokens.isFetching} dataSource={rowsOf(tokens.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} pagination={{ pageSize: 10 }}
            columns={[
              { title: t('fw.name'), dataIndex: 'name' },
              { title: t('fw.status'), dataIndex: 'revokedAt', render: (v) => <Tag color={v ? 'red' : 'green'}>{v ? 'REVOKED' : 'ACTIVE'}</Tag> },
              { title: t('fw.actions'), dataIndex: 'id', render: (id, row) => row.revokedAt ? '—' : (
                <Popconfirm title={t('ow.revokeTokenConfirm')} okText={t('common.confirm')} cancelText={t('common.cancel')}
                  onConfirm={() => revokeToken.mutate({ id: String(id) })}>
                  <Button size="small" type="link" danger>{t('ow.revokeToken')}</Button>
                </Popconfirm>
              ) },
            ]}
          />
          {canRole && <>
            <Text type="secondary">{t('ow.roleDataScope')}</Text>
            <Table<Record<string, unknown>> size="small" rowKey="id" loading={roles.isFetching} dataSource={rowsOf(roles.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} pagination={{ pageSize: 10 }}
              columns={[
                { title: t('fw.name'), dataIndex: 'roleName' },
                { title: t('fw.code'), dataIndex: 'roleCode' },
                { title: t('ow.scope'), dataIndex: 'scopeType', render: (v) => <Tag>{textOf(v)}</Tag> },
                { title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => void openRoleScope(String(id))}>{t('fw.edit')}</Button> },
              ]}
            />
          </>}
        </Card>
      ),
    },
    {
      key: 'extended',
      label: t('ow.tab.extended'),
      children: (
        <Card size="small">
          <Space style={{ marginBottom: 8 }}>
            <span>{t('ow.entity')}</span>
            <select value={entity} onChange={(e) => setEntity(e.target.value)} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #D9D9D9' }}>
              {EXT_ENTITIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <Button icon={<ReloadOutlined />} onClick={() => void invalidate()}>{t('ow.refresh')}</Button>
            <Button type="primary" onClick={() => { form.resetFields(); setModal('ext'); }}>{t('ow.create')}</Button>
          </Space>
          <Table<Record<string, unknown>> size="small" rowKey="id" loading={extRows.isFetching} dataSource={rowsOf(extRows.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })} scroll={{ x: 720 }} pagination={{ pageSize: 10 }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ow.empty')} /> }}
            columns={Object.keys((extRows.data && rowsOf(extRows.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })[0]) ?? { id: '' })
              .filter((k) => !['tenantId', 'createdAt', 'updatedAt'].includes(k))
              .slice(0, 8)
              .map((k) => ({ title: k, dataIndex: k, render: (v: unknown) => textOf(v) }))}
          />
        </Card>
      ),
    },
  ].filter(Boolean) as { key: string; label: string; children: React.ReactNode }[];

  const modalFields: Record<string, { label: string; name: string; required?: boolean }[]> = {
    inquiry: [{ label: t('ow.titleField'), name: 'title', required: true }, { label: t('ow.deadline'), name: 'deadline' }, { label: `${t('ow.material')} ID`, name: 'materialId', required: true }, { label: t('ow.quantity'), name: 'quantity', required: true }],
    evaluation: [{ label: `${t('ow.supplier')} ID`, name: 'supplierId', required: true }, { label: t('fw.period'), name: 'period', required: true }, { label: 'Quality', name: 'qualityScore', required: true }, { label: 'Delivery', name: 'deliveryScore', required: true }, { label: 'Service', name: 'serviceScore', required: true }],
    workCenter: [{ label: t('fw.code'), name: 'workCenterCode', required: true }, { label: t('ow.workCenter'), name: 'workCenterName', required: true }, { label: t('ow.capacityHours'), name: 'dailyCapacityHours' }],
    routing: [{ label: t('fw.code'), name: 'routingCode', required: true }, { label: t('ow.routing'), name: 'routingName', required: true }],
    report: [{ label: 'Production order ID', name: 'productionOrderId', required: true }, { label: t('ow.reportDate'), name: 'reportDate' }, { label: t('ow.quantity'), name: 'quantity', required: true }],
    location: [{ label: `${t('ow.warehouse')} ID`, name: 'warehouseId', required: true }, { label: t('fw.code'), name: 'locationCode', required: true }, { label: t('fw.name'), name: 'locationName', required: true }],
    serial: [{ label: `${t('ow.warehouse')} ID`, name: 'warehouseId', required: true }, { label: `${t('ow.material')} ID`, name: 'materialId', required: true }, { label: t('ow.serialNo'), name: 'serialNo', required: true }],
    priceList: [{ label: t('fw.name'), name: 'name', required: true }],
    priceItem: [{ label: `${t('ow.material')} ID`, name: 'materialId', required: true }, { label: t('ow.unitPrice'), name: 'unitPrice', required: true }, { label: t('ow.quantity'), name: 'minQty' }],
    quote: [{ label: `${t('ow.supplier')} ID`, name: 'supplierId', required: true }, { label: t('ow.unitPrice'), name: 'unitPrice', required: true }, { label: 'Lead time (days)', name: 'leadTimeDays' }, { label: t('ow.validTo'), name: 'validUntil' }],
    routingOp: [{ label: t('ow.sequence'), name: 'sequence', required: true }, { label: t('ow.operation'), name: 'operationName', required: true }, { label: `${t('ow.workCenter')} ID`, name: 'workCenterId' }, { label: 'Setup minutes', name: 'setupMinutes' }, { label: 'Run minutes / unit', name: 'runMinutesPerUnit' }],
    calendar: [{ label: t('ow.calendarDate'), name: 'calendarDate', required: true }, { label: t('ow.capacityHours'), name: 'capacityHours' }],
    serialUpdate: [{ label: t('fw.status'), name: 'status', required: true }, { label: 'Outbound date', name: 'outboundDate' }],
    policy: [{ label: t('fw.name'), name: 'name', required: true }, { label: t('ow.discountRate'), name: 'discountRate', required: true }, { label: t('ow.minMarginRate'), name: 'minMarginRate', required: true }],
    token: [{ label: 'User ID', name: 'userId', required: true }, { label: t('fw.name'), name: 'name', required: true }, { label: t('ow.scope') || 'Scopes', name: 'scopes' }],
    sso: [
      { label: t('fw.name'), name: 'name', required: true },
      { label: 'Protocol', name: 'providerType', required: true },
      { label: 'Issuer / SAML EntityId', name: 'issuer' },
      { label: 'Client ID', name: 'clientId' },
      { label: 'Authorization URL', name: 'authorizationUrl' },
      { label: 'Token URL', name: 'tokenUrl' },
      { label: 'Userinfo URL', name: 'userinfoUrl' },
      { label: 'ACS / Redirect URI', name: 'redirectUri' },
      { label: 'SAML SP EntityId', name: 'samlEntityId' },
      { label: 'SAML SSO URL', name: 'samlSsoUrl' },
      { label: 'SAML IdP Certificate (PEM)', name: 'samlCertificate' },
      { label: 'Auto Create User', name: 'autoCreateUser' },
      { label: t('fw.status'), name: 'enabled' },
    ],
    roleScope: [{ label: t('ow.scope'), name: 'scopeType', required: true }, { label: 'Scope config (JSON)', name: 'scopeConfig' }],
    ssoEdit: [
      { label: t('fw.name'), name: 'name' },
      { label: 'Issuer / SAML EntityId', name: 'issuer' },
      { label: 'Client ID', name: 'clientId' },
      { label: t('fw.status'), name: 'enabled' },
      { label: 'Auto Create User', name: 'autoCreateUser' },
    ],
    ext: (Object.keys((extRows.data && rowsOf(extRows.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })[0]) ?? {})
      .filter((k) => !['id', 'tenantId', 'createdAt', 'updatedAt', 'createdBy'].includes(k))
      .map((k) => ({ label: k, name: k, required: false }))),
  };

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4}>{t('ow.title')}</Title>
          <Text type="secondary" style={{ fontSize: 13 }}>{t('ow.subtitle')}</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void invalidate()}>{t('ow.refresh')}</Button>
      </div>
      <Card size="small" className="nx-table">
        <Tabs className="nx-subtabs"
          activeKey={tabItems.some((i) => i.key === searchParams.get('tab')) ? searchParams.get('tab')! : tabItems[0].key}
          onChange={(key) => setSearchParams({ tab: key })}
          items={tabItems}
        />
      </Card>
      <Modal open={Boolean(modal || secretTarget)} title={secretTarget ? 'OIDC Client Secret' : t(`ow.modal.${modal ?? 'create'}`)} onOk={form.submit} okText={t('fw.save')}
        onCancel={() => { setModal(null); setSecretTarget(null); form.resetFields(); }} destroyOnHidden>
        <Form form={form} layout="vertical" initialValues={{ period: new Date().toISOString().slice(0, 7), reportDate: today(), sequence: 10 }}
          onFinish={(values) => {
            if (secretTarget) { saveSsoSecret.mutate(values); return; }
            if (modal === 'roleScope') { updateRoleScope.mutate(values); return; }
            if (modal === 'ssoEdit') { updateSsoConfig.mutate(values); return; }
            if (modal === 'quote') { addQuote.mutate(values); return; }
            if (modal === 'routingOp') { addRoutingOp.mutate(values); return; }
            if (modal === 'calendar') { saveCalendar.mutate(values); return; }
            if (modal === 'serialUpdate') { updateSerial.mutate(values); return; }
            if (modal === 'priceItem') { addPriceItem.mutate(values); return; }
            if (modal === 'inquiry') { createInquiry.mutate(values); return; }
            if (modal === 'evaluation') { createEvaluation.mutate(values); return; }
            if (modal === 'workCenter') { createWorkCenter.mutate(values); return; }
            if (modal === 'routing') { createRouting.mutate(values); return; }
            if (modal === 'report') { createReport.mutate(values); return; }
            if (modal === 'location') { createLocation.mutate(values); return; }
            if (modal === 'serial') { createSerial.mutate(values); return; }
            if (modal === 'priceList') { createPriceList.mutate(values); return; }
            if (modal === 'policy') { createPolicy.mutate(values); return; }
            if (modal === 'token') { createToken.mutate(values); return; }
            if (modal === 'sso') { createSso.mutate(values); return; }
            createExt.mutate(values);
          }}>
          {secretTarget && <Form.Item name="clientSecret" label="Client Secret（留空则清空）"><Input.Password autoComplete="new-password" /></Form.Item>}
          {(modalFields[modal ?? ''] ?? []).map((f) => (
            <Form.Item key={f.name} name={f.name} label={f.label} rules={f.required ? [{ required: true }] : undefined}>
              <Input />
            </Form.Item>
          ))}
        </Form>
      </Modal>
    </div>
  );
}
