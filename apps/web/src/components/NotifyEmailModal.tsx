import { useMutation, useQuery } from '@tanstack/react-query';
import { App, Form, Input, Modal, Typography } from 'antd';
import { useEffect } from 'react';
import { useI18n } from '../i18n';
import { ApiError, notifyEmailApi } from '../services/api';

export function NotifyEmailModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ notifyEmail: string | null }>();
  const q = useQuery({ queryKey: ['me', 'notify-email'], queryFn: notifyEmailApi.get });
  useEffect(() => {
    if (q.data) form.setFieldsValue({ notifyEmail: q.data.notifyEmail });
  }, [q.data, form]);
  const save = useMutation({
    mutationFn: (notifyEmail: string | null) => notifyEmailApi.set(notifyEmail),
    onSuccess: () => { message.success(t('notifyEmail.saved')); onClose(); },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('notifyEmail.saveFailed')),
  });
  return (
    <Modal
      open
      title={t('notifyEmail.title')}
      okText={t('common.save')}
      confirmLoading={save.isPending}
      onOk={() => form.submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
        {t('notifyEmail.hint')}
      </Typography.Paragraph>
      <Form form={form} layout="vertical" onFinish={(v) => save.mutate(v.notifyEmail?.trim() || null)}>
        <Form.Item name="notifyEmail" label={t('notifyEmail.label')} rules={[{ type: 'email', message: t('notifyEmail.invalid') }]}>
          <Input placeholder="name@company.com" maxLength={200} allowClear autoComplete="email" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
