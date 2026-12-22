import { useI18n } from '../../i18n';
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
  const { t } = useI18n();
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
        title: t('portal.created'),
        content: (
          <div>
            <div style={{ marginBottom: 6 }}>{t('portal.createdHint')}</div>
            <Text code copyable>{portalLink(row.token)}</Text>
          </div>
        ),
      });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('portal.createFailed')),
  });
  return (
    <Modal open title={t('portal.new')} width={560} okText={t('portal.generate')} confirmLoading={create.isPending}
      onOk={async () => create.mutate(await form.validateFields())} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ partyType: 'SUPPLIER' }}>
        <Form.Item name="partyType" label={t('portal.partyType')} rules={[{ required: true }]}>
          <Select
            options={[{ value: 'SUPPLIER', label: t('portal.typeSupplier') }, { value: 'CUSTOMER', label: t('portal.typeCustomer') }]}
            onChange={() => form.setFieldValue('partyId', undefined)}
          />
        </Form.Item>
        <Form.Item name="partyId" label={t('portal.party')} rules={[{ required: true, message: t('portal.partyRequired') }]}>
          <Select showSearch optionFilterProp="label" options={options} loading={suppliers.isLoading || customers.isLoading} placeholder={t('portal.selectParty')} />
        </Form.Item>
        <Form.Item name="expiresAt" label={t('portal.expiresAt')} extra={t('portal.expiresExtra')}>
          <Input type="datetime-local" />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input maxLength={1000} placeholder={t('portal.optional')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function PortalPage() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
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
      message.success(t('portal.revoked'));
      await qc.invalidateQueries({ queryKey: ['portal'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('portal.revokeFailed')),
  });

  if (!canView) return <Result status="403" title={t('portal.noPermission')} />;

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(portalLink(token));
      message.success(t('portal.copied'));
    } catch {
      message.info(portalLink(token));
    }
  };

  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Title level={4} style={{ margin: 0, fontWeight: 700 }}>{t('portal.title')}</Title>
          <Text type="secondary">{t('portal.subtitle')}</Text>
        </div>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>
            {t('portal.new')}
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
          locale={{ emptyText: t('portal.empty') }}
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: t('portal.partyType'),
              dataIndex: 'partyType',
              width: 100,
              render: (v: string) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'SUPPLIER' ? 'info' : 'special'] }}>
                  {t(v === 'SUPPLIER' ? 'portal.supplier' : 'portal.customer')}
                </Tag>
              ),
            },
            { title: t('portal.party'), dataIndex: 'partyName', render: (v: string | null) => v || '—' },
            {
              title: t('portal.column.link'),
              dataIndex: 'token',
              render: (token: string, r: PortalTokenItem) =>
                r.status === 'ACTIVE' ? (
                  <Space size={4}>
                    <Link to={`/portal/${token}`} target="_blank">
                      {t('portal.open')}
                    </Link>
                    <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => void copy(token)}>
                      {t('portal.copy')}
                    </Button>
                  </Space>
                ) : (
                  <Text type="secondary">{t('portal.invalid')}</Text>
                ),
            },
            {
              title: t('common.status'),
              dataIndex: 'status',
              width: 90,
              render: (v: string) => (
                <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[v === 'ACTIVE' ? 'success' : 'neutral'] }}>
                  {t(v === 'ACTIVE' ? 'portal.statusActive' : 'portal.statusRevoked')}
                </Tag>
              ),
            },
            {
              title: t('portal.column.expiresAt'),
              dataIndex: 'expiresAt',
              width: 160,
              render: (v: string | null) => (v ? new Date(v).toLocaleString(locale, { hour12: false }) : t('portal.noExpiry')),
            },
            {
              title: t('portal.column.createdAt'),
              dataIndex: 'createdAt',
              width: 160,
              render: (v: string) => new Date(v).toLocaleString(locale, { hour12: false }),
            },
            ...(canManage
              ? [{
                  title: t('common.actions'),
                  width: 80,
                  render: (_: unknown, r: PortalTokenItem) =>
                    r.status === 'ACTIVE' ? (
                      <Popconfirm title={t('portal.revokeConfirm', { name: r.partyName ?? '' })} onConfirm={() => revoke.mutate(r.id)}>
                        <Button type="link" size="small" danger>
                          {t('portal.revoke')}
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
