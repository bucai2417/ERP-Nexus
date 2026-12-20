import { PlusOutlined } from '@ant-design/icons';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Alert, Button, Col, Form, Input, Modal, Row, Select, Typography } from 'antd';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { formatOrderAmount, previewOrderAmounts } from './orderAmounts';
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
      placeholder="搜索编码或名称"
      searchValue={search}
      onSearch={setSearch}
      onOpenChange={(visible) => {
        setOpen(visible);
        if (!visible) setSearch('');
      }}
      options={options}
      loading={waiting || query.isFetching}
      notFoundContent={waiting || query.isFetching ? '加载中…' : query.isError ? '查询失败' : '暂无可选的启用记录'}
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
              {query.isError ? '加载失败，点击重试' : '加载更多'}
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

const decimalRule = {
  pattern: /^\d{1,14}(?:\.\d{1,6})?$/,
  message: '请输入非负数，最多 14 位整数、6 位小数',
};
const rateRule = {
  pattern: /^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/,
  message: '税率须在 0 至 1 之间，最多 6 位小数',
};
const maxLines = 200;

function localDate() {
  const now = new Date();
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function CreateOrderModal({ title, partnerLabel, source, saving, initialValues, documentNo, onSave, onClose }: CreateOrderProps) {
  const [form] = Form.useForm<OrderFormValues>();
  const lines = Form.useWatch('lines', form) as OrderFormValues['lines'] | undefined;
  const currency = Form.useWatch('currency', form) as string | undefined;
  const preview = previewOrderAmounts(lines ?? []);
  const focusNext = (event: KeyboardEvent<HTMLInputElement>, row: number, field: string) => {
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    form.getFieldInstance(['lines', row, field])?.focus();
  };
  const moneyText = (value: string | undefined) => value === undefined ? '—' : formatOrderAmount(value);
  return (
    <Modal
      open title={documentNo ? `编辑${title} · ${documentNo}` : `新建${title}`} width={1000} okText="保存草稿" cancelText="取消"
      onOk={form.submit} confirmLoading={saving} onCancel={onClose} maskClosable={false}
      closable={!saving} keyboard={!saving} cancelButtonProps={{ disabled: saving }}
      styles={{ body: { maxHeight: '65vh', overflowY: 'auto', overflowX: 'hidden', padding: '4px 8px' } }}
    >
      <Form<OrderFormValues>
        form={form} layout="vertical" disabled={saving} scrollToFirstError
        initialValues={initialValues ?? { businessDate: localDate(), currency: 'CNY', lines: [{ quantity: '1' }] }}
        onFinish={onSave}
      >
        <Row gutter={12}>
          <Col xs={24} md={12}>
            <Form.Item name="partner" label={partnerLabel} rules={[{ required: true, message: `请选择${partnerLabel}` }]}>
              <OrderLookup source={source} />
            </Form.Item>
          </Col>
          <Col xs={14} md={6}>
            <Form.Item name="businessDate" label="业务日期" rules={[
              { required: true, message: '请选择业务日期' },
              { pattern: /^\d{4}-\d{2}-\d{2}$/, message: '请输入有效的业务日期' },
            ]}>
              <Input type="date" max="9999-12-31" />
            </Form.Item>
          </Col>
          <Col xs={10} md={6}>
            <Form.Item name="currency" label="币种" normalize={(v: string) => v.toUpperCase()} rules={[
              { required: true, message: '请输入币种' },
              { pattern: /^[A-Z]{3}$/, message: '请输入三位字母币种代码' },
            ]}>
              <Input maxLength={3} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="remark" label="订单备注"><Input maxLength={1000} /></Form.Item>
        <Form.List name="lines" rules={[{
          validator: async (_, lines) => {
            if (!lines?.length || lines.length > maxLines) throw new Error(`请填写 1 至 ${maxLines} 条明细`);
            if (previewOrderAmounts(lines).exceedsLimit) throw new Error('订单未税金额或税额超过允许范围，请调整数量或单价');
          },
        }]}>
          {(fields, { add, remove }, { errors }) => (
            <>
              <Typography.Paragraph strong>订单明细（{fields.length}）</Typography.Paragraph>
              {fields.map(({ key, name }) => (
                <div key={key} style={{ borderBottom: '1px solid #EEF2F7', marginBottom: 16 }}>
                <Row gutter={12}>
                  <Col xs={24} lg={7}>
                    <Form.Item name={[name, 'material']} label={`物料 ${name + 1}`} rules={[{ required: true, message: '请选择物料' }]}>
                      <OrderLookup source="materials" onMaterial={(material) => {
                        form.setFieldValue(['lines', name, 'unitPrice'], material.standardPrice);
                        form.setFieldValue(['lines', name, 'taxRate'], material.taxRate);
                      }} />
                    </Form.Item>
                  </Col>
                  <Col xs={8} lg={4}>
                    <Form.Item name={[name, 'quantity']} label="数量" validateFirst rules={[
                      { required: true, message: '请输入数量' }, decimalRule,
                      { pattern: /[1-9]/, message: '数量必须大于 0' },
                    ]}>
                      <Input className="num" inputMode="decimal" onPressEnter={event => focusNext(event, name, 'unitPrice')} />
                    </Form.Item>
                  </Col>
                  <Col xs={8} lg={4}>
                    <Form.Item name={[name, 'unitPrice']} label="单价" rules={[{ required: true, message: '请输入单价' }, decimalRule]}>
                      <Input className="num" inputMode="decimal" onPressEnter={event => focusNext(event, name, 'taxRate')} />
                    </Form.Item>
                  </Col>
                  <Col xs={8} lg={3}>
                    <Form.Item name={[name, 'taxRate']} label="税率" rules={[{ required: true, message: '请输入税率' }, rateRule]}>
                      <Input className="num" inputMode="decimal" placeholder="0 至 1" onPressEnter={event => focusNext(event, name, 'remark')} />
                    </Form.Item>
                  </Col>
                  <Col xs={18} lg={4}>
                    <Form.Item name={[name, 'remark']} label="行备注"><Input maxLength={200} /></Form.Item>
                  </Col>
                  <Col xs={6} lg={2}>
                    <Form.Item label="操作">
                      <Button type="text" danger disabled={fields.length === 1 || saving} aria-label={`删除第 ${name + 1} 行`} onClick={() => remove(name)}>删除</Button>
                    </Form.Item>
                  </Col>
                </Row>
                <div aria-label={`第 ${name + 1} 行金额预览`} style={{ display: 'flex', flexWrap: 'wrap', gap: 20, paddingBottom: 12, fontSize: 13 }}>
                  <span>行未税金额：<Typography.Text className="num">{moneyText(preview.lines[name]?.amount)}</Typography.Text></span>
                  <span>行税额：<Typography.Text className="num">{moneyText(preview.lines[name]?.taxAmount)}</Typography.Text></span>
                  <span>行含税金额：<Typography.Text className="num">{moneyText(preview.lines[name]?.totalAmount)}</Typography.Text></span>
                </div>
                </div>
              ))}
              <Form.ErrorList errors={errors} />
              <Button type="dashed" block icon={<PlusOutlined />} disabled={fields.length >= maxLines || saving} onClick={() => add({ quantity: '1' })}>
                {fields.length >= maxLines ? `最多 ${maxLines} 条明细` : '添加明细'}
              </Button>
            </>
          )}
        </Form.List>
        <section aria-label="订单金额合计" style={{ marginTop: 16, padding: 14, borderRadius: 10, background: '#F8FAFC' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
            <span>未税合计：<Typography.Text strong className="num">{moneyText(preview.totals?.amount)}</Typography.Text></span>
            <span>税额合计：<Typography.Text strong className="num">{moneyText(preview.totals?.taxAmount)}</Typography.Text></span>
            <span>含税合计：<Typography.Text strong className="num">{moneyText(preview.totals?.totalAmount)}</Typography.Text></span>
            <Typography.Text type="secondary">{currency ?? '—'}</Typography.Text>
          </div>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
            每行先计算未税金额，再计算税额，均四舍五入到 6 位小数后汇总；保存时仍由服务端校验并计算。数量、单价、税率框按 Enter 移到下一项。
          </Typography.Paragraph>
          {preview.invalidLineCount > 0 && <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {preview.invalidLineCount} 行金额字段未填完整或格式不正确，暂不显示整单合计。
          </Typography.Text>}
          {preview.exceedsLimit && <Alert type="error" showIcon style={{ marginTop: 8 }} message="订单未税金额或税额超过允许范围，请调整数量或单价" />}
        </section>
      </Form>
    </Modal>
  );
}
