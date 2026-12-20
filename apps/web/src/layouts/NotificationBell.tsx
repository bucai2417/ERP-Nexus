import { BellOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Empty, Popover } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationApi, type NotificationItem } from '../services/api';

export function NotificationBell() {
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

  const content = (
    <div style={{ width: 340 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontWeight: 600 }}>通知</span>
        <Button size="small" type="link" disabled={!count.data?.count} loading={markAll.isPending} onClick={() => markAll.mutate()}>
          全部已读
        </Button>
      </div>
      {(list.data?.items ?? []).length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无通知" style={{ margin: '16px 0' }} />
      ) : (
        <div style={{ maxHeight: 380, overflow: 'auto' }}>
          {(list.data?.items ?? []).map((item) => (
            <div
              key={item.id}
              onClick={() => handleItem(item)}
              style={{
                padding: '9px 6px',
                borderBottom: '1px solid #F1F5F9',
                cursor: 'pointer',
                display: 'flex',
                gap: 8,
              }}
            >
              {!item.readAt && <span style={{ width: 7, height: 7, borderRadius: 999, background: '#4F5BE8', marginTop: 6, flexShrink: 0 }} />}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: item.readAt ? 400 : 600 }}>{item.title}</div>
                {item.content && <div style={{ fontSize: 12, color: '#64748B' }}>{item.content}</div>}
                <div style={{ fontSize: 11, color: '#94A3B8' }}>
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
    <Popover content={content} trigger="click" open={open} onOpenChange={setOpen} placement="bottomRight">
      <Badge count={count.data?.count ?? 0} size="small" overflowCount={99}>
        <Button type="text" shape="circle" icon={<BellOutlined style={{ fontSize: 16, color: '#64748B' }} />} aria-label="通知" />
      </Badge>
    </Popover>
  );
}
