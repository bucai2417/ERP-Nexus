import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, InputNumber, Modal, Popconfirm, Space, Switch, Table, Tag } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { ApiError, schedulerApi, type ScheduledJobItem, type ScheduledJobRunItem } from '../../services/api';
import { statusToneStyle } from '../../theme';

function intervalText(seconds: number) {
  if (seconds % 86400 === 0) return `${seconds / 86400} 天`;
  if (seconds % 3600 === 0) return `${seconds / 3600} 小时`;
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`;
  return `${seconds} 秒`;
}

function timeText(v: string | null) {
  return v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—';
}

function RunStatusTag({ status }: { status: string }) {
  return (
    <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[status === 'SUCCESS' ? 'success' : 'danger'] }}>
      {status === 'SUCCESS' ? '成功' : '失败'}
    </Tag>
  );
}

function RunsModal({ job, onClose }: { job: ScheduledJobItem; onClose: () => void }) {
  const runs = useQuery({ queryKey: ['scheduler', 'runs', job.id], queryFn: () => schedulerApi.runs(job.id) });
  return (
    <Modal open title={`运行记录 · ${job.jobName}`} width={860} footer={null} onCancel={onClose} destroyOnHidden>
      <Table<ScheduledJobRunItem>
        size="small"
        rowKey="id"
        loading={runs.isLoading}
        dataSource={runs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: '暂无运行记录' }}
        scroll={{ x: 800 }}
        columns={[
          { title: '开始时间', dataIndex: 'startedAt', width: 165, render: timeText },
          {
            title: '触发',
            dataIndex: 'triggerType',
            width: 70,
            render: (v: string) => (v === 'SCHEDULED' ? '定时' : '手动'),
          },
          { title: '状态', dataIndex: 'status', width: 72, render: (v: string) => <RunStatusTag status={v} /> },
          { title: '耗时', dataIndex: 'durationMs', width: 80, align: 'right', render: (v: number | null) => (v == null ? '—' : `${v} ms`) },
          { title: '信息', dataIndex: 'message', width: 150, ellipsis: true, render: (v: string | null) => v || '—' },
          {
            title: '结果',
            dataIndex: 'result',
            ellipsis: true,
            render: (v: Record<string, unknown> | null) => (v ? JSON.stringify(v) : '—'),
          },
        ]}
      />
    </Modal>
  );
}

function EditJobModal({
  job,
  onClose,
  onSaved,
}: {
  job: ScheduledJobItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [enabled, setEnabled] = useState(job.enabled);
  const [seconds, setSeconds] = useState<number>(job.intervalSeconds);
  const save = useMutation({
    mutationFn: () => schedulerApi.updateJob(job.id, { enabled, intervalSeconds: seconds }),
    onSuccess: async () => {
      message.success('调度任务已更新');
      onSaved();
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });
  return (
    <Modal open title={`编辑调度任务 · ${job.jobName}`} okText="保存" confirmLoading={save.isPending} onOk={() => save.mutate()} onCancel={onClose} destroyOnHidden>
      <Space direction="vertical" size={14} style={{ width: '100%' }}>
        <Space>
          <span>启用定时执行</span>
          <Switch checked={enabled} onChange={setEnabled} />
        </Space>
        <Space>
          <span>执行周期（秒）</span>
          <InputNumber min={5} max={2592000} value={seconds} onChange={(v) => setSeconds(Number(v ?? job.intervalSeconds))} />
          <span style={{ color: '#94A3B8', fontSize: 12 }}>≈ {intervalText(seconds)}</span>
        </Space>
      </Space>
    </Modal>
  );
}

export function JobsTab() {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canView = can(PERMISSIONS.SYSTEM_JOB_VIEW);
  const canManage = can(PERMISSIONS.SYSTEM_JOB_MANAGE);
  const jobs = useQuery({ queryKey: ['scheduler', 'jobs'], queryFn: schedulerApi.jobs, enabled: canView });
  const [runsJob, setRunsJob] = useState<ScheduledJobItem | null>(null);
  const [editJob, setEditJob] = useState<ScheduledJobItem | null>(null);

  const run = useMutation({
    mutationFn: (job: ScheduledJobItem) => schedulerApi.runJob(job.id),
    onSuccess: async (result, job) => {
      if (result.status === 'SUCCESS') {
        message.success(`「${job.jobName}」执行成功：${result.result ? JSON.stringify(result.result) : '完成'}`);
      } else {
        message.error(`「${job.jobName}」执行失败：${result.message ?? '未知错误'}`);
      }
      await qc.invalidateQueries({ queryKey: ['scheduler'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '触发失败'),
  });

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="作业调度中心：内置任务按周期自动执行（后端每 60 秒检查到期任务），也可手动立即执行；每次运行都会记录结果。"
      />
      <Table<ScheduledJobItem>
        size="small"
        rowKey="id"
        loading={jobs.isLoading}
        dataSource={jobs.data?.items ?? []}
        pagination={false}
        scroll={{ x: 'max-content' }}
        columns={[
          {
            title: '任务',
            dataIndex: 'jobName',
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600 }}>{v}</div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>{r.jobCode}</div>
              </div>
            ),
          },
          { title: '说明', dataIndex: 'description', render: (v: string | null) => v || '—' },
          { title: '周期', dataIndex: 'intervalSeconds', width: 90, render: (v: number) => intervalText(v) },
          {
            title: '状态',
            dataIndex: 'enabled',
            width: 80,
            render: (v: boolean) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {v ? '启用' : '停用'}
              </Tag>
            ),
          },
          {
            title: '上次运行',
            width: 210,
            render: (_, r) =>
              r.lastRunAt ? (
                <Space size={6}>
                  <span style={{ fontSize: 12 }}>{timeText(r.lastRunAt)}</span>
                  <RunStatusTag status={r.lastStatus ?? 'FAILED'} />
                </Space>
              ) : (
                '尚未运行'
              ),
          },
          ...(canManage
            ? [
                {
                  title: '操作',
                  width: 210,
                  render: (_: unknown, r: ScheduledJobItem) => (
                    <Space size={0}>
                      <Popconfirm title={`确认立即执行「${r.jobName}」？`} okText="执行" onConfirm={() => run.mutate(r)}>
                        <Button size="small" type="link" loading={run.isPending && run.variables?.id === r.id}>
                          立即执行
                        </Button>
                      </Popconfirm>
                      <Button size="small" type="link" onClick={() => setRunsJob(r)}>
                        运行记录
                      </Button>
                      <Button size="small" type="link" onClick={() => setEditJob(r)}>
                        编辑
                      </Button>
                    </Space>
                  ),
                },
              ]
            : [
                {
                  title: '操作',
                  width: 90,
                  render: (_: unknown, r: ScheduledJobItem) => (
                    <Button size="small" type="link" onClick={() => setRunsJob(r)}>
                      运行记录
                    </Button>
                  ),
                },
              ]),
        ]}
      />
      {runsJob && <RunsModal job={runsJob} onClose={() => setRunsJob(null)} />}
      {editJob && (
        <EditJobModal
          job={editJob}
          onClose={() => setEditJob(null)}
          onSaved={() => void qc.invalidateQueries({ queryKey: ['scheduler'] })}
        />
      )}
    </div>
  );
}
