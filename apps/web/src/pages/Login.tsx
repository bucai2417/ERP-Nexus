import {
  AuditOutlined,
  DatabaseOutlined,
  InboxOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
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
  const { t, locale, setLocale } = useI18n();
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

  const featureItems = [
    { icon: <DatabaseOutlined />, title: t('login.tag1'), desc: t('login.tag1Desc') },
    { icon: <AuditOutlined />, title: t('login.tag2'), desc: t('login.tag2Desc') },
    { icon: <InboxOutlined />, title: t('login.tag3'), desc: t('login.tag3Desc') },
    { icon: <RobotOutlined />, title: t('login.tag4'), desc: t('login.tag4Desc') },
  ];

  return (
    <div className="nx-login-shell">
      <div className="nx-login-stage">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="nx-brand-mark" style={{ width: 38, height: 38, fontSize: 17 }}>
              N
            </span>
            <div className="nx-brand-text">
              <span className="nx-brand-name" style={{ fontSize: 18 }}>
                Nexus <span className="nx-brand-badge">ERP</span>
              </span>
              <span className="nx-brand-sub">{t('brand.sub')}</span>
            </div>
          </div>
          <Button
            size="small"
            onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
            style={{ borderRadius: 999, fontWeight: 600, color: '#475569' }}
          >
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </Button>
        </div>

        <div style={{ maxWidth: 560, margin: '28px 0' }}>
          <div className="nx-hero-eyebrow">{t('login.platform')}</div>
          <h1
            style={{
              margin: 0,
              fontSize: 40,
              fontWeight: 750,
              lineHeight: 1.2,
              color: '#0F172A',
              letterSpacing: -0.8,
            }}
          >
            {t('login.headline1')}
            <br />
            <span
              style={{
                background: 'linear-gradient(120deg, #4F46E5 0%, #06B6D4 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              {t('login.headline2')}
            </span>
          </h1>
          <p style={{ marginTop: 18, color: '#475569', fontSize: 15, lineHeight: 1.85, maxWidth: 460 }}>
            {t('login.desc')}
          </p>

          <div className="nx-login-features">
            {featureItems.map((item) => (
              <div key={item.title} className="nx-login-feature">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      background: '#EEF2FF',
                      color: '#4F46E5',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 14,
                    }}
                  >
                    {item.icon}
                  </span>
                  <span style={{ fontSize: 13.5, fontWeight: 650, color: '#0F172A' }}>{item.title}</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', lineHeight: 1.55 }}>{item.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#94A3B8', fontSize: 12 }}>
          <span>NEXUS ERP · {t('brand.sub')} v1.1</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <SafetyCertificateOutlined style={{ color: '#10B981' }} />
            {t('login.footer')}
          </span>
        </div>
      </div>

      <div className="nx-login-panel">
        <div className="nx-login-card">
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 23, fontWeight: 750, color: '#0F172A', letterSpacing: -0.3 }}>{t('login.welcome')}</div>
            <div style={{ fontSize: 13.5, color: '#64748B', marginTop: 6 }}>{t('login.subtitle')}</div>
          </div>

          {error && <Alert type="error" message={error} style={{ marginBottom: 18, borderRadius: 10 }} showIcon />}

          <Form<LoginForm>
            layout="vertical"
            onFinish={(values) => {
              setError(null);
              login.mutate(values);
            }}
          >
            <Form.Item label={t('login.username')} name="loginName" rules={[{ required: true, message: t('login.usernameRequired') }]}>
              <Input
                prefix={<UserOutlined style={{ color: '#94A3B8' }} />}
                placeholder="admin"
                autoComplete="username"
                size="large"
              />
            </Form.Item>
            <Form.Item label={t('login.password')} name="password" rules={[{ required: true, min: 8, message: t('login.passwordMin') }]}>
              <Input.Password
                prefix={<LockOutlined style={{ color: '#94A3B8' }} />}
                placeholder={t('login.passwordPlaceholder')}
                autoComplete="current-password"
                size="large"
              />
            </Form.Item>
            {mfaRequired && (
              <Form.Item
                label={t('login.totp')}
                name="totp"
                rules={[{ required: true, message: t('login.totpRequired') }, { pattern: /^\d{6}$/, message: t('login.totpPattern') }]}
              >
                <Input
                  prefix={<SafetyCertificateOutlined style={{ color: '#4F46E5' }} />}
                  placeholder={t('login.totpPlaceholder')}
                  maxLength={6}
                  autoComplete="one-time-code"
                  size="large"
                />
              </Form.Item>
            )}
            <Button
              type="primary"
              htmlType="submit"
              block
              size="large"
              loading={login.isPending}
              style={{
                height: 44,
                fontWeight: 600,
                marginTop: 4,
                background: 'linear-gradient(135deg, #4F46E5 0%, #06B6D4 100%)',
                border: 'none',
              }}
            >
              {t('login.submit')}
            </Button>
          </Form>

          <div
            style={{
              marginTop: 20,
              padding: '10px 12px',
              borderRadius: 10,
              background: '#F8FAFD',
              border: '1px solid #EEF2F7',
              color: '#64748B',
              fontSize: 12,
              textAlign: 'center',
              lineHeight: 1.5,
            }}
          >
            {t('login.demo')}
          </div>
        </div>
      </div>
    </div>
  );
}
