import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Alert, Button, Card, Descriptions, Empty, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import { DislikeOutlined, DownloadOutlined, LikeOutlined, ReloadOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, chatApi, type AiFeedbackItem } from '../../services/api';
import { dateStamp, downloadCsvFile } from './exportUtils';

const { Text, Paragraph } = Typography;
const DAY_OPTIONS = [7, 30, 90];
const KNOWN_REASONS = ['inaccurate', 'missing_citation', 'outdated', 'format', 'other'];

function formatNumber(value: number) {
  return value.toLocaleString('en-US');
}

function formatTime(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false });
}

function csvTime(value: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false });
}

export function AiFeedbackPanel() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [days, setDays] = useState(30);
  const [rating, setRating] = useState<'all' | 'up' | 'down'>('all');
  const [status, setStatus] = useState<'all' | 'OPEN' | 'RESOLVED'>('all');
  const [keyword, setKeyword] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [page, setPage] = useState(1);
  const [handling, setHandling] = useState<AiFeedbackItem | null>(null);
  const [detail, setDetail] = useState<AiFeedbackItem | null>(null);
  const [note, setNote] = useState('');

  const listQuery = useQuery({
    queryKey: ['ai', 'feedback', days, rating, status, keyword, page],
    queryFn: () => chatApi.feedbackList({
      days, page, size: 20,
      rating: rating === 'all' ? undefined : rating,
      status: status === 'all' ? undefined : status,
      keyword: keyword || undefined,
    }),
  });
  const data = listQuery.data;
  const invalidate = () => qc.invalidateQueries({ queryKey: ['ai', 'feedback'] });

  const update = useMutation({
    mutationFn: (vars: { id: string; status: 'OPEN' | 'RESOLVED'; note?: string | null }) =>
      chatApi.updateFeedback(vars.id, { status: vars.status, note: vars.note }),
    onSuccess: async () => {
      message.success(t('ai.feedbackPanel.saved'));
      setHandling(null);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const reasonLabel = (value: string | null) => {
    if (!value) return '—';
    return KNOWN_REASONS.includes(value) ? t(`ai.feedback.reason.${value}`) : value;
  };

  const exportCsv = () => {
    const rows = data?.items ?? [];
    if (!rows.length) return;
    const header = [
      t('ai.feedbackPanel.colUser'), t('ai.feedbackPanel.colRating'), t('ai.feedbackPanel.detailReason'),
      t('ai.feedbackPanel.detailQuestion'), t('ai.feedbackPanel.detailAnswer'), t('ai.feedbackPanel.detailComment'),
      t('ai.feedbackPanel.detailMeta'), t('ai.feedbackPanel.colStatus'), t('ai.feedbackPanel.detailNote'),
      t('ai.feedbackPanel.detailHandler'), t('ai.feedbackPanel.detailHandledAt'),
      t('ai.feedbackPanel.detailCreatedAt'), t('ai.feedbackPanel.detailUpdatedAt'),
    ];
    const body = rows.map(row => [
      row.displayName || row.loginName || row.userId,
      row.rating === 'up' ? t('ai.feedbackPanel.ratingUp') : t('ai.feedbackPanel.ratingDown'),
      reasonLabel(row.reason),
      row.question,
      row.answer,
      row.comment ?? '',
      [row.mode, row.model].filter(Boolean).join(' / '),
      row.status === 'RESOLVED' ? t('ai.feedbackPanel.statusResolved') : t('ai.feedbackPanel.statusOpen'),
      row.note ?? '',
      row.handledByName || '',
      csvTime(row.handledAt),
      csvTime(row.createdAt),
      csvTime(row.updatedAt),
    ]);
    downloadCsvFile(`ai-feedback-${dateStamp()}.csv`, [header, ...body]);
  };

  const stats = data?.stats;
  const statCards = stats ? [
    { label: t('ai.feedbackPanel.statTotal'), value: stats.total },
    { label: t('ai.feedbackPanel.statUp'), value: stats.up },
    { label: t('ai.feedbackPanel.statDown'), value: stats.down },
    { label: t('ai.feedbackPanel.statOpen'), value: stats.open },
    { label: t('ai.feedbackPanel.statResolved'), value: stats.resolved },
  ] : [];

  return (
    <Card
      size="small"
      title={t('ai.feedbackPanel.title')}
      extra={(
        <Space wrap>
          <Input.Search
            allowClear
            size="small"
            placeholder={t('ai.feedbackPanel.searchPlaceholder')}
            value={keywordInput}
            onChange={(e) => {
              setKeywordInput(e.target.value);
              if (!e.target.value) {
                setKeyword('');
                setPage(1);
              }
            }}
            onSearch={(value) => { setKeyword(value.trim()); setPage(1); }}
            style={{ width: 200 }}
          />
          <Select
            size="small"
            value={rating}
            style={{ width: 100 }}
            onChange={(value) => { setRating(value); setPage(1); }}
            options={[
              { value: 'all', label: t('ai.feedbackPanel.ratingAll') },
              { value: 'up', label: t('ai.feedbackPanel.ratingUp') },
              { value: 'down', label: t('ai.feedbackPanel.ratingDown') },
            ]}
          />
          <Select
            size="small"
            value={status}
            style={{ width: 110 }}
            onChange={(value) => { setStatus(value); setPage(1); }}
            options={[
              { value: 'all', label: t('ai.feedbackPanel.statusAll') },
              { value: 'OPEN', label: t('ai.feedbackPanel.statusOpen') },
              { value: 'RESOLVED', label: t('ai.feedbackPanel.statusResolved') },
            ]}
          />
          <Select
            size="small"
            value={days}
            style={{ width: 110 }}
            onChange={(value) => { setDays(value); setPage(1); }}
            options={DAY_OPTIONS.map(value => ({ value, label: t('ai.usage.daysOption', { days: value }) }))}
          />
          <Button
            size="small"
            icon={<DownloadOutlined />}
            disabled={!data?.items.length}
            onClick={exportCsv}
          >
            {t('ai.feedbackPanel.exportCsv')}
          </Button>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            loading={listQuery.isFetching}
            onClick={() => void invalidate()}
          />
        </Space>
      )}
    >
      <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 12 }}>{t('ai.feedbackPanel.hint')}</div>
      {listQuery.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={listQuery.error instanceof ApiError ? listQuery.error.message : t('ai.config.failed')}
        />
      )}
      {stats && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginBottom: 12 }}>
            {statCards.map(item => (
              <div key={item.label} className="nx-ai-stat-card">
                <div style={{ fontSize: 12, color: '#64748B' }}>{item.label}</div>
                <div className="num" style={{ fontSize: 20, fontWeight: 600, marginTop: 2 }}>{formatNumber(item.value)}</div>
              </div>
            ))}
          </div>
          {stats.reasons.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <Text type="secondary" style={{ fontSize: 12, marginRight: 8 }}>{t('ai.feedbackPanel.reasons')}</Text>
              <Space size={[6, 6]} wrap style={{ display: 'inline-flex' }}>
                {stats.reasons.map(item => (
                  <Tag key={item.reason} bordered={false} color="orange" style={{ margin: 0 }}>
                    {reasonLabel(item.reason)} · {item.count}
                  </Tag>
                ))}
              </Space>
            </div>
          )}
        </>
      )}
      <Table<AiFeedbackItem>
        size="small"
        rowKey="id"
        scroll={{ x: 1120 }}
        loading={listQuery.isLoading}
        dataSource={data?.items ?? []}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.feedbackPanel.empty')} /> }}
        pagination={{
          current: page,
          pageSize: 20,
          total: data?.total ?? 0,
          showSizeChanger: false,
          onChange: setPage,
        }}
        columns={[
          {
            title: t('ai.feedbackPanel.colUser'),
            key: 'user',
            width: 140,
            render: (_: unknown, row) => (
              <div>
                <div style={{ fontWeight: 600 }}>{row.displayName || row.loginName || '—'}</div>
                {row.loginName && row.loginName !== row.displayName && (
                  <Text type="secondary" style={{ fontSize: 11 }}>{row.loginName}</Text>
                )}
              </div>
            ),
          },
          {
            title: t('ai.feedbackPanel.colRating'),
            key: 'rating',
            width: 120,
            render: (_: unknown, row) => (
              <Space direction="vertical" size={4}>
                <Tag
                  bordered={false}
                  color={row.rating === 'up' ? 'green' : 'red'}
                  icon={row.rating === 'up' ? <LikeOutlined /> : <DislikeOutlined />}
                  style={{ margin: 0 }}
                >
                  {row.rating === 'up' ? t('ai.feedbackPanel.ratingUp') : t('ai.feedbackPanel.ratingDown')}
                </Tag>
                {row.rating === 'down' && row.reason && (
                  <Text type="secondary" style={{ fontSize: 11 }}>{reasonLabel(row.reason)}</Text>
                )}
              </Space>
            ),
          },
          {
            title: t('ai.feedbackPanel.colQuestion'),
            dataIndex: 'question',
            width: 220,
            render: (value: string) => (
              <Paragraph ellipsis={{ rows: 2, tooltip: value }} style={{ marginBottom: 0 }}>{value}</Paragraph>
            ),
          },
          {
            title: t('ai.feedbackPanel.colAnswer'),
            dataIndex: 'answer',
            width: 260,
            render: (value: string, row) => (
              <div>
                <Paragraph ellipsis={{ rows: 2, expandable: true, symbol: t('ai.feedbackPanel.expand'), tooltip: value }} style={{ marginBottom: 0 }}>
                  {value}
                </Paragraph>
                <Space size={4} wrap style={{ marginTop: 4 }}>
                  {row.mode && <Tag bordered={false} style={{ margin: 0, fontSize: 11 }}>{row.mode}</Tag>}
                  {row.model && <Text type="secondary" style={{ fontSize: 11 }}>{row.model}</Text>}
                </Space>
              </div>
            ),
          },
          {
            title: t('ai.feedbackPanel.comment'),
            key: 'comment',
            width: 180,
            render: (_: unknown, row) => (
              row.comment ? (
                <Paragraph ellipsis={{ rows: 2, tooltip: row.comment }} style={{ marginBottom: 0 }}>{row.comment}</Paragraph>
              ) : <Text type="secondary">—</Text>
            ),
          },
          {
            title: t('ai.feedbackPanel.colStatus'),
            key: 'status',
            width: 140,
            render: (_: unknown, row) => (
              <Space direction="vertical" size={2}>
                <Tag bordered={false} color={row.status === 'RESOLVED' ? 'green' : 'orange'} style={{ margin: 0 }}>
                  {row.status === 'RESOLVED' ? t('ai.feedbackPanel.statusResolved') : t('ai.feedbackPanel.statusOpen')}
                </Tag>
                {row.handledByName && (
                  <Text type="secondary" style={{ fontSize: 11 }} ellipsis={{ tooltip: row.handledByName }}>
                    {t('ai.feedbackPanel.handledBy', { name: row.handledByName })}
                  </Text>
                )}
                {row.note && (
                  <Text type="secondary" style={{ fontSize: 11 }} ellipsis={{ tooltip: row.note }}>{row.note}</Text>
                )}
              </Space>
            ),
          },
          {
            title: t('ai.feedbackPanel.colTime'),
            dataIndex: 'createdAt',
            width: 150,
            render: (value: string) => <span className="num" style={{ fontSize: 12 }}>{formatTime(value)}</span>,
          },
          {
            title: t('common.actions'),
            key: 'actions',
            width: 150,
            fixed: 'right',
            render: (_: unknown, row) => (
              <Space size={0}>
                <Button size="small" type="link" onClick={() => setDetail(row)}>
                  {t('ai.feedbackPanel.view')}
                </Button>
                {row.status === 'RESOLVED' ? (
                  <Button
                    size="small"
                    type="link"
                    loading={update.isPending && update.variables?.id === row.id}
                    onClick={() => update.mutate({ id: row.id, status: 'OPEN' })}
                  >
                    {t('ai.feedbackPanel.reopen')}
                  </Button>
                ) : (
                  <Button
                    size="small"
                    type="link"
                    onClick={() => { setHandling(row); setNote(row.note ?? ''); }}
                  >
                    {t('ai.feedbackPanel.handle')}
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />

      <Modal
        open={Boolean(detail)}
        title={t('ai.feedbackPanel.detailTitle')}
        width={720}
        footer={(
          <Space>
            <Button onClick={() => setDetail(null)}>{t('common.close')}</Button>
            {detail && detail.status !== 'RESOLVED' && (
              <Button
                type="primary"
                onClick={() => {
                  const row = detail;
                  setDetail(null);
                  setHandling(row);
                  setNote(row.note ?? '');
                }}
              >
                {t('ai.feedbackPanel.handle')}
              </Button>
            )}
          </Space>
        )}
        onCancel={() => setDetail(null)}
        destroyOnHidden
      >
        {detail && (
          <Descriptions
            size="small"
            bordered
            column={2}
            items={[
              {
                key: 'user',
                label: t('ai.feedbackPanel.detailUser'),
                children: detail.displayName || detail.loginName || detail.userId,
              },
              {
                key: 'rating',
                label: t('ai.feedbackPanel.detailRating'),
                children: (
                  <Tag
                    bordered={false}
                    color={detail.rating === 'up' ? 'green' : 'red'}
                    icon={detail.rating === 'up' ? <LikeOutlined /> : <DislikeOutlined />}
                    style={{ margin: 0 }}
                  >
                    {detail.rating === 'up' ? t('ai.feedbackPanel.ratingUp') : t('ai.feedbackPanel.ratingDown')}
                  </Tag>
                ),
              },
              {
                key: 'reason',
                label: t('ai.feedbackPanel.detailReason'),
                children: reasonLabel(detail.reason),
              },
              {
                key: 'meta',
                label: t('ai.feedbackPanel.detailMeta'),
                children: [detail.mode, detail.model].filter(Boolean).join(' / ') || '—',
              },
              {
                key: 'status',
                label: t('ai.feedbackPanel.detailStatus'),
                children: (
                  <Tag bordered={false} color={detail.status === 'RESOLVED' ? 'green' : 'orange'} style={{ margin: 0 }}>
                    {detail.status === 'RESOLVED' ? t('ai.feedbackPanel.statusResolved') : t('ai.feedbackPanel.statusOpen')}
                  </Tag>
                ),
              },
              {
                key: 'handler',
                label: t('ai.feedbackPanel.detailHandler'),
                children: detail.handledByName || '—',
              },
              {
                key: 'handledAt',
                label: t('ai.feedbackPanel.detailHandledAt'),
                children: formatTime(detail.handledAt),
              },
              {
                key: 'createdAt',
                label: t('ai.feedbackPanel.detailCreatedAt'),
                children: formatTime(detail.createdAt),
              },
              {
                key: 'updatedAt',
                label: t('ai.feedbackPanel.detailUpdatedAt'),
                children: formatTime(detail.updatedAt),
                span: 2,
              },
              {
                key: 'question',
                label: t('ai.feedbackPanel.detailQuestion'),
                children: <div style={{ whiteSpace: 'pre-wrap' }}>{detail.question}</div>,
                span: 2,
              },
              {
                key: 'answer',
                label: t('ai.feedbackPanel.detailAnswer'),
                children: (
                  <div style={{ whiteSpace: 'pre-wrap', maxHeight: 240, overflow: 'auto' }}>{detail.answer}</div>
                ),
                span: 2,
              },
              {
                key: 'comment',
                label: t('ai.feedbackPanel.detailComment'),
                children: detail.comment || '—',
                span: 2,
              },
              {
                key: 'note',
                label: t('ai.feedbackPanel.detailNote'),
                children: detail.note || '—',
                span: 2,
              },
            ]}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(handling)}
        title={t('ai.feedbackPanel.modalTitle')}
        okText={t('ai.feedbackPanel.markResolved')}
        cancelText={t('common.cancel')}
        confirmLoading={update.isPending}
        onCancel={() => setHandling(null)}
        onOk={() => {
          if (handling) update.mutate({ id: handling.id, status: 'RESOLVED', note: note.trim() ? note.trim() : null });
        }}
        destroyOnHidden
      >
        {handling && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{handling.question}</div>
            <Paragraph ellipsis={{ rows: 3, expandable: true, symbol: t('ai.feedbackPanel.expand') }} style={{ marginBottom: 0, color: '#64748B' }}>
              {handling.answer}
            </Paragraph>
          </div>
        )}
        <Input.TextArea
          rows={4}
          maxLength={1000}
          showCount
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('ai.feedbackPanel.notePlaceholder')}
        />
      </Modal>
    </Card>
  );
}
