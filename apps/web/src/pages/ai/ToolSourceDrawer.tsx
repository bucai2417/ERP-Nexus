import { Drawer, Empty, Tag, Typography } from 'antd';
import { ApiOutlined } from '@ant-design/icons';
import { useI18n } from '../../i18n';
import type { ChatToolSource } from '../../services/api';

const { Text } = Typography;

export function ToolSourceDrawer({ open, sources, focusId, onClose }: {
  open: boolean;
  sources: ChatToolSource[];
  focusId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="right"
      width="min(480px, 100vw)"
      title={<span><ApiOutlined /> {t('ai.chat.toolSources.title')}</span>}
    >
      {sources.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.chat.toolSources.empty')} />
      ) : (
        <div className="nx-ai-toolsource-list">
          {sources.map((source) => (
            <div
              key={source.id}
              id={`tool-source-${source.id}`}
              className={`nx-ai-toolsource-card${focusId === source.id ? ' is-active' : ''}`}
            >
              <div className="nx-ai-toolsource-head">
                <span className="nx-ai-tool-cite nx-ai-tool-cite-static">{source.id}</span>
                <span className="nx-ai-toolsource-title">{source.title}</span>
                {source.recordCount !== null && (
                  <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>
                    {t('ai.chat.toolSources.records', { n: source.recordCount })}
                  </Tag>
                )}
              </div>
              <div className="nx-ai-toolsource-meta">
                <span>{t('ai.chat.toolSources.tool')}：<code>{source.tool}</code></span>
                {source.endpoint && <span>{t('ai.chat.toolSources.endpoint')}：<code>{source.endpoint}</code></span>}
              </div>
              {source.args && Object.keys(source.args).length > 0 && (
                <>
                  <div className="nx-ai-toolsource-label">{t('ai.chat.toolSources.args')}</div>
                  <pre className="nx-ai-toolsource-pre">{JSON.stringify(source.args, null, 2).slice(0, 1200)}</pre>
                </>
              )}
              {source.excerpt && (
                <>
                  <div className="nx-ai-toolsource-label">{t('ai.chat.toolSources.excerpt')}</div>
                  <div className="nx-ai-toolsource-excerpt">{source.excerpt}</div>
                </>
              )}
            </div>
          ))}
          <Text type="secondary" style={{ fontSize: 12 }}>{t('ai.chat.toolSources.hint')}</Text>
        </div>
      )}
    </Drawer>
  );
}
