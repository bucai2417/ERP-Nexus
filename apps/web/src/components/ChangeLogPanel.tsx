import { useI18n } from '../i18n';
import { HistoryOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Empty, Table, Typography } from 'antd';
import { auditApi, type ChangeLogItem } from '../services/api';

type ChangeEntityType = 'sales-order' | 'purchase-order' | 'expense-claim' | 'journal-entry' | 'customer' | 'supplier' | 'material';

export function ChangeLogPanel({ entityType, entityId }: { entityType: ChangeEntityType; entityId: string }) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ['changelog', entityType, entityId],
    queryFn: () => auditApi.changes({ entityType, entityId, page: 1, size: 50 }),
    enabled: Boolean(entityId),
  });
  return (
    <div>
      <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
        <HistoryOutlined /> {t('changelog.title')}
      </Typography.Text>
      <Table<ChangeLogItem>
        size="small"
        rowKey="id"
        pagination={false}
        loading={q.isLoading}
        dataSource={q.data?.items ?? []}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('changelog.empty')} /> }}
        columns={[
          {
            title: t('changelog.column.time'),
            dataIndex: 'changedAt',
            width: 160,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          { title: t('changelog.column.field'), width: 110, render: (_, r) => r.fieldLabel ?? r.field },
          { title: t('changelog.column.oldValue'), dataIndex: 'oldValue', render: (v: string | null) => v ?? '—' },
          { title: t('changelog.column.newValue'), dataIndex: 'newValue', render: (v: string | null) => <b>{v ?? '—'}</b> },
          { title: t('changelog.column.operator'), dataIndex: 'changedByName', width: 100, render: (v: string | null) => v ?? t('changelog.system') },
        ]}
      />
    </div>
  );
}
