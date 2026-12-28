import { useI18n } from '../../i18n';
import {
  ApiOutlined, ArrowLeftOutlined, DeleteOutlined, EditOutlined, FolderOutlined, LinkOutlined, PlusOutlined, ReloadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Spin, Switch, Tag, Typography,
} from 'antd';
import { useState } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile';
import {
  ApiError, ragApi,
  type FeishuDiscoverNode, type FeishuDiscoverResult, type FeishuDiscoverSpace,
  type KbConnector, type KbConnectorSyncResult, type RagSpace,
} from '../../services/api';
import { formatTime, splitAcl } from './shared';

const { Text } = Typography;

function splitTags(raw: unknown): string[] {
  return (typeof raw === 'string' ? raw : '').split(/[,，]+/).map(s => s.trim()).filter(Boolean).slice(0, 20);
}

function syncTone(status: string | null | undefined): string {
  if (status === 'FAILED') return 'red';
  if (status === 'PARTIAL') return 'orange';
  if (status === 'SYNCED' || status === 'SUCCESS') return 'green';
  return 'default';
}

function ConnectorModal({ item, spaces, onClose }: { item: KbConnector | null; spaces: RagSpace[]; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const isMobile = useIsMobile(768);
  const [form] = Form.useForm();
  const [browse, setBrowse] = useState<{
    spaces: FeishuDiscoverSpace[];
    nodes: FeishuDiscoverNode[];
    wikiSpaceId: string;
    hasMore: boolean;
    path: { token: string; title: string }[];
  }>({
    spaces: [], nodes: [], wikiSpaceId: item?.wikiSpaceId ?? '', hasMore: false, path: [],
  });
  const watchedRoot = Form.useWatch('rootNodeToken', form) as string | undefined;

  const discover = useMutation({
    mutationFn: (body: { wikiSpaceId?: string; parentNodeToken?: string }) =>
      ragApi.discoverConnector(item!.id, body),
    onSuccess: (res: FeishuDiscoverResult, vars) => {
      setBrowse(prev => {
        if (vars.parentNodeToken) {
          return {
            spaces: prev.spaces, nodes: res.nodes,
            wikiSpaceId: res.wikiSpaceId ?? prev.wikiSpaceId, hasMore: res.hasMore, path: prev.path,
          };
        }
        return {
          spaces: res.spaces.length ? res.spaces : prev.spaces, nodes: res.nodes,
          wikiSpaceId: res.wikiSpaceId ?? vars.wikiSpaceId ?? '', hasMore: res.hasMore, path: [],
        };
      });
      const resolved = res.wikiSpaceId ?? vars.wikiSpaceId;
      if (resolved) form.setFieldValue('wikiSpaceId', resolved);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.rag.connector.discoverFailed')),
  });
  const feishuSpaceName = (id: string) => browse.spaces.find(space => space.spaceId === id)?.name ?? id;
  const loadSpaces = () => discover.mutate({});
  const openSpace = (spaceId: string) => {
    setBrowse(prev => ({ ...prev, wikiSpaceId: spaceId, nodes: [], hasMore: false, path: [] }));
    form.setFieldValue('wikiSpaceId', spaceId);
    discover.mutate({ wikiSpaceId: spaceId });
  };
  const enterNode = (node: FeishuDiscoverNode) => {
    if (!browse.wikiSpaceId) return;
    setBrowse(prev => ({
      ...prev, nodes: [], hasMore: false, path: [...prev.path, { token: node.nodeToken, title: node.title }],
    }));
    discover.mutate({ wikiSpaceId: browse.wikiSpaceId, parentNodeToken: node.nodeToken });
  };
  const backParent = () => {
    if (!browse.wikiSpaceId || !browse.path.length) return;
    const nextPath = browse.path.slice(0, -1);
    const parentToken = nextPath[nextPath.length - 1]?.token;
    setBrowse(prev => ({ ...prev, nodes: [], hasMore: false, path: nextPath }));
    discover.mutate(parentToken
      ? { wikiSpaceId: browse.wikiSpaceId, parentNodeToken: parentToken }
      : { wikiSpaceId: browse.wikiSpaceId });
  };
  const pickRoot = (title: string, nodeToken: string) => {
    form.setFieldValue('rootNodeToken', nodeToken);
    message.success(t('ai.rag.connector.rootSelected', { title: title || nodeToken }));
  };

  const save = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const payload = {
        name: String(values.name ?? '').trim(),
        spaceId: String(values.spaceId ?? ''),
        appId: String(values.appId ?? '').trim(),
        ...(values.appSecret ? { appSecret: String(values.appSecret).trim() } : {}),
        wikiSpaceId: values.wikiSpaceId ? String(values.wikiSpaceId).trim() : null,
        rootNodeToken: values.rootNodeToken ? String(values.rootNodeToken).trim() : null,
        category: values.category ? String(values.category).trim() : 'general',
        tags: splitTags(values.tags),
        acl: splitAcl(values.acl),
        syncIntervalMinutes: Number(values.syncIntervalMinutes ?? 360),
        maxDocuments: Number(values.maxDocuments ?? 200),
        enabled: values.enabled !== false,
      };
      return item ? ragApi.updateConnector(item.id, payload) : ragApi.createConnector(payload);
    },
    onSuccess: async () => {
      message.success(t('ai.rag.connector.saved'));
      await qc.invalidateQueries({ queryKey: ['ai', 'rag', 'connectors'] });
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const initial = item
    ? {
        name: item.name, spaceId: item.spaceId, appId: item.appId, appSecret: '',
        wikiSpaceId: item.wikiSpaceId ?? '', rootNodeToken: item.rootNodeToken ?? '',
        category: item.category, tags: (item.tags ?? []).join(', '), acl: (item.acl ?? []).join(', '),
        syncIntervalMinutes: item.syncIntervalMinutes, maxDocuments: item.maxDocuments, enabled: item.enabled,
      }
    : {
        name: '', spaceId: spaces[0]?.id ?? '', appId: '', appSecret: '',
        wikiSpaceId: '', rootNodeToken: '', category: 'general', tags: '', acl: '',
        syncIntervalMinutes: 360, maxDocuments: 200, enabled: true,
      };
  const cols = { display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))', gap: 12 } as const;

  return (
    <Modal
      open
      title={t(item ? 'ai.rag.connector.edit' : 'ai.rag.connector.add')}
      width={isMobile ? '100%' : 680}
      style={{ top: isMobile ? 8 : 48 }}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" initialValues={initial} onFinish={(v) => save.mutate(v)}>
        <Form.Item label={t('ai.rag.connector.name')} name="name" rules={[{ required: true }]}>
          <Input maxLength={120} placeholder={t('ai.rag.connector.namePlaceholder')} />
        </Form.Item>
        <Form.Item label={t('ai.rag.connector.targetSpace')} name="spaceId" rules={[{ required: true }]}>
          <Select options={spaces.map(s => ({ value: s.id, label: `${s.name}（${s.documents}）` }))} />
        </Form.Item>
        <div style={cols}>
          <Form.Item label={t('ai.rag.connector.appId')} name="appId" rules={[{ required: true }]}>
            <Input maxLength={120} placeholder={t('ai.rag.connector.appIdPlaceholder')} />
          </Form.Item>
          <Form.Item
            label={t('ai.rag.connector.appSecret')}
            name="appSecret"
            rules={item ? [] : [{ required: true, min: 6 }]}
            extra={item ? t('ai.rag.connector.appSecretKeep') : t('ai.rag.connector.secretNote')}
          >
            <Input.Password maxLength={500} autoComplete="new-password" placeholder={t('ai.rag.connector.appSecretPlaceholder')} />
          </Form.Item>
        </div>
        <div style={cols}>
          <Form.Item label={t('ai.rag.connector.wikiSpaceId')} name="wikiSpaceId" extra={t('ai.rag.connector.wikiSpaceIdHint')}>
            <Input maxLength={200} placeholder="6897xxxx" />
          </Form.Item>
          <Form.Item label={t('ai.rag.connector.rootNodeToken')} name="rootNodeToken" extra={t('ai.rag.connector.rootNodeHint')}>
            <Input maxLength={200} placeholder="wikcnxxxx" />
          </Form.Item>
        </div>
        {item ? (
          <div style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px', marginBottom: 16, background: '#F8FAFC' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <Text strong style={{ fontSize: 13 }}>{t('ai.rag.connector.browse')}</Text>
              <Space wrap size={6}>
                <Button
                  size="small"
                  onClick={loadSpaces}
                  loading={discover.isPending && !discover.variables?.wikiSpaceId && !discover.variables?.parentNodeToken}
                >
                  {t('ai.rag.connector.loadSpaces')}
                </Button>
                <Button size="small" onClick={() => form.setFieldValue('rootNodeToken', '')} disabled={!watchedRoot}>
                  {t('ai.rag.connector.clearRoot')}
                </Button>
              </Space>
            </div>
            <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{t('ai.rag.connector.browseHint')}</div>
            {browse.spaces.length > 0 && (
              <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {browse.spaces.map(space => (
                  <Button
                    key={space.spaceId}
                    size="small"
                    type={browse.wikiSpaceId === space.spaceId ? 'primary' : 'default'}
                    disabled={discover.isPending}
                    onClick={() => openSpace(space.spaceId)}
                  >
                    {space.name}
                  </Button>
                ))}
              </div>
            )}
            {browse.wikiSpaceId && (
              <div style={{ marginTop: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, color: '#475569' }}>
                  {browse.path.length > 0 && (
                    <Button size="small" type="text" icon={<ArrowLeftOutlined />} disabled={discover.isPending} onClick={backParent}>
                      {t('ai.rag.connector.backParent')}
                    </Button>
                  )}
                  <span>
                    {t('ai.rag.connector.currentPath')}：{feishuSpaceName(browse.wikiSpaceId)}
                    {' / '}
                    {browse.path.length ? browse.path.map(p => p.title || p.token).join(' / ') : t('ai.rag.connector.rootLevel')}
                  </span>
                </div>
                {discover.isPending ? (
                  <div style={{ padding: '8px 0' }}><Spin size="small" /></div>
                ) : browse.nodes.length === 0 ? (
                  <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.rag.connector.noNodes')}</Text>
                ) : (
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {browse.nodes.map(node => (
                      <div
                        key={node.nodeToken}
                        style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                          background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8, padding: '6px 8px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                          <FolderOutlined style={{ color: '#64748B' }} />
                          <span style={{ fontSize: 13, wordBreak: 'break-all' }}>{node.title || node.nodeToken}</span>
                          <Tag bordered={false} color={node.objType === 'docx' ? 'blue' : 'default'} style={{ margin: 0, fontSize: 11 }}>
                            {node.objType || 'unknown'}
                          </Tag>
                          {node.objType !== 'docx' && (
                            <span style={{ fontSize: 11, color: '#94A3B8' }}>{t('ai.rag.connector.nonDocx')}</span>
                          )}
                          {node.hasChild && (
                            <span style={{ fontSize: 11, color: '#94A3B8' }}>{t('ai.rag.connector.hasChildren')}</span>
                          )}
                        </div>
                        <Space size={4}>
                          {node.objType === 'docx' && node.objToken && (
                            <Button
                              size="small"
                              type={watchedRoot === node.nodeToken ? 'primary' : 'default'}
                              onClick={() => pickRoot(node.title, node.nodeToken)}
                            >
                              {t('ai.rag.connector.setAsRoot')}
                            </Button>
                          )}
                          {node.hasChild && (
                            <Button size="small" onClick={() => enterNode(node)}>{t('ai.rag.connector.enterChildren')}</Button>
                          )}
                        </Space>
                      </div>
                    ))}
                    {browse.hasMore && (
                      <span style={{ fontSize: 11, color: '#94A3B8' }}>{t('ai.rag.connector.moreNodes')}</span>
                    )}
                  </div>
                )}
              </div>
            )}
            {!browse.spaces.length && !browse.wikiSpaceId && !discover.isPending && (
              <div style={{ marginTop: 6, fontSize: 12, color: '#94A3B8' }}>{t('ai.rag.connector.browseStart')}</div>
            )}
          </div>
        ) : (
          <Alert type="info" showIcon message={t('ai.rag.connector.browseSaveFirst')} style={{ marginBottom: 16 }} />
        )}
        <div style={cols}>
          <Form.Item label={t('ai.rag.connector.category')} name="category">
            <Input maxLength={60} placeholder="general" />
          </Form.Item>
          <Form.Item label={t('ai.rag.connector.tags')} name="tags">
            <Input maxLength={400} placeholder={t('ai.rag.connector.tagsPlaceholder')} />
          </Form.Item>
        </div>
        <div style={cols}>
          <Form.Item label={t('ai.rag.connector.interval')} name="syncIntervalMinutes" extra={t('ai.rag.connector.intervalHint')}>
            <InputNumber min={0} max={10080} step={60} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label={t('ai.rag.connector.maxDocuments')} name="maxDocuments">
            <InputNumber min={1} max={500} style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item label={t('ai.rag.connector.acl')} name="acl" extra={t('ai.rag.connector.aclPlaceholder')}>
          <Input maxLength={1000} placeholder="admin, finance" />
        </Form.Item>
        <Form.Item label={t('ai.rag.connector.enabled')} name="enabled" valuePropName="checked">
          <Switch />
        </Form.Item>
        <Space wrap>
          <Button type="primary" htmlType="submit" loading={save.isPending}>{t('common.save')}</Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
        </Space>
      </Form>
    </Modal>
  );
}

export function ConnectorDrawer({ spaces, onClose }: { spaces: RagSpace[]; onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const isMobile = useIsMobile(768);
  const [editing, setEditing] = useState<{ open: boolean; item: KbConnector | null }>({ open: false, item: null });
  const [busy, setBusy] = useState<{ action: 'test' | 'sync' | null; id: string | null }>({ action: null, id: null });

  const list = useQuery({ queryKey: ['ai', 'rag', 'connectors'], queryFn: ragApi.connectors });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['ai', 'rag', 'connectors'] });
  const invalidateData = async () => {
    await Promise.all([
      invalidate(),
      qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
    ]);
  };

  const test = useMutation({
    mutationFn: (id: string) => ragApi.testConnector(id),
    onMutate: (id) => setBusy({ action: 'test', id }),
    onSettled: () => setBusy({ action: null, id: null }),
    onSuccess: async (res) => {
      if (res.ok) message.success(res.status || t('ai.rag.connector.testDone', { n: res.spaces }));
      else message.error(res.status || t('ai.rag.connector.testFailed'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const sync = useMutation({
    mutationFn: (id: string) => ragApi.syncConnector(id),
    onMutate: (id) => setBusy({ action: 'sync', id }),
    onSettled: () => setBusy({ action: null, id: null }),
    onSuccess: async (res: KbConnectorSyncResult) => {
      if (res.status === 'FAILED' || (res.failed > 0 && res.created + res.updated + res.unchanged === 0)) {
        message.error(res.error || t('ai.rag.connector.syncFailed'));
      } else if (res.failed > 0) {
        message.warning(t('ai.rag.connector.partialFailed', { n: res.failed }));
      } else {
        message.success(t('ai.rag.connector.syncDone', {
          created: res.created, updated: res.updated, unchanged: res.unchanged, skipped: res.skipped,
        }));
      }
      await invalidateData();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => ragApi.deleteConnector(id),
    onSuccess: async () => {
      message.success(t('ai.rag.connector.deleted'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const spaceName = (id: string) => spaces.find(s => s.id === id)?.name ?? id;
  const items = list.data ?? [];

  return (
    <Drawer
      open
      title={(
        <Space size={8}>
          <ApiOutlined />
          <span>{t('ai.rag.connector.title')}</span>
        </Space>
      )}
      placement="right"
      width={isMobile ? '100vw' : 'min(880px, 94vw)'}
      onClose={onClose}
      extra={(
        <Button type="primary" size="small" icon={<PlusOutlined />} disabled={!spaces.length}
          onClick={() => setEditing({ open: true, item: null })}>
          {t('ai.rag.connector.add')}
        </Button>
      )}
    >
      <Alert type="info" showIcon message={t('ai.rag.connector.lead')} style={{ marginBottom: 12 }} />
      {!spaces.length && (
        <Alert type="warning" showIcon message={t('ai.rag.connector.noSpace')} style={{ marginBottom: 12 }} />
      )}
      {list.isLoading ? (
        <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
      ) : !items.length ? (
        <div style={{ textAlign: 'center', padding: '28px 0' }}>
          <Text type="secondary">{t('ai.rag.connector.empty')}</Text>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((item) => {
            const testing = busy.action === 'test' && busy.id === item.id;
            const syncing = busy.action === 'sync' && busy.id === item.id;
            return (
              <div key={item.id} style={{ border: '1px solid #E2E8F0', borderRadius: 12, padding: '12px 14px', background: '#fff' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                  <Space wrap size={6}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{item.name}</span>
                    <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>{t('ai.rag.connector.providerFeishu')}</Tag>
                    <Tag bordered={false} color={item.enabled ? 'green' : 'default'} style={{ margin: 0 }}>
                      {t(item.enabled ? 'ai.rag.connector.enabled' : 'ai.rag.connector.disabled')}
                    </Tag>
                    <Tag bordered={false} color={item.hasSecret ? 'cyan' : 'red'} style={{ margin: 0 }}>
                      {t(item.hasSecret ? 'ai.rag.connector.hasSecret' : 'ai.rag.connector.noSecret')}
                    </Tag>
                  </Space>
                  <Space wrap size={4}>
                    <Button size="small" icon={<LinkOutlined />} loading={testing}
                      onClick={() => test.mutate(item.id)}>
                      {t('ai.rag.connector.test')}
                    </Button>
                    <Popconfirm
                      title={t('ai.rag.connector.syncConfirm', { name: spaceName(item.spaceId) })}
                      okText={t('ai.rag.connector.sync')}
                      cancelText={t('common.cancel')}
                      onConfirm={() => sync.mutate(item.id)}
                    >
                      <Button size="small" type="primary" ghost icon={<ReloadOutlined />} loading={syncing}>
                        {t('ai.rag.connector.sync')}
                      </Button>
                    </Popconfirm>
                    <Button size="small" icon={<EditOutlined />} onClick={() => setEditing({ open: true, item })}>
                      {t('common.edit')}
                    </Button>
                    <Popconfirm
                      title={t('ai.rag.connector.deleteConfirm')}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      onConfirm={() => remove.mutate(item.id)}
                    >
                      <Button size="small" danger icon={<DeleteOutlined />}>{t('common.delete')}</Button>
                    </Popconfirm>
                  </Space>
                </div>
                <div style={{ marginTop: 8, fontSize: 12, color: '#475569', display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
                  <span>{t('ai.rag.connector.targetSpace')}：{spaceName(item.spaceId)}</span>
                  <span>App ID：{item.appId}</span>
                  {item.wikiSpaceId && <span>wiki_space_id：{item.wikiSpaceId}</span>}
                  <span>{t('ai.rag.connector.docCount')}：{item.documentCount}</span>
                  <span>{t('ai.rag.connector.intervalShort')}：{item.syncIntervalMinutes ? t('ai.rag.connector.minutes', { n: item.syncIntervalMinutes }) : t('ai.rag.syncManualOnly')}</span>
                </div>
                <div style={{ marginTop: 6, fontSize: 12, color: '#64748B', display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
                  <span>{t('ai.rag.connector.lastSync')}：{item.lastSyncedAt ? formatTime(item.lastSyncedAt) : t('ai.rag.connector.neverSynced')}</span>
                  {item.lastSyncStatus && (
                    <Tag bordered={false} color={syncTone(item.lastSyncStatus)} style={{ margin: 0, fontSize: 11 }}>
                      {item.lastSyncStatus}
                    </Tag>
                  )}
                  <span>{t('ai.rag.connector.nextSync')}：{item.nextSyncAt ? formatTime(item.nextSyncAt) : t('ai.rag.syncManualOnly')}</span>
                  <span>
                    {t('ai.rag.connector.lastTest')}：{item.lastTestAt ? `${formatTime(item.lastTestAt)} · ${item.lastTestStatus ?? ''}` : t('ai.rag.connector.neverTested')}
                  </span>
                </div>
                {item.lastSyncError && (
                  <Alert type="error" showIcon message={`${t('ai.rag.connector.error')}：${item.lastSyncError}`}
                    style={{ marginTop: 8, padding: '4px 10px', fontSize: 12 }} />
                )}
              </div>
            );
          })}
        </div>
      )}
      {editing.open && (
        <ConnectorModal item={editing.item} spaces={spaces} onClose={() => setEditing({ open: false, item: null })} />
      )}
    </Drawer>
  );
}
