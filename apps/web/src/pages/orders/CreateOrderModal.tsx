import { FileAddOutlined, PlusOutlined } from '@ant-design/icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Button, Col, Form, Input, Modal, Row, Select, Typography } from 'antd';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { formatOrderAmount, previewOrderAmounts } from './orderAmounts';
import { useI18n } from '../../i18n';
import {
  masterdataApi,
  type CustomerItem,
  type MaterialItem,
  type PagedResult,
  type SupplierItem,
} from '../../services/api';

type Candidate = CustomerItem | SupplierItem | MaterialItem;
type Choice = { value: string; label: string };
type Option = Choice & { material?: MaterialItem };

function toOption(item: Candidate): Option {
  if ('materialCode' in item) {
    return { value: item.id, label: `${item.materialCode} ${item.materialName} · ${item.uomCode}`, material: item };
  }
  const label = 'customerCode' in item
    ? `${item.customerCode} ${item.customerName}`
    : `${item.supplierCode} ${item.supplierName}`;
  return { value: item.id, label };
}

interface LookupProps {
  source: 'customers' | 'suppliers' | 'materials';
  value?: Choice;
  onChange?: (value: Choice) => void;
  onMaterial?: (material: MaterialItem) => void;
}

function OrderLookup({ source, onMaterial, ...control }: LookupProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [keyword, setKeyword] = useState('');
  const waiting = search.trim() !== keyword;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setKeyword(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search, waiting]);

  const query = useInfiniteQuery({
    queryKey: ['masterdata', source, 'order-options', keyword],
    queryFn: ({ pageParam }): Promise<PagedResult<Candidate>> =>
      masterdataApi[source]({ page: pageParam, size: 30, keyword }),
    initialPageParam: 1,
    getNextPageParam: ({ page, size, total }) => page * size < total ? page + 1 : undefined,
    enabled: open && !waiting,
    retry: false,
  });
  // 翻页依据服务端总数；即使整页停用，也保留继续加载的入口。
  const options = open && !waiting
    ? query.data?.pages.flatMap(({ items }) => items.filter((item) => item.status === 'ACTIVE').map(toOption))
    : [];
  const loadMore = () => {
    if (!waiting && !query.isFetching && query.hasNextPage) void query.fetchNextPage();
  };

  return (
    <Select<Choice, Option>
      {...control}
      showSearch
      labelInValue
      filterOption={false}
      placeholder={t('orderForm.lookup.placeholder')}
      searchValue={search}
      onSearch={setSearch}
      onOpenChange={(visible) => {
        setOpen(visible);
        if (!visible) setSearch('');
      }}
      options={options}
      loading={waiting || query.isFetching}
      notFoundContent={waiting || query.isFetching ? t('orderForm.lookup.loading') : query.isError ? t('orderForm.lookup.failed') : t('orderForm.lookup.empty')}
      onSelect={(_, option) => { if (option.material) onMaterial?.(option.material); }}
      onPopupScroll={({ currentTarget: list }) => {
        if (!query.isError && list.scrollHeight - list.scrollTop - list.clientHeight < 32) loadMore();
      }}
      popupRender={(menu) => (
        <>
          {menu}
          {!waiting && (query.hasNextPage || query.isError) && (
            <Button
              type="link" block loading={query.isFetching}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => query.isError && !query.isFetchNextPageError ? void query.refetch() : loadMore()}
            >
              {query.isError ? t('orderForm.lookup.retry') : t('orderForm.lookup.loadMore')}
            </Button>
          )}
        </>
      )}
    />
  );
}

export interface OrderFormValues {
  partner: Choice;
  businessDate: string;
  currency: string;
  remark?: string;
  lines: { material: Choice; quantity: string; unitPrice: string; taxRate: string; remark?: string }[];
}

interface CreateOrderProps {
  title: string;
  partnerLabel: string;
  source: 'customers' | 'suppliers';
  saving: boolean;
  initialValues?: OrderFormValues;
  documentNo?: string;
  onSave: (values: OrderFormValues) => void;
  onClose: () => void;
}

const maxLines = 200;

function localDate() {
  const now = new Date();
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function CreateOrderModal({ title, partnerLabel, source, saving, initialValues, documentNo, onSave, onClose }: CreateOrderProps) {
  const { t } = useI18n();
  const [form] = Form.useForm<OrderFormValues>();
  const lines = Form.useWatch('lines', form) as OrderFormValues['lines'] | undefined;
  const currency = Form.useWatch('currency', form) as string | undefined;
  const preview = previewOrderAmounts(lines ?? []);
  const decimalRule = { pattern: /^\d{1,14}(?:\.\d{1,6})?$/, message: t('orderForm.decimalRule') };
  const rateRule = { pattern: /^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/, message: t('orderForm.rateRule') };
  const focusNext = (event: KeyboardEvent<HTMLInputElement>, row: number, field: string) => {
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    form.getFieldInstance(['lines', row, field])?.focus();
  };
  const moneyText = (value: string | undefined) => value === undefined ? '—' : formatOrderAmount(value);
  return (
    <Modal
      open title={documentNo ? t('orderForm.titleEdit', { title, no: documentNo }) : t('orderForm.titleNew', { title })} width={1000} okText={t('orderForm.ok')} cancelText={t('common.cancel')}
      onOk={form.submit} confirmLoading={saving} onCancel={onClose} maskClosable={false}
      closable={!saving} keyboard={!saving} cancelButtonProps={{ disabled: saving }}
      styles={{ body: { maxHeight: '62vh', overflowY: 'auto', overflowX: 'hidden' } }}
    >
      <div className="nx-modal-lead" style={{ marginBottom: 14 }}>
        <span className="nx-modal-lead-icon"><FileAddOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('orderForm.leadTitle', { title })}</div>
          {t('orderForm.lead')}
        </div>
      </div>
      <Form<OrderFormValues>
        form={form} layout="vertical" disabled={saving} scrollToFirstError
        initialValues={initialValues ?? { businessDate: localDate(), currency: 'CNY', lines: [{ quantity: '1' }] }}
        onFinish={onSave}
      >
        <div className="nx-modal-section">
          <div className="nx-modal-section-title">{t('orderForm.sectionBasic')}</div>
          <Row gutter={12}>
            <Col xs={24} md={12}>
              <Form.Item name="partner" label={partnerLabel} rules={[{ required: true, message: t('orderForm.partnerRequired', { partner: partnerLabel }) }]}>
                <OrderLookup source={source} />
              </Form.Item>
            </Col>
            <Col xs={14} md={6}>
              <Form.Item name="businessDate" label={t('orderForm.businessDate')} rules={[
                { required: true, message: t('orderForm.businessDateRequired') },
                { pattern: /^\d{4}-\d{2}-\d{2}$/, message: t('orderForm.businessDatePattern') },
              ]}>
                <Input type="date" max="9999-12-31" />
              </Form.Item>
            </Col>
            <Col xs={10} md={6}>
              <Form.Item name="currency" label={t('orderForm.currency')} normalize={(v: string) => v.toUpperCase()} rules={[
                { required: true, message: t('orderForm.currencyRequired') },
                { pattern: /^[A-Z]{3}$/, message: t('orderForm.currencyPattern') },
              ]}>
                <Input maxLength={3} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="remark" label={t('orderForm.remark')} style={{ marginBottom: 0 }}><Input maxLength={1000} /></Form.Item>
        </div>
        <Form.List name="lines" rules={[{
          validator: async (_, lines) => {
            if (!lines?.length || lines.length > maxLines) throw new Error(t('orderForm.linesCount', { max: maxLines }));
            if (previewOrderAmounts(lines).exceedsLimit) throw new Error(t('orderForm.exceedsLimit'));
          },
        }]}>
          {(fields, { add, remove }, { errors }) => (
            <div className="nx-modal-section" style={{ marginTop: 14 }}>
              <div className="nx-modal-section-title">
                {t('orderForm.linesTitle', { n: fields.length })}
                <span className="nx-modal-section-extra">{t('orderForm.linesExtra', { max: maxLines })}</span>
              </div>
              {fields.map(({ key, name }) => (
                <div key={key} className="nx-order-line">
                  <div className="nx-order-line-head">
                    <span className="nx-order-line-title">{t('orderForm.lineHeading', { n: name + 1 })}</span>
                    <Button type="text" danger size="small" disabled={fields.length === 1 || saving} aria-label={t('orderForm.removeAria', { n: name + 1 })} onClick={() => remove(name)}>{t('orderForm.remove')}</Button>
                  </div>
                  <Row gutter={12}>
                    <Col xs={24} lg={8}>
                      <Form.Item name={[name, 'material']} label={t('orderForm.material')} rules={[{ required: true, message: t('orderForm.materialRequired') }]}>
                        <OrderLookup source="materials" onMaterial={(material) => {
                          form.setFieldValue(['lines', name, 'unitPrice'], material.standardPrice);
                          form.setFieldValue(['lines', name, 'taxRate'], material.taxRate);
                        }} />
                      </Form.Item>
                    </Col>
                    <Col xs={8} lg={4}>
                      <Form.Item name={[name, 'quantity']} label={t('orderForm.quantity')} validateFirst rules={[
                        { required: true, message: t('orderForm.quantityRequired') }, decimalRule,
                        { pattern: /[1-9]/, message: t('orderForm.quantityPositive') },
                      ]}>
                        <Input className="num" inputMode="decimal" onPressEnter={event => focusNext(event, name, 'unitPrice')} />
                      </Form.Item>
                    </Col>
                    <Col xs={8} lg={4}>
                      <Form.Item name={[name, 'unitPrice']} label={t('orderForm.unitPrice')} rules={[{ required: true, message: t('orderForm.unitPriceRequired') }, decimalRule]}>
                        <Input className="num" inputMode="decimal" onPressEnter={event => focusNext(event, name, 'taxRate')} />
                      </Form.Item>
                    </Col>
                    <Col xs={8} lg={3}>
                      <Form.Item name={[name, 'taxRate']} label={t('orderForm.taxRate')} rules={[{ required: true, message: t('orderForm.taxRateRequired') }, rateRule]}>
                        <Input className="num" inputMode="decimal" placeholder={t('orderForm.taxRatePlaceholder')} onPressEnter={event => focusNext(event, name, 'remark')} />
                      </Form.Item>
                    </Col>
                    <Col xs={24} lg={5}>
                      <Form.Item name={[name, 'remark']} label={t('orderForm.lineRemark')}><Input maxLength={200} /></Form.Item>
                    </Col>
                  </Row>
                  <div className="nx-order-line-preview" aria-label={t('orderForm.previewAria', { n: name + 1 })}>
                    <span>{t('orderForm.lineAmount')}<span className="num">{moneyText(preview.lines[name]?.amount)}</span></span>
                    <span>{t('orderForm.lineTax')}<span className="num">{moneyText(preview.lines[name]?.taxAmount)}</span></span>
                    <span>{t('orderForm.lineTotal')}<span className="num">{moneyText(preview.lines[name]?.totalAmount)}</span></span>
                  </div>
                </div>
              ))}
              <Form.ErrorList errors={errors} />
              <Button type="dashed" block icon={<PlusOutlined />} disabled={fields.length >= maxLines || saving} onClick={() => add({ quantity: '1' })}>
                {fields.length >= maxLines ? t('orderForm.maxLines', { max: maxLines }) : t('orderForm.addLine')}
              </Button>
            </div>
          )}
        </Form.List>
        <section aria-label={t('orderForm.totalsAria')} className="nx-order-totals">
          <div className="nx-order-totals-grid">
            <div>
              <span>{t('orderForm.totalAmount').replace(/[：:]$/, '')}</span>
              <strong className="num">{moneyText(preview.totals?.amount)}</strong>
            </div>
            <div>
              <span>{t('orderForm.totalTax').replace(/[：:]$/, '')}</span>
              <strong className="num">{moneyText(preview.totals?.taxAmount)}</strong>
            </div>
            <div>
              <span>{t('orderForm.totalWithTax').replace(/[：:]$/, '')}</span>
              <strong className="num">{moneyText(preview.totals?.totalAmount)}</strong>
            </div>
            <div className="nx-order-totals-currency">
              <span>{t('orderForm.currency')}</span>
              <strong>{currency ?? '—'}</strong>
            </div>
          </div>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8 }}>
            {t('orderForm.note')}
          </Typography.Paragraph>
          {preview.invalidLineCount > 0 && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('orderForm.invalidLines', { n: preview.invalidLineCount })}
            </Typography.Text>
          )}
          {preview.exceedsLimit && <Alert type="error" showIcon style={{ marginTop: 8 }} message={t('orderForm.exceedsLimit')} />}
        </section>
      </Form>
    </Modal>
  );
}
