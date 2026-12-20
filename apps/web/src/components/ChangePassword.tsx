import { LockOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Modal, Space } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n';
import { ApiError, authApi } from '../services/api';

interface PasswordValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export function ChangePassword({ required = false, onClose }: { required?: boolean; onClose?: () => void }) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form] = Form.useForm<PasswordValues>();
  const [error, setError] = useState<string>();
  const leave = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    navigate('/login', { replace: true });
  };
  const save = useMutation({
    mutationFn: ({ currentPassword, newPassword }: PasswordValues) => authApi.changePassword(currentPassword, newPassword),
    onSuccess: async () => {
      form.resetFields();
      message.success(t('password.changed'));
      await leave();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : t('password.failed')),
  });
  const logout = useMutation({
    mutationFn: authApi.logout,
    onSuccess: leave,
    onError: (err) => setError(err instanceof ApiError ? err.message : t('password.failed')),
  });
  const busy = save.isPending || logout.isPending;
  const content = (
    <>
      <Alert
        type={required ? 'warning' : 'info'}
        showIcon
        message={t(required ? 'password.required' : 'password.notice')}
        style={{ marginBottom: 16 }}
      />
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form<PasswordValues>
        form={form}
        layout="vertical"
        disabled={busy}
        onFinish={(values) => { setError(undefined); save.mutate(values); }}
      >
        <Form.Item name="currentPassword" label={t('password.current')} rules={[{ required: true, message: t('password.currentRequired') }]}>
          <Input.Password autoComplete="current-password" maxLength={128} autoFocus />
        </Form.Item>
        <Form.Item
          name="newPassword"
          label={t('password.new')}
          dependencies={['currentPassword']}
          rules={[
            { required: true, min: 8, max: 128, message: t('password.length') },
            ({ getFieldValue }) => ({ validator: (_, value) => !value || value !== getFieldValue('currentPassword')
              ? Promise.resolve() : Promise.reject(new Error(t('password.different'))) }),
          ]}
        >
          <Input.Password autoComplete="new-password" maxLength={128} />
        </Form.Item>
        <Form.Item
          name="confirmPassword"
          label={t('password.confirm')}
          dependencies={['newPassword']}
          rules={[
            { required: true, message: t('password.confirmRequired') },
            ({ getFieldValue }) => ({ validator: (_, value) => !value || value === getFieldValue('newPassword')
              ? Promise.resolve() : Promise.reject(new Error(t('password.mismatch'))) }),
          ]}
        >
          <Input.Password autoComplete="new-password" maxLength={128} />
        </Form.Item>
        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          {required
            ? <Button disabled={save.isPending} loading={logout.isPending} onClick={() => logout.mutate()}>{t('header.logout')}</Button>
            : <Button disabled={busy} onClick={onClose}>{t('password.cancel')}</Button>}
          <Button type="primary" htmlType="submit" disabled={logout.isPending} loading={save.isPending}>{t('password.submit')}</Button>
        </Space>
      </Form>
    </>
  );

  if (required) return (
    <div style={{ minHeight: '100vh', padding: 24, background: '#F5F6FA', display: 'grid', placeItems: 'center' }}>
      <section style={{ width: '100%', maxWidth: 460, background: '#fff', padding: 28, borderRadius: 16, border: '1px solid #EEF2F7' }}>
        <h2 style={{ marginTop: 0 }}><LockOutlined /> {t('password.title')}</h2>
        {content}
      </section>
    </div>
  );
  return (
    <Modal open title={t('password.title')} footer={null} width={480} onCancel={onClose} closable={!busy} maskClosable={!busy} keyboard={!busy}>
      {content}
    </Modal>
  );
}
