import { useI18n } from '../i18n';
import { ArrowRightOutlined, CompassOutlined, FileSearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Empty, Input, Modal, Spin, Tag } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { searchApi } from '../services/api';

export interface PalettePage {
  path: string;
  label: string;
}

interface Row {
  key: string;
  title: string;
  subtitle: string;
  tag: string;
  link: string;
}

export function CommandPalette({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: PalettePage[] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [keyword, setKeyword] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(text.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    if (open) {
      setText('');
      setKeyword('');
      setActive(0);
    }
  }, [open]);

  const result = useQuery({
    queryKey: ['search', keyword],
    queryFn: () => searchApi.query(keyword),
    enabled: open && keyword.length >= 1,
    staleTime: 0,
    retry: false,
  });

  const rows = useMemo<Row[]>(() => {
    const q = keyword.toLowerCase();
    if (!q) {
      return pages.slice(0, 8).map((p) => ({
        key: `quick:${p.path}`,
        title: p.label,
        subtitle: p.path,
        tag: t('palette.tagShortcut'),
        link: p.path,
      }));
    }
    const pageRows: Row[] = pages
      .filter((p) => p.label.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))
      .slice(0, 5)
      .map((p) => ({ key: `page:${p.path}`, title: p.label, subtitle: p.path, tag: t('palette.tagPage'), link: p.path }));
    const hitRows: Row[] = (result.data?.groups ?? []).flatMap((g) =>
      g.items.map((h) => ({ key: `${h.kind}:${h.id}`, title: h.title, subtitle: h.subtitle, tag: h.kindLabel, link: h.link })),
    );
    return [...pageRows, ...hitRows];
  }, [keyword, pages, result.data]);

  useEffect(() => setActive(0), [rows.length, keyword]);
  useEffect(() => {
    document.getElementById(`nx-palette-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    navigate(row.link);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, Math.max(rows.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(rows[active]);
    }
  };

  const showResult = keyword.length >= 1;
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={660}
      destroyOnHidden
      rootClassName="nx-palette-modal"
      styles={{ body: { padding: 0 } }}
    >
      <div style={{ padding: '14px 18px', borderBottom: '1px solid #EEF2F7', background: '#FAFCFF' }}>
        <Input
          autoFocus
          variant="borderless"
          size="large"
          prefix={<FileSearchOutlined style={{ color: '#4F46E5', fontSize: 17 }} />}
          placeholder={t('palette.placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          allowClear
        />
      </div>
      <div style={{ maxHeight: 420, overflowY: 'auto', padding: 10 }}>
        {showResult && result.isFetching && !result.data ? (
          <div style={{ padding: 36, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : rows.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={result.isFetching ? t('palette.searching') : t('palette.noResult', { keyword })}
            style={{ padding: '24px 0' }}
          />
        ) : (
          <>
            {!showResult && (
              <div
                style={{
                  padding: '4px 12px 8px',
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  color: '#94A3B8',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <CompassOutlined />
                {t('palette.authorizedPages')}
              </div>
            )}
            {rows.map((row, i) => (
              <div
                key={row.key}
                id={`nx-palette-${i}`}
                className={`nx-palette-row${i === active ? ' is-active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(row)}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: i === active ? 600 : 500,
                      color: '#0F172A',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {row.title}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: '#94A3B8',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {row.subtitle}
                  </div>
                </div>
                <Tag
                  bordered={false}
                  style={{
                    margin: 0,
                    background: i === active ? '#EEF2FF' : '#F1F5F9',
                    color: i === active ? '#4338CA' : '#475569',
                  }}
                >
                  {row.tag}
                </Tag>
                {i === active && <ArrowRightOutlined style={{ fontSize: 12, color: '#4F46E5' }} />}
              </div>
            ))}
          </>
        )}
      </div>
      <div
        style={{
          padding: '10px 18px',
          borderTop: '1px solid #EEF2F7',
          background: '#FAFCFF',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          color: '#94A3B8',
          fontSize: 12,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span className="nx-kbd">↑</span>
          <span className="nx-kbd">↓</span>
          {t('palette.select')}
          <span className="nx-kbd">Enter</span>
          {t('palette.jump')}
          <span className="nx-kbd">Esc</span>
          {t('palette.close')}
        </span>
        <span>{showResult && result.data ? t('palette.total', { n: result.data.total }) : t('palette.permissionOnly')}</span>
      </div>
    </Modal>
  );
}
