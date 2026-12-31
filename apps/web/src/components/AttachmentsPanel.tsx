import { DeleteOutlined, EyeOutlined, PaperClipOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Drawer, Empty, Modal, Popconfirm, Space, Table, Typography } from 'antd';
import { useRef, useState } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import { usePermissions } from '../hooks/usePermissions';
import { useI18n } from '../i18n';
import { ApiError, attachmentApi, type AttachmentEntityType, type AttachmentItem } from '../services/api';

function sizeText(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
export const PDF_MIME = 'application/pdf';

export function canPreviewAttachment(mimeType: string | null | undefined): boolean {
  return previewKind(mimeType) !== null;
}

export function AttachmentPreviewModal({ item, onClose }: { item: AttachmentItem | null; onClose: () => void }) {
  const { t } = useI18n();
  if (!item) return null;
  const kind = previewKind(item.mimeType);
  return (
    <Modal
      open
      onCancel={onClose}
      title={`${t('attachments.previewTitle')} · ${item.fileName}`}
      width={880}
      footer={<a href={attachmentApi.downloadUrl(item.id)}>{t('attachments.download')}</a>}
      destroyOnHidden
    >
      {kind === 'image' ? (
        <div style={{ textAlign: 'center', background: '#F8FAFC', padding: 12, borderRadius: 8 }}>
          <img
            src={attachmentApi.downloadUrl(item.id, true)}
            alt={item.fileName}
            style={{ maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain' }}
          />
        </div>
      ) : kind === 'pdf' ? (
        <iframe
          src={attachmentApi.downloadUrl(item.id, true)}
          title={item.fileName}
          style={{ width: '100%', height: '65vh', border: '1px solid #E9EEF5', borderRadius: 8 }}
        />
      ) : (
        <Typography.Text type="secondary">{t('attachments.previewUnsupported')}</Typography.Text>
      )}
    </Modal>
  );
}

function previewKind(mimeType: string | null | undefined): 'image' | 'pdf' | null {
  const mime = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (IMAGE_MIMES.has(mime)) return 'image';
  if (mime === PDF_MIME) return 'pdf';
  return null;
}

/** 抽屉形态的附件面板：供扩展业务 / 主数据等列表行快捷打开。 */
export function AttachmentDrawer({
  title,
  entityType,
  entityId,
  onClose,
}: {
  title: string;
  entityType: AttachmentEntityType;
  entityId: string;
  onClose: () => void;
}) {
  return (
    <Drawer open title={title} width={680} onClose={onClose} destroyOnHidden>
      <AttachmentsPanel entityType={entityType} entityId={entityId} />
    </Drawer>
  );
}

export function AttachmentsPanel({
  entityType,
  entityId,
}: {
  entityType: AttachmentEntityType;
  entityId: string;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERMISSIONS.ATTACHMENT_MANAGE);
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<AttachmentItem | null>(null);
  const list = useQuery({
    queryKey: ['attachments', entityType, entityId],
    queryFn: () => attachmentApi.list(entityType, entityId),
  });
  const remove = useMutation({
    mutationFn: (id: string) => attachmentApi.remove(id),
    onSuccess: async () => {
      message.success(t('attachments.deleted'));
      await qc.invalidateQueries({ queryKey: ['attachments', entityType, entityId] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('attachments.deleteFailed')),
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      message.error(t('attachments.tooLarge'));
      return;
    }
    setUploading(true);
    try {
      if (file.size > 5 * 1024 * 1024) {
        await attachmentApi.uploadMultipart(file, entityType, entityId);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error(t('attachments.readFailed')));
          reader.readAsDataURL(file);
        });
        const contentBase64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
        await attachmentApi.upload({
          entityType,
          entityId,
          fileName: file.name,
          mimeType: file.type || undefined,
          contentBase64,
        });
      }
      message.success(t('attachments.uploaded', { name: file.name }));
      await qc.invalidateQueries({ queryKey: ['attachments', entityType, entityId] });
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : err instanceof Error ? err.message : t('attachments.uploadFailed'));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Typography.Text strong><PaperClipOutlined /> {t('attachments.title')}</Typography.Text>
        <div style={{ flex: 1 }} />
        {canManage && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
              style={{ display: 'none' }}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <Button size="small" icon={<UploadOutlined />} loading={uploading} onClick={() => inputRef.current?.click()}>
              {t('attachments.upload')}
            </Button>
          </>
        )}
      </div>
      <Table<AttachmentItem>
        size="small"
        rowKey="id"
        pagination={false}
        loading={list.isLoading}
        dataSource={list.data?.items ?? []}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('attachments.empty')} /> }}
        columns={[
          {
            title: t('attachments.column.name'),
            dataIndex: 'fileName',
            render: (v: string, r) => (
              <Space size={4}>
                <a href={attachmentApi.downloadUrl(r.id)}>{v}</a>
                {previewKind(r.mimeType) && (
                  <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setPreview(r)}>
                    {t('attachments.preview')}
                  </Button>
                )}
              </Space>
            ),
          },
          { title: t('attachments.column.size'), dataIndex: 'size', width: 90, align: 'right', className: 'num', render: sizeText },
          { title: t('attachments.column.uploader'), dataIndex: 'uploadedByName', width: 100, render: (v: string | null) => v ?? '—' },
          {
            title: t('attachments.column.uploadedAt'),
            dataIndex: 'createdAt',
            width: 160,
            render: (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false }),
          },
          ...(canManage
            ? [
                {
                  title: t('common.actions'),
                  width: 70,
                  render: (_: unknown, r: AttachmentItem) => (
                    <Popconfirm title={t('attachments.deleteConfirm', { name: r.fileName })} okText={t('attachments.delete')} onConfirm={() => remove.mutate(r.id)}>
                      <Button size="small" type="link" danger icon={<DeleteOutlined />} aria-label={t('attachments.deleteAria')} />
                    </Popconfirm>
                  ),
                },
              ]
            : []),
        ]}
      />
      <AttachmentPreviewModal item={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
