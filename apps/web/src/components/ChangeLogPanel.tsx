import { HistoryOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Empty, Table, Typography } from 'antd';
import { auditApi, type ChangeLogItem } from '../services/api';

type ChangeEntityType = 'sales-order' | 'purchase-order' | 'expense-claim' | 'journal-entry' | 'customer' | 'supplier' | 'material';

export function ChangeLogPanel({ entityType, entityId }: { entityType: ChangeEntityType; entityId: string }) {
  const q = useQuery({
    queryKey: ['changelog', entityType, entityId],
    queryFn: () => auditApi.changes({ entityType, entityId, page: 1, size: 50 }),
    enabled: Boolean(entityId),
  });
  return (
    <div>
      <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
        <HistoryOutlined /> 变更历史
      </Typography.Text>
      <Table<ChangeLogItem>
        size="small"
        rowKey="id"
        pagination={false}
        loading={q.isLoading}
        dataSource={q.data?.items ?? []}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无变更记录" /> }}
        columns={[
          {
            title: '时间',
            dataIndex: 'changedAt',
            width: 160,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          { title: '字段', width: 110, render: (_, r) => r.fieldLabel ?? r.field },
          { title: '原值', dataIndex: 'oldValue', render: (v: string | null) => v ?? '—' },
          { title: '新值', dataIndex: 'newValue', render: (v: string | null) => <b>{v ?? '—'}</b> },
          { title: '操作人', dataIndex: 'changedByName', width: 100, render: (v: string | null) => v ?? '系统' },
        ]}
      />
    </div>
  );
}
