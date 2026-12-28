import { useI18n } from '../../i18n';
import {
  ApiOutlined, AppstoreOutlined, BookOutlined, CloudUploadOutlined, DeleteOutlined, EditOutlined, ExperimentOutlined,
  FileSearchOutlined, HistoryOutlined, ImportOutlined, LinkOutlined, PlusOutlined, ReloadOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Button, Card, Empty, Input, Popconfirm, Result, Select, Space, Switch, Table, Tag,
} from 'antd';
import { useMemo, useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { useIsMobile } from '../../hooks/useIsMobile';
import { usePermissions } from '../../hooks/usePermissions';
import { ApiError, ragApi, type RagDocument, type RagSpace } from '../../services/api';
import { KB_KIND_COLOR, formatBytes, formatTime } from './shared';
import {
  BatchMoveModal, BatchTagsModal, DocModal, EvalModal, ImportModal, SearchModal, SpaceModal, SyncLogDrawer,
  UploadModal, UrlModal, type DocModalTarget,
} from './KnowledgeModals';
import { DocDetailDrawer } from './DocDetailDrawer';
import { ConnectorDrawer } from './ConnectorDrawer';

export function KnowledgeWorkspace() {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const isMobile = useIsMobile(1024);
  const { me, can } = usePermissions();
  const canManage = can(PERMISSIONS.AI_CONFIG_MANAGE);
  const canView = canManage;

  const [spaceId, setSpaceId] = useState('');
  const [keyword, setKeyword] = useState('');
  const [searchText, setSearchText] = useState('');
  const [kind, setKind] = useState('');
  const [source, setSource] = useState('all');
  const [categoryInput, setCategoryInput] = useState('');
  const [category, setCategory] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [tag, setTag] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const [spaceModal, setSpaceModal] = useState<{ open: boolean; item: RagSpace | null }>({ open: false, item: null });
  const [docModal, setDocModal] = useState<{ open: boolean; item: DocModalTarget | null }>({ open: false, item: null });
  const [uploadOpen, setUploadOpen] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [connectorOpen, setConnectorOpen] = useState(false);
  const [batchMoveOpen, setBatchMoveOpen] = useState(false);
  const [batchTagsOpen, setBatchTagsOpen] = useState(false);
  const [detailDocId, setDetailDocId] = useState<string | null>(null);

  const spacesQuery = useQuery({ queryKey: ['ai', 'rag', 'spaces'], queryFn: ragApi.spaces, enabled: canView });
  const docsQuery = useQuery({
    queryKey: ['ai', 'rag', 'documents', spaceId, keyword, kind, source, category, tag, page],
    queryFn: () => ragApi.documents({
      spaceId: spaceId || undefined,
      keyword: keyword || undefined,
      kind: kind || undefined,
      source: source === 'all' ? undefined : source,
      category: category || undefined,
      tag: tag || undefined,
      page,
      size: pageSize,
    }),
    enabled: canView,
  });
  const spaces = spacesQuery.data ?? [];
  const currentSpace = useMemo(() => spaces.find(s => s.id === spaceId) ?? null, [spaces, spaceId]);
  const totalDocs = useMemo(() => spaces.reduce((acc, s) => acc + s.documents, 0), [spaces]);

  const invalidateDocs = () => qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] });
  const invalidateSpaces = () => qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] });
  const invalidateAll = async () => {
    await Promise.all([invalidateDocs(), invalidateSpaces()]);
  };

  const selectSpace = (id: string) => {
    setSpaceId(id);
    setPage(1);
    setSelectedKeys([]);
  };
  const applyFilter = () => {
    setCategory(categoryInput.trim());
    setTag(tagInput.trim());
    setPage(1);
    setSelectedKeys([]);
  };

  const toggleDoc = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => ragApi.updateDocument(id, { enabled }),
    onSuccess: invalidateDocs,
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const removeDoc = useMutation({
    mutationFn: (id: string) => ragApi.deleteDocument(id),
    onSuccess: async (_res, id) => {
      message.success(t('ai.rag.docDeleted'));
      setSelectedKeys(keys => keys.filter(k => k !== id));
      await invalidateAll();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const removeSpace = useMutation({
    mutationFn: (id: string) => ragApi.deleteSpace(id),
    onSuccess: async () => {
      message.success(t('ai.rag.spaceDeleted'));
      setSpaceId('');
      setPage(1);
      setSelectedKeys([]);
      await invalidateAll();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const reindexSpace = useMutation({
    mutationFn: (id: string) => ragApi.reindexSpace(id),
    onSuccess: async (res) => {
      message.success(t('ai.rag.reindexed', { documents: res.documents, chunks: res.chunks }));
      await invalidateAll();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const batch = useMutation({
    mutationFn: (body: Parameters<typeof ragApi.batchDocuments>[0]) => ragApi.batchDocuments(body),
    onSuccess: async (res, body) => {
      message.success(t('ai.rag.batchDone', { n: res.affected }));
      setSelectedKeys([]);
      if (body.action === 'delete') setPage(1);
      await invalidateAll();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  if (me.isLoading) return null;
  if (!canView) return <Result status="403" title={t('kb.noPermission')} />;

  const renderSpaceList = () => (
    <>
      <button
        type="button"
        className={`nx-kb-space-item${spaceId === '' ? ' is-active' : ''}`}
        onClick={() => selectSpace('')}
      >
        <span className="nx-kb-space-icon"><AppstoreOutlined /></span>
        <span className="nx-kb-space-meta">
          <span className="nx-kb-space-name">{t('ai.rag.spaceAll')}</span>
          <span className="nx-kb-space-sub">
            {t('kb.spaceTotal', { n: spaces.length })} · {t('kb.docTotalShort', { n: totalDocs })}
          </span>
        </span>
      </button>
      {spaces.map((s) => (
        <button
          key={s.id}
          type="button"
          className={`nx-kb-space-item${spaceId === s.id ? ' is-active' : ''}${s.enabled ? '' : ' is-disabled'}`}
          onClick={() => selectSpace(s.id)}
        >
          <span className="nx-kb-space-icon"><BookOutlined /></span>
          <span className="nx-kb-space-meta">
            <span className="nx-kb-space-name">
              {s.name}
              {s.reindexRequired && <span className="nx-kb-space-warn" title={t('ai.rag.reindexRequired')} />}
            </span>
            <span className="nx-kb-space-sub">{t('kb.docsUnit', { n: s.documents })} · {s.embeddingModel}</span>
          </span>
        </button>
      ))}
    </>
  );

  return (
    <div className="nx-kb">
      {!isMobile && (
        <aside className="nx-kb-side">
          <div className="nx-kb-side-head">
            <span className="nx-kb-side-title">{t('kb.spacesTitle')}</span>
            {canManage && (
              <Button
                size="small"
                type="text"
                icon={<PlusOutlined />}
                onClick={() => setSpaceModal({ open: true, item: null })}
              >
                {t('ai.rag.spaceAdd')}
              </Button>
            )}
          </div>
          <div className="nx-kb-space-list">{renderSpaceList()}</div>
          {currentSpace && (
            <div className="nx-kb-space-info">
              <div className="nx-kb-space-info-title">{currentSpace.name}</div>
              {currentSpace.description && <div className="nx-kb-space-info-desc">{currentSpace.description}</div>}
              <div className="nx-kb-space-info-row">
                <span>{t('ai.rag.embeddingModel')}</span>
                <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>
                  {currentSpace.embeddingModel} · {currentSpace.embeddingDim}d
                </Tag>
              </div>
              <div className="nx-kb-space-info-row">
                <span>{t('ai.rag.chunkSize')}</span>
                <span className="num">{currentSpace.chunkSize} / {currentSpace.chunkOverlap}</span>
              </div>
              {currentSpace.reindexRequired && (
                <Alert
                  type="warning"
                  showIcon
                  message={t('ai.rag.reindexRequired')}
                  style={{ padding: '6px 10px', fontSize: 12 }}
                />
              )}
              {canManage && (
                <Space wrap size={6}>
                  <Button size="small" icon={<EditOutlined />} onClick={() => setSpaceModal({ open: true, item: currentSpace })}>
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    loading={reindexSpace.isPending}
                    onClick={() => reindexSpace.mutate(currentSpace.id)}
                  >
                    {t('ai.rag.reindex')}
                  </Button>
                  <Popconfirm
                    title={t('ai.rag.spaceDeleteConfirm')}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    onConfirm={() => removeSpace.mutate(currentSpace.id)}
                  >
                    <Button size="small" danger icon={<DeleteOutlined />}>{t('common.delete')}</Button>
                  </Popconfirm>
                </Space>
              )}
            </div>
          )}
        </aside>
      )}

      <div className="nx-kb-main">
        {!canManage && <Alert type="info" showIcon message={t('ai.rag.manageDenied')} style={{ marginBottom: 10 }} />}
        {isMobile && (
          <div className="nx-kb-spaces-strip">
            {renderSpaceList()}
            {canManage && (
              <Button size="small" icon={<PlusOutlined />} onClick={() => setSpaceModal({ open: true, item: null })}>
                {t('ai.rag.spaceAdd')}
              </Button>
            )}
          </div>
        )}
        {isMobile && currentSpace && (
          <div className="nx-kb-mobile-info">
            <div className="nx-kb-space-info-title">{currentSpace.name}</div>
            {currentSpace.description && <div className="nx-kb-space-info-desc">{currentSpace.description}</div>}
            <div className="nx-kb-space-info-row">
              <span>{t('ai.rag.embeddingModel')}</span>
              <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>
                {currentSpace.embeddingModel} · {currentSpace.embeddingDim}d
              </Tag>
            </div>
            <div className="nx-kb-space-info-row">
              <span>{t('ai.rag.chunkSize')}</span>
              <span className="num">{currentSpace.chunkSize} / {currentSpace.chunkOverlap}</span>
            </div>
            {currentSpace.reindexRequired && (
              <Alert
                type="warning"
                showIcon
                message={t('ai.rag.reindexRequired')}
                style={{ padding: '6px 10px', fontSize: 12 }}
              />
            )}
            {canManage && (
              <Space wrap size={6}>
                <Button size="small" icon={<EditOutlined />} onClick={() => setSpaceModal({ open: true, item: currentSpace })}>
                  {t('common.edit')}
                </Button>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={reindexSpace.isPending}
                  onClick={() => reindexSpace.mutate(currentSpace.id)}
                >
                  {t('ai.rag.reindex')}
                </Button>
                <Popconfirm
                  title={t('ai.rag.spaceDeleteConfirm')}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  onConfirm={() => removeSpace.mutate(currentSpace.id)}
                >
                  <Button size="small" danger icon={<DeleteOutlined />}>{t('common.delete')}</Button>
                </Popconfirm>
              </Space>
            )}
          </div>
        )}

        <div className="nx-kb-toolbar">
          <Space wrap size={8}>
            <Input.Search
              allowClear
              style={{ width: 230 }}
              placeholder={t('ai.rag.searchPlaceholder')}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onSearch={(value) => { setKeyword(value.trim()); setPage(1); setSelectedKeys([]); }}
            />
            <Select
              allowClear
              style={{ width: 126 }}
              value={kind || undefined}
              placeholder={t('ai.rag.filterKind')}
              onChange={(value) => { setKind(value ?? ''); setPage(1); setSelectedKeys([]); }}
              options={[
                { value: 'doc', label: t('ai.rag.kind.doc') },
                { value: 'qa', label: t('ai.rag.kind.qa') },
                { value: 'file', label: t('ai.rag.kind.file') },
                { value: 'url', label: t('ai.rag.kind.url') },
              ]}
            />
            <Select
              style={{ width: 132 }}
              value={source}
              placeholder={t('ai.rag.filterSource')}
              onChange={(value) => { setSource(value); setPage(1); setSelectedKeys([]); }}
              options={[
                { value: 'all', label: t('ai.rag.sourceAll') },
                { value: 'external', label: t('ai.rag.sourceExternal') },
                { value: 'local', label: t('ai.rag.sourceLocal') },
              ]}
            />
            <Input
              allowClear
              style={{ width: 126 }}
              placeholder={t('ai.rag.filterCategory')}
              value={categoryInput}
              onChange={(e) => {
                setCategoryInput(e.target.value);
                if (!e.target.value) { setCategory(''); setPage(1); }
              }}
              onPressEnter={applyFilter}
              onBlur={applyFilter}
            />
            <Input
              allowClear
              style={{ width: 126 }}
              placeholder={t('ai.rag.filterTag')}
              value={tagInput}
              onChange={(e) => {
                setTagInput(e.target.value);
                if (!e.target.value) { setTag(''); setPage(1); }
              }}
              onPressEnter={applyFilter}
              onBlur={applyFilter}
            />
          </Space>
          <Space wrap size={8}>
            <Button icon={<FileSearchOutlined />} onClick={() => setSearchOpen(true)}>{t('ai.rag.searchTitle')}</Button>
            {canManage && (
              <Button icon={<ExperimentOutlined />} onClick={() => setEvalOpen(true)}>{t('ai.rag.evalTitle')}</Button>
            )}
            {canManage && (
              <Button icon={<HistoryOutlined />} onClick={() => setSyncOpen(true)}>{t('ai.rag.syncLog')}</Button>
            )}
            {canManage && (
              <Button icon={<ApiOutlined />} disabled={!spaces.length} onClick={() => setConnectorOpen(true)}>
                {t('ai.rag.connector.btn')}
              </Button>
            )}
            {canManage && (
              <Button icon={<ImportOutlined />} disabled={!spaces.length} onClick={() => setImportOpen(true)}>
                {t('ai.rag.importBtn')}
              </Button>
            )}
            {canManage && (
              <Button icon={<LinkOutlined />} disabled={!spaces.length} onClick={() => setUrlOpen(true)}>
                {t('ai.rag.urlAdd')}
              </Button>
            )}
            {canManage && (
              <Button icon={<CloudUploadOutlined />} disabled={!spaces.length} onClick={() => setUploadOpen(true)}>
                {t('ai.rag.docUpload')}
              </Button>
            )}
            {canManage && (
              <Button type="primary" icon={<PlusOutlined />} disabled={!spaces.length}
                onClick={() => setDocModal({ open: true, item: null })}>
                {t('ai.rag.docAdd')}
              </Button>
            )}
          </Space>
        </div>

        {selectedKeys.length > 0 && (
          <div className="nx-kb-batch-bar">
            <span className="nx-kb-batch-count">{t('kb.batchSelected', { n: selectedKeys.length })}</span>
            <Space wrap size={6}>
              <Button size="small" onClick={() => batch.mutate({ action: 'enable', ids: selectedKeys })}>
                {t('kb.batchEnable')}
              </Button>
              <Button size="small" onClick={() => batch.mutate({ action: 'disable', ids: selectedKeys })}>
                {t('kb.batchDisable')}
              </Button>
              <Button size="small" onClick={() => setBatchMoveOpen(true)}>{t('kb.batchMove')}</Button>
              <Button size="small" onClick={() => setBatchTagsOpen(true)}>{t('kb.batchTags')}</Button>
              <Button
                size="small"
                loading={batch.isPending && batch.variables?.action === 'reindex'}
                onClick={() => batch.mutate({ action: 'reindex', ids: selectedKeys })}
              >
                {t('ai.rag.reindex')}
              </Button>
              <Popconfirm
                title={t('kb.batchDeleteConfirm', { n: selectedKeys.length })}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                onConfirm={() => batch.mutate({ action: 'delete', ids: selectedKeys })}
              >
                <Button size="small" danger>{t('common.delete')}</Button>
              </Popconfirm>
              <Button size="small" type="text" onClick={() => setSelectedKeys([])}>{t('kb.batchClear')}</Button>
            </Space>
          </div>
        )}

        {!spacesQuery.isLoading && !spaces.length ? (
          <Card className="nx-kb-empty">
            <Empty description={t('kb.emptySpaces')}>
              {canManage && (
                <Button type="primary" icon={<PlusOutlined />} onClick={() => setSpaceModal({ open: true, item: null })}>
                  {t('ai.rag.spaceAdd')}
                </Button>
              )}
            </Empty>
          </Card>
        ) : (
          <Table<RagDocument>
            className="nx-table nx-kb-table"
            size="small"
            rowKey="id"
            loading={docsQuery.isLoading}
            dataSource={docsQuery.data?.items ?? []}
            scroll={{ x: 'max-content' }}
            rowSelection={canManage ? {
              selectedRowKeys: selectedKeys,
              onChange: (keys) => setSelectedKeys(keys as string[]),
            } : undefined}
            pagination={{
              current: page,
              pageSize,
              total: docsQuery.data?.total ?? 0,
              showSizeChanger: false,
              onChange: (next) => { setPage(next); setSelectedKeys([]); },
              showTotal: (total) => t('ai.rag.total', { total }),
            }}
            columns={[
              {
                title: t('ai.rag.docTitle'),
                dataIndex: 'title',
                width: 300,
                render: (v: string, r) => (
                  <div>
                    <button type="button" className="nx-kb-doc-title" onClick={() => setDetailDocId(r.id)}>{v}</button>
                    <div className="nx-kb-doc-sub">
                      <span>{r.sourceName ?? r.sourceType}</span>
                      {r.fileSize ? <span> · {formatBytes(r.fileSize)}</span> : null}
                      {r.kind === 'qa' && r.qaCount ? <span> · {t('kb.qaCount', { n: r.qaCount })}</span> : null}
                    </div>
                    {r.tags?.length ? (
                      <div className="nx-kb-doc-tags">
                        {r.tags.slice(0, 4).map(tagName => (
                          <Tag key={tagName} bordered={false} color="geekblue" style={{ margin: 0, fontSize: 11 }}>
                            #{tagName}
                          </Tag>
                        ))}
                        {r.tags.length > 4 && <span className="nx-kb-doc-sub">+{r.tags.length - 4}</span>}
                      </div>
                    ) : null}
                  </div>
                ),
              },
              {
                title: t('ai.rag.docKind'),
                dataIndex: 'kind',
                width: 84,
                render: (v: string) => (
                  <Tag bordered={false} color={KB_KIND_COLOR[v] ?? 'default'} style={{ margin: 0 }}>
                    {t(`ai.rag.kind.${v}`)}
                  </Tag>
                ),
              },
              {
                title: t('ai.rag.docCategory'),
                dataIndex: 'category',
                width: 110,
                render: (v: string) => <Tag bordered={false} style={{ margin: 0 }}>{v}</Tag>,
              },
              {
                title: t('ai.rag.docChunks'),
                dataIndex: 'chunkCount',
                width: 84,
                render: (v: number) => <span className="num">{v}</span>,
              },
              {
                title: t('ai.rag.docVersion'),
                dataIndex: 'activeVersion',
                width: 72,
                render: (v: number) => <span className="num">v{v}</span>,
              },
              {
                title: t('ai.rag.docEnabled'),
                dataIndex: 'enabled',
                width: 84,
                render: (v: boolean, r) => (
                  <Switch
                    size="small"
                    checked={v}
                    disabled={!canManage}
                    onChange={(enabled) => toggleDoc.mutate({ id: r.id, enabled })}
                  />
                ),
              },
              {
                title: t('ai.rag.syncStatus'),
                key: 'sync',
                width: 112,
                render: (_, r) => {
                  if (r.kind !== 'url') return <span className="nx-kb-muted">—</span>;
                  if (!r.lastSyncStatus) return <Tag bordered={false} style={{ margin: 0 }}>{t('kb.syncPending')}</Tag>;
                  const tone = r.lastSyncStatus === 'FAILED' ? 'red' : r.lastSyncStatus === 'SYNCED' ? 'green' : 'blue';
                  return <Tag bordered={false} color={tone} style={{ margin: 0 }}>{r.lastSyncStatus}</Tag>;
                },
              },
              {
                title: t('ai.rag.syncTime'),
                dataIndex: 'updatedAt',
                width: 165,
                render: (v: string) => (
                  <span className="num" style={{ fontSize: 12, color: '#64748B' }}>{formatTime(v)}</span>
                ),
              },
              {
                title: t('common.actions'),
                width: 190,
                fixed: 'right',
                render: (_, r) => (
                  <Space size={0}>
                    <Button size="small" type="link" onClick={() => setDetailDocId(r.id)}>{t('kb.detail')}</Button>
                    {canManage && (
                      <Button size="small" type="link" onClick={() => setDocModal({ open: true, item: r })}>
                        {t('common.edit')}
                      </Button>
                    )}
                    {canManage && (
                      <Popconfirm
                        title={t('ai.rag.docDeleteConfirm')}
                        okText={t('common.confirm')}
                        cancelText={t('common.cancel')}
                        onConfirm={() => removeDoc.mutate(r.id)}
                      >
                        <Button size="small" type="link" danger>{t('common.delete')}</Button>
                      </Popconfirm>
                    )}
                  </Space>
                ),
              },
            ]}
          />
        )}
      </div>

      {spaceModal.open && (
        <SpaceModal item={spaceModal.item} onClose={() => setSpaceModal({ open: false, item: null })} />
      )}
      {docModal.open && (
        <DocModal
          item={docModal.item}
          defaultSpaceId={spaceId || undefined}
          spaces={spaces}
          onClose={() => setDocModal({ open: false, item: null })}
        />
      )}
      {uploadOpen && <UploadModal defaultSpaceId={spaceId || undefined} spaces={spaces} onClose={() => setUploadOpen(false)} />}
      {urlOpen && <UrlModal defaultSpaceId={spaceId || undefined} spaces={spaces} onClose={() => setUrlOpen(false)} />}
      {importOpen && <ImportModal defaultSpaceId={spaceId || undefined} spaces={spaces} onClose={() => setImportOpen(false)} />}
      {searchOpen && <SearchModal defaultSpaceId={spaceId || undefined} spaces={spaces} onClose={() => setSearchOpen(false)} />}
      {evalOpen && <EvalModal onClose={() => setEvalOpen(false)} />}
      {syncOpen && <SyncLogDrawer spaceId={spaceId || undefined} spaces={spaces} onClose={() => setSyncOpen(false)} />}
      {connectorOpen && <ConnectorDrawer spaces={spaces} onClose={() => setConnectorOpen(false)} />}
      {batchMoveOpen && (
        <BatchMoveModal
          ids={selectedKeys}
          spaces={spaces}
          onClose={() => { setBatchMoveOpen(false); setSelectedKeys([]); }}
        />
      )}
      {batchTagsOpen && (
        <BatchTagsModal
          ids={selectedKeys}
          onClose={() => { setBatchTagsOpen(false); setSelectedKeys([]); }}
        />
      )}
      {detailDocId && (
        <DocDetailDrawer
          docId={detailDocId}
          canManage={canManage}
          onClose={() => setDetailDocId(null)}
          onChanged={() => { void invalidateDocs(); }}
        />
      )}
    </div>
  );
}
