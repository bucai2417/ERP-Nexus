import { useI18n } from '../../i18n';
import { CloudDownloadOutlined, DatabaseOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Input, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { ApiError, backupApi, type BackupItem } from '../../services/api';
import { statusToneStyle } from '../../theme';

function sizeText(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function BackupPanel() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const list = useQuery({ queryKey: ['backup', 'list'], queryFn: backupApi.list });

  const create = useMutation({
    mutationFn: () => backupApi.create(note.trim()),
    onSuccess: async (row) => {
      message.success(t('backup.created', { size: sizeText(row.size) }));
      setNote('');
      await qc.invalidateQueries({ queryKey: ['backup'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('backup.createFailed')),
  });
  const restore = useMutation({
    mutationFn: (id: string) => backupApi.restore(id),
    onSuccess: async (res) => {
      message.success(t('backup.restored', { tables: res.restoredTables, rows: res.restoredRows }));
      await qc.invalidateQueries();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('backup.restoreFailed')),
  });
  const remove = useMutation({
    mutationFn: (id: string) => backupApi.remove(id),
    onSuccess: async () => {
      message.success(t('backup.deleted'));
      await qc.invalidateQueries({ queryKey: ['backup'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('backup.deleteFailed')),
  });

  return (
    <div>
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('backup.hint')}
      />
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Input
          placeholder={t('backup.notePlaceholder')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          style={{ width: 280 }}
        />
        <Button type="primary" icon={<DatabaseOutlined />} loading={create.isPending} onClick={() => create.mutate()}>
          {t('backup.create')}
        </Button>
      </div>
      <Table<BackupItem>
        size="small"
        rowKey="id"
        loading={list.isLoading}
        dataSource={list.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: t('backup.empty') }}
        scroll={{ x: 'max-content' }}
        columns={[
          {
            title: t('backup.column.createdAt'),
            dataIndex: 'createdAt',
            width: 165,
            render: (v: string) => new Date(v).toLocaleString(locale, { hour12: false }),
          },
          { title: t('common.remark'), dataIndex: 'note', render: (v: string | null) => v || '—' },
          { title: t('backup.column.size'), dataIndex: 'size', width: 90, align: 'right', className: 'num', render: sizeText },
          {
            title: t('backup.column.content'),
            width: 130,
            render: (_, r) => {
              const counts = Object.values(r.tableCounts ?? {});
              const rows = counts.reduce((a: number, b: number) => a + b, 0);
              return t('backup.content', { tables: counts.length, rows });
            },
          },
          { title: t('backup.column.createdBy'), dataIndex: 'createdByName', width: 100, render: (v: string | null) => v ?? '—' },
          {
            title: t('common.actions'),
            width: 220,
            render: (_, r) => (
              <Space size={0}>
                <Button
                  size="small"
                  type="link"
                  icon={<CloudDownloadOutlined />}
                  href={backupApi.downloadUrl(r.id)}
                  target="_blank"
                >
                  {t('backup.download')}
                </Button>
                <Popconfirm
                  title={t('backup.restoreConfirm')}
                  okText={t('backup.restoreOk')}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => restore.mutate(r.id)}
                >
                  <Button size="small" type="link" loading={restore.isPending && restore.variables === r.id}>
                    {t('backup.restore')}
                  </Button>
                </Popconfirm>
                <Popconfirm title={t('backup.deleteConfirm')} okText={t('common.delete')} onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger>{t('common.delete')}</Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {t('backup.dirHint')} <Tag bordered={false}>NEXUS_BACKUP_DIR</Tag> {t('backup.dirHint2')}
      </Typography.Text>
    </div>
  );
}
