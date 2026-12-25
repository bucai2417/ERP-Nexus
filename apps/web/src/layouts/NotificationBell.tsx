import { useI18n } from '../i18n';
import { BellOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Empty, Popover } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationApi, type NotificationItem } from '../services/api';

export function NotificationBell() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const count = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: notificationApi.unreadCount,
    refetchInterval: 30000,
  });
  const list = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => notificationApi.list({ page: 1, size: 10 }),
    enabled: open,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const markRead = useMutation({
    mutationFn: (id: string) => notificationApi.markRead(id),
    onSuccess: refresh,
  });
  const markAll = useMutation({ mutationFn: notificationApi.markAllRead, onSuccess: refresh });

  const handleItem = (item: NotificationItem) => {
    if (!item.readAt) markRead.mutate(item.id);
    setOpen(false);
    if (item.link) navigate(item.link);
  };

  const unreadCount = count.data?.count ?? 0;

  const content = (
    <div style={{ width: 356, maxWidth: 'calc(100vw - 40px)' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingBottom: 10,
          marginBottom: 6,
          borderBottom: '1px solid #EEF0F3',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 14, color: '#0F172A' }}>{t('header.notifications')}</span>
          {unreadCount > 0 && (
            <span
              className="num"
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: '1px 7px',
                borderRadius: 999,
                background: '#EFF4FF',
                color: '#1D4ED8',
              }}
            >
              {unreadCount}
            </span>
          )}
        </div>
        <Button size="small" type="link" disabled={!unreadCount} loading={markAll.isPending} onClick={() => markAll.mutate()}>
          {t('notification.markAllRead')}
        </Button>
      </div>
      {(list.data?.items ?? []).length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('notification.empty')} style={{ margin: '18px 0' }} />
      ) : (
        <div style={{ maxHeight: 380, overflow: 'auto' }}>
          {(list.data?.items ?? []).map((item) => (
            <div key={item.id} className="nx-notif-item" onClick={() => handleItem(item)}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 999,
                  background: item.readAt ? '#CBD5E1' : '#2563EB',
                  marginTop: 6,
                  flexShrink: 0,
                  boxShadow: item.readAt ? undefined : '0 0 0 3px rgba(37, 99, 235, 0.14)',
                }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: item.readAt ? 450 : 600, color: '#0F172A' }}>{item.title}</div>
                {item.content && <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{item.content}</div>}
                <div className="num" style={{ fontSize: 11, color: '#94A3B8', marginTop: 4 }}>
                  {new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <Popover content={content} trigger="click" open={open} onOpenChange={setOpen} placement="bottomRight" rootClassName="nx-notif-popover">
      <Badge count={unreadCount} size="small" overflowCount={99} offset={[-3, 4]}>
        <Button
          type="text"
          className="nx-icon-btn"
          icon={<BellOutlined style={{ fontSize: 16 }} />}
          aria-label={t('header.notifications')}
        />
      </Badge>
    </Popover>
  );
}
