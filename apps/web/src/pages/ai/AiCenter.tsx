import { PlusOutlined, RobotOutlined, SendOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Avatar, Button, Card, Col, Empty, Input, Result, Row, Space, Spin, Switch, Tag, Tooltip, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PERMISSIONS, type AgentMetric, type AgentProposal, type AgentTurn } from '@nexus/shared';
import { aiApi, ApiError, authApi } from '../../services/api';
import { statusToneStyle } from '../../theme';

const { Title, Text } = Typography;

const PROPOSAL_META: Record<string, { label: string; tone: string }> = {
  PENDING: { label: '待确认', tone: 'warning' },
  CONFIRMED: { label: '已生成草稿', tone: 'success' },
  CANCELLED: { label: '已取消', tone: 'neutral' },
  EXPIRED: { label: '已过期', tone: 'neutral' },
};

function MetricCard({ metric }: { metric: AgentMetric }) {
  const navigate = useNavigate();
  return (
    <Card
      size="small"
      style={{ background: '#FAFBFC' }}
      title={<span style={{ fontSize: 13 }}>{metric.label}</span>}
      extra={
        <a style={{ fontSize: 12 }} onClick={() => navigate(metric.href)}>
          查看模块
        </a>
      }
    >
      {metric.rows.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
          {metric.rows.map((row, i) => (
            <div key={i} style={{ background: '#F2F3F5', borderRadius: 6, padding: '6px 10px' }}>
              <div style={{ fontSize: 12, color: '#646A73' }}>{row.label}</div>
              <div className="num" style={{ fontWeight: 600 }}>
                {row.value}
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ fontSize: 12, color: '#8F959E', marginTop: metric.rows.length ? 8 : 0 }}>
        {metric.source} · {metric.note}
      </div>
    </Card>
  );
}

function ProposalCard({ proposal, canConfirm }: { proposal: AgentProposal; canConfirm: boolean }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const meta = PROPOSAL_META[proposal.status] ?? PROPOSAL_META.PENDING;
  const invalidate = async () => {
    await Promise.all(
      ['ai', 'sales', 'purchase'].map((domain) => qc.invalidateQueries({ queryKey: [domain] })),
    );
  };
  const confirm = useMutation({
    mutationFn: () => aiApi.confirm(proposal.id),
    onSuccess: async (p) => {
      message.success(`已创建草稿 ${p.documentNo ?? ''}`);
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '确认失败，请刷新后重试'),
  });
  const cancel = useMutation({
    mutationFn: () => aiApi.cancel(proposal.id),
    onSuccess: async () => {
      message.success('已取消该草稿建议');
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '取消失败'),
  });
  const d = proposal.draft;
  const orderHref = d.type === 'sales' ? '/sales/orders' : '/purchase/orders';
  const status = confirm.isPending ? 'CONFIRMED' : cancel.isPending ? 'CANCELLED' : proposal.status;
  const shownMeta = PROPOSAL_META[status] ?? meta;

  return (
    <Card
      size="small"
      style={{ borderColor: '#DCDFE6' }}
      title={
        <Space size={6}>
          <span>{d.type === 'sales' ? '销售订单草稿建议' : '采购订单草稿建议'}</span>
          <Tag style={{ margin: 0, border: 'none', ...statusToneStyle[shownMeta.tone] }}>{shownMeta.label}</Tag>
        </Space>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '6px 16px', fontSize: 13 }}>
        <div><Text type="secondary">{d.type === 'sales' ? '客户' : '供应商'}：</Text>{d.partyCode} {d.partyName}</div>
        <div><Text type="secondary">物料：</Text>{d.materialCode} {d.materialName}</div>
        <div><Text type="secondary">数量：</Text><span className="num">{d.quantity}</span> {d.unit}</div>
        <div><Text type="secondary">单价：</Text><span className="num">{d.unitPrice}</span> <Text type="secondary">（{d.priceSource === 'standard' ? '物料标准价' : '手动指定'}）</Text></div>
        <div><Text type="secondary">税率：</Text><span className="num">{d.taxRate}</span></div>
        <div><Text type="secondary">未税金额：</Text><span className="num">{d.amount}</span> {d.currency}</div>
        <div><Text type="secondary">税额：</Text><span className="num">{d.tax}</span> {d.currency}</div>
        <div><Text type="secondary">业务日期：</Text>{d.businessDate}</div>
      </div>
      <div style={{ fontSize: 12, color: '#8F959E', marginTop: 8 }}>
        确认后仅生成一张草稿订单（仍需在订单页手动提交审批），不会扣减库存或发生付款。
      </div>
      {proposal.status === 'PENDING' && (
        <Space style={{ marginTop: 10 }}>
          <Tooltip title={canConfirm ? undefined : '当前账号没有确认草稿的权限'}>
            <Button
              type="primary"
              size="small"
              disabled={!canConfirm}
              loading={confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              确认生成草稿
            </Button>
          </Tooltip>
          <Button size="small" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            取消
          </Button>
        </Space>
      )}
      {proposal.status === 'CONFIRMED' && (
        <div style={{ marginTop: 8, fontSize: 13 }}>
          <Text type="success">草稿已生成{proposal.documentNo ? `：${proposal.documentNo}` : ''}</Text>{' '}
          <a onClick={() => navigate(orderHref)}>前往订单页</a>
        </div>
      )}
    </Card>
  );
}

function TurnView({ turn, canConfirm }: { turn: AgentTurn; canConfirm: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <div
          style={{
            background: '#4F5BE8',
            color: '#fff',
            padding: '8px 12px',
            borderRadius: '12px 12px 2px 12px',
            maxWidth: '82%',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {turn.question}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Avatar icon={<RobotOutlined />} size={28} style={{ background: '#EEF0FD', color: '#4F5BE8', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ background: '#F7F8FA', padding: '8px 12px', borderRadius: '2px 12px 12px 12px', whiteSpace: 'pre-wrap' }}>
            {turn.answer}
            {turn.mode !== 'LOCAL' && (
              <Tag style={{ marginLeft: 8 }} color={turn.mode === 'MODEL' ? 'blue' : 'default'}>
                {turn.mode === 'MODEL' ? '模型分析' : turn.mode === 'FALLBACK' ? '模型不可用，本地结果' : '仅提示'}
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
  { title: '经营概览', desc: '销售、采购、库存与我的待办', question: '经营概览' },
  { title: '待我审批', desc: '我还需要处理哪些审批？', question: '我有哪些待办？' },
  { title: '库存情况', desc: '按单位查看当前可用库存', question: '库存情况怎么样？' },
  { title: '销售分析', desc: '本月已批准销售的金额与状态', question: '销售分析' },
];

export function AiCenter() {
  const { message } = App.useApp();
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
    onError: (err) => message.error(err instanceof ApiError ? err.message : '请求失败，请稍后重试'),
  });

  const modelAvailable = Boolean(caps.data?.modelAvailable);
  const turns = history.data?.items ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, ask.isPending, activeId]);

  if (me.isLoading) return <Spin />;
  if (!allowed) return <Result status="403" title="没有智能助手使用权限" subTitle="请联系管理员为当前角色授予 ai:assistant:use 权限。" />;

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
    <div style={{ display: 'flex', gap: 16, height: 'calc(100vh - 104px)', minHeight: 520 }}>
      <Card
        size="small"
        style={{ width: 248, flexShrink: 0, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { padding: 12, display: 'flex', flexDirection: 'column', height: '100%', gap: 8 } }}
      >
        <Button type="primary" icon={<PlusOutlined />} onClick={startNew}>
          新建对话
        </Button>
        <div style={{ fontSize: 12, color: '#8F959E', padding: '4px 4px 0' }}>最近会话</div>
        <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {(convs.data?.items ?? []).length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无会话" />
          ) : (
            (convs.data?.items ?? []).map((c) => (
              <div
                key={c.id}
                onClick={() => setActiveId(c.id)}
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: c.id === activeId ? '#EEF0FD' : 'transparent',
                  color: c.id === activeId ? '#4F5BE8' : '#1F2329',
                }}
              >
                <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</div>
                <div style={{ fontSize: 11, color: '#8F959E' }}>
                  {new Date(c.updatedAt).toLocaleString('zh-CN', { hour12: false })}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card
        size="small"
        style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column', height: '100%' } }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid #E8EAEF',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 600 }}>智能助手</span>
          <Space size={12}>
            <Tag color={modelAvailable ? 'blue' : 'default'} style={{ margin: 0 }}>
              {modelAvailable ? '模型已启用' : '本地查询模式'}
            </Tag>
            <Tooltip title={modelAvailable ? '开启后会调用管理员配置的外部模型（问题已脱敏）' : '需管理员在服务端配置 NEXUS_AI_* 后启用'}>
              <Space size={6}>
                <Switch size="small" checked={useModel && modelAvailable} disabled={!modelAvailable} onChange={setUseModel} />
                <span style={{ fontSize: 13, color: '#646A73' }}>模型分析</span>
              </Space>
            </Tooltip>
          </Space>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: '16px 20px' }}>
          {!activeId ? (
            <div style={{ maxWidth: 720, margin: '24px auto', textAlign: 'center' }}>
              <Avatar icon={<RobotOutlined />} size={48} style={{ background: '#EEF0FD', color: '#4F5BE8' }} />
              <Title level={3} style={{ marginTop: 12 }}>
                今天想了解什么？
              </Title>
              <Text type="secondary">
                只查询你有权限查看的指标，不执行付款、过账等高风险操作；起草订单会先给你预览，确认后才生成草稿。
              </Text>
              <Row gutter={[12, 12]} style={{ marginTop: 20 }}>
                {SUGGESTIONS.map((s) => (
                  <Col xs={24} sm={12} key={s.title}>
                    <Card size="small" hoverable onClick={() => !ask.isPending && ask.mutate(s.question)}>
                      <div style={{ fontWeight: 600 }}>{s.title}</div>
                      <div style={{ fontSize: 12, color: '#8F959E', marginTop: 4 }}>{s.desc}</div>
                    </Card>
                  </Col>
                ))}
              </Row>
            </div>
          ) : history.isError ? (
            <Result status="error" title="会话加载失败" subTitle={history.error instanceof ApiError ? history.error.message : undefined} />
          ) : (
            <Space direction="vertical" size={18} style={{ width: '100%' }}>
              {turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} canConfirm={canConfirm} />
              ))}
              {ask.isPending && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#8F959E' }}>
                  <Spin size="small" /> 正在查询并汇总结论…
                </div>
              )}
              <div ref={endRef} />
            </Space>
          )}
        </div>

        <div style={{ borderTop: '1px solid #E8EAEF', padding: '12px 16px', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <Input.TextArea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="例如：经营概览 / 起草销售订单 客户编码 物料编码 2"
            autoSize={{ minRows: 1, maxRows: 4 }}
            onPressEnter={(e) => {
              if (!e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Button type="primary" icon={<SendOutlined />} loading={ask.isPending} onClick={send}>
            发送
          </Button>
        </div>
      </Card>
    </div>
  );
}
