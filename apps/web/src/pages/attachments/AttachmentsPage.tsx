import { DeleteOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Empty, Input, Popconfirm, Result, Select, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import {
  ApiError, ATTACHMENT_ENTITY_LABEL, attachmentApi,
  type AttachmentCenterItem, type AttachmentEntityType,
} from '../../services/api';

function sizeText(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function AttachmentsPage() {
  const { me, can } = usePermissions();
  const allowed = can(PERMISSIONS.ATTACHMENT_MANAGE);
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [entityType, setEntityType] = useState<string | undefined>();
  const overview = useQuery({ queryKey: ['attachments', 'overview'], queryFn: attachmentApi.overview, enabled: allowed });
  const list = useQuery({
    queryKey: ['attachments', 'all', page, keyword, entityType],
    queryFn: () => attachmentApi.listAll({ page, size: 20, keyword, entityType }),
    enabled: allowed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => attachmentApi.remove(id),
    onSuccess: async () => {
      message.success('附件已删除');
      await qc.invalidateQueries({ queryKey: ['attachments'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  if (me.isLoading) return null;
  if (!allowed) return <Result status="403" title="没有附件管理权限" />;

  const o = overview.data;
  return (
    <div>
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0, fontWeight: 700 }}>附件中心</Typography.Title>
          <Typography.Text type="secondary">
            集中管理全租户附件：覆盖单据 / 主数据 / 扩展业务 / CRM 共 22 类实体，支持按类型与文件名检索、下载与删除（本地存储，单文件 ≤ 5MB）。
          </Typography.Text>
        </div>
      </div>
      <div className="nx-metrics">
        <div className="nx-stat">
          <div className="nx-stat-top"><span className="nx-stat-label">附件总数</span></div>
          <div className="nx-stat-value">{o?.totalFiles ?? '—'}</div>
          <div className="nx-stat-sub">全部业务实体</div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top"><span className="nx-stat-label">存储占用</span></div>
          <div className="nx-stat-value">{o ? sizeText(o.totalSize) : '—'}</div>
          <div className="nx-stat-sub">本地附件目录</div>
        </div>
        <div className="nx-stat">
          <div className="nx-stat-top"><span className="nx-stat-label">覆盖实体类型</span></div>
          <div className="nx-stat-value">{o ? o.byType.length : '—'}</div>
          <div className="nx-stat-sub">单据 / 主数据 / 扩展业务 / CRM</div>
        </div>
      </div>
      {o && o.byType.length > 0 && (
        <Card size="small" style={{ marginBottom: 16 }} title={<span style={{ fontWeight: 600 }}>类型分布</span>}>
          <Space wrap size={[8, 8]}>
            {o.byType.map((b) => (
              <Tag key={b.entityType} color="geekblue" bordered={false}>
                {ATTACHMENT_ENTITY_LABEL[b.entityType as AttachmentEntityType] ?? b.entityType}：{b.count} 个 · {sizeText(b.size)}
              </Tag>
            ))}
          </Space>
        </Card>
      )}
      <Card size="small" className="nx-table">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <Input.Search
            placeholder="搜索文件名"
            allowClear
            style={{ width: 240 }}
            onSearch={(v) => { setPage(1); setKeyword(v.trim()); }}
          />
          <Select
            allowClear
            placeholder="全部实体类型"
            style={{ width: 210 }}
            value={entityType}
            onChange={(v) => { setPage(1); setEntityType(v); }}
            options={Object.entries(ATTACHMENT_ENTITY_LABEL).map(([value, label]) => ({ value, label }))}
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
            showTotal: (n) => `共 ${n} 条`,
          }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无附件" /> }}
          columns={[
            {
              title: '文件名',
              dataIndex: 'fileName',
              render: (v: string, r) => (
                <a href={attachmentApi.downloadUrl(r.id)} target="_blank" rel="noreferrer">{v}</a>
              ),
            },
            {
              title: '所属业务',
              dataIndex: 'entityType',
              width: 130,
              render: (v: string) => ATTACHMENT_ENTITY_LABEL[v as AttachmentEntityType] ?? v,
            },
            { title: '业务编号', dataIndex: 'entityNo', width: 150, render: (v: string | null) => v ?? '—' },
            { title: '大小', dataIndex: 'size', width: 90, align: 'right', className: 'num', render: sizeText },
            { title: '上传人', dataIndex: 'uploadedByName', width: 100, render: (v: string | null) => v ?? '—' },
            {
              title: '上传时间',
              dataIndex: 'createdAt',
              width: 160,
              render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
            },
            {
              title: '操作',
              width: 90,
              render: (_, r) => (
                <Popconfirm title={`确认删除附件 ${r.fileName}？`} okText="删除" onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger icon={<DeleteOutlined />}>删除</Button>
                </Popconfirm>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
