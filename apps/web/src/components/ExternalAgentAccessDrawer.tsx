import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Button, Card, Checkbox, Divider, Drawer, Input, InputNumber, Popconfirm, Select, Space, Steps,
  Switch, Table, Tag, Tooltip, Typography, message,
} from 'antd';
import {
  CheckOutlined, CopyOutlined, KeyOutlined, SafetyCertificateOutlined, SettingOutlined, ThunderboltOutlined, ToolOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { aiApi, type ExternalAccessToken, type ExternalAccessConfig } from '../services/api';

interface Props {
  open: boolean;
  onClose: () => void;
}

const cardStyle = { marginBottom: 14, borderRadius: 10, borderColor: '#E9EEF5' };

function CodeBlock({ label, code, copyLabel, onCopy }: { label: string; code: string; copyLabel: string; onCopy: (text: string) => void }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>{label}</span>
        <Button size="small" type="text" icon={<CopyOutlined />} onClick={() => onCopy(code)}>{copyLabel}</Button>
      </div>
      <pre style={{
        margin: 0, padding: '10px 12px', borderRadius: 8, border: '1px solid #EEF2F7',
        background: '#F8FAFC', fontSize: 11.5, lineHeight: 1.55, color: '#334155',
        whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      }}>{code}</pre>
    </div>
  );
}

function SectionCard({ icon, title, extra, children }: { icon: ReactNode; title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <Card
      size="small"
      style={cardStyle}
      title={<Space size={7}><span style={{ color: '#1677FF', display: 'inline-flex' }}>{icon}</span><span style={{ fontSize: 13.5, fontWeight: 600 }}>{title}</span></Space>}
      extra={extra}
    >
      {children}
    </Card>
  );
}

export function ExternalAgentAccessDrawer({ open, onClose }: Props) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [toolNames, setToolNames] = useState<string[] | null>(null);
  const [tokenName, setTokenName] = useState('');
  const [tokenDays, setTokenDays] = useState<number>(7);
  const [tokenEntity, setTokenEntity] = useState<string | undefined>(undefined);
  const [tokenScopes, setTokenScopes] = useState<string[]>([]);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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

  const safeTools = (config?.availableTools ?? []).filter(x => x.risk === 'safe');
  const writeTools = (config?.availableTools ?? []).filter(x => x.risk !== 'safe');
  const activeTokens = (tokenQuery.data ?? []).filter(x => !x.revokedAt);
  const firstActiveToken = activeTokens[0];
  const readyToken = issuedToken ?? firstActiveToken?.tokenPrefix ?? tokenPlaceholder;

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

  const toolsHint = (config?.blockedTools?.length ?? 0) > 0
    ? `${t('extAgent.blockedHint')} ${config!.blockedTools.map(b => b.name).join('、')}`
    : t('extAgent.toolsHint');

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={780}
      title={<Space size={8}><ThunderboltOutlined style={{ color: '#1677FF' }} /><span>{t('extAgent.title')}</span></Space>}
      styles={{ body: { background: '#FAFBFD', padding: '16px 20px 28px' } }}
    >
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
        background: '#FFFFFF', border: '1px solid #E9EEF5', borderRadius: 10, marginBottom: 14,
      }}>
        <Tag color={config?.enabled ? 'green' : 'default'} style={{ margin: 0 }}>{config?.enabled ? t('extAgent.enabled') : t('extAgent.disabled')}</Tag>
        <span style={{ fontSize: 12.5, color: '#64748B' }}>{t('extAgent.intro')}</span>
        <Tooltip title={t('extAgent.desc')}>
          <SafetyCertificateOutlined style={{ color: '#94A3B8', marginLeft: 'auto' }} />
        </Tooltip>
      </div>

      <Steps
        size="small"
        current={config?.enabled ? (activeTokens.length ? 2 : 1) : 0}
        items={[
          { title: t('extAgent.step1') },
          { title: t('extAgent.step2') },
          { title: t('extAgent.step3') },
        ]}
        style={{ marginBottom: 16 }}
      />

      <SectionCard
        icon={<ThunderboltOutlined />}
        title={t('extAgent.quickStart')}
        extra={<Button size="small" type="primary" ghost icon={copiedKey === 'mcp' ? <CheckOutlined /> : <CopyOutlined />}
          onClick={() => void copy(mcpConfig, 'mcp')}>{t('extAgent.copyMcp')}</Button>}
      >
        <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>{t('extAgent.quickStartDesc')}</div>
        <CodeBlock label={t('extAgent.mcpConfigLabel')} code={mcpConfig} copyLabel={t('extAgent.copy')} onCopy={(v) => void copy(v, 'mcp')} />
        <CodeBlock label={t('extAgent.cliLabel')} code={cliList} copyLabel={t('extAgent.copy')} onCopy={(v) => void copy(v, 'cli')} />
        <CodeBlock label={t('extAgent.testLabel')} code={testCall} copyLabel={t('extAgent.copy')} onCopy={(v) => void copy(v, 'curl')} />
        <div style={{ fontSize: 11.5, color: '#94A3B8' }}>
          {t('extAgent.protocolHint', { endpoint })}
        </div>
      </SectionCard>

      <SectionCard icon={<SettingOutlined />} title={t('extAgent.configTitle')}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', alignItems: 'center' }}>
          <Space size={8}>
            <Switch checked={config?.enabled ?? false} onChange={v => saveMutation.mutate({ enabled: v })} />
            <span style={{ fontSize: 12.5 }}>{t('extAgent.enable')}</span>
          </Space>
          <Space size={8}>
            <span style={{ fontSize: 12.5, color: '#475569' }}>{t('extAgent.rateLimit')}</span>
            <InputNumber size="small" min={1} max={120} value={config?.rateLimitPerMinute ?? 30}
              onChange={v => saveMutation.mutate({ rateLimitPerMinute: Number(v ?? 30) })} />
          </Space>
          <Space size={8}>
            <Switch checked={config?.requireConfirmForAll ?? false} onChange={v => saveMutation.mutate({ requireConfirmForAll: v })} />
            <span style={{ fontSize: 12.5 }}>{t('extAgent.requireConfirmAll')}</span>
          </Space>
        </div>
      </SectionCard>

      <SectionCard
        icon={<ToolOutlined />}
        title={t('extAgent.toolsTitle')}
        extra={<Checkbox
          checked={selected.length > 0 && selected.length === (config?.availableTools.length ?? 0)}
          indeterminate={selected.length > 0 && selected.length < (config?.availableTools.length ?? 0)}
          onChange={e => setToolNames(e.target.checked ? (config?.availableTools ?? []).map(x => x.name) : [])}
        >{t('extAgent.selectAll')}</Checkbox>}
      >
        <Alert type="info" showIcon style={{ marginBottom: 10, padding: '6px 10px' }} message={toolsHint} />
        {(config?.blockedTools?.length ?? 0) > 0 && (
          <Alert type="warning" showIcon style={{ marginBottom: 10 }} message={t('extAgent.blockedHint')}
            description={config!.blockedTools.map(b => `${b.name}：${b.reason}`).join('；')} />
        )}
        <Checkbox.Group value={selected} onChange={v => setToolNames(v.map(String))} style={{ width: '100%' }}>
          {[
            { label: t('extAgent.safeTools'), items: safeTools },
            { label: t('extAgent.writeTools'), items: writeTools },
          ].filter(group => group.items.length).map(group => (
            <div key={group.label} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 11.5, color: '#94A3B8', marginBottom: 6, fontWeight: 600 }}>{group.label}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 6 }}>
                {group.items.map(tool => (
                  <div key={tool.name} style={{
                    padding: '7px 10px', border: '1px solid #EDF1F7', borderRadius: 7,
                    background: '#FFFFFF', display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <Checkbox value={tool.name}>
                      <span style={{ fontSize: 12.5 }}>{tool.title}</span>
                    </Checkbox>
                    {tool.risk !== 'safe' && <Tag color="orange" bordered={false} style={{ margin: 0 }}>{t('extAgent.confirmRequired')}</Tag>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </Checkbox.Group>
        <Divider style={{ margin: '8px 0 10px' }} />
        <Space>
          <Button size="small" type="primary" loading={saveMutation.isPending} onClick={() => saveMutation.mutate({ toolNames: selected })}>
            {t('common.save')}
          </Button>
          {toolNames !== null && <Button size="small" onClick={() => setToolNames(null)}>{t('common.cancel')}</Button>}
          <span style={{ fontSize: 11.5, color: '#94A3B8' }}>{t('extAgent.selectedCount', { n: selected.length })}</span>
        </Space>
      </SectionCard>

      <SectionCard icon={<KeyOutlined />} title={t('extAgent.tokenTitle')}>
        <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>{t('extAgent.tokenDesc')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 10 }}>
          <Input placeholder={t('extAgent.tokenName')} value={tokenName} maxLength={100} onChange={e => setTokenName(e.target.value)} />
          <InputNumber
            min={0} max={90} value={tokenDays} onChange={v => setTokenDays(Number(v ?? 0))}
            addonAfter={t('extAgent.days')} style={{ width: '100%' }}
          />
          <Select
            allowClear placeholder={t('extAgent.allEntities')} value={tokenEntity} onChange={setTokenEntity}
            style={{ width: '100%' }}
            options={(config?.legalEntityIds ?? []).map(id => ({ value: id, label: id.slice(0, 8) }))}
          />
          <Select
            mode="multiple" allowClear placeholder={t('extAgent.allScopes')} value={tokenScopes} onChange={setTokenScopes}
            style={{ width: '100%' }}
            options={(config?.grantablePermissions ?? []).map(code => ({ value: code, label: code }))}
          />
        </div>
        <div style={{ fontSize: 11.5, color: tokenDays === 0 ? '#D46B08' : '#94A3B8', marginBottom: 10 }}>
          {tokenDays === 0 ? t('extAgent.neverExpiresSelected') : t('extAgent.expiresHint')}
        </div>
        <Space wrap style={{ marginBottom: 10 }}>
          <Button type="primary" loading={tokenMutation.isPending} disabled={!tokenName.trim()}
            onClick={() => tokenMutation.mutate({
              name: tokenName.trim(),
              expiresAt: tokenDays === 0 ? 0 : dayjs().add(tokenDays, 'day').toISOString(),
              legalEntityId: tokenEntity ?? null,
              scopes: tokenScopes.length ? tokenScopes : null,
            })}>
            {t('extAgent.createToken')}
          </Button>
          {issuedToken && (
            <Button icon={<CopyOutlined />} onClick={() => void copy(issuedToken, 'token')}>{t('extAgent.copyToken')}</Button>
          )}
        </Space>
        {issuedToken && (
          <Alert type="warning" showIcon style={{ marginBottom: 12 }}
            message={t('extAgent.tokenOnce')}
            description={<code style={{ wordBreak: 'break-all' }}>{issuedToken}</code>} />
        )}
        <Table<ExternalAccessToken>
          size="small" rowKey="id" pagination={false}
          dataSource={tokenQuery.data ?? []}
          columns={[
            { title: t('extAgent.tokenName'), dataIndex: 'name', width: 130 },
            { title: t('extAgent.tokenPrefix'), dataIndex: 'tokenPrefix', render: (v: string) => <code>{v}…</code> },
            {
              title: t('extAgent.expiresAt'), dataIndex: 'neverExpires', width: 130,
              render: (never: boolean, row) => never
                ? <Tag color="gold" bordered={false}>{t('extAgent.neverExpires')}</Tag>
                : row.expiresAt ? dayjs(row.expiresAt).format('YYYY-MM-DD') : '-',
            },
            {
              title: t('extAgent.status'), dataIndex: 'revokedAt', width: 80,
              render: (v: string | null) => v
                ? <Tag color="default" bordered={false}>{t('extAgent.revoked')}</Tag>
                : <Tag color="green" bordered={false}>{t('extAgent.active')}</Tag>,
            },
            {
              title: t('common.action'), key: 'action', width: 130,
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
      </SectionCard>

      <Typography.Paragraph type="secondary" style={{ fontSize: 11.5, margin: '10px 0 0' }}>
        {t('extAgent.footer')}
      </Typography.Paragraph>
    </Drawer>
  );
}
