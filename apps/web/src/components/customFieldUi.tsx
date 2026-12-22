import { useI18n } from '../i18n';
import { useQuery } from '@tanstack/react-query';
import { Form, Input, Select } from 'antd';
import { customFieldApi, type CustomFieldDefinition, type CustomFieldObjectType } from '../services/api';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export function renderCustomInput(def: CustomFieldDefinition, t: Translate) {
  if (def.fieldType === 'SELECT') {
    return <Select allowClear options={(def.options ?? []).map((o) => ({ value: o, label: o }))} />;
  }
  if (def.fieldType === 'BOOLEAN') {
    return <Select allowClear options={[{ value: true, label: t('masterdata.yes') }, { value: false, label: t('masterdata.no') }]} />;
  }
  if (def.fieldType === 'DATE') return <Input type="date" />;
  return <Input maxLength={500} />;
}

export function CustomFieldItems({ defs }: { defs: CustomFieldDefinition[] }) {
  const { t } = useI18n();
  if (defs.length === 0) return null;
  return (
    <>
      <div style={{ fontWeight: 600, margin: '4px 0 10px' }}>{t('masterdata.customFields')}</div>
      {defs.map((def) => (
        <Form.Item
          key={def.id}
          name={['customValues', def.fieldCode]}
          label={def.fieldName}
          rules={def.required ? [{ required: true, message: t('masterdata.required') }] : undefined}
        >
          {renderCustomInput(def, t)}
        </Form.Item>
      ))}
    </>
  );
}

export function formatCustomValue(value: unknown, t: Translate): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? t('masterdata.yes') : t('masterdata.no');
  return String(value);
}

export function customFieldColumn(defs: CustomFieldDefinition[], t: Translate) {
  if (defs.length === 0) return null;
  return {
    title: t('masterdata.customFields'),
    width: 220,
    key: '__customFields',
    render: (_: unknown, row: { customValues?: Record<string, unknown> }) => {
      const parts = defs
        .map((def) => ({ name: def.fieldName, value: row.customValues?.[def.fieldCode] }))
        .filter((x) => x.value !== undefined && x.value !== null && x.value !== '')
        .map((x) => `${x.name}: ${formatCustomValue(x.value, t)}`);
      return parts.length > 0 ? parts.join('；') : '—';
    },
  };
}

export function useCustomFieldDefs(objectType?: CustomFieldObjectType) {
  const q = useQuery({
    queryKey: ['customfields', 'definitions', objectType],
    queryFn: () => customFieldApi.definitions(objectType),
    enabled: Boolean(objectType),
  });
  return (q.data?.items ?? []).filter((d) => d.enabled);
}
