import { Typography } from 'antd';
import { useI18n } from '../../i18n';
import { KnowledgeWorkspace } from './KnowledgeWorkspace';

export function KnowledgePage() {
  const { t } = useI18n();
  return (
    <div className="nx-kb-page">
      <div className="nx-heading" style={{ alignItems: 'flex-end' }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0, fontWeight: 700 }}>{t('kb.pageTitle')}</Typography.Title>
          <Typography.Text type="secondary">{t('kb.pageSubtitle')}</Typography.Text>
        </div>
      </div>
      <KnowledgeWorkspace />
    </div>
  );
}
