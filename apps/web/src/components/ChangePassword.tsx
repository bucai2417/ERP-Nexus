import { LockOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Form, Input, Modal } from 'antd';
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
      <div className="nx-modal-lead" style={{ marginBottom: 16 }}>
        <span className="nx-modal-lead-icon">
          <LockOutlined />
        </span>
        <div className="nx-modal-lead-body">{t(required ? 'password.required' : 'password.notice')}</div>
      </div>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16, borderRadius: 12 }} />}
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
        <div className="nx-modal-actions">
          {required
            ? <Button disabled={save.isPending} loading={logout.isPending} onClick={() => logout.mutate()}>{t('header.logout')}</Button>
            : <Button disabled={busy} onClick={onClose}>{t('password.cancel')}</Button>}
          <Button type="primary" htmlType="submit" disabled={logout.isPending} loading={save.isPending}>{t('password.submit')}</Button>
        </div>
      </Form>
    </>
  );

  if (required) return (
    <div
      style={{
        minHeight: '100vh',
        padding: 24,
        background:
          'radial-gradient(circle at 12% 0%, rgba(79,70,229,0.08), transparent 38%), radial-gradient(circle at 88% 8%, rgba(6,182,212,0.08), transparent 36%), #F6F8FC',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <section
        style={{
          width: '100%',
          maxWidth: 480,
          background: '#fff',
          padding: '28px 30px 26px',
          borderRadius: 20,
          border: '1px solid #E8EEF6',
          boxShadow: '0 24px 60px -18px rgba(15,23,42,0.18), 0 10px 26px -10px rgba(79,70,229,0.12)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <span className="nx-brand-mark" style={{ width: 34, height: 34, fontSize: 16 }}>N</span>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 700, color: '#0F172A', letterSpacing: -0.3 }}>
            {t('password.title')}
          </h2>
        </div>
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
