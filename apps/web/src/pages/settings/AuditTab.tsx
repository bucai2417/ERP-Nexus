import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Empty, Input, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { ApiError, auditApi, type AuditEventItem } from '../../services/api';

const { Text } = Typography;

export function AuditTab() {
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const q = useQuery({
    queryKey: ['audit', 'events', page, keyword],
    queryFn: () => auditApi.events({ page, size: 20, keyword }),
  });

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Input.Search
          placeholder="搜索动作 / 资源类型 / 资源 ID"
          allowClear
          style={{ width: 300 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div style={{ flex: 1 }} />
        <Text type="secondary" style={{ fontSize: 12, alignSelf: 'center' }}>
          审计事件与业务写入同事务落库，由 Outbox 异步投递；仅展示当前租户。
        </Text>
      </div>
      {q.isError ? (
        <Alert
          type="error"
          showIcon
          message={q.error instanceof ApiError ? q.error.message : '审计日志加载失败'}
          action={<Button size="small" onClick={() => void q.refetch()}>重试</Button>}
        />
      ) : (
        <Table<AuditEventItem>
          size="small"
          rowKey="id"
          loading={q.isFetching}
          dataSource={q.data?.items ?? []}
          scroll={{ x: 860 }}
          pagination={{
            current: page,
            pageSize: 20,
            showSizeChanger: false,
            total: q.data?.total ?? 0,
            onChange: setPage,
            showTotal: (n) => `共 ${n} 条`,
          }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无审计事件" /> }}
          expandable={{
            rowExpandable: (r) => Boolean(r.payload && Object.keys(r.payload).length),
            expandedRowRender: (r) => (
              <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#F8FAFC', padding: 10, borderRadius: 8 }}>
                {JSON.stringify(r.payload, null, 2)}
              </pre>
            ),
          }}
          columns={[
            {
              title: '时间',
              dataIndex: 'occurredAt',
              width: 160,
              render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
            },
            { title: '操作人', dataIndex: 'userName', width: 110, render: (v: string | null) => v ?? '系统' },
            {
              title: '动作',
              dataIndex: 'action',
              width: 220,
              render: (v: string) => <Tag style={{ margin: 0 }} color="geekblue">{v}</Tag>,
            },
            { title: '资源类型', dataIndex: 'resourceType', width: 150 },
            { title: '资源 ID', dataIndex: 'resourceId', render: (v: string | null) => v || '—' },
            { title: '请求 ID', dataIndex: 'requestId', width: 110, render: (v: string | null) => v || '—' },
          ]}
        />
      )}
    </div>
  );
}
