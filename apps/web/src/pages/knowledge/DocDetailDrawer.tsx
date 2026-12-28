import { useI18n } from '../../i18n';
import {
  CloudDownloadOutlined, CloudUploadOutlined, DeleteOutlined, EditOutlined, ReloadOutlined, SyncOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Descriptions, Drawer, Popconfirm, Space, Spin, Table, Tabs, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile';
import { ApiError, ragApi, type RagDocumentVersion } from '../../services/api';
import { downloadBase64, formatBytes, formatTime, KB_KIND_COLOR } from './shared';
import { DocModal, ReplaceFileModal, VersionModal } from './KnowledgeModals';

const { Text } = Typography;

export function DocDetailDrawer({ docId, canManage, onClose, onChanged }: {
  docId: string;
  canManage: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const isMobile = useIsMobile();
  const [editOpen, setEditOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [viewVersion, setViewVersion] = useState<number | null>(null);

  const detail = useQuery({
    queryKey: ['ai', 'rag', 'document', docId],
    queryFn: () => ragApi.document(docId),
  });
  const versions = useQuery({
    queryKey: ['ai', 'rag', 'versions', docId],
    queryFn: () => ragApi.versions(docId),
  });

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['ai', 'rag', 'document', docId] }),
      qc.invalidateQueries({ queryKey: ['ai', 'rag', 'versions', docId] }),
      qc.invalidateQueries({ queryKey: ['ai', 'rag', 'documents'] }),
      qc.invalidateQueries({ queryKey: ['ai', 'rag', 'spaces'] }),
    ]);
    onChanged?.();
  };

  const reindex = useMutation({
    mutationFn: () => ragApi.reindexDocument(docId),
    onSuccess: async (res) => {
      message.success(t('ai.rag.reindexedDoc', { chunks: res.chunks }));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const sync = useMutation({
    mutationFn: () => ragApi.syncDocument(docId),
    onSuccess: async (res) => {
      if (res.status === 'FAILED') message.error(t('ai.rag.syncFailed', { error: res.error ?? '' }));
      else if (res.changed) message.success(t('ai.rag.syncedChanged', { version: res.version ?? '' }));
      else message.info(t('ai.rag.syncedUnchanged'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const download = useMutation({
    mutationFn: () => ragApi.downloadFile(docId),
    onSuccess: (res) => downloadBase64(res.fileName, res.mimeType, res.contentBase64),
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const remove = useMutation({
    mutationFn: () => ragApi.deleteDocument(docId),
    onSuccess: async () => {
      message.success(t('ai.rag.docDeleted'));
      await invalidate();
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });
  const restore = useMutation({
    mutationFn: (version: number) => ragApi.restoreVersion(docId, version),
    onSuccess: async (res) => {
      message.success(t('ai.rag.versionRestored', { version: res.version }));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const d = detail.data;

  return (
    <Drawer
      open
      title={d ? d.title : t('ai.rag.docDetail')}
      placement="right"
      width={isMobile ? '100%' : 780}
      onClose={onClose}
      extra={d && (
        <Space wrap size={6}>
          {canManage && (
            <Button size="small" icon={<EditOutlined />} onClick={() => setEditOpen(true)}>{t('common.edit')}</Button>
          )}
          {canManage && (
            <Button size="small" icon={<ReloadOutlined />} loading={reindex.isPending} onClick={() => reindex.mutate()}>
              {t('ai.rag.reindex')}
            </Button>
          )}
          {canManage && d.kind === 'url' && (
            <Button size="small" icon={<SyncOutlined />} loading={sync.isPending} onClick={() => sync.mutate()}>
              {t('ai.rag.syncNow')}
            </Button>
          )}
          {d.hasFile && (
            <Button size="small" icon={<CloudDownloadOutlined />} loading={download.isPending} onClick={() => download.mutate()}>
              {t('ai.rag.downloadFile')}
            </Button>
          )}
          {canManage && d.hasFile && (
            <Button size="small" icon={<CloudUploadOutlined />} onClick={() => setReplaceOpen(true)}>
              {t('ai.rag.replaceFile')}
            </Button>
          )}
          {canManage && (
            <Popconfirm title={t('ai.rag.docDeleteConfirm')} okText={t('common.confirm')} cancelText={t('common.cancel')}
              onConfirm={() => remove.mutate()}>
              <Button size="small" danger icon={<DeleteOutlined />} loading={remove.isPending}>{t('common.delete')}</Button>
            </Popconfirm>
          )}
        </Space>
      )}
    >
      {detail.isLoading || !d ? (
        <div style={{ textAlign: 'center', padding: 32 }}><Spin /></div>
      ) : (
        <>
          <div className="nx-kb-detail-head">
            <Space wrap size={6}>
              <Tag bordered={false} color={KB_KIND_COLOR[d.kind] ?? 'default'} style={{ margin: 0 }}>
                {t(`ai.rag.kind.${d.kind}`)}
              </Tag>
              <Tag bordered={false} style={{ margin: 0 }}>{d.category}</Tag>
              {(d.tags ?? []).map(tag => (
                <Tag key={tag} bordered={false} color="geekblue" style={{ margin: 0 }}>#{tag}</Tag>
              ))}
              <Tag bordered={false} color={d.enabled ? 'green' : 'default'} style={{ margin: 0 }}>
                {t(d.enabled ? 'ai.rag.docEnabled' : 'ai.rag.disabled')}
              </Tag>
              <Tag bordered={false} style={{ margin: 0 }}>v{d.activeVersion}</Tag>
            </Space>
          </div>
          <Tabs
            className="nx-subtabs"
            items={[
              {
                key: 'content',
                label: t('ai.rag.tabContent'),
                children: (
                  <Space direction="vertical" style={{ width: '100%' }} size={12}>
                    <Descriptions size="small" column={isMobile ? 1 : 2} bordered>
                      <Descriptions.Item label={t('ai.rag.docSource')}>{d.sourceName ?? d.sourceType}</Descriptions.Item>
                      <Descriptions.Item label={t('ai.rag.docChunks')}>{d.chunkCount}</Descriptions.Item>
                      <Descriptions.Item label={t('ai.rag.docVersion')}>v{d.activeVersion}</Descriptions.Item>
                      <Descriptions.Item label={t('ai.rag.docSize')}>{formatBytes(d.fileSize)}</Descriptions.Item>
                      {d.externalId && (
                        <Descriptions.Item label={t('ai.rag.docExternalId')}>{d.externalId}</Descriptions.Item>
                      )}
                      {d.fileMime && <Descriptions.Item label="MIME">{d.fileMime}</Descriptions.Item>}
                      {(d.acl ?? []).length > 0 && (
                        <Descriptions.Item label={t('ai.rag.docAcl')}>{d.acl.join(', ')}</Descriptions.Item>
                      )}
                      {d.sourceUrl && (
                        <Descriptions.Item label="URL" span={isMobile ? 1 : 2}>
                          <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all' }}>
                            {d.sourceUrl}
                          </a>
                        </Descriptions.Item>
                      )}
                      {d.kind === 'url' && (
                        <>
                          <Descriptions.Item label={t('ai.rag.syncInterval')}>
                            {d.syncIntervalMinutes > 0 ? `${d.syncIntervalMinutes} min` : t('ai.rag.syncManualOnly')}
                          </Descriptions.Item>
                          <Descriptions.Item label={t('ai.rag.syncStatus')}>
                            {d.lastSyncStatus ? (
                              <Tag bordered={false} color={
                                d.lastSyncStatus === 'SYNCED' || d.lastSyncStatus === 'UNCHANGED' ? 'green'
                                  : d.lastSyncStatus === 'FAILED' ? 'red' : 'blue'
                              } style={{ margin: 0 }}>{d.lastSyncStatus}</Tag>
                            ) : '—'}
                          </Descriptions.Item>
                          <Descriptions.Item label={t('ai.rag.lastSyncedAt')}>{formatTime(d.lastSyncedAt)}</Descriptions.Item>
                          <Descriptions.Item label={t('ai.rag.nextSyncAt')}>
                            {d.syncIntervalMinutes > 0 ? formatTime(d.nextSyncAt) : '—'}
                          </Descriptions.Item>
                        </>
                      )}
                      {d.lastSyncError && (
                        <Descriptions.Item label={t('ai.rag.lastSyncError')} span={isMobile ? 1 : 2}>
                          <Text type="danger">{d.lastSyncError}</Text>
                        </Descriptions.Item>
                      )}
                    </Descriptions>
                    {d.qa?.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {d.qa.map((pair, i) => (
                          <div key={`${pair.question}-${i}`} className="nx-kb-qa-view">
                            <div className="nx-kb-qa-view-q"><Text strong>Q{i + 1}. {pair.question}</Text></div>
                            <div className="nx-kb-qa-view-a">{pair.answer}</div>
                            {pair.variants?.length ? (
                              <div style={{ marginTop: 6 }}>
                                {pair.variants.map(v => (
                                  <Tag key={v} bordered={false} style={{ marginBottom: 4 }}>{v}</Tag>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="nx-kb-content-view">
                        {d.content || <Text type="secondary">{t('ai.rag.noContent')}</Text>}
                      </div>
                    )}
                  </Space>
                ),
              },
              {
                key: 'chunks',
                label: `${t('ai.rag.tabChunks')}（${d.chunkCount}）`,
                children: !d.chunks.length ? (
                  <Text type="secondary">{t('ai.rag.noChunks')}</Text>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {d.chunks.map((chunk) => (
                      <div key={chunk.id} className="nx-kb-chunk">
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                          <Tag bordered={false} color="blue" style={{ margin: 0 }}>#{chunk.chunkIndex + 1}</Tag>
                          {chunk.heading && <Text strong style={{ fontSize: 13 }}>{chunk.heading}</Text>}
                          <Text type="secondary" style={{ fontSize: 11 }}>{t('ai.rag.chunkTokens', { n: chunk.tokens })}</Text>
                          <Text type="secondary" style={{ fontSize: 11 }}>{chunk.embeddingModel}</Text>
                        </div>
                        <div style={{ fontSize: 12.5, color: '#334155', whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
                          {chunk.content}
                        </div>
                      </div>
                    ))}
                  </div>
                ),
              },
              {
                key: 'versions',
                label: `${t('ai.rag.tabVersions')}（${versions.data?.length ?? 0}）`,
                children: (
                  <Table<RagDocumentVersion>
                    size="small"
                    rowKey="id"
                    loading={versions.isLoading}
                    dataSource={versions.data ?? []}
                    pagination={false}
                    scroll={{ x: 620 }}
                    columns={[
                      {
                        title: t('ai.rag.docVersion'),
                        dataIndex: 'version',
                        width: 100,
                        render: (v: number, r) => (
                          <Space size={4}>
                            <span className="num">v{v}</span>
                            {r.active && (
                              <Tag bordered={false} color="green" style={{ margin: 0 }}>{t('ai.rag.versionActive')}</Tag>
                            )}
                          </Space>
                        ),
                      },
                      { title: t('ai.rag.docTitle'), dataIndex: 'title', ellipsis: true },
                      {
                        title: t('ai.rag.docNote'),
                        dataIndex: 'note',
                        width: 140,
                        ellipsis: true,
                        render: (v: string | null) => v || '—',
                      },
                      {
                        title: t('ai.rag.docSize'),
                        dataIndex: 'contentLength',
                        width: 100,
                        render: (v: number) => <span className="num">{formatBytes(v)}</span>,
                      },
                      {
                        title: t('ai.rag.syncTime'),
                        dataIndex: 'createdAt',
                        width: 165,
                        render: (v: string) => <span className="num" style={{ fontSize: 12 }}>{formatTime(v)}</span>,
                      },
                      {
                        title: t('common.actions'),
                        width: 150,
                        render: (_, r) => (
                          <Space size={0}>
                            <Button size="small" type="link" onClick={() => setViewVersion(r.version)}>
                              {t('ai.rag.versionView')}
                            </Button>
                            {canManage && !r.active && (
                              <Popconfirm
                                title={t('ai.rag.versionRestoreConfirm', { version: r.version })}
                                okText={t('common.confirm')}
                                cancelText={t('common.cancel')}
                                onConfirm={() => restore.mutate(r.version)}
                              >
                                <Button size="small" type="link">{t('ai.rag.versionRestore')}</Button>
                              </Popconfirm>
                            )}
                          </Space>
                        ),
                      },
                    ]}
                  />
                ),
              },
            ]}
          />
          {editOpen && (
            <DocModal item={d} defaultSpaceId={d.spaceId} spaces={[]} onClose={() => setEditOpen(false)} />
          )}
          {replaceOpen && (
            <ReplaceFileModal doc={{ id: d.id, label: d.sourceName ?? d.title }} onClose={() => setReplaceOpen(false)} />
          )}
          {viewVersion != null && (
            <VersionModal docId={d.id} version={viewVersion} onClose={() => setViewVersion(null)} />
          )}
        </>
      )}
    </Drawer>
  );
}
