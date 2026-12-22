import { useI18n } from '../../i18n';
import { MessageOutlined, PlusOutlined, RobotOutlined, SendOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Avatar, Button, Card, Empty, Input, Result, Space, Spin, Switch, Tag, Tooltip, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PERMISSIONS, type AgentMetric, type AgentProposal, type AgentTurn } from '@nexus/shared';
import { aiApi, ApiError, authApi } from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const PROPOSAL_TONE: Record<string, string> = {
  PENDING: 'warning',
  CONFIRMED: 'success',
  CANCELLED: 'neutral',
  EXPIRED: 'neutral',
};

function MetricCard({ metric }: { metric: AgentMetric }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Card
      size="small"
      style={{ background: '#F8FAFD', borderColor: '#E6ECF5', borderRadius: 14 }}
      title={<span style={{ fontSize: 13, fontWeight: 650, color: '#0F172A' }}>{metric.label}</span>}
      extra={
        <a className="nx-link" style={{ fontSize: 12 }} onClick={() => navigate(metric.href)}>
          {t('ai.viewModule')}
        </a>
      }
    >
      {metric.rows.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
          {metric.rows.map((row, i) => (
            <div key={i} style={{ background: '#FFFFFF', border: '1px solid #EEF2F7', borderRadius: 10, padding: '8px 12px' }}>
              <div style={{ fontSize: 12, color: '#64748B' }}>{row.label}</div>
              <div className="num" style={{ fontWeight: 650, color: '#0F172A', marginTop: 2 }}>
                {row.value}
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontSize: 12, color: '#94A3B8', marginTop: metric.rows.length ? 8 : 0 }}>
        {metric.source} · {metric.note}
      </div>
    </Card>
  );
}

function ProposalCard({ proposal, canConfirm }: { proposal: AgentProposal; canConfirm: boolean }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const tone = PROPOSAL_TONE[proposal.status] ?? 'neutral';
  const invalidate = async () => {
    await Promise.all(
      ['ai', 'sales', 'purchase'].map((domain) => qc.invalidateQueries({ queryKey: [domain] })),
    );
  };
  const confirm = useMutation({
    mutationFn: () => aiApi.confirm(proposal.id),
    onSuccess: async (p) => {
      message.success(t('ai.draftCreated', { no: p.documentNo ?? '' }));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.confirmFailed')),
  });
  const cancel = useMutation({
    mutationFn: () => aiApi.cancel(proposal.id),
    onSuccess: async () => {
      message.success(t('ai.draftCancelled'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.cancelFailed')),
  });
  const d = proposal.draft;
  const orderHref = d.type === 'sales' ? '/sales/orders' : '/purchase/orders';
  const status = confirm.isPending ? 'CONFIRMED' : cancel.isPending ? 'CANCELLED' : proposal.status;
  const shownTone = PROPOSAL_TONE[status] ?? tone;

  return (
    <Card
      size="small"
      style={{ borderColor: '#DCDFE6' }}
      title={
        <Space size={6}>
          <span>{t(d.type === 'sales' ? 'ai.salesDraft' : 'ai.purchaseDraft')}</span>
          <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[shownTone] }}>{t('ai.status.' + status)}</Tag>
        </Space>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '6px 16px', fontSize: 13 }}>
        <div><Text type="secondary">{t(d.type === 'sales' ? 'ai.customer' : 'ai.supplier')}：</Text>{d.partyCode} {d.partyName}</div>
        <div><Text type="secondary">{t('ai.material')}：</Text>{d.materialCode} {d.materialName}</div>
        <div><Text type="secondary">{t('ai.quantity')}：</Text><span className="num">{d.quantity}</span> {d.unit}</div>
        <div><Text type="secondary">{t('ai.unitPrice')}：</Text><span className="num">{d.unitPrice}</span> <Text type="secondary">（{t(d.priceSource === 'standard' ? 'ai.priceStandard' : 'ai.priceManual')}）</Text></div>
        <div><Text type="secondary">{t('ai.taxRate')}：</Text><span className="num">{d.taxRate}</span></div>
        <div><Text type="secondary">{t('ai.amountExcl')}：</Text><span className="num">{d.amount}</span> {d.currency}</div>
        <div><Text type="secondary">{t('ai.tax')}：</Text><span className="num">{d.tax}</span> {d.currency}</div>
        <div><Text type="secondary">{t('ai.businessDate')}：</Text>{d.businessDate}</div>
      </div>
      <div style={{ fontSize: 12, color: '#8F959E', marginTop: 8 }}>
        {t('ai.draftNote')}
      </div>
      {proposal.status === 'PENDING' && (
        <Space style={{ marginTop: 10 }}>
          <Tooltip title={canConfirm ? undefined : t('ai.noConfirmPermission')}>
            <Button
              type="primary"
              size="small"
              disabled={!canConfirm}
              loading={confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              {t('ai.confirmDraft')}
            </Button>
          </Tooltip>
          <Button size="small" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('common.cancel')}
          </Button>
        </Space>
      )}
      {proposal.status === 'CONFIRMED' && (
        <div style={{ marginTop: 8, fontSize: 13 }}>
          <Text type="success">{proposal.documentNo ? t('ai.draftCreatedNo', { no: proposal.documentNo }) : t('ai.draftCreatedLine')}</Text>{' '}
          <a onClick={() => navigate(orderHref)}>{t('ai.gotoOrders')}</a>
        </div>
      )}
    </Card>
  );
}

function TurnView({ turn, canConfirm }: { turn: AgentTurn; canConfirm: boolean }) {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <div
          style={{
            background: 'linear-gradient(135deg, #4F46E5 0%, #6366F1 100%)',
            color: '#fff',
            padding: '10px 14px',
            borderRadius: '14px 14px 3px 14px',
            maxWidth: '80%',
            fontSize: 13.5,
            lineHeight: 1.6,
            boxShadow: '0 4px 14px rgba(79, 70, 229, 0.2)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {turn.question}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <Avatar
          icon={<RobotOutlined />}
          size={30}
          style={{
            background: 'linear-gradient(135deg, #EEF2FF 0%, #ECFEFF 100%)',
            color: '#4F46E5',
            border: '1px solid #E0E7FF',
            flexShrink: 0,
          }}
        />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              background: '#F8FAFD',
              border: '1px solid #EEF2F7',
              color: '#0F172A',
              fontSize: 13.5,
              lineHeight: 1.65,
              padding: '10px 14px',
              borderRadius: '3px 14px 14px 14px',
              whiteSpace: 'pre-wrap',
            }}
          >
            {turn.answer}
            {turn.mode !== 'LOCAL' && (
              <Tag bordered={false} style={{ marginLeft: 8 }} color={turn.mode === 'MODEL' ? 'geekblue' : 'default'}>
                {t('ai.mode.' + turn.mode)}
              </Tag>
            )}
          </div>
          {turn.metrics.map((m, i) => (
            <MetricCard key={`${m.tool}-${i}`} metric={m} />
          ))}
          {turn.proposal && <ProposalCard proposal={turn.proposal} canConfirm={canConfirm} />}
        </div>
      </div>
    </div>
  );
}

const SUGGESTIONS = [
  { titleKey: 'ai.suggest.overview.title', descKey: 'ai.suggest.overview.desc', question: '经营概览' },
  { titleKey: 'ai.suggest.approvals.title', descKey: 'ai.suggest.approvals.desc', question: '我有哪些待办？' },
  { titleKey: 'ai.suggest.inventory.title', descKey: 'ai.suggest.inventory.desc', question: '库存情况怎么样？' },
  { titleKey: 'ai.suggest.sales.title', descKey: 'ai.suggest.sales.desc', question: '销售分析' },
];

export function AiCenter() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = new Set(me.data?.user.permissions ?? []);
  const allowed = permissions.has(PERMISSIONS.AI_ASSISTANT_USE);
  const canConfirm = permissions.has(PERMISSIONS.AI_PROPOSAL_CONFIRM);

  const caps = useQuery({ queryKey: ['ai', 'capabilities'], queryFn: aiApi.capabilities, enabled: allowed });
  const convs = useQuery({ queryKey: ['ai', 'conversations'], queryFn: () => aiApi.conversations({ page: 1, size: 50 }), enabled: allowed });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [useModel, setUseModel] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const history = useQuery({
    queryKey: ['ai', 'history', activeId],
    queryFn: () => aiApi.history(activeId!, { page: 1, size: 100 }),
    enabled: allowed && Boolean(activeId),
  });

  const ask = useMutation({
    mutationFn: (question: string) =>
      aiApi.ask({
        question,
        conversationId: activeId ?? undefined,
        useModel: useModel && Boolean(caps.data?.modelAvailable),
      }),
    onSuccess: async (turn) => {
      setInput('');
      setActiveId(turn.conversationId);
      await qc.invalidateQueries({ queryKey: ['ai'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.requestFailed')),
  });

  const modelAvailable = Boolean(caps.data?.modelAvailable);
  const turns = history.data?.items ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, ask.isPending, activeId]);

  if (me.isLoading) return <Spin />;
  if (!allowed) return <Result status="403" title={t('ai.noPermission')} subTitle={t('ai.noPermissionSub')} />;

  const send = () => {
    const q = input.trim();
    if (!q || ask.isPending) return;
    ask.mutate(q);
  };

  const startNew = () => {
    setActiveId(null);
    setInput('');
  };

  return (
    <div className="nx-ai-shell">
      <aside className="nx-ai-sidebar">
        <div className="nx-ai-sidebar-head">
          <Button
            type="primary"
            block
            icon={<PlusOutlined />}
            onClick={startNew}
            style={{
              height: 38,
              borderRadius: 10,
              fontWeight: 600,
              background: 'linear-gradient(135deg, #4F46E5 0%, #06B6D4 100%)',
              border: 'none',
            }}
          >
            {t('ai.newChat')}
          </Button>
          <div style={{ fontSize: 11, fontWeight: 650, letterSpacing: '0.06em', color: '#94A3B8', marginTop: 12 }}>
            {t('ai.recentChats')}
          </div>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: '8px 10px' }}>
          {(convs.data?.items ?? []).length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.noChats')} style={{ marginTop: 28 }} />
          ) : (
            (convs.data?.items ?? []).map((c) => {
              const active = c.id === activeId;
              return (
                <div
                  key={c.id}
                  onClick={() => setActiveId(c.id)}
                  className={`nx-ai-conv-item${active ? ' is-active' : ''}`}
                >
                  <MessageOutlined style={{ color: active ? '#4F46E5' : '#94A3B8', fontSize: 13, flexShrink: 0 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: active ? 600 : 450,
                        color: active ? '#3730A3' : '#0F172A',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {c.title}
                    </div>
                    <div className="num" style={{ fontSize: 11, color: '#94A3B8', marginTop: 1 }}>
                      {new Date(c.updatedAt).toLocaleString('zh-CN', { hour12: false })}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <section className="nx-ai-main">
        <div className="nx-ai-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                background: 'linear-gradient(135deg, #EEF2FF 0%, #ECFEFF 100%)',
                color: '#4F46E5',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 15,
              }}
            >
              <RobotOutlined />
            </span>
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0F172A', lineHeight: 1.2 }}>{t('ai.title')}</div>
              <div style={{ fontSize: 11.5, color: '#94A3B8' }}>{t('ai.subtitle')}</div>
            </div>
          </div>
          <Space size={12} wrap>
            <Tag bordered={false} color={modelAvailable ? 'geekblue' : 'default'} style={{ margin: 0, borderRadius: 999 }}>
              {t(modelAvailable ? 'ai.modelOn' : 'ai.modelOff')}
            </Tag>
            <Tooltip title={t(modelAvailable ? 'ai.modelTipOn' : 'ai.modelTipOff')}>
              <Space size={6}>
                <Switch size="small" checked={useModel && modelAvailable} disabled={!modelAvailable} onChange={setUseModel} />
                <span style={{ fontSize: 12.5, color: '#475569' }}>{t('ai.modelSwitch')}</span>
              </Space>
            </Tooltip>
          </Space>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: '20px 24px' }}>
          {!activeId ? (
            <div style={{ maxWidth: 680, margin: '28px auto', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
              <span className="nx-ai-welcome-orb">
                <RobotOutlined />
              </span>
              <Title level={3} style={{ marginTop: 16, marginBottom: 6, fontWeight: 750, color: '#0F172A' }}>
                {t('ai.welcome')}
              </Title>
              <Text style={{ color: '#64748B', maxWidth: 520, lineHeight: 1.65 }}>
                {t('ai.welcomeSub')}
              </Text>
              <div className="nx-ai-prompt-grid">
                {SUGGESTIONS.map((s) => (
                  <div
                    key={s.titleKey}
                    className="nx-ai-prompt-card"
                    onClick={() => !ask.isPending && ask.mutate(s.question)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 650, color: '#0F172A', fontSize: 13.5 }}>
                      <ThunderboltOutlined style={{ color: '#4F46E5', fontSize: 13 }} />
                      {t(s.titleKey)}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{t(s.descKey)}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : history.isError ? (
            <Result status="error" title={t('ai.historyFailed')} subTitle={history.error instanceof ApiError ? history.error.message : undefined} />
          ) : (
            <Space direction="vertical" size={18} style={{ width: '100%' }}>
              {turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} canConfirm={canConfirm} />
              ))}
              {ask.isPending && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#64748B', fontSize: 13 }}>
                  <Spin size="small" /> {t('ai.thinking')}
                </div>
              )}
              <div ref={endRef} />
            </Space>
          )}
        </div>

        <div className="nx-ai-composer">
          <div className="nx-ai-composer-box">
            <Input.TextArea
              variant="borderless"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('ai.placeholder')}
              autoSize={{ minRows: 1, maxRows: 4 }}
              style={{ padding: '4px 0' }}
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <Button
              type="primary"
              icon={<SendOutlined />}
              loading={ask.isPending}
              onClick={send}
              style={{ borderRadius: 10, height: 36, fontWeight: 600 }}
            >
              {t('ai.send')}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
