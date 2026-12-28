import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Empty, Modal, Popconfirm, Select, Space, Spin, Tag, Typography } from 'antd';
import { CopyOutlined, LinkOutlined, StopOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, chatApi, type AiConversationShare } from '../../services/api';

const { Text } = Typography;

function shareLink(token: string): string {
  return `${window.location.origin}/ai/share/${encodeURIComponent(token)}`;
}

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { hour12: false });
}

export function ShareModal({ open, onClose, conversationId, onCopy }: {
  open: boolean;
  onClose: () => void;
  conversationId: string | null;
  onCopy: (text: string) => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [expires, setExpires] = useState<number>(7);

  const sharesQuery = useQuery({
    queryKey: ['ai', 'chat', 'shares', conversationId],
    queryFn: () => chatApi.listShares(conversationId!),
    enabled: open && Boolean(conversationId),
  });
  const items = sharesQuery.data?.items ?? [];

  const invalidate = () => qc.invalidateQueries({ queryKey: ['ai', 'chat', 'shares', conversationId] });

  const create = useMutation({
    mutationFn: () => chatApi.createShare(conversationId!, { expiresInDays: expires > 0 ? expires : null }),
    onSuccess: async (share) => {
      message.success(t('ai.share.created'));
      await invalidate();
      onCopy(shareLink(share.token));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.share.createFailed')),
  });

  const revoke = useMutation({
    mutationFn: (shareId: string) => chatApi.revokeShare(shareId),
    onSuccess: async () => {
      message.success(t('ai.share.revokedDone'));
      await invalidate();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.share.createFailed')),
  });

  const statusTag = (share: AiConversationShare) => {
    if (share.revokedAt) return <Tag bordered={false} color="default" style={{ margin: 0 }}>{t('ai.share.revoked')}</Tag>;
    if (share.expired) return <Tag bordered={false} color="orange" style={{ margin: 0 }}>{t('ai.share.expired')}</Tag>;
    return <Tag bordered={false} color="green" style={{ margin: 0 }}>{t('ai.share.active')}</Tag>;
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={680}
      title={<Space><LinkOutlined />{t('ai.share.title')}</Space>}
      destroyOnHidden
    >
      <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 12 }}>{t('ai.share.desc')}</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
        <Select
          size="small"
          value={expires}
          style={{ width: 180 }}
          onChange={setExpires}
          options={[
            { value: 7, label: t('ai.share.expiresDays', { days: 7 }) },
            { value: 30, label: t('ai.share.expiresDays', { days: 30 }) },
            { value: 0, label: t('ai.share.expiresNever') },
          ]}
        />
        <Button
          type="primary"
          size="small"
          icon={<LinkOutlined />}
          loading={create.isPending}
          disabled={!conversationId}
          onClick={() => create.mutate()}
        >
          {t('ai.share.create')}
        </Button>
        <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.share.linkHint')}</Text>
      </div>

      {sharesQuery.isLoading ? (
        <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
      ) : items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.share.noShares')} />
      ) : (
        <div className="nx-ai-share-list">
          {items.map((share) => (
            <div key={share.id} className="nx-ai-share-item">
              <div className="nx-ai-share-item-head">
                {statusTag(share)}
                <span className="nx-ai-share-item-link" title={shareLink(share.token)}>{shareLink(share.token)}</span>
              </div>
              <div className="nx-ai-share-item-meta">
                <span>{t('ai.share.createdAt')}：{formatDateTime(share.createdAt)}</span>
                <span>{t('ai.share.expiresAt')}：{share.expiresAt ? formatDateTime(share.expiresAt) : t('ai.share.neverExpire')}</span>
                <span className="num">{t('ai.share.views', { n: share.viewCount })}</span>
              </div>
              <div className="nx-ai-share-item-actions">
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  disabled={!share.active}
                  onClick={() => onCopy(shareLink(share.token))}
                >
                  {t('ai.share.copyLink')}
                </Button>
                {share.active && (
                  <Popconfirm
                    title={t('ai.share.revokeConfirm')}
                    okText={t('common.confirm')}
                    cancelText={t('common.cancel')}
                    onConfirm={() => revoke.mutate(share.id)}
                  >
                    <Button size="small" danger icon={<StopOutlined />} loading={revoke.isPending && revoke.variables === share.id}>
                      {t('ai.share.revoke')}
                    </Button>
                  </Popconfirm>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
