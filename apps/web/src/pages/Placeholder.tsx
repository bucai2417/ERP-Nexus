import { useI18n } from '../i18n';
import { Result } from 'antd';

export function Placeholder({ title }: { title: string }) {
  const { t } = useI18n();
  return (
    <Result
      status="info"
      title={t('placeholder.title', { title })}
      subTitle={t('placeholder.sub')}
    />
  );
}
