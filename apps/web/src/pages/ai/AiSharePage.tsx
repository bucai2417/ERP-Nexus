import { useQuery } from '@tanstack/react-query';
import { Alert, Avatar, Button, Empty, Result, Spin, Tag, Typography } from 'antd';
import { ArrowLeftOutlined, BookOutlined, RobotOutlined, ShareAltOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { ApiError, chatApi, type AiSharedTurn } from '../../services/api';
import { AnswerMarkdown } from './AnswerMarkdown';

const { Title, Text } = Typography;

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { hour12: false });
}

function SharedTurnView({ item }: { item: AiSharedTurn }) {
  const { t } = useI18n();
  return (
    <div className="nx-ai-share-turn">
      <div className="nx-ai-share-q">
        <div className="nx-ai-bubble-user">{item.question}</div>
        {item.attachments.length > 0 && (
          <div className="nx-ai-share-attachments">
            {item.attachments.map((att, index) => (
              <Tag key={`${att.fileName}-${index}`} bordered={false}>{att.fileName}</Tag>
            ))}
          </div>
        )}
      </div>
      <div className="nx-ai-share-a">
        <Avatar icon={<RobotOutlined />} size={30} className="nx-ai-avatar" />
        <div className="nx-ai-share-a-body">
          {item.reasoning ? (
            <details className="nx-ai-share-thinking">
              <summary>{t('ai.share.thinking')}</summary>
              <pre>{item.reasoning}</pre>
            </details>
          ) : null}
          <div className="nx-ai-bubble-assistant">
            <AnswerMarkdown
              text={item.answer}
              citationCount={item.citations.length}
              toolSources={item.toolSources ?? []}
            />
          </div>
          {item.ragStats?.insufficient && (
            <div><Tag bordered={false} color="orange" style={{ margin: 0 }}>{t('ai.chat.insufficient')}</Tag></div>
          )}
          {item.citations.length > 0 && (
            <div className="nx-ai-share-cites">
              <div className="nx-ai-cite-label"><BookOutlined /> {t('ai.chat.citations')}</div>
              {item.citations.map((c, index) => (
                <div key={`${c.chunkId}-${index}`} className="nx-ai-share-cite">
                  <span className="nx-ai-cite-chip-num">[{index + 1}]</span>
                  <span className="nx-ai-share-cite-title">{c.title}{c.heading ? ` · ${c.heading}` : ''}</span>
                  <div className="nx-ai-share-cite-excerpt">{c.excerpt}</div>
                </div>
              ))}
            </div>
          )}
          {item.toolSources?.length > 0 && (
            <div className="nx-ai-cite-row">
              <span className="nx-ai-cite-label">{t('ai.chat.toolSources.label')}</span>
              {item.toolSources.map(source => (
                <Tag key={source.id} bordered={false} color="geekblue" style={{ margin: 0 }}>
                  [{source.id}] {source.title}{source.recordCount !== null ? ` · ${t('ai.chat.toolSources.records', { n: source.recordCount })}` : ''}
                </Tag>
              ))}
            </div>
          )}
          <div className="nx-ai-meta">
            {item.ragStats?.model && <span className="nx-ai-meta-model">{item.ragStats.model}</span>}
            <span className="num">{formatDateTime(item.createdAt)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiSharePage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { token } = useParams<{ token: string }>();
  const shareQuery = useQuery({
    queryKey: ['ai', 'share', token],
    queryFn: () => chatApi.sharedConversation(token ?? ''),
    enabled: Boolean(token),
    retry: false,
  });

  if (shareQuery.isLoading) {
    return <div style={{ padding: 48, textAlign: 'center' }}><Spin size="large" /></div>;
  }
  if (shareQuery.isError) {
    const status = shareQuery.error instanceof ApiError ? shareQuery.error.status : 0;
    if (status === 410) {
      return (
        <Result
          status="warning"
          title={t('ai.share.expiredTitle')}
          subTitle={t('ai.share.expiredDesc')}
          extra={<Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate('/ai')}>{t('ai.share.backToAi')}</Button>}
        />
      );
    }
    return (
      <Result
        status="404"
        title={t('ai.share.notFound')}
        subTitle={shareQuery.error instanceof ApiError ? shareQuery.error.message : undefined}
        extra={<Button type="primary" icon={<ArrowLeftOutlined />} onClick={() => navigate('/ai')}>{t('ai.share.backToAi')}</Button>}
      />
    );
  }
  const data = shareQuery.data;
  if (!data) return null;

  return (
    <div className="nx-ai-share-page">
      <div className="nx-ai-share-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <span className="nx-ai-brand-orb"><ShareAltOutlined /></span>
          <div style={{ minWidth: 0 }}>
            <Title level={4} style={{ margin: 0, fontWeight: 650, color: '#0F172A' }}>{data.title}</Title>
            <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.share.pageSub')}</Text>
          </div>
        </div>
        <div className="nx-ai-share-header-meta">
          <Tag bordered={false} color="blue" style={{ margin: 0 }}>{t('ai.share.readonly')}</Tag>
          <span>{t('ai.share.owner')}：{data.ownerName || '—'}</span>
          <span>{t('ai.share.createdAt')}：{formatDateTime(data.createdAt)}</span>
          <span>{t('ai.share.expiresAt')}：{data.expiresAt ? formatDateTime(data.expiresAt) : t('ai.share.neverExpire')}</span>
          <span className="num">{t('ai.share.views', { n: data.viewCount })}</span>
          <Button size="small" icon={<ArrowLeftOutlined />} onClick={() => navigate('/ai')}>{t('ai.share.backToAi')}</Button>
        </div>
      </div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 14 }}
        message={t('ai.share.readonlyNotice')}
      />
      {data.items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.empty')} />
      ) : (
        <div className="nx-ai-share-turns">
          {data.items.map(item => <SharedTurnView key={item.id} item={item} />)}
        </div>
      )}
    </div>
  );
}
