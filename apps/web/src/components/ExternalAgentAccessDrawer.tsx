import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Button, Checkbox, Divider, Drawer, Input, InputNumber, Modal, Popconfirm, Select,
  Space, Switch, Table, Tabs, Tag, Tooltip, Typography, message,
} from 'antd';
import {
  CheckOutlined, CopyOutlined, KeyOutlined, RightOutlined, SafetyCertificateOutlined,
  SettingOutlined, ThunderboltOutlined, ToolOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { aiApi, type ExternalAccessToken, type ExternalAccessConfig } from '../services/api';

interface Props {
  open: boolean;
  onClose: () => void;
}

const rowStyle = {
  marginBottom: 10, borderRadius: 10, border: '1px solid #E9EEF5', background: '#FFFFFF', overflow: 'hidden',
};

function CodeBlock({ label, code, copyLabel, copied, onCopy }: {
  label: string; code: string; copyLabel: string; copied: boolean; onCopy: (text: string) => void;
}) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>{label}</span>
        <Button size="small" type="text" icon={copied ? <CheckOutlined /> : <CopyOutlined />}
          onClick={() => onCopy(code)}>{copyLabel}</Button>
      </div>
      <pre style={{
        margin: 0, padding: '10px 12px', borderRadius: 8, border: '1px solid #EEF2F7',
        background: '#F8FAFC', fontSize: 11.5, lineHeight: 1.55, color: '#334155',
        whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      }}>{code}</pre>
    </div>
  );
}

function AccordionCard({ icon, title, summary, extra, defaultOpen = false, children }: {
  icon: ReactNode; title: string; summary?: ReactNode; extra?: ReactNode; defaultOpen?: boolean; children?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={rowStyle}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen(v => !v)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setOpen(v => !v); }}
        style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '10px 14px', cursor: 'pointer' }}
      >
        <span style={{ color: '#1677FF', display: 'inline-flex' }}>{icon}</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: '#1E293B', whiteSpace: 'nowrap' }}>{title}</span>
        {summary && (
          <span style={{
            fontSize: 11.5, color: '#94A3B8', flex: 1, minWidth: 0,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>{summary}</span>
        )}
        {extra && <div onClick={(e) => e.stopPropagation()}>{extra}</div>}
        <RightOutlined style={{ color: '#94A3B8', fontSize: 10, transition: 'transform .2s', transform: `rotate(${open ? 90 : 0}deg)` }} />
      </div>
      {open && children && (
        <div style={{ padding: '2px 14px 14px', borderTop: '1px solid #F1F5F9' }}>{children}</div>
      )}
    </div>
  );
}

export function ExternalAgentAccessDrawer({ open, onClose }: Props) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [toolNames, setToolNames] = useState<string[] | null>(null);
  const [toolModalOpen, setToolModalOpen] = useState(false);
  const [draftTools, setDraftTools] = useState<string[]>([]);
  const [toolKeyword, setToolKeyword] = useState('');
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [tokenDays, setTokenDays] = useState<number>(7);
  const [tokenEntity, setTokenEntity] = useState<string | undefined>(undefined);
  const [tokenScopes, setTokenScopes] = useState<string[]>([]);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quickTab, setQuickTab] = useState('mcp');

  const configQuery = useQuery({ queryKey: ['ai', 'external-access'], queryFn: aiApi.externalAccess, enabled: open });
  const tokenQuery = useQuery({ queryKey: ['ai', 'external-access', 'tokens'], queryFn: aiApi.selfTokens, enabled: open });
  const config = configQuery.data;
  const selected = toolNames ?? config?.toolNames ?? [];
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3001';
  const endpoint = `${baseUrl}${config?.mcpEndpoint ?? '/api/v1/ai/mcp'}`;
  const tokenPlaceholder = issuedToken ?? 'nxpat_你的_TOKEN';

  const invalidate = () => { void qc.invalidateQueries({ queryKey: ['ai', 'external-access'] }); };
  const copy = async (text: string, key?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (key) {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      }
      void message.success(t('extAgent.copied'));
    } catch {
      void message.warning(t('extAgent.copyFailed'));
    }
  };

  const saveMutation = useMutation({
    mutationFn: (body: { enabled?: boolean; toolNames?: string[]; requireConfirmForAll?: boolean; rateLimitPerMinute?: number }) =>
      aiApi.updateExternalAccess(body),
    onSuccess: (data) => { setToolNames(data.toolNames); invalidate(); void message.success(t('extAgent.saved')); },
  });

  const tokenMutation = useMutation({
    mutationFn: (body: { name: string; expiresAt: 0 | string; legalEntityId: string | null; scopes: string[] | null }) =>
      aiApi.createSelfToken(body),
    onSuccess: (res) => {
      setIssuedToken(res.token);
      setTokenModalOpen(false);
      setTokenName('');
      setTokenScopes([]);
      invalidate();
      void message.success(t('extAgent.tokenCreated'));
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => aiApi.revokeSelfToken(id),
    onSuccess: () => { invalidate(); void message.success(t('extAgent.revoked')); },
  });

  const availableTools = config?.availableTools ?? [];
  const safeTools = availableTools.filter(x => x.risk === 'safe');
  const writeTools = availableTools.filter(x => x.risk !== 'safe');
  const activeTokens = (tokenQuery.data ?? []).filter(x => !x.revokedAt);
  const readyToken = issuedToken ?? activeTokens[0]?.tokenPrefix ?? tokenPlaceholder;

  const mcpConfig = JSON.stringify({
    mcpServers: {
      'nexus-erp': {
        type: 'http',
        url: endpoint,
        headers: { Authorization: `Bearer ${readyToken}` },
      },
    },
  }, null, 2);
  const cliList = `NEXUS_BASE_URL="${baseUrl}" NEXUS_API_TOKEN="${readyToken}" node scripts/nexus-mcp-cli.mjs list`;
  const testCall = `curl -s -X POST "${endpoint}" \\\n  -H "Content-Type: application/json" \\\n  -H "x-nexus-csrf: 1" \\\n  -H "Authorization: Bearer ${readyToken}" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  const blockedTools = config?.blockedTools ?? [];
  const toolsHint = blockedTools.length > 0
    ? `${t('extAgent.blockedHint')} ${blockedTools.map(b => b.name).join('、')}`
    : t('extAgent.toolsHint');

  const openToolModal = () => {
    setDraftTools(selected);
    setToolKeyword('');
    setToolModalOpen(true);
  };
  const matchTool = (tool: { name: string; title: string }) => {
    const kw = toolKeyword.trim().toLowerCase();
    return !kw || tool.name.toLowerCase().includes(kw) || tool.title.toLowerCase().includes(kw);
  };
  const toolGroups = [
    { label: t('extAgent.safeTools'), items: safeTools.filter(matchTool) },
    { label: t('extAgent.writeTools'), items: writeTools.filter(matchTool) },
  ].filter(g => g.items.length);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={680}
      title={<Space size={8}><ThunderboltOutlined style={{ color: '#1677FF' }} /><span>{t('extAgent.title')}</span></Space>}
      styles={{ body: { background: '#FAFBFD', padding: '14px 18px 24px' } }}
    >
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '9px 13px',
        background: '#FFFFFF', border: '1px solid #E9EEF5', borderRadius: 10, marginBottom: 10,
      }}>
        <Tag color={config?.enabled ? 'green' : 'default'} style={{ margin: 0 }}>{config?.enabled ? t('extAgent.enabled') : t('extAgent.disabled')}</Tag>
        <span style={{ fontSize: 12, color: '#64748B', flex: 1 }}>{t('extAgent.intro')}</span>
        <Button size="small" type="primary" icon={<CopyOutlined />}
          onClick={() => void copy(mcpConfig, 'mcp')}>{t('extAgent.copyMcp')}</Button>
        <Tooltip title={t('extAgent.desc')}>
          <SafetyCertificateOutlined style={{ color: '#94A3B8' }} />
        </Tooltip>
      </div>

      {issuedToken && (
        <Alert
          type="warning" showIcon closable onClose={() => setIssuedToken(null)}
          style={{ marginBottom: 10, padding: '7px 10px' }}
          message={t('extAgent.tokenOnce')}
          description={
            <Space size={6} wrap>
              <code style={{ wordBreak: 'break-all', fontSize: 11.5 }}>{issuedToken}</code>
              <Button size="small" type="link" icon={<CopyOutlined />} onClick={() => void copy(issuedToken, 'token')}>
                {t('extAgent.copyToken')}
              </Button>
            </Space>
          }
        />
      )}

      <AccordionCard
        icon={<ThunderboltOutlined />}
        title={t('extAgent.quickStart')}
        summary={t('extAgent.quickStartDesc')}
        defaultOpen
      >
        <Tabs
          size="small"
          activeKey={quickTab}
          onChange={setQuickTab}
          items={[
            {
              key: 'mcp', label: t('extAgent.mcpTab'),
              children: <CodeBlock label={t('extAgent.mcpConfigLabel')} code={mcpConfig}
                copyLabel={copiedKey === 'mcp' ? t('extAgent.copied') : t('extAgent.copy')}
                copied={copiedKey === 'mcp'} onCopy={(v) => void copy(v, 'mcp')} />,
            },
            {
              key: 'cli', label: t('extAgent.cliTab'),
              children: <CodeBlock label={t('extAgent.cliLabel')} code={cliList}
                copyLabel={copiedKey === 'cli' ? t('extAgent.copied') : t('extAgent.copy')}
                copied={copiedKey === 'cli'} onCopy={(v) => void copy(v, 'cli')} />,
            },
            {
              key: 'curl', label: t('extAgent.testTab'),
              children: <CodeBlock label={t('extAgent.testLabel')} code={testCall}
                copyLabel={copiedKey === 'curl' ? t('extAgent.copied') : t('extAgent.copy')}
                copied={copiedKey === 'curl'} onCopy={(v) => void copy(v, 'curl')} />,
            },
          ]}
        />
        <div style={{ fontSize: 11.5, color: '#94A3B8' }}>{t('extAgent.protocolHint', { endpoint })}</div>
      </AccordionCard>

      <AccordionCard
        icon={<SettingOutlined />}
        title={t('extAgent.configTitle')}
        summary={t('extAgent.configSummary', {
          limit: config?.rateLimitPerMinute ?? 30,
          confirm: config?.requireConfirmForAll ? t('extAgent.requireConfirmAll') : t('extAgent.confirmOptional'),
        })}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 22px', alignItems: 'center', paddingTop: 6 }}>
          <Space size={8}>
            <Switch size="small" checked={config?.enabled ?? false} onChange={v => saveMutation.mutate({ enabled: v })} />
            <span style={{ fontSize: 12.5 }}>{t('extAgent.enable')}</span>
          </Space>
          <Space size={8}>
            <span style={{ fontSize: 12.5, color: '#475569' }}>{t('extAgent.rateLimit')}</span>
            <InputNumber size="small" min={1} max={120} value={config?.rateLimitPerMinute ?? 30}
              onChange={v => saveMutation.mutate({ rateLimitPerMinute: Number(v ?? 30) })} />
          </Space>
          <Space size={8}>
            <Switch size="small" checked={config?.requireConfirmForAll ?? false} onChange={v => saveMutation.mutate({ requireConfirmForAll: v })} />
            <span style={{ fontSize: 12.5 }}>{t('extAgent.requireConfirmAll')}</span>
          </Space>
        </div>
      </AccordionCard>

      <AccordionCard
        icon={<ToolOutlined />}
        title={t('extAgent.toolsTitle')}
        summary={t('extAgent.selectedCount', { n: selected.length, total: availableTools.length })}
        extra={<Button size="small" type="primary" ghost onClick={openToolModal}>{t('extAgent.chooseTools')}</Button>}
      >
        <Alert type="info" showIcon style={{ marginTop: 6, padding: '6px 10px' }} message={toolsHint} />
        {blockedTools.length > 0 && (
          <Alert type="warning" showIcon style={{ marginTop: 8 }} message={t('extAgent.blockedHint')}
            description={blockedTools.map(b => `${b.name}：${b.reason}`).join('；')} />
        )}
      </AccordionCard>

      <AccordionCard
        icon={<KeyOutlined />}
        title={t('extAgent.tokenCardTitle')}
        summary={t('extAgent.tokenSummary', { active: activeTokens.length, total: tokenQuery.data?.length ?? 0 })}
        extra={<Button size="small" type="primary" ghost onClick={() => setTokenModalOpen(true)}>{t('extAgent.createToken')}</Button>}
      >
        <div style={{ fontSize: 12, color: '#64748B', margin: '6px 0 10px' }}>{t('extAgent.tokenDesc')}</div>
        <Table<ExternalAccessToken>
          size="small" rowKey="id" pagination={false}
          dataSource={tokenQuery.data ?? []}
          columns={[
            { title: t('extAgent.tokenName'), dataIndex: 'name', width: 120, ellipsis: true },
            { title: t('extAgent.tokenPrefix'), dataIndex: 'tokenPrefix', render: (v: string) => <code>{v}…</code> },
            {
              title: t('extAgent.expiresAt'), dataIndex: 'neverExpires', width: 120,
              render: (never: boolean, row) => never
                ? <Tag color="gold" bordered={false}>{t('extAgent.neverExpires')}</Tag>
                : row.expiresAt ? dayjs(row.expiresAt).format('YYYY-MM-DD') : '-',
            },
            {
              title: t('extAgent.status'), dataIndex: 'revokedAt', width: 70,
              render: (v: string | null) => v
                ? <Tag color="default" bordered={false}>{t('extAgent.revoked')}</Tag>
                : <Tag color="green" bordered={false}>{t('extAgent.active')}</Tag>,
            },
            {
              title: t('common.action'), key: 'action', width: 100,
              render: (_, row) => row.revokedAt ? null : (
                <Space size={2}>
                  <Tooltip title={t('extAgent.copyListCmd')}>
                    <Button size="small" type="link" icon={<CopyOutlined />}
                      onClick={() => void copy(`NEXUS_BASE_URL="${baseUrl}" NEXUS_API_TOKEN="nxpat_在上方生成的Token" node scripts/nexus-mcp-cli.mjs list`)} />
                  </Tooltip>
                  <Popconfirm title={t('extAgent.revokeConfirm')} onConfirm={() => revokeMutation.mutate(row.id)}>
                    <Button size="small" danger type="link">{t('extAgent.revoke')}</Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </AccordionCard>

      <Typography.Paragraph type="secondary" style={{ fontSize: 11.5, margin: '10px 0 0' }}>
        {t('extAgent.footer')}
      </Typography.Paragraph>

      <Modal
        open={toolModalOpen}
        title={t('extAgent.toolModalTitle')}
        width={620}
        onCancel={() => setToolModalOpen(false)}
        footer={
          <Space>
            <Button onClick={() => setToolModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="primary" loading={saveMutation.isPending}
              onClick={() => { saveMutation.mutate({ toolNames: draftTools }); setToolModalOpen(false); }}>
              {t('common.save')}
            </Button>
          </Space>
        }
      >
        <Alert type="info" showIcon style={{ marginBottom: 10, padding: '6px 10px' }} message={toolsHint} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <Input.Search allowClear size="small" placeholder={t('extAgent.searchTools')}
            value={toolKeyword} onChange={e => setToolKeyword(e.target.value)} style={{ flex: 1 }} />
          <Checkbox
            checked={availableTools.length > 0 && draftTools.length === availableTools.length}
            indeterminate={draftTools.length > 0 && draftTools.length < availableTools.length}
            onChange={e => setDraftTools(e.target.checked ? availableTools.map(x => x.name) : [])}
          >{t('extAgent.selectAll')}</Checkbox>
        </div>
        <div style={{ maxHeight: 380, overflowY: 'auto', paddingRight: 4 }}>
          {toolGroups.map(group => (
            <div key={group.label} style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11.5, color: '#94A3B8', marginBottom: 6, fontWeight: 600 }}>{group.label}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                {group.items.map(tool => (
                  <div key={tool.name} style={{
                    padding: '7px 10px', border: '1px solid #EDF1F7', borderRadius: 7,
                    background: '#FFFFFF', display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <Checkbox checked={draftTools.includes(tool.name)}
                      onChange={e => setDraftTools(prev => e.target.checked
                        ? [...prev, tool.name] : prev.filter(n => n !== tool.name))}>
                      <Tooltip title={`${tool.title} · ${tool.name}`}>
                        <span style={{ fontSize: 12.5, display: 'inline-block', maxWidth: 195,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom' }}>
                          {tool.title}
                        </span>
                      </Tooltip>
                    </Checkbox>
                    {tool.risk !== 'safe' && <Tag color="orange" bordered={false} style={{ margin: 0 }}>{t('extAgent.confirmRequired')}</Tag>}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {!toolGroups.length && <div style={{ color: '#94A3B8', fontSize: 12, textAlign: 'center', padding: 20 }}>{t('common.empty')}</div>}
        </div>
        <Divider style={{ margin: '8px 0' }} />
        <span style={{ fontSize: 11.5, color: '#94A3B8' }}>{t('extAgent.selectedCount', { n: draftTools.length, total: availableTools.length })}</span>
      </Modal>

      <Modal
        open={tokenModalOpen}
        title={t('extAgent.tokenModalTitle')}
        width={520}
        onCancel={() => setTokenModalOpen(false)}
        footer={
          <Space>
            <Button onClick={() => setTokenModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="primary" loading={tokenMutation.isPending} disabled={!tokenName.trim()}
              onClick={() => tokenMutation.mutate({
                name: tokenName.trim(),
                expiresAt: tokenDays === 0 ? 0 : dayjs().add(tokenDays, 'day').toISOString(),
                legalEntityId: tokenEntity ?? null,
                scopes: tokenScopes.length ? tokenScopes : null,
              })}>
              {t('extAgent.createToken')}
            </Button>
          </Space>
        }
      >
        <div style={{ fontSize: 12, color: '#64748B', marginBottom: 12 }}>{t('extAgent.tokenDesc')}</div>
        <div style={{ display: 'grid', gap: 10 }}>
          <div>
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 4 }}>{t('extAgent.tokenName')}</div>
            <Input placeholder={t('extAgent.tokenName')} value={tokenName} maxLength={100} onChange={e => setTokenName(e.target.value)} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 4 }}>{t('extAgent.expiresAt')}</div>
            <Space.Compact style={{ width: '100%' }}>
              <InputNumber min={0} max={90} value={tokenDays} onChange={v => setTokenDays(Number(v ?? 0))}
                style={{ flex: 1 }} />
              <Input value={t('extAgent.days')} readOnly style={{ width: 56, textAlign: 'center', background: '#F8FAFC' }} />
            </Space.Compact>
            <div style={{ fontSize: 11.5, color: tokenDays === 0 ? '#D46B08' : '#94A3B8', marginTop: 4 }}>
              {tokenDays === 0 ? t('extAgent.neverExpiresSelected') : t('extAgent.expiresHint')}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 4 }}>{t('extAgent.legalEntity')}</div>
            <Select allowClear placeholder={t('extAgent.allEntities')} value={tokenEntity} onChange={setTokenEntity}
              style={{ width: '100%' }}
              options={(config?.legalEntityIds ?? []).map(id => ({ value: id, label: id.slice(0, 8) }))} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 4 }}>{t('extAgent.allScopes')}</div>
            <Select mode="multiple" allowClear placeholder={t('extAgent.allScopes')} value={tokenScopes} onChange={setTokenScopes}
              style={{ width: '100%' }}
              options={(config?.grantablePermissions ?? []).map(code => ({ value: code, label: code }))} />
          </div>
        </div>
      </Modal>
    </Drawer>
  );
}
