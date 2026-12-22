import { useI18n } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, InputNumber, Modal, Popconfirm, Space, Switch, Table, Tag } from 'antd';
import { useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../../hooks/usePermissions';
import { ApiError, schedulerApi, type ScheduledJobItem, type ScheduledJobRunItem } from '../../services/api';
import { statusToneStyle } from '../../theme';

type Translate = (key: string, params?: Record<string, string | number>) => string;

function intervalText(seconds: number, t: Translate) {
  if (seconds % 86400 === 0) return `${seconds / 86400} ${t('jobs.unit.day')}`;
  if (seconds % 3600 === 0) return `${seconds / 3600} ${t('jobs.unit.hour')}`;
  if (seconds % 60 === 0) return `${seconds / 60} ${t('jobs.unit.minute')}`;
  return `${seconds} ${t('jobs.unit.second')}`;
}

function timeText(v: string | null, locale: string) {
  return v ? new Date(v).toLocaleString(locale, { hour12: false }) : '—';
}

function RunStatusTag({ status }: { status: string }) {
  const { t } = useI18n();
  return (
    <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[status === 'SUCCESS' ? 'success' : 'danger'] }}>
      {t(status === 'SUCCESS' ? 'jobs.runStatus.SUCCESS' : 'jobs.runStatus.FAILED')}
    </Tag>
  );
}

function RunsModal({ job, onClose }: { job: ScheduledJobItem; onClose: () => void }) {
  const { t, locale } = useI18n();
  const runs = useQuery({ queryKey: ['scheduler', 'runs', job.id], queryFn: () => schedulerApi.runs(job.id) });
  return (
    <Modal open title={t('jobs.runsTitle', { name: job.jobName })} width={860} footer={null} onCancel={onClose} destroyOnHidden>
      <Table<ScheduledJobRunItem>
        size="small"
        rowKey="id"
        loading={runs.isLoading}
        dataSource={runs.data?.items ?? []}
        pagination={false}
        locale={{ emptyText: t('jobs.noRuns') }}
        scroll={{ x: 800 }}
        columns={[
          { title: t('jobs.column.startedAt'), dataIndex: 'startedAt', width: 165, render: (v: string | null) => timeText(v, locale) },
          {
            title: t('jobs.column.trigger'),
            dataIndex: 'triggerType',
            width: 70,
            render: (v: string) => t(v === 'SCHEDULED' ? 'jobs.trigger.SCHEDULED' : 'jobs.trigger.MANUAL'),
          },
          { title: t('common.status'), dataIndex: 'status', width: 72, render: (v: string) => <RunStatusTag status={v} /> },
          { title: t('jobs.column.duration'), dataIndex: 'durationMs', width: 80, align: 'right', render: (v: number | null) => (v == null ? '—' : `${v} ms`) },
          { title: t('jobs.column.message'), dataIndex: 'message', width: 150, ellipsis: true, render: (v: string | null) => v || '—' },
          {
            title: t('jobs.column.result'),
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
  const { t, locale } = useI18n();
  const [enabled, setEnabled] = useState(job.enabled);
  const [seconds, setSeconds] = useState<number>(job.intervalSeconds);
  const save = useMutation({
    mutationFn: () => schedulerApi.updateJob(job.id, { enabled, intervalSeconds: seconds }),
    onSuccess: async () => {
      message.success(t('jobs.updated'));
      onSaved();
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('jobs.saveFailed')),
  });
  return (
    <Modal open title={t('jobs.editTitle', { name: job.jobName })} okText={t('common.save')} confirmLoading={save.isPending} onOk={() => save.mutate()} onCancel={onClose} destroyOnHidden>
      <Space direction="vertical" size={14} style={{ width: '100%' }}>
        <Space>
          <span>{t('jobs.enabled')}</span>
          <Switch checked={enabled} onChange={setEnabled} />
        </Space>
        <Space>
          <span>{t('jobs.interval')}</span>
          <InputNumber min={5} max={2592000} value={seconds} onChange={(v) => setSeconds(Number(v ?? job.intervalSeconds))} />
          <span style={{ color: '#94A3B8', fontSize: 12 }}>≈ {intervalText(seconds, t)}</span>
        </Space>
      </Space>
    </Modal>
  );
}

export function JobsTab() {
  const { message } = App.useApp();
  const { t, locale } = useI18n();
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
        message.success(t('jobs.runSuccess', { name: job.jobName, result: result.result ? JSON.stringify(result.result) : t('jobs.done') }));
      } else {
        message.error(t('jobs.runFailed', { name: job.jobName, message: result.message ?? t('jobs.unknownError') }));
      }
      await qc.invalidateQueries({ queryKey: ['scheduler'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('jobs.triggerFailed')),
  });

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message={t('jobs.hint')}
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
            title: t('jobs.column.job'),
            dataIndex: 'jobName',
            render: (v: string, r) => (
              <div>
                <div style={{ fontWeight: 600 }}>{v}</div>
                <div style={{ fontSize: 12, color: '#94A3B8' }}>{r.jobCode}</div>
              </div>
            ),
          },
          { title: t('jobs.column.description'), dataIndex: 'description', render: (v: string | null) => v || '—' },
          { title: t('jobs.column.interval'), dataIndex: 'intervalSeconds', width: 90, render: (v: number) => intervalText(v, t) },
          {
            title: t('common.status'),
            dataIndex: 'enabled',
            width: 80,
            render: (v: boolean) => (
              <Tag bordered={false} style={{ margin: 0, ...statusToneStyle[v ? 'success' : 'neutral'] }}>
                {t(v ? 'jobs.statusEnabled' : 'jobs.statusDisabled')}
              </Tag>
            ),
          },
          {
            title: t('jobs.column.lastRun'),
            width: 210,
            render: (_, r) =>
              r.lastRunAt ? (
                <Space size={6}>
                  <span style={{ fontSize: 12 }}>{timeText(r.lastRunAt, locale)}</span>
                  <RunStatusTag status={r.lastStatus ?? 'FAILED'} />
                </Space>
              ) : (
                t('jobs.neverRun')
              ),
          },
          ...(canManage
            ? [
                {
                  title: t('common.actions'),
                  width: 210,
                  render: (_: unknown, r: ScheduledJobItem) => (
                    <Space size={0}>
                      <Popconfirm title={t('jobs.runConfirm', { name: r.jobName })} okText={t('jobs.run')} onConfirm={() => run.mutate(r)}>
                        <Button size="small" type="link" loading={run.isPending && run.variables?.id === r.id}>
                          {t('jobs.runNow')}
                        </Button>
                      </Popconfirm>
                      <Button size="small" type="link" onClick={() => setRunsJob(r)}>
                        {t('jobs.runs')}
                      </Button>
                      <Button size="small" type="link" onClick={() => setEditJob(r)}>
                        {t('common.edit')}
                      </Button>
                    </Space>
                  ),
                },
              ]
            : [
                {
                  title: t('common.actions'),
                  width: 90,
                  render: (_: unknown, r: ScheduledJobItem) => (
                    <Button size="small" type="link" onClick={() => setRunsJob(r)}>
                      {t('jobs.runs')}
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
