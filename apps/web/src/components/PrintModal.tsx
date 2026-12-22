import { useI18n } from '../i18n';
import { PrinterOutlined } from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, App, Button, Modal, Select, Space, Spin } from 'antd';
import { useMemo, useState } from 'react';
import {
  ApiError, printApi,
  type DocumentEntityType, type PrintTemplateItem, type RenderedDocument,
} from '../services/api';

function PrintPreview({ template, doc }: { template: PrintTemplateItem; doc: RenderedDocument }) {
  const { t, locale } = useI18n();
  const cfg = template.config;
  const columns = cfg.lineColumns ?? [];
  return (
    <div id="nx-print-area" className="nx-print-area">
      <div style={{ textAlign: 'center', marginBottom: 8 }}>
        {cfg.companyName && (
          <div style={{ fontSize: 13, letterSpacing: 2, color: '#334155' }}>{cfg.companyName}</div>
        )}
        <div style={{ fontSize: 22, fontWeight: 700, margin: '6px 0' }}>{cfg.title || template.name}</div>
        <div style={{ fontSize: 12, color: '#64748B' }}>{t('print.docNo')}{doc.entityNo}</div>
      </div>
      <div className="nx-print-grid">
        {(cfg.headerFields ?? []).map((f) => (
          <div key={f.field} className="nx-print-field">
            <span>{f.label}：</span>
            <b>{doc.data[f.field] ?? ''}</b>
          </div>
        ))}
      </div>
      <table className="nx-print-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.field} style={{ textAlign: col.align ?? 'left' }}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line, idx) => (
            <tr key={idx}>
              {columns.map((col) => (
                <td key={col.field} style={{ textAlign: col.align ?? 'left' }}>{line[col.field] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {(cfg.footerFields ?? []).length > 0 && (
        <div className="nx-print-grid" style={{ marginTop: 10 }}>
          {(cfg.footerFields ?? []).map((f) => (
            <div key={f.field} className="nx-print-field">
              <span>{f.label}：</span>
              <b>{doc.data[f.field] ?? ''}</b>
            </div>
          ))}
        </div>
      )}
      {cfg.note && (
        <div style={{ marginTop: 12, fontSize: 12, color: '#475569', whiteSpace: 'pre-wrap' }}>{cfg.note}</div>
      )}
      <div style={{ marginTop: 18, fontSize: 11, color: '#94A3B8', textAlign: 'right' }}>
        {t('print.previewTime')}{new Date().toLocaleString(locale, { hour12: false })}
      </div>
    </div>
  );
}

export function PrintModal({
  entityType,
  entityId,
  onClose,
}: {
  entityType: DocumentEntityType;
  entityId: string;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const templates = useQuery({
    queryKey: ['print', 'templates', entityType],
    queryFn: () => printApi.templates(entityType),
  });
  const render = useQuery({
    queryKey: ['print', 'render', entityType, entityId],
    queryFn: () => printApi.render(entityType, entityId),
  });
  const [selected, setSelected] = useState<string>('default');
  const list = templates.data?.items ?? [];
  const template = useMemo(() => {
    if (selected !== 'default') {
      const hit = list.find((t) => t.id === selected);
      if (hit) return hit;
    }
    return list.find((t) => t.isSystem) ?? list[0];
  }, [list, selected]);

  const record = useMutation({
    mutationFn: () => {
      if (!template || !render.data) throw new Error(t('print.notReady'));
      return printApi.record({
        entityType,
        entityId,
        templateId: template.id,
        templateName: template.name,
      });
    },
    onSuccess: () => {
      window.print();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('print.recordFailed')),
  });

  const error = templates.error ?? render.error;

  return (
    <Modal
      open
      title={`${t('print.title')}${render.data ? ` · ${render.data.entityNo}` : ''}`}
      width={920}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      {error ? (
        <Alert type="error" showIcon message={error instanceof ApiError ? error.message : t('print.loadFailed')} />
      ) : (
        <Spin spinning={templates.isLoading || render.isLoading}>
          <Space style={{ marginBottom: 12 }} wrap>
            <span>{t('print.template')}</span>
            <Select
              style={{ width: 280 }}
              value={template ? (template.id ?? 'default') : 'default'}
              onChange={setSelected}
              options={list.map((item) => ({
                value: item.id ?? 'default',
                label: `${item.name}${item.isSystem ? t('print.system') : ''}`,
              }))}
            />
            <Button
              type="primary"
              icon={<PrinterOutlined />}
              loading={record.isPending}
              disabled={!template || !render.data}
              onClick={() => record.mutate()}
            >
              {t('print.print')}
            </Button>
          </Space>
          {template && render.data && <PrintPreview template={template} doc={render.data} />}
        </Spin>
      )}
    </Modal>
  );
}
