import { useI18n } from '../../i18n';
import { AttachmentPreviewModal, canPreviewAttachment } from '../../components/AttachmentsPanel';
import { DeleteOutlined, EyeOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Empty, Input, Popconfirm, Result, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import {
  ApiError, ATTACHMENT_ENTITY_LABEL, attachmentApi,
  type AttachmentCenterItem,
} from '../../services/api';

const ENTITY_TYPES = Object.keys(ATTACHMENT_ENTITY_LABEL);

function sizeText(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function AttachmentsPage() {
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.ATTACHMENT_MANAGE);
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [entityType, setEntityType] = useState<string | undefined>();
  const [preview, setPreview] = useState<AttachmentCenterItem | null>(null);
  const overview = useQuery({ queryKey: ['attachments', 'overview'], queryFn: attachmentApi.overview, enabled: allowed });
  const list = useQuery({
    queryKey: ['attachments', 'all', page, keyword, entityType],
    queryFn: () => attachmentApi.listAll({ page, size: 20, keyword, entityType }),
    enabled: allowed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => attachmentApi.remove(id),
    onSuccess: async () => {
      message.success(t('attachments.deleted'));
      await qc.invalidateQueries({ queryKey: ['attachments'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('attachments.deleteFailed')),
  });

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title={t('attachments.noPermission')} />;

  const o = overview.data;
  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0, fontWeight: 700 }}>{t('attachments.centerTitle')}</Typography.Title>
          <Typography.Text type="secondary">
            {t('attachments.subtitle')}
          </Typography.Text>
        </div>
      </div>
      <div className="nx-metrics">
        <div className="nx-stat">
          <div className="nx-stat-top"><span className="nx-stat-label">{t('attachments.stat.total')}</span></div>
          <div className="nx-stat-value">{o?.totalFiles ?? '—'}</div>
          <div className="nx-stat-sub">{t('attachments.stat.totalSub')}</div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top"><span className="nx-stat-label">{t('attachments.stat.size')}</span></div>
          <div className="nx-stat-value">{o ? sizeText(o.totalSize) : '—'}</div>
          <div className="nx-stat-sub">{t('attachments.stat.sizeSub')}</div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top"><span className="nx-stat-label">{t('attachments.stat.types')}</span></div>
          <div className="nx-stat-value">{o ? o.byType.length : '—'}</div>
          <div className="nx-stat-sub">{t('attachments.stat.typesSub')}</div>
        </div>
      </div>
      {o && o.byType.length > 0 && (
        <Card size="small" style={{ marginBottom: 16 }} title={<span style={{ fontWeight: 600 }}>{t('attachments.distribution')}</span>}>
          <Space wrap size={[8, 8]}>
            {o.byType.map((b) => (
              <Tag key={b.entityType} color="geekblue" bordered={false}>
                {t('attachments.distributionItem', { name: t('attachEntity.' + b.entityType), count: b.count, size: sizeText(b.size) })}
              </Tag>
            ))}
          </Space>
        </Card>
      )}
      <Card size="small" className="nx-table">
        <div className="nx-page-toolbar">
          <Input.Search
            placeholder={t('attachments.search')}
            allowClear
            style={{ width: 240 }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }}
          />
          <Select
            allowClear
            placeholder={t('attachments.allTypes')}
            style={{ width: 210 }}
            value={entityType}
            onChange={(v) => { setPage(1); setEntityType(v); }}
            options={ENTITY_TYPES.map((value) => ({ value, label: t('attachEntity.' + value) }))}
          />
        </div>
        <Table<AttachmentCenterItem>
          size="small"
          rowKey="id"
          loading={list.isLoading}
          dataSource={list.data?.items ?? []}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page,
            pageSize: 20,
            total: list.data?.total ?? 0,
            showSizeChanger: false,
            onChange: setPage,
            showTotal: (n) => t('common.total', { n }),
          }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('attachments.empty')} /> }}
          columns={[
            {
              title: t('attachments.column.fileName'),
              dataIndex: 'fileName',
              render: (v: string, r) => (
                <Space size={4}>
                  <a href={attachmentApi.downloadUrl(r.id)}>{v}</a>
                  {canPreviewAttachment(r.mimeType) && (
                    <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setPreview(r)}>
                      {t('attachments.preview')}
                    </Button>
                  )}
                </Space>
              ),
            },
            {
              title: t('attachments.column.entity'),
              dataIndex: 'entityType',
              width: 130,
              render: (v: string) => (ENTITY_TYPES.includes(v) ? t('attachEntity.' + v) : v),
            },
            { title: t('attachments.column.entityNo'), dataIndex: 'entityNo', width: 150, render: (v: string | null) => v ?? '—' },
            { title: t('attachments.column.size'), dataIndex: 'size', width: 90, align: 'right', className: 'num', render: sizeText },
            { title: t('attachments.column.uploadedBy'), dataIndex: 'uploadedByName', width: 100, render: (v: string | null) => v ?? '—' },
            {
              title: t('attachments.column.createdAt'),
              dataIndex: 'createdAt',
              width: 160,
              render: (v: string) => new Date(v).toLocaleString(locale, { hour12: false }),
            },
            {
              title: t('common.actions'),
              width: 90,
              render: (_, r) => (
                <Popconfirm title={t('attachments.deleteConfirm', { name: r.fileName })} okText={t('common.delete')} onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger icon={<DeleteOutlined />}>{t('common.delete')}</Button>
                </Popconfirm>
              ),
            },
          ]}
        />
      </Card>
      <AttachmentPreviewModal item={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
