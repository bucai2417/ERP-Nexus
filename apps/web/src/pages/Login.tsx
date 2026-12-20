import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n';
import { authApi, ApiError } from '../services/api';

interface LoginForm {
  loginName: string;
  password: string;
  totp?: string;
}

export function Login() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [mfaRequired, setMfaRequired] = useState(false);

  const login = useMutation({
    mutationFn: (values: LoginForm) => authApi.login(values.loginName, values.password, values.totp),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      navigate('/', { replace: true });
    },
    onError: (err) => {
      if (err instanceof ApiError && (err.code === 'AUTH_MFA_REQUIRED' || err.code === 'AUTH_MFA_INVALID')) {
        setMfaRequired(true);
      }
      setError(err instanceof ApiError ? err.message : t('login.error'));
    },
  });

  return (
    <div style={{ minHeight: '100vh', display: 'flex', background: '#F5F6FA' }}>
      <div
        style={{
          flex: '1 1 52%',
          position: 'relative',
          overflow: 'hidden',
          background: 'linear-gradient(145deg, #EEF1FF 0%, #F7F8FF 48%, #FFFFFF 100%)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '48px 56px',
        }}
      >
        <div
          style={{
            position: 'absolute',
            right: -140,
            top: -120,
            width: 380,
            height: 380,
            borderRadius: '50%',
            background: 'radial-gradient(circle at center, rgba(79,91,232,0.16), rgba(79,91,232,0) 68%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: -80,
            bottom: -160,
            width: 420,
            height: 420,
            borderRadius: '50%',
            background: 'radial-gradient(circle at center, rgba(129,140,248,0.14), rgba(129,140,248,0) 68%)',
          }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative' }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'linear-gradient(135deg, #4F5BE8, #7C86FF)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              boxShadow: '0 6px 16px rgba(79,91,232,0.28)',
            }}
          >
            N
          </span>
          <span style={{ fontSize: 18, fontWeight: 700, color: '#0F172A' }}>
            Nexus <span style={{ fontWeight: 500, fontSize: 12, color: '#94A3B8' }}>ERP</span>
          </span>
        </div>
        <div style={{ position: 'relative', maxWidth: 520 }}>
          <div style={{ fontSize: 13, color: '#4F5BE8', fontWeight: 600, letterSpacing: 1.5, marginBottom: 14 }}>
            {t('login.platform')}
          </div>
          <div style={{ fontSize: 40, fontWeight: 700, lineHeight: 1.22, color: '#0F172A', letterSpacing: -0.6 }}>
            {t('login.headline1')}
            <br />
            {t('login.headline2')}
          </div>
          <div style={{ marginTop: 20, color: '#64748B', fontSize: 15, lineHeight: 1.9, maxWidth: 420 }}>
            {t('login.desc')}
          </div>
          <div style={{ marginTop: 28, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[t('login.tag1'), t('login.tag2'), t('login.tag3'), t('login.tag4')].map((tag) => (
              <span
                key={tag}
                style={{
                  fontSize: 12,
                  color: '#4F5BE8',
                  background: 'rgba(79,91,232,0.08)',
                  padding: '5px 12px',
                  borderRadius: 999,
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
        <div style={{ color: '#94A3B8', fontSize: 12, position: 'relative' }}>NEXUS ERP · {t('brand.sub')} v1.1</div>
      </div>
      <div style={{ flex: '1 1 48%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <div
          style={{
            width: 380,
            maxWidth: '100%',
            background: '#fff',
            border: '1px solid #EEF2F7',
            borderRadius: 18,
            padding: '36px 34px',
            boxShadow: '0 12px 40px rgba(15,23,42,0.06)',
          }}
        >
          <div style={{ fontSize: 22, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>{t('login.welcome')}</div>
          <div style={{ fontSize: 13, color: '#94A3B8', marginBottom: 26 }}>{t('login.subtitle')}</div>
          {error && <Alert type="error" message={error} style={{ marginBottom: 16 }} showIcon />}
          <Form<LoginForm>
            layout="vertical"
            onFinish={(values) => {
              setError(null);
              login.mutate(values);
            }}
          >
            <Form.Item label={t('login.username')} name="loginName" rules={[{ required: true, message: '请输入用户名' }]}>
              <Input placeholder="admin" autoComplete="username" size="large" />
            </Form.Item>
            <Form.Item label={t('login.password')} name="password" rules={[{ required: true, min: 8, message: '密码至少 8 位' }]}>
              <Input.Password placeholder={t('login.passwordPlaceholder')} autoComplete="current-password" size="large" />
            </Form.Item>
            {mfaRequired && (
              <Form.Item
                label={t('login.totp')}
                name="totp"
                rules={[{ required: true, message: '请输入动态验证码' }, { pattern: /^\d{6}$/, message: '验证码为 6 位数字' }]}
              >
                <Input placeholder={t('login.totpPlaceholder')} maxLength={6} autoComplete="one-time-code" size="large" />
              </Form.Item>
            )}
            <Button type="primary" htmlType="submit" block size="large" loading={login.isPending} style={{ height: 44, fontWeight: 600 }}>
              {t('login.submit')}
            </Button>
          </Form>
          <div style={{ marginTop: 18, color: '#94A3B8', fontSize: 12, textAlign: 'center' }}>
            {t('login.demo')}
          </div>
        </div>
      </div>
    </div>
  );
}
