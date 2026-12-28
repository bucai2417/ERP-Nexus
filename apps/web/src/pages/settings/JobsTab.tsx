import { useI18n } from '../../i18n';
import { HistoryOutlined, ScheduleOutlined } from '@ant-design/icons';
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
    <Modal open title={t('jobs.runsTitle', { name: job.jobName })} width={880} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><HistoryOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{job.jobName}</div>
          {t('jobs.runsLead')}
        </div>
      </div>
      <div style={{ marginTop: 14 }}>
        <Table<ScheduledJobRunItem>
          className="nx-table"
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
      </div>
      <div className="nx-modal-actions">
        <Button onClick={onClose}>{t('common.close')}</Button>
      </div>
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
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(job.enabled);
  const [seconds, setSeconds] = useState<number>(job.intervalSeconds);
  const presets = [60, 300, 1800, 3600, 86400];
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
    <Modal open title={t('jobs.editTitle', { name: job.jobName })} width={620} footer={null} onCancel={onClose} destroyOnHidden>
      <div className="nx-modal-lead">
        <span className="nx-modal-lead-icon"><ScheduleOutlined /></span>
        <div className="nx-modal-lead-body">
          <div className="nx-modal-lead-title">{t('jobs.leadEditTitle')}</div>
          {t('jobs.leadEdit')}
        </div>
      </div>
      <div className="nx-modal-section" style={{ marginTop: 14 }}>
        <div className="nx-modal-section-title">{t('jobs.sectionInfo')}</div>
        <dl className="nx-modal-kv">
          <dt>{t('jobs.column.job')}</dt>
          <dd>{job.jobName}</dd>
          <dt>{t('jobs.codeLabel')}</dt>
          <dd>{job.jobCode}</dd>
          <dt>{t('jobs.column.description')}</dt>
          <dd>{job.description || '—'}</dd>
        </dl>
      </div>
      <div className="nx-modal-section">
        <div className="nx-modal-section-title">{t('jobs.sectionSchedule')}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <Switch checked={enabled} onChange={setEnabled} />
          <span style={{ fontSize: 12.5, color: '#64748B' }}>{t('jobs.enabledHint')}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '180px minmax(0,1fr)', columnGap: 12, alignItems: 'start' }}>
          <div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>{t('jobs.interval')}</div>
            <InputNumber
              min={5}
              max={2592000}
              value={seconds}
              style={{ width: '100%' }}
              onChange={(v) => setSeconds(Number(v ?? job.intervalSeconds))}
            />
          </div>
          <div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>{t('jobs.presetsLabel')}</div>
            <Space wrap size={[6, 6]}>
              {presets.map((preset) => (
                <Button
                  key={preset}
                  size="small"
                  type={seconds === preset ? 'primary' : 'default'}
                  onClick={() => setSeconds(preset)}
                >
                  {intervalText(preset, t)}
                </Button>
              ))}
            </Space>
          </div>
        </div>
        <div style={{ marginTop: 10, fontSize: 12, color: '#94A3B8' }}>
          {t('jobs.intervalPreview', { text: intervalText(seconds, t) })} · {t('jobs.intervalExtra')}
        </div>
      </div>
      <div className="nx-modal-actions">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>
          {t('common.save')}
        </Button>
      </div>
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
      <div className="nx-page-toolbar">
        <Alert type="info" showIcon message={t('jobs.hint')} style={{ flex: 1 }} />
      </div>
      <Table<ScheduledJobItem>
        className="nx-table"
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
