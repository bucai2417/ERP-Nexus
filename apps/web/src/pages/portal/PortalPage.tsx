import { CopyOutlined, PlusOutlined } from '@ant-design/icons';
import { PERMISSIONS } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Flex, Form, Input, Modal, Popconfirm, Result, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, authApi, masterdataApi, portalApi, type PortalTokenItem } from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

function portalLink(token: string) {
  return `${window.location.origin}/portal/${token}`;
}

function TokenModal({ onClose }: { onClose: () => void }) {
  const { message, modal } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ partyType: 'SUPPLIER' | 'CUSTOMER'; partyId: string; expiresAt?: string; remark?: string }>();
  const partyType = Form.useWatch('partyType', form) ?? 'SUPPLIER';
  const suppliers = useQuery({ queryKey: ['masterdata', 'suppliers', 'portal'], queryFn: () => masterdataApi.suppliers({ page: 1, size: 200 }) });
  const customers = useQuery({ queryKey: ['masterdata', 'customers', 'portal'], queryFn: () => masterdataApi.customers({ page: 1, size: 200 }) });
  const options = partyType === 'SUPPLIER'
    ? (suppliers.data?.items ?? []).map((s) => ({ value: s.id, label: `${s.supplierCode} · ${s.supplierName}` }))
    : (customers.data?.items ?? []).map((c) => ({ value: c.id, label: `${c.customerCode} · ${c.customerName}` }));
  const create = useMutation({
    mutationFn: (values: { partyType: 'SUPPLIER' | 'CUSTOMER'; partyId: string; expiresAt?: string; remark?: string }) =>
      portalApi.createToken({
        partyType: values.partyType,
        partyId: values.partyId,
        expiresAt: values.expiresAt ? new Date(values.expiresAt).toISOString() : '',
        remark: values.remark ?? '',
      }),
    onSuccess: async (row) => {
      await qc.invalidateQueries({ queryKey: ['portal'] });
      modal.success({
        title: '门户授权已创建',
        content: (
          <div>
            <div style={{ marginBottom: 6 }}>请将以下链接发送给合作方（仅能查看本主体业务数据）：</div>
            <Text code copyable>{portalLink(row.token)}</Text>
          </div>
        ),
      });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建失败'),
  });
  return (
    <Modal open title="新建门户授权" width={560} okText="生成链接" confirmLoading={create.isPending}
      onOk={async () => create.mutate(await form.validateFields())} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ partyType: 'SUPPLIER' }}>
        <Form.Item name="partyType" label="合作方类型" rules={[{ required: true }]}>
          <Select
            options={[{ value: 'SUPPLIER', label: '供应商（可确认采购订单）' }, { value: 'CUSTOMER', label: '客户（只读订单 + 对账确认）' }]}
            onChange={() => form.setFieldValue('partyId', undefined)}
          />
        </Form.Item>
        <Form.Item name="partyId" label="合作方" rules={[{ required: true, message: '请选择合作方' }]}>
          <Select showSearch optionFilterProp="label" options={options} loading={suppliers.isLoading || customers.isLoading} placeholder="选择合作方" />
        </Form.Item>
        <Form.Item name="expiresAt" label="有效期至（可选）" extra="留空表示长期有效；到期后链接自动失效。">
          <Input type="datetime-local" />
        </Form.Item>
        <Form.Item name="remark" label="备注">
          <Input maxLength={1000} placeholder="可选" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function PortalPage() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const perms = new Set(me.data?.user.permissions ?? []);
  const canView = perms.has(PERMISSIONS.PORTAL_VIEW);
  const canManage = perms.has(PERMISSIONS.PORTAL_MANAGE);
  const [open, setOpen] = useState(false);
  const tokens = useQuery({ queryKey: ['portal', 'tokens'], queryFn: portalApi.tokens, enabled: canView });

  const revoke = useMutation({
    mutationFn: (id: string) => portalApi.revokeToken(id),
    onSuccess: async () => {
      message.success('授权已撤销');
      await qc.invalidateQueries({ queryKey: ['portal'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '撤销失败'),
  });

  if (!canView) return <Result status="403" title="没有供应链门户查看权限" />;

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(portalLink(token));
      message.success('门户链接已复制');
    } catch {
      message.info(portalLink(token));
    }
  };

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>供应链协同门户</Title>
          <Text type="secondary">为供应商 / 客户生成受限门户链接：供应商可确认采购订单，双方可对账确认与提交质量反馈；令牌仅能访问所属主体的数据。</Text>
        </div>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
            新建门户授权
          </Button>
        )}
      </div>

      <Card size="small">
        <Table<PortalTokenItem>
          size="small"
          rowKey="id"
          loading={tokens.isLoading}
          dataSource={tokens.data?.items ?? []}
          pagination={false}
          locale={{ emptyText: '暂无门户授权' }}
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: '合作方类型',
              dataIndex: 'partyType',
              width: 100,
              render: (v: string) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'SUPPLIER' ? 'info' : 'special'] }}>
                  {v === 'SUPPLIER' ? '供应商' : '客户'}
                </Tag>
              ),
            },
            { title: '合作方', dataIndex: 'partyName', render: (v: string | null) => v || '—' },
            {
              title: '门户链接',
              dataIndex: 'token',
              render: (token: string, r: PortalTokenItem) =>
                r.status === 'ACTIVE' ? (
                  <Space size={4}>
                    <Link to={`/portal/${token}`} target="_blank">
                      打开门户
                    </Link>
                    <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copy(token)}>
                      复制
                    </Button>
                  </Space>
                ) : (
                  <Text type="secondary">已失效</Text>
                ),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 90,
              render: (v: string) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ACTIVE' ? 'success' : 'neutral'] }}>
                  {v === 'ACTIVE' ? '有效' : '已撤销'}
                </Tag>
              ),
            },
            {
              title: '有效期至',
              dataIndex: 'expiresAt',
              width: 160,
              render: (v: string | null) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '长期'),
            },
            {
              title: '创建时间',
              dataIndex: 'createdAt',
              width: 160,
              render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
            },
            ...(canManage
              ? [{
                  title: '操作',
                  width: 80,
                  render: (_: unknown, r: PortalTokenItem) =>
                    r.status === 'ACTIVE' ? (
                      <Popconfirm title={`确认撤销 ${r.partyName ?? ''} 的门户授权？`} onConfirm={() => revoke.mutate(r.id)}>
                        <Button type="link" size="small" danger>
                          撤销
                        </Button>
                      </Popconfirm>
                    ) : null,
                }]
              : []),
          ]}
        />
      </Card>
      {open && <TokenModal onClose={() => setOpen(false)} />}
    </div>
  );
}
