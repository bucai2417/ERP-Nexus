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
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const list = useQuery({ queryKey: ['backup', 'list'], queryFn: backupApi.list });

  const create = useMutation({
    mutationFn: () => backupApi.create(note.trim()),
    onSuccess: async (row) => {
      message.success(`备份已创建：${sizeText(row.size)}`);
      setNote('');
      await qc.invalidateQueries({ queryKey: ['backup'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '创建备份失败'),
  });
  const restore = useMutation({
    mutationFn: (id: string) => backupApi.restore(id),
    onSuccess: async (res) => {
      message.success(`恢复完成：${res.restoredTables} 张表 / ${res.restoredRows} 行（请刷新页面查看最新数据）`);
      await qc.invalidateQueries();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '恢复失败'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => backupApi.remove(id),
    onSuccess: async () => {
      message.success('备份已删除');
      await qc.invalidateQueries({ queryKey: ['backup'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '删除失败'),
  });

  return (
    <div>
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message="租户级逻辑备份：将当前租户的全部业务表导出为 JSON 文件（保存在服务器本地备份目录）。恢复会清空当前租户业务数据并按备份快照回填（同一事务执行，失败自动回滚）；附件文件本身不在备份包内。"
      />
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <Input
          placeholder="备份备注（可选）"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          style={{ width: 280 }}
        />
        <Button type="primary" icon={<DatabaseOutlined />} loading={create.isPending} onClick={() => create.mutate()}>
          创建备份
        </Button>
      </div>
      <Table<BackupItem>
        size="small"
        rowKey="id"
        loading={list.isLoading}
        dataSource={list.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: '暂无备份，点击「创建备份」生成第一个快照' }}
        scroll={{ x: 'max-content' }}
        columns={[
          {
            title: '创建时间',
            dataIndex: 'createdAt',
            width: 165,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          { title: '备注', dataIndex: 'note', render: (v: string | null) => v || '—' },
          { title: '大小', dataIndex: 'size', width: 90, align: 'right', className: 'num', render: sizeText },
          {
            title: '内容',
            width: 130,
            render: (_, r) => {
              const counts = Object.values(r.tableCounts ?? {});
              const rows = counts.reduce((a: number, b: number) => a + b, 0);
              return `${counts.length} 张表 / ${rows} 行`;
            },
          },
          { title: '创建人', dataIndex: 'createdByName', width: 100, render: (v: string | null) => v ?? '—' },
          {
            title: '操作',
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
                  下载
                </Button>
                <Popconfirm
                  title="用该备份恢复？将清空当前租户业务数据并回填该快照。"
                  okText="确认恢复"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => restore.mutate(r.id)}
                >
                  <Button size="small" type="link" loading={restore.isPending && restore.variables === r.id}>
                    恢复
                  </Button>
                </Popconfirm>
                <Popconfirm title="确认删除该备份（含备份文件）？" okText="删除" onConfirm={() => remove.mutate(r.id)}>
                  <Button size="small" type="link" danger>删除</Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        备份目录可通过环境变量 <Tag bordered={false}>NEXUS_BACKUP_DIR</Tag> 调整（默认 apps/api/.data/backups）。
      </Typography.Text>
    </div>
  );
}
