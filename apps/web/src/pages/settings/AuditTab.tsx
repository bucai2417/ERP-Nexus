import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Empty, Input, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, auditApi, type AuditEventItem } from '../../services/api';

const { Text } = Typography;

export function AuditTab() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const q = useQuery({
    queryKey: ['audit', 'events', page, keyword],
    queryFn: () => auditApi.events({ page, size: 20, keyword }),
  });

  return (
    <div>
      <div className="nx-page-toolbar">
        <Input.Search
          placeholder={t('audit.search')}
          allowClear
          style={{ width: 300 }}
          onSearch={(v) => {
            setPage(1);
            setKeyword(v.trim());
          }}
        />
        <div className="nx-toolbar-spacer" />
        <Text type="secondary" style={{ fontSize: 12, alignSelf: 'center' }}>
          {t('audit.hint')}
        </Text>
      </div>
      {q.isError ? (
        <Alert
          type="error"
          showIcon
          message={q.error instanceof ApiError ? q.error.message : t('audit.loadFailed')}
          action={<Button size="small" onClick={() => void q.refetch()}>{t('audit.retry')}</Button>}
        />
      ) : (
        <Table<AuditEventItem>
          className="nx-table"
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
            showTotal: (n) => t('common.total', { n }),
          }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('audit.empty')} /> }}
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
              title: t('audit.column.time'),
              dataIndex: 'occurredAt',
              width: 160,
              render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
            },
            { title: t('audit.column.operator'), dataIndex: 'userName', width: 110, render: (v: string | null) => v ?? t('audit.system') },
            {
              title: t('audit.column.action'),
              dataIndex: 'action',
              width: 220,
              render: (v: string) => <Tag style={{ margin: 0 }} color="geekblue">{v}</Tag>,
            },
            { title: t('audit.column.resourceType'), dataIndex: 'resourceType', width: 150 },
            { title: t('audit.column.resourceId'), dataIndex: 'resourceId', render: (v: string | null) => v || '—' },
            { title: t('audit.column.requestId'), dataIndex: 'requestId', width: 110, render: (v: string | null) => v || '—' },
          ]}
        />
      )}
    </div>
  );
}
