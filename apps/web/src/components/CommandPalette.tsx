import { FileSearchOutlined } from '@ant-design/icons';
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

/**
 * 全局命令面板（Ctrl/⌘ + K）：搜索当前用户有权访问的业务数据（服务端按权限与数据范围裁剪）
 * 与已授权的页面入口。↑↓ 选择，回车跳转，Esc 关闭。
 */
export function CommandPalette({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: PalettePage[] }) {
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
    if (!q) return [];
    const pageRows: Row[] = pages
      .filter((p) => p.label.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))
      .slice(0, 5)
      .map((p) => ({ key: `page:${p.path}`, title: p.label, subtitle: p.path, tag: '页面', link: p.path }));
    const hitRows: Row[] = (result.data?.groups ?? []).flatMap((g) =>
      g.items.map((h) => ({ key: `${h.kind}:${h.id}`, title: h.title, subtitle: h.subtitle, tag: h.kindLabel, link: h.link })),
    );
    return [...pageRows, ...hitRows];
  }, [keyword, pages, result.data]);
  useEffect(() => setActive(0), [rows.length]);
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
    <Modal open={open} onCancel={onClose} footer={null} closable={false} width={640} destroyOnHidden styles={{ body: { padding: 0 } }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #EEF2F7' }}>
        <Input
          autoFocus
          variant="borderless"
          size="large"
          prefix={<FileSearchOutlined style={{ color: '#94A3B8' }} />}
          placeholder="搜索订单、客户、供应商、物料、发票，或跳转页面…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          allowClear
        />
      </div>
      <div style={{ maxHeight: 420, overflowY: 'auto', padding: 8 }}>
        {!showResult ? (
          <div style={{ padding: '26px 16px', color: '#94A3B8', fontSize: 13, lineHeight: 1.8 }}>
            输入关键字开始搜索。结果只显示你有权限查看的数据；按 <kbd>↑</kbd> <kbd>↓</kbd> 选择，回车跳转，Esc 关闭。
          </div>
        ) : result.isFetching && !result.data ? (
          <div style={{ padding: 32, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : rows.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={result.isFetching ? '搜索中…' : `没有找到与「${keyword}」匹配的结果`}
            style={{ padding: '20px 0' }}
          />
        ) : (
          rows.map((row, i) => (
            <div
              key={row.key}
              id={`nx-palette-${i}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(row)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 10px',
                borderRadius: 8,
                cursor: 'pointer',
                background: i === active ? '#EEF1FF' : undefined,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.title}</div>
                <div style={{ fontSize: 12, color: '#94A3B8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {row.subtitle}
                </div>
              </div>
              <Tag bordered={false} style={{ margin: 0 }}>{row.tag}</Tag>
            </div>
          ))
        )}
      </div>
      <div
        style={{
          padding: '8px 16px',
          borderTop: '1px solid #EEF2F7',
          display: 'flex',
          justifyContent: 'space-between',
          color: '#94A3B8',
          fontSize: 12,
        }}
      >
        <span>Ctrl / ⌘ + K 打开 · Esc 关闭</span>
        <span>{result.data ? `共 ${result.data.total} 条业务结果` : ''}</span>
      </div>
    </Modal>
  );
}
