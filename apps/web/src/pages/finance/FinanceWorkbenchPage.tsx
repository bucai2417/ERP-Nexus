import { ReloadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Result,
  Row,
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
import { usePermissions } from '../../hooks/usePermissions';
import { useI18n } from '../../i18n';
import { ApiError } from '../../services/api';
import { financeApi } from '../../services/api';
import { financeDepthApi, gapApi, rowsOf } from '../../services/workbenchApi';

const { Title, Text } = Typography;
const month = () => new Intl.DateTimeFormat('sv-SE').format(new Date()).slice(0, 7);
const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());
const textOf = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));

function PanelTable({
  data,
  loading,
  columns,
  empty,
  style,
}: {
  data: Record<string, unknown>[];
  loading?: boolean;
  columns: { title: string; dataIndex: string; render?: (v: unknown, row: Record<string, unknown>) => React.ReactNode }[];
  empty: string;
  style?: React.CSSProperties;
}) {
  return (
    <Table<Record<string, unknown>>
      size="small"
      style={style}
      rowKey={(r, i) => String(r.id ?? r.period ?? r.fiscalYear ?? r.code ?? r.taskNo ?? r.adjustmentNo ?? r.settlementNo ?? r.batchNo ?? r.planNo ?? r.index ?? i)}
      loading={loading}
      dataSource={data}
      columns={columns}
      scroll={{ x: 720 }}
      pagination={{ pageSize: 10, showSizeChanger: false }}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} /> }}
    />
  );
}

function ActionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card size="small" title={title} style={{ marginBottom: 12 }}>
      {children}
    </Card>
  );
}

export function FinanceWorkbenchPage() {
  const { t } = useI18n();
  const { can } = usePermissions();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canLedgerView = can(PERMISSIONS.FINANCE_LEDGER_VIEW);
  const canLedgerManage = can(PERMISSIONS.FINANCE_LEDGER_MANAGE);
  const canFundsView = can(PERMISSIONS.FUNDS_VIEW);
  const canFundsManage = can(PERMISSIONS.FUNDS_MANAGE);
  const [period, setPeriod] = useState(month());
  const [year, setYear] = useState(new Date().getFullYear());
  const [dimension, setDimension] = useState('department');
  const [fxRates, setFxRates] = useState('');
  const [adjustTarget, setAdjustTarget] = useState<string | null>(null);
  const [recordTarget, setRecordTarget] = useState<string | null>(null);
  const [modal, setModal] = useState<string | null>(null);
  const [applyAdvanceId, setApplyAdvanceId] = useState<string | null>(null);
  const [budgetLineTarget, setBudgetLineTarget] = useState<string | null>(null);
  const [accountCenterTarget, setAccountCenterTarget] = useState<string | null>(null);
  const [taxCalcResult, setTaxCalcResult] = useState<Record<string, unknown> | null>(null);
  const [taxCalcForm, setTaxCalcForm] = useState<{ amount?: string; rate?: string }>({ amount: '1000', rate: '0.13' });
  const [budgetLinesView, setBudgetLinesView] = useState<Record<string, unknown>[] | null>(null);
  const [budgetAdjustmentsView, setBudgetAdjustmentsView] = useState<Record<string, unknown>[] | null>(null);
  const [trialBalanceCurrency, setTrialBalanceCurrency] = useState('USD');
  const [trialBalanceView, setTrialBalanceView] = useState<Record<string, unknown>[] | null>(null);
  const [fundPlanEditId, setFundPlanEditId] = useState<string | null>(null);
  const [form] = Form.useForm<Record<string, unknown>>();

  const invalidate = () => qc.invalidateQueries({ queryKey: ['workbench'] });
  const useWbQuery = (key: string | unknown[], fn: () => Promise<unknown>, enabled = true) =>
    useQuery({ queryKey: ['workbench', key], queryFn: fn, enabled: enabled && canLedgerView });
  const mutate = (fn: (values: Record<string, unknown>) => Promise<unknown>, onDone?: () => void) =>
    useMutation({
      mutationFn: fn,
      onSuccess: async () => {
        message.success(t('fw.success'));
        setModal(null);
        setAdjustTarget(null);
        setRecordTarget(null);
        form.resetFields();
        await invalidate();
        onDone?.();
      },
      onError: (err) => message.error(err instanceof ApiError ? err.message : t('fw.failed')),
    });
  const mutateId = (fn: (id: string) => Promise<unknown>) =>
    useMutation({
      mutationFn: fn,
      onSuccess: async () => {
        message.success(t('fw.success'));
        await invalidate();
      },
      onError: (err) => message.error(err instanceof ApiError ? err.message : t('fw.failed')),
    });

  const fxPreview = useWbQuery(['fxPreview', period], () => financeDepthApi.fxPreview(period));
  const fxList = useWbQuery('fxList', () => financeDepthApi.fxList());
  const budgetExec = useWbQuery(['budgetExec', year], () => financeDepthApi.budgetExecution(year));
  const aging = useWbQuery('aging', () => financeDepthApi.receivablesAging());
  const provisions = useWbQuery('provisions', () => financeDepthApi.badDebtProvisions());
  const tasks = useWbQuery('tasks', () => financeDepthApi.collectionTasks());
  const standardCosts = useWbQuery('standardCosts', () => financeDepthApi.standardCosts());
  const costVariance = useWbQuery(['costVariance', period], () => financeDepthApi.costVariance(period));
  const costCenters = useWbQuery('costCenters', () => financeDepthApi.costCenters());
  const ledgerAccounts = useWbQuery('ledgerAccounts', () => financeApi.accounts());
  const profitCenters = useWbQuery('profitCenters', () => financeDepthApi.profitCenters());
  const responsibility = useWbQuery(['responsibility', period], () => financeDepthApi.responsibilityReport(period));
  const incomeTax = useWbQuery('incomeTax', () => financeDepthApi.incomeTaxSettlements());
  const taxSuggestions = useWbQuery(['taxSuggestions', year], () => financeDepthApi.incomeTaxSuggestions(String(year)));
  const inputTransfers = useWbQuery('inputTransfers', () => financeDepthApi.inputTaxTransfers());
  const surcharges = useWbQuery('surcharges', () => financeDepthApi.taxSurcharges());
  const equity = useWbQuery(['equity', year], () => financeDepthApi.equityChanges(String(year)));
  const indirectCash = useWbQuery(['indirectCash', period], () => financeDepthApi.indirectCashFlow(period));
  const settings = useWbQuery('settings', () => gapApi.financeSettings());
  const currencySummary = useWbQuery(['currencySummary', period], () => gapApi.currencySummary(period));
  const auxBalance = useWbQuery(['auxBalance', dimension, period], () => gapApi.auxiliaryBalance(dimension, period));
  const settlements = useWbQuery('settlements', () => gapApi.settlements());
  const advances = useWbQuery('advances', () => gapApi.advances());
  const taxCodes = useWbQuery('taxCodes', () => gapApi.taxCodes());
  const taxFilings = useWbQuery('taxFilings', () => gapApi.taxFilings());
  const fundPlans = useQuery({ queryKey: ['workbench', 'fundPlans'], queryFn: () => gapApi.fundPlans(), enabled: canFundsView });
  const cashForecast = useQuery({ queryKey: ['workbench', 'cashForecast'], queryFn: () => gapApi.cashForecast(period, 6), enabled: canFundsView });
  const paymentBatches = useQuery({ queryKey: ['workbench', 'paymentBatches'], queryFn: () => gapApi.paymentBatches(), enabled: canFundsView });

  const runFx = mutate(async () => {
    const rates: Record<string, string> = {};
    for (const part of fxRates.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
      const [cur, rate] = part.split(':').map((s) => s.trim());
      if (cur && rate) rates[cur.toUpperCase()] = rate;
    }
    return financeDepthApi.fxCreate({ period, ...(Object.keys(rates).length ? { closingRates: rates } : {}), note: '财务工作台调汇' });
  });
  const saveSettings = mutate(async (v) => gapApi.updateFinanceSettings(String(v.voucherReviewMode)));
  const runProvision = mutate(async (v) => financeDepthApi.createBadDebtProvision({ period, note: String(v.note ?? '') }));
  const runTask = mutate(async (v) => financeDepthApi.createCollectionTask(v));
  const runRecord = mutate(async (v) => financeDepthApi.addCollectionRecord(String(recordTarget), v));
  const runCostCenter = mutate(async (v) => financeDepthApi.createCostCenter(v));
  const runProfitCenter = mutate(async (v) => financeDepthApi.createProfitCenter(v));
  const runIncomeTax = mutate(async (v) => financeDepthApi.createIncomeTaxSettlement(v));
  const runTransfer = mutate(async (v) => financeDepthApi.createInputTaxTransfer(v));
  const runSurcharge = mutate(async (v) => financeDepthApi.calculateTaxSurcharge(v));
  const runSettlement = mutate(async (v) => gapApi.createSettlement({
    direction: String(v.direction),
    settlementDate: String(v.settlementDate || today()),
    counterpartyName: v.counterpartyName ? String(v.counterpartyName) : null,
    remark: v.remark ? String(v.remark) : null,
    lines: [{
      sourceType: String(v.sourceType),
      sourceId: String(v.sourceId),
      sourceNo: v.sourceNo ? String(v.sourceNo) : null,
      amount: String(v.amount),
    }],
  }));
  const runAdjust = mutate(async (v) => financeDepthApi.adjustBudget(String(adjustTarget), {
    changeAmount: String(v.changeAmount), reason: String(v.reason), adjustmentDate: String(v.adjustmentDate || today()),
  }));
  const runFundPlan = mutate(async (v) => gapApi.createFundPlan(v), () => setModal(null));
  const runTaxCode = mutate(async (v) => gapApi.createTaxCode(v), () => setModal(null));
  const runFiling = mutate(async (v) => gapApi.generateTaxFiling(String(v.period)), () => setModal(null));
  const reverseSettlement = mutateId((id: string) => gapApi.reverseSettlement(id));
  const createAdvance = mutate(async (v) => gapApi.createAdvance({
    direction: String(v.direction), counterpartyName: v.counterpartyName ? String(v.counterpartyName) : null,
    amount: String(v.amount), advanceDate: String(v.advanceDate || today()),
    remark: v.remark ? String(v.remark) : null,
  }));
  const applyAdvance = mutate(async (v) => gapApi.applyAdvance(String(applyAdvanceId), {
    amount: String(v.amount), settlementDate: String(v.settlementDate || today()),
  }), () => setApplyAdvanceId(null));
  const fileTaxFiling = mutateId((id: string) => gapApi.fileTaxFiling(id));
  const submitPaymentBatch = mutateId((id: string) => gapApi.submitPaymentBatch(id));
  const confirmPaymentBatch = mutateId((id: string) => gapApi.confirmPaymentBatch(id));
  const createPaymentBatch = mutate(async (v) => gapApi.createPaymentBatch({
    batchDate: String(v.batchDate || today()),
    remark: v.remark ? String(v.remark) : null,
    paymentIds: String(v.paymentIds).split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
  }));
  const runBudgetLines = mutate(async (v) => financeDepthApi.saveBudgetLines(String(budgetLineTarget), [{
    lineNo: 1, annualAmount: String(v.annualAmount),
    ...(v.category ? { category: String(v.category) } : {}),
  }]), () => setBudgetLineTarget(null));
  const openBudgetLines = async (id: string) => {
    setBudgetLineTarget(id);
    try { setBudgetLinesView(await financeDepthApi.budgetLines(id)); }
    catch (err) { message.error(err instanceof ApiError ? err.message : t('fw.failed')); }
  };
  const openBudgetAdjustments = async (id: string) => {
    try { setBudgetAdjustmentsView(await financeDepthApi.budgetAdjustments(id)); }
    catch (err) { message.error(err instanceof ApiError ? err.message : t('fw.failed')); }
  };
  const runStandardCost = mutate(async (v) => financeDepthApi.upsertStandardCost({
    materialId: String(v.materialId), period: String(v.period || month()),
    standardUnitCost: String(v.standardUnitCost),
    materialCost: String(v.standardUnitCost), laborCost: '0', overheadCost: '0',
  }));
  const updateFundPlan = mutate(async (v) => gapApi.updateFundPlan(String(v.id), {
    plannedAmount: v.plannedAmount ? String(v.plannedAmount) : undefined,
    actualAmount: v.actualAmount ? String(v.actualAmount) : undefined,
    status: v.status ? String(v.status) : undefined,
    description: v.description ? String(v.description) : undefined,
  }));
  const runAssignCenters = mutate(async (v) => financeDepthApi.assignAccountCenters(String(accountCenterTarget), {
    costCenterId: v.costCenterId ? String(v.costCenterId) : null,
    profitCenterId: v.profitCenterId ? String(v.profitCenterId) : null,
  }), () => setAccountCenterTarget(null));
  const createAccount = mutate(async (v) => financeApi.createAccount(v));
  const updateTaxCode = mutateId((id: string) => gapApi.updateTaxCode(id, { status: 'INACTIVE' }));

  if (!canLedgerView && !canFundsView) return <Result status="403" title={t('fw.noPermission')} />;

  const tabItems = [
    {
      key: 'core',
      label: t('fw.tab.core'),
      children: (
        <>
          <ActionCard title={t('fw.currencySummary')}>
            <Space style={{ marginBottom: 8 }}>
              <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} style={{ width: 160 }} />
              <Button icon={<ReloadOutlined />} onClick={() => void currencySummary.refetch()}>{t('fw.refresh')}</Button>
            </Space>
            <PanelTable
              loading={currencySummary.isFetching}
              data={rowsOf(currencySummary.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.currency'), dataIndex: 'currency' },
                { title: 'Debit', dataIndex: 'baseDebit' },
                { title: 'Credit', dataIndex: 'baseCredit' },
                { title: t('fw.amount'), dataIndex: 'netBase' },
              ]}
            />
          </ActionCard>
          <ActionCard title={t('fw.auxBalance')}>
            <Space style={{ marginBottom: 8 }}>
              <Select
                value={dimension}
                onChange={setDimension}
                style={{ width: 160 }}
                options={['department', 'project', 'customer', 'supplier'].map((v) => ({ value: v, label: t(`fw.dim${v[0].toUpperCase()}${v.slice(1)}`) }))}
              />
              <Button icon={<ReloadOutlined />} onClick={() => void auxBalance.refetch()}>{t('fw.refresh')}</Button>
            </Space>
            <PanelTable
              loading={auxBalance.isFetching}
              data={rowsOf(auxBalance.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.name'), dataIndex: 'dimensionName', render: (v) => textOf(v) },
                { title: 'Debit', dataIndex: 'debit' },
                { title: 'Credit', dataIndex: 'credit' },
              ]}
            />
          </ActionCard>
          <ActionCard title={t('fw.settlements')}>
            <PanelTable
              loading={settlements.isFetching}
              data={rowsOf(settlements.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'settlementNo' },
                { title: t('fw.amount'), dataIndex: 'amount' },
                { title: t('fw.status'), dataIndex: 'status' },
                ...(canLedgerManage ? [{ title: t('fw.actions'), dataIndex: 'id', render: (v: unknown, row: Record<string, unknown>) => (
                  row.status === 'POSTED' ? <Button size="small" type="link" danger loading={reverseSettlement.isPending} onClick={() => reverseSettlement.mutate(String(v))}>{t('fw.reverse')}</Button> : <span />
                ) }] : []),
              ]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('settlement'); }}>{t('fw.settlementCreate')}</Button>}
          </ActionCard>
          <ActionCard title={t('fw.advances')}>
            <PanelTable
              loading={advances.isFetching}
              data={rowsOf(advances.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'advanceNo' },
                { title: t('fw.amount'), dataIndex: 'amount' },
                { title: 'Remaining', dataIndex: 'remainingAmount' },
                { title: t('fw.status'), dataIndex: 'status' },
                ...(canLedgerManage ? [{ title: t('fw.actions'), dataIndex: 'id', render: (v: unknown, row: Record<string, unknown>) => (
                  Number(row.remainingAmount ?? 0) > 0 ? <Button size="small" type="link" onClick={() => { setApplyAdvanceId(String(v)); form.resetFields(); setModal('applyAdvance'); }}>{t('fw.applyAdvance')}</Button> : <span />
                ) }] : []),
              ]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('advance'); }}>{t('fw.createAdvance')}</Button>}
          </ActionCard>
          <ActionCard title={t('fw.taxCodes')}>
            <PanelTable
              loading={taxCodes.isFetching}
              data={rowsOf(taxCodes.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'code' },
                { title: t('fw.name'), dataIndex: 'name' },
                { title: t('fw.rate'), dataIndex: 'rate' },
                { title: t('fw.status'), dataIndex: 'status' },
                ...(canLedgerManage ? [{ title: t('fw.actions'), dataIndex: 'id', render: (v: unknown, row: Record<string, unknown>) => row.status === 'ACTIVE' ? <Button size="small" type="link" danger loading={updateTaxCode.isPending} onClick={() => updateTaxCode.mutate(String(v))}>{t('fw.deactivate')}</Button> : <span /> }] : []),
              ]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('taxCode'); }}>{t('fw.create')}</Button>}
            <Space style={{ marginTop: 8 }}>
              <Input className="num" placeholder="Amount" style={{ width: 120 }} value={String(taxCalcForm.amount ?? '')} onChange={(e) => setTaxCalcForm({ ...taxCalcForm, amount: e.target.value })} />
              <Input className="num" placeholder="Rate" style={{ width: 100 }} value={String(taxCalcForm.rate ?? '')} onChange={(e) => setTaxCalcForm({ ...taxCalcForm, rate: e.target.value })} />
              <Button onClick={() => void gapApi.taxCalc({ amount: String(taxCalcForm.amount ?? '0'), rate: String(taxCalcForm.rate ?? '0') }).then(setTaxCalcResult).catch((err) => message.error(err instanceof ApiError ? err.message : t('fw.failed')))}>{t('fw.taxCalc')}</Button>
              {taxCalcResult && <Text className="num">{textOf(taxCalcResult.taxAmount ?? taxCalcResult.totalAmount)}</Text>}
            </Space>
          </ActionCard>
          <ActionCard title={t('fw.taxFilings')}>
            <PanelTable
              loading={taxFilings.isFetching}
              data={rowsOf(taxFilings.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.period'), dataIndex: 'period' },
                { title: t('fw.amount'), dataIndex: 'payableTax' },
                { title: t('fw.status'), dataIndex: 'status' },
                ...(canLedgerManage ? [{ title: t('fw.actions'), dataIndex: 'id', render: (v: unknown, row: Record<string, unknown>) => (
                  row.status !== 'FILED' ? <Button size="small" type="link" loading={fileTaxFiling.isPending} onClick={() => fileTaxFiling.mutate(String(v))}>{t('fw.fileFiling')}</Button> : <span />
                ) }] : []),
              ]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('filing'); }}>{t('fw.generateFiling')}</Button>}
          </ActionCard>
          {canLedgerManage && <ActionCard title={t('fw.ledgerAccounts')}>
            <Button onClick={() => { form.resetFields(); setModal('account'); }}>{t('fw.createAccount')}</Button>
          </ActionCard>}
          {canFundsView && (
            <ActionCard title={t('fw.fundPlans')}>
              <PanelTable
                loading={fundPlans.isFetching}
                data={rowsOf(fundPlans.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
                empty={t('fw.empty')}
                columns={[
                  { title: t('fw.period'), dataIndex: 'period' },
                  { title: t('fw.code'), dataIndex: 'category', render: (v) => <Tag>{textOf(v)}</Tag> },
                  { title: t('fw.name'), dataIndex: 'description' },
                  { title: t('fw.amount'), dataIndex: 'plannedAmount' },
                  { title: t('fw.status'), dataIndex: 'status' },
                  ...(canFundsManage ? [{ title: t('fw.actions'), dataIndex: 'id', render: (id: unknown) => <Button size="small" type="link" onClick={() => { setFundPlanEditId(String(id)); form.resetFields(); setModal('fundPlanEdit'); }}>{t('fw.edit')}</Button> }] : []),
                ]}
              />
              {canFundsManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('fundPlan'); }}>{t('fw.create')}</Button>}
              {canFundsManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('fundPlanEdit'); }}>{t('fw.edit')}</Button>}
              <PanelTable
                style={{ marginTop: 12 }}
                loading={cashForecast.isFetching}
                data={rowsOf((cashForecast.data as { items?: Record<string, unknown>[] } | undefined)?.items ? { items: (cashForecast.data as { items: Record<string, unknown>[] }).items } : [])}
                empty={t('fw.empty')}
                columns={[
                  { title: t('fw.period'), dataIndex: 'period' },
                  { title: 'Planned Inflow', dataIndex: 'plannedInflow' },
                  { title: 'Planned Outflow', dataIndex: 'plannedOutflow' },
                  { title: 'Net Flow', dataIndex: 'netFlow' },
                  { title: 'Closing Cash', dataIndex: 'closingCash' },
                ]}
              />
              <PanelTable
                style={{ marginTop: 12 }}
                loading={paymentBatches.isFetching}
                data={rowsOf(paymentBatches.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
                empty={t('fw.empty')}
                columns={[
                  { title: t('fw.code'), dataIndex: 'batchNo' },
                  { title: t('fw.date'), dataIndex: 'batchDate' },
                  { title: t('fw.amount'), dataIndex: 'totalAmount' },
                  { title: t('fw.status'), dataIndex: 'status' },
                  ...(canFundsManage ? [{ title: t('fw.actions'), dataIndex: 'id', render: (v: unknown, row: Record<string, unknown>) => (
                    <Space size={0}>
                      {row.status === 'DRAFT' && <Button size="small" type="link" loading={submitPaymentBatch.isPending} onClick={() => submitPaymentBatch.mutate(String(v))}>{t('fw.submitBatch')}</Button>}
                      {row.status === 'SUBMITTED' && <Button size="small" type="link" loading={confirmPaymentBatch.isPending} onClick={() => confirmPaymentBatch.mutate(String(v))}>{t('fw.confirmBatch')}</Button>}
                    </Space>
                  ) }] : []),
                ]}
              />
              {canFundsManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('paymentBatch'); }}>{t('fw.createPaymentBatch')}</Button>}
            </ActionCard>
          )}
        </>
      ),
    },
    {
      key: 'fx',
      label: t('fw.tab.fx'),
      children: (
        <>
          <Alert type="info" showIcon message={t('fw.fxNotice')} style={{ marginBottom: 12 }} />
          <Space wrap style={{ marginBottom: 12 }}>
            <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} style={{ width: 160 }} />
            <Input placeholder="USD:7.50, EUR:8.20" value={fxRates} onChange={(e) => setFxRates(e.target.value)} style={{ width: 240 }} />
            <Button icon={<ReloadOutlined />} onClick={() => void fxPreview.refetch()}>{t('fw.fxPreview')}</Button>
            {canLedgerManage && <Button type="primary" loading={runFx.isPending} onClick={() => runFx.mutate({})}>{t('fw.fxCreate')}</Button>}
          </Space>
          <Space style={{ marginBottom: 8 }}>
            <Select value={trialBalanceCurrency} onChange={setTrialBalanceCurrency} style={{ width: 120 }}
              options={['USD', 'EUR', 'GBP', 'HKD', 'JPY'].map((c) => ({ value: c, label: c }))} />
            <Button onClick={() => void financeDepthApi.translatedTrialBalance(period, trialBalanceCurrency)
              .then((d) => setTrialBalanceView(d.items))
              .catch((err) => message.error(err instanceof ApiError ? err.message : t('fw.failed')))}>{t('fw.translatedTrialBalance')}</Button>
          </Space>
          {trialBalanceView && <PanelTable style={{ marginBottom: 12 }} data={trialBalanceView} empty={t('fw.empty')} columns={[
            { title: t('fw.code'), dataIndex: 'accountCode' }, { title: t('fw.name'), dataIndex: 'accountName' },
            { title: 'Debit', dataIndex: 'debit' }, { title: 'Credit', dataIndex: 'credit' },
          ]} />}
          <Text strong>{t('fw.fxTotal')}: </Text>
          <Text className="num">{textOf((fxPreview.data as { totalGainLoss?: string } | undefined)?.totalGainLoss)}</Text>
          <PanelTable
            style={{ marginTop: 8 }}
            loading={fxPreview.isFetching}
            data={rowsOf((fxPreview.data as { items?: Record<string, unknown>[] } | undefined))}
            empty={t('fw.empty')}
            columns={[
              { title: t('fw.code'), dataIndex: 'accountCode' },
              { title: t('fw.currency'), dataIndex: 'currency' },
              { title: 'Foreign', dataIndex: 'foreignBalance' },
              { title: 'Book', dataIndex: 'bookBalance' },
              { title: t('fw.rate'), dataIndex: 'closingRate' },
              { title: t('fw.fxTotal'), dataIndex: 'adjustment' },
            ]}
          />
          <ActionCard title={t('fw.fxList') || '调汇记录'}>
            <PanelTable
              loading={fxList.isFetching}
              data={rowsOf(fxList.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.period'), dataIndex: 'period' },
                { title: t('fw.fxTotal'), dataIndex: 'totalGainLoss' },
                { title: t('fw.status'), dataIndex: 'status' },
              ]}
            />
          </ActionCard>
        </>
      ),
    },
    {
      key: 'budget',
      label: t('fw.tab.budget'),
      children: (
        <ActionCard title={t('fw.budgetExec')}>
          <Space style={{ marginBottom: 8 }}>
            <InputNumber min={2000} max={9999} value={year} onChange={(v) => v && setYear(v)} />
            <Button icon={<ReloadOutlined />} onClick={() => void budgetExec.refetch()}>{t('fw.refresh')}</Button>
          </Space>
          <Alert type="warning" showIcon style={{ marginBottom: 8 }} message={`${t('fw.budgetOver')}: ${textOf((budgetExec.data as { overBudgetCount?: number } | undefined)?.overBudgetCount)}`} />
          <PanelTable
            loading={budgetExec.isFetching}
            data={rowsOf((budgetExec.data as { items?: Record<string, unknown>[] } | undefined)?.items ? { items: (budgetExec.data as { items: Record<string, unknown>[] }).items } : [])}
            empty={t('fw.empty')}
            columns={[
              { title: t('fw.name'), dataIndex: 'budgetName' },
              { title: t('fw.amount'), dataIndex: 'totalAmount' },
              { title: 'Executed', dataIndex: 'executedAmount' },
              { title: 'Remaining', dataIndex: 'remainingAmount' },
              { title: t('fw.actions'), dataIndex: 'id', render: (v, r) => canLedgerManage ? (
                <Space size={0}>
                  <Button size="small" type="link" onClick={() => { setAdjustTarget(String(v)); form.resetFields(); }}>{t('fw.budgetAdjust')}</Button>
                  <Button size="small" type="link" onClick={() => { form.resetFields(); setModal('budgetLines'); void openBudgetLines(String(v)); }}>{t('fw.budgetLinesEdit')}</Button>
                  <Button size="small" type="link" onClick={() => void openBudgetAdjustments(String(v))}>{t('fw.budgetAdjustments')}</Button>
                </Space>
              ) : textOf(r.status) },
            ]}
          />
          {budgetLinesView && <ActionCard title={t('fw.budgetLines')}>
            <PanelTable data={budgetLinesView} empty={t('fw.empty')} columns={[
              { title: t('fw.name'), dataIndex: 'category' }, { title: t('fw.code'), dataIndex: 'accountCode' }, { title: t('fw.amount'), dataIndex: 'annualAmount' },
            ]} />
          </ActionCard>}
          {budgetAdjustmentsView && <ActionCard title={t('fw.budgetAdjustments')}>
            <PanelTable data={budgetAdjustmentsView} empty={t('fw.empty')} columns={[
              { title: t('fw.date'), dataIndex: 'adjustmentDate' }, { title: t('fw.amount'), dataIndex: 'changeAmount' }, { title: t('fw.reason'), dataIndex: 'reason' },
            ]} />
          </ActionCard>}
        </ActionCard>
      ),
    },
    {
      key: 'receivables',
      label: t('fw.tab.receivables'),
      children: (
        <>
          <ActionCard title={t('fw.aging')}>
            <Alert type="info" showIcon style={{ marginBottom: 8 }} message={`${t('fw.agingTotal')}: ${textOf((aging.data as { totalOutstanding?: string } | undefined)?.totalOutstanding)}`} />
            <PanelTable
              loading={aging.isFetching}
              data={rowsOf((aging.data as { buckets?: Record<string, unknown>[] } | undefined)?.buckets ? { items: (aging.data as { buckets: Record<string, unknown>[] }).buckets } : [])}
              empty={t('fw.empty')}
              columns={[
                { title: 'Bucket', dataIndex: 'bucket' },
                { title: t('fw.rate'), dataIndex: 'rate' },
                { title: t('fw.amount'), dataIndex: 'amount' },
              ]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} type="primary" loading={runProvision.isPending} onClick={() => runProvision.mutate({ note: '工作台计提' })}>{t('fw.provisionCreate')}</Button>}
          </ActionCard>
          <ActionCard title={t('fw.provisionCreate')}>
            <PanelTable
              loading={provisions.isFetching}
              data={rowsOf(provisions.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.period'), dataIndex: 'period' },
                { title: t('fw.amount'), dataIndex: 'totalProvision' },
                { title: t('fw.status'), dataIndex: 'status' },
              ]}
            />
          </ActionCard>
          <ActionCard title={t('fw.collectionTasks')}>
            <Space style={{ marginBottom: 8 }}>
              {canLedgerManage && <Button type="primary" onClick={() => { form.resetFields(); setModal('task'); }}>{t('fw.collectionCreate')}</Button>}
            </Space>
            <PanelTable
              loading={tasks.isFetching}
              data={rowsOf(tasks.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'taskNo' },
                { title: t('fw.customer'), dataIndex: 'customerName', render: (v) => textOf(v) },
                { title: t('fw.amount'), dataIndex: 'outstandingAmount' },
                { title: t('fw.status'), dataIndex: 'status', render: (v) => <Tag>{textOf(v)}</Tag> },
                { title: t('fw.actions'), dataIndex: 'id', render: (v) => canLedgerManage ? <Button size="small" type="link" onClick={() => { setRecordTarget(String(v)); form.resetFields(); }}>{t('fw.collectionRecord')}</Button> : null },
              ]}
            />
          </ActionCard>
        </>
      ),
    },
    {
      key: 'cost',
      label: t('fw.tab.cost'),
      children: (
        <>
          <ActionCard title={t('fw.standardCosts')}>
            <PanelTable
              loading={standardCosts.isFetching}
              data={rowsOf(standardCosts.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.period'), dataIndex: 'period' },
                { title: t('fw.rate'), dataIndex: 'standardUnitCost' },
                { title: 'Version', dataIndex: 'version' },
                { title: t('fw.status'), dataIndex: 'status' },
              ]}
            />
            {can('manufacturing:manage') && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('standardCost'); }}>{t('fw.standardCostCreate')}</Button>}
          </ActionCard>
          <ActionCard title={t('fw.costVariance')}>
            <PanelTable
              loading={costVariance.isFetching}
              data={rowsOf((costVariance.data as { items?: Record<string, unknown>[] } | undefined)?.items ? { items: (costVariance.data as { items: Record<string, unknown>[] }).items } : [])}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'productionNo' },
                { title: t('fw.name'), dataIndex: 'productName' },
                { title: 'Actual', dataIndex: 'actualUnitCost' },
                { title: 'Standard', dataIndex: 'standardUnitCost' },
                { title: 'Variance', dataIndex: 'totalVariance' },
              ]}
            />
          </ActionCard>
          <Row gutter={12}>
            <Col xs={24} md={12}>
              <ActionCard title={t('fw.costCenters')}>
                <PanelTable
                  loading={costCenters.isFetching}
                  data={rowsOf(costCenters.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
                  empty={t('fw.empty')}
                  columns={[{ title: t('fw.code'), dataIndex: 'centerCode' }, { title: t('fw.name'), dataIndex: 'centerName' }]}
                />
                {canLedgerManage && <Button onClick={() => { form.resetFields(); setModal('costCenter'); }}>{t('fw.create')}</Button>}
              </ActionCard>
            </Col>
            <Col xs={24} md={12}>
              <ActionCard title={t('fw.profitCenters')}>
                <PanelTable
                  loading={profitCenters.isFetching}
                  data={rowsOf(profitCenters.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
                  empty={t('fw.empty')}
                  columns={[{ title: t('fw.code'), dataIndex: 'centerCode' }, { title: t('fw.name'), dataIndex: 'centerName' }]}
                />
                {canLedgerManage && <Button onClick={() => { form.resetFields(); setModal('profitCenter'); }}>{t('fw.create')}</Button>}
              </ActionCard>
            </Col>
          </Row>
          <ActionCard title={t('fw.responsibility')}>
            <PanelTable
              loading={responsibility.isFetching}
              data={rowsOf((responsibility.data as { costCenters?: Record<string, unknown>[] } | undefined)?.costCenters ? { items: (responsibility.data as { costCenters: Record<string, unknown>[] }).costCenters } : [])}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'centerCode' },
                { title: t('fw.name'), dataIndex: 'centerName' },
                { title: 'Expense', dataIndex: 'expenseAmount' },
              ]}
            />
          </ActionCard>
          <ActionCard title={t('fw.accountCenters')}>
            <PanelTable
              loading={ledgerAccounts.isFetching}
              data={rowsOf(ledgerAccounts.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'code' },
                { title: t('fw.name'), dataIndex: 'name' },
                { title: t('fw.assignCenters'), dataIndex: 'id', render: (id: unknown) => canLedgerManage ? <Button size="small" type="link" onClick={() => { setAccountCenterTarget(String(id)); form.resetFields(); setModal('assignCenters'); }}>{t('fw.assignCenters')}</Button> : '—' },
              ]}
            />
          </ActionCard>
        </>
      ),
    },
    {
      key: 'tax',
      label: t('fw.tab.tax'),
      children: (
        <>
          <ActionCard title="Tax Adjustment Suggestions">
            <Alert type="info" showIcon style={{ marginBottom: 8 }} message={textOf((taxSuggestions.data as { disclaimer?: string } | undefined)?.disclaimer)} />
            <PanelTable
              loading={taxSuggestions.isFetching}
              data={rowsOf((taxSuggestions.data as { items?: Record<string, unknown>[] } | undefined)?.items ? { items: (taxSuggestions.data as { items: Record<string, unknown>[] }).items } : [])}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'accountCode' },
                { title: 'Category', dataIndex: 'category', render: (v) => <Tag color={v === 'ADD' ? 'orange' : 'green'}>{textOf(v)}</Tag> },
                { title: t('fw.amount'), dataIndex: 'amount' },
                { title: t('fw.reason'), dataIndex: 'reason' },
              ]}
            />
          </ActionCard>
          <ActionCard title={t('fw.incomeTax')}>
            <PanelTable
              loading={incomeTax.isFetching}
              data={rowsOf(incomeTax.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.year'), dataIndex: 'fiscalYear' },
                { title: t('fw.amount'), dataIndex: 'payableAmount' },
                { title: t('fw.status'), dataIndex: 'status' },
              ]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('incomeTax'); }}>{t('fw.incomeTaxCreate')}</Button>}
          </ActionCard>
          <ActionCard title={t('fw.inputTransfer')}>
            <PanelTable
              loading={inputTransfers.isFetching}
              data={rowsOf(inputTransfers.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[{ title: t('fw.code'), dataIndex: 'transferNo' }, { title: t('fw.period'), dataIndex: 'period' }, { title: t('fw.amount'), dataIndex: 'amount' }]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('transfer'); }}>{t('fw.create')}</Button>}
          </ActionCard>
          <ActionCard title={t('fw.taxSurcharge')}>
            <PanelTable
              loading={surcharges.isFetching}
              data={rowsOf(surcharges.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] })}
              empty={t('fw.empty')}
              columns={[{ title: t('fw.period'), dataIndex: 'period' }, { title: t('fw.vatPayable'), dataIndex: 'vatPayable' }, { title: t('fw.amount'), dataIndex: 'totalAmount' }]}
            />
            {canLedgerManage && <Button style={{ marginTop: 8 }} onClick={() => { form.resetFields(); setModal('surcharge'); }}>{t('fw.create')}</Button>}
          </ActionCard>
        </>
      ),
    },
    {
      key: 'reports',
      label: t('fw.tab.reports'),
      children: (
        <>
          <ActionCard title={t('fw.equityChanges')}>
            <Space style={{ marginBottom: 8 }}>
              <InputNumber min={2000} max={9999} value={year} onChange={(v) => v && setYear(v)} />
            </Space>
            <PanelTable
              loading={equity.isFetching}
              data={rowsOf((equity.data as { items?: Record<string, unknown>[] } | undefined)?.items ? { items: (equity.data as { items: Record<string, unknown>[] }).items } : [])}
              empty={t('fw.empty')}
              columns={[
                { title: t('fw.code'), dataIndex: 'accountCode' },
                { title: t('fw.name'), dataIndex: 'accountName' },
                { title: 'Opening', dataIndex: 'openingBalance' },
                { title: 'Increase', dataIndex: 'increaseAmount' },
                { title: 'Decrease', dataIndex: 'decreaseAmount' },
                { title: 'Closing', dataIndex: 'closingBalance' },
              ]}
            />
            <Text type="secondary">{t('fw.netProfit')}: {textOf((equity.data as { currentYearProfit?: string } | undefined)?.currentYearProfit)} · {t('fw.closingEquity')}: {textOf((equity.data as { totalClosingEquity?: string } | undefined)?.totalClosingEquity)}</Text>
          </ActionCard>
          <ActionCard title={t('fw.indirectCashFlow')}>
            <PanelTable
              loading={indirectCash.isFetching}
              data={rowsOf((indirectCash.data as { items?: Record<string, unknown>[] } | undefined)?.items ? { items: (indirectCash.data as { items: Record<string, unknown>[] }).items } : [])}
              empty={t('fw.empty')}
              columns={[{ title: t('fw.name'), dataIndex: 'item' }, { title: t('fw.amount'), dataIndex: 'amount' }]}
            />
            <Text type="secondary">{t('fw.netOperatingCash')}: {textOf((indirectCash.data as { netOperatingCashFlow?: string } | undefined)?.netOperatingCashFlow)}</Text>
          </ActionCard>
        </>
      ),
    },
    {
      key: 'settings',
      label: t('fw.tab.settings'),
      children: (
        <ActionCard title={t('fw.reviewMode')}>
          <Alert type="info" showIcon message={t('fw.reviewNotice')} style={{ marginBottom: 12 }} />
          {canLedgerManage ? (
            <Space>
              <Select
                style={{ width: 220 }}
                value={(settings.data as { voucherReviewMode?: string } | undefined)?.voucherReviewMode ?? 'IMMEDIATE'}
                options={[{ value: 'IMMEDIATE', label: t('fw.reviewImmediate') }, { value: 'REVIEW', label: t('fw.reviewReview') }]}
                onChange={(v) => saveSettings.mutate({ voucherReviewMode: v })}
              />
            </Space>
          ) : (
            <Tag>{textOf((settings.data as { voucherReviewMode?: string } | undefined)?.voucherReviewMode)}</Tag>
          )}
        </ActionCard>
      ),
    },
  ];

  const modalFields: Record<string, { label: string; name: string; kind: 'text' | 'amount' | 'date' | 'month' | 'year' | 'select'; options?: { value: string; label: string }[]; required?: boolean }[]> = {
    settlement: [
      { label: t('fw.direction'), name: 'direction', kind: 'select', options: [{ value: 'RECEIVABLE', label: t('fw.receivable') }, { value: 'PAYABLE', label: t('fw.payable') }], required: true },
      { label: t('fw.sourceType'), name: 'sourceType', kind: 'select', options: [{ value: 'SALES_ORDER', label: t('fw.salesOrder') }, { value: 'PURCHASE_ORDER', label: t('fw.purchaseOrder') }, { value: 'ADVANCE', label: t('fw.advances') }], required: true },
      { label: t('fw.sourceId'), name: 'sourceId', kind: 'text', required: true },
      { label: t('fw.sourceNo'), name: 'sourceNo', kind: 'text' },
      { label: t('fw.counterparty'), name: 'counterpartyName', kind: 'text' },
      { label: t('fw.amount'), name: 'amount', kind: 'amount', required: true },
      { label: t('fw.date'), name: 'settlementDate', kind: 'date', required: true },
      { label: t('fw.reason'), name: 'remark', kind: 'text' },
    ],
    advance: [
      { label: t('fw.direction'), name: 'direction', kind: 'select', options: [{ value: 'RECEIVE', label: t('fw.receive') }, { value: 'PAY', label: t('fw.pay') }], required: true },
      { label: t('fw.counterparty'), name: 'counterpartyName', kind: 'text' },
      { label: t('fw.amount'), name: 'amount', kind: 'amount', required: true },
      { label: t('fw.date'), name: 'advanceDate', kind: 'date', required: true },
      { label: t('fw.reason'), name: 'remark', kind: 'text' },
    ],
    applyAdvance: [
      { label: t('fw.amount'), name: 'amount', kind: 'amount', required: true },
      { label: t('fw.date'), name: 'settlementDate', kind: 'date', required: true },
    ],
    paymentBatch: [
      { label: t('fw.date'), name: 'batchDate', kind: 'date', required: true },
      { label: t('fw.paymentIds'), name: 'paymentIds', kind: 'text', required: true },
      { label: t('fw.reason'), name: 'remark', kind: 'text' },
    ],
    taxCode: [
      { label: t('fw.code'), name: 'code', kind: 'text', required: true },
      { label: t('fw.name'), name: 'name', kind: 'text', required: true },
      { label: t('fw.rate'), name: 'rate', kind: 'amount', required: true },
      { label: 'Effective from', name: 'effectiveFrom', kind: 'date', required: true },
    ],
    filing: [{ label: t('fw.period'), name: 'period', kind: 'month', required: true }],
    fundPlan: [
      { label: t('fw.period'), name: 'period', kind: 'month', required: true },
      { label: t('fw.code'), name: 'category', kind: 'select', options: [{ value: 'INFLOW', label: 'Inflow' }, { value: 'OUTFLOW', label: 'Outflow' }], required: true },
      { label: t('fw.name'), name: 'description', kind: 'text', required: true },
      { label: t('fw.amount'), name: 'plannedAmount', kind: 'amount', required: true },
    ],
    fundPlanEdit: [
      { label: 'Planned amount', name: 'plannedAmount', kind: 'amount' },
      { label: 'Actual amount', name: 'actualAmount', kind: 'amount' },
      { label: t('fw.status'), name: 'status', kind: 'text' },
      { label: t('fw.reason'), name: 'description', kind: 'text' },
    ],
    task: [
      { label: t('fw.customer'), name: 'customerName', kind: 'text' },
      { label: t('fw.amount'), name: 'outstandingAmount', kind: 'amount', required: true },
      { label: 'Age days', name: 'ageDays', kind: 'amount' },
      { label: 'Owner', name: 'ownerName', kind: 'text' },
    ],
    costCenter: [{ label: t('fw.code'), name: 'centerCode', kind: 'text', required: true }, { label: t('fw.name'), name: 'centerName', kind: 'text', required: true }],
    profitCenter: [{ label: t('fw.code'), name: 'centerCode', kind: 'text', required: true }, { label: t('fw.name'), name: 'centerName', kind: 'text', required: true }],
    incomeTax: [
      { label: t('fw.year'), name: 'fiscalYear', kind: 'year', required: true },
      { label: t('fw.rate'), name: 'taxRate', kind: 'amount' },
      { label: 'Prepaid tax', name: 'prepaidTax', kind: 'amount' },
    ],
    transfer: [
      { label: t('fw.period'), name: 'period', kind: 'month', required: true },
      { label: t('fw.amount'), name: 'amount', kind: 'amount', required: true },
      { label: t('fw.reason'), name: 'reason', kind: 'text', required: true },
    ],
    surcharge: [
      { label: t('fw.period'), name: 'period', kind: 'month', required: true },
      { label: t('fw.vatPayable'), name: 'vatPayable', kind: 'amount' },
      { label: 'City rate', name: 'cityTaxRate', kind: 'amount' },
      { label: 'Education rate', name: 'educationRate', kind: 'amount' },
    ],
    budgetLines: [
      { label: t('fw.name'), name: 'category', kind: 'text' },
      { label: t('fw.amount'), name: 'annualAmount', kind: 'amount', required: true },
    ],
    standardCost: [
      { label: `${t('ow.material')} ID`, name: 'materialId', kind: 'text', required: true },
      { label: t('fw.period'), name: 'period', kind: 'month', required: true },
      { label: t('fw.rate'), name: 'standardUnitCost', kind: 'amount', required: true },
    ],
    assignCenters: [
      { label: t('fw.costCenters'), name: 'costCenterId', kind: 'select', options: rowsOf(costCenters.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] }).map((r) => ({ value: String(r.id), label: `${textOf(r.centerCode)} ${textOf(r.centerName)}` })) },
      { label: t('fw.profitCenters'), name: 'profitCenterId', kind: 'select', options: rowsOf(profitCenters.data as Record<string, unknown>[] | { items?: Record<string, unknown>[] }).map((r) => ({ value: String(r.id), label: `${textOf(r.centerCode)} ${textOf(r.centerName)}` })) },
    ],
    account: [
      { label: t('fw.code'), name: 'accountCode', kind: 'text', required: true },
      { label: t('fw.name'), name: 'accountName', kind: 'text', required: true },
      { label: t('fw.direction'), name: 'accountType', kind: 'select', options: [{ value: 'ASSET', label: 'ASSET' }, { value: 'LIABILITY', label: 'LIABILITY' }, { value: 'EQUITY', label: 'EQUITY' }, { value: 'REVENUE', label: 'REVENUE' }, { value: 'EXPENSE', label: 'EXPENSE' }], required: true },
    ],
  };

  const activeForm = adjustTarget ? 'adjust' : recordTarget ? 'record' : modal;
  const submitForm = (values: Record<string, unknown>) => {
    const amountFields = ['amount', 'rate', 'plannedAmount', 'outstandingAmount', 'ageDays', 'taxRate', 'prepaidTax', 'vatPayable', 'cityTaxRate', 'educationRate', 'changeAmount', 'promisedAmount'];
    const normalized = { ...values };
    for (const key of amountFields) if (normalized[key] !== undefined && normalized[key] !== '') normalized[key] = String(normalized[key]);
    if (adjustTarget) { runAdjust.mutate(normalized); return; }
    if (recordTarget) { runRecord.mutate(normalized); return; }
    if (activeForm === 'settlement') { runSettlement.mutate(normalized); return; }
    if (activeForm === 'advance') { createAdvance.mutate(normalized); return; }
    if (activeForm === 'applyAdvance') { applyAdvance.mutate(normalized); return; }
    if (activeForm === 'paymentBatch') { createPaymentBatch.mutate(normalized); return; }
    if (activeForm === 'budgetLines') { runBudgetLines.mutate(normalized); return; }
    if (activeForm === 'standardCost') { runStandardCost.mutate(normalized); return; }
    if (activeForm === 'assignCenters') { runAssignCenters.mutate(normalized); return; }
    if (activeForm === 'account') { createAccount.mutate(normalized); return; }
    if (activeForm === 'taxCode') { runTaxCode.mutate(normalized); return; }
    if (activeForm === 'filing') { runFiling.mutate(normalized); return; }
    if (activeForm === 'fundPlan') { runFundPlan.mutate(normalized); return; }
    if (activeForm === 'fundPlanEdit') { updateFundPlan.mutate({ ...normalized, id: fundPlanEditId }); return; }
    if (activeForm === 'task') { runTask.mutate(normalized); return; }
    if (activeForm === 'costCenter') { runCostCenter.mutate(normalized); return; }
    if (activeForm === 'profitCenter') { runProfitCenter.mutate(normalized); return; }
    if (activeForm === 'incomeTax') { runIncomeTax.mutate(normalized); return; }
    if (activeForm === 'transfer') { runTransfer.mutate(normalized); return; }
    if (activeForm === 'surcharge') { runSurcharge.mutate(normalized); }
  };

  return (
    <div>
      <div className="nx-heading">
        <div>
          <Title level={4}>{t('fw.title')}</Title>
          <Text type="secondary" style={{ fontSize: 13 }}>{t('fw.subtitle')}</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void invalidate()}>{t('fw.refresh')}</Button>
      </div>
      <Card size="small" className="nx-table">
        <Tabs className="nx-subtabs"
          activeKey={tabItems.some((i) => i.key === searchParams.get('tab')) ? searchParams.get('tab')! : 'core'}
          onChange={(key) => setSearchParams({ tab: key })}
          items={tabItems}
        />
      </Card>

      <Modal
        open={Boolean(activeForm)}
        title={activeForm === 'adjust' ? t('fw.budgetAdjust') : activeForm === 'record' ? t('fw.collectionRecord') : t(`fw.modal.${activeForm ?? 'create'}`)}
        onOk={form.submit}
        okText={t('fw.save')}
        onCancel={() => { setModal(null); setAdjustTarget(null); setRecordTarget(null); setApplyAdvanceId(null); form.resetFields(); }}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={submitForm} initialValues={{ period, fiscalYear: String(year), adjustmentDate: today(), actionDate: today(), effectiveFrom: today(), settlementDate: today(), advanceDate: today(), batchDate: today() }}>
          {activeForm === 'adjust' && [
            <Form.Item key="change" name="changeAmount" label={t('fw.budgetAdjustAmount')} rules={[{ required: true }]}><Input className="num" /></Form.Item>,
            <Form.Item key="date" name="adjustmentDate" label={t('fw.date')} rules={[{ required: true }]}><Input type="date" /></Form.Item>,
            <Form.Item key="reason" name="reason" label={t('fw.reason')} rules={[{ required: true }]}><Input.TextArea rows={2} /></Form.Item>,
          ]}
          {activeForm === 'record' && [
            <Form.Item key="content" name="content" label={t('fw.followContent')} rules={[{ required: true }]}><Input.TextArea rows={2} /></Form.Item>,
            <Form.Item key="date" name="actionDate" label={t('fw.date')} rules={[{ required: true }]}><Input type="date" /></Form.Item>,
            <Form.Item key="promised" name="promisedAmount" label={t('fw.promisedAmount')}><Input className="num" /></Form.Item>,
          ]}
          {(modalFields[activeForm ?? ''] ?? []).map((f) => (
            <Form.Item key={f.name} name={f.name} label={f.label} rules={f.required ? [{ required: true }] : undefined}>
              {f.kind === 'amount' ? <Input className="num" inputMode="decimal" />
                : f.kind === 'date' ? <Input type="date" />
                : f.kind === 'month' ? <Input type="month" />
                : f.kind === 'year' ? <Input className="num" />
                : f.kind === 'select' ? <Select options={f.options} />
                : <Input />}
            </Form.Item>
          ))}
        </Form>
      </Modal>
    </div>
  );
}
