import {
  AuditOutlined,
  DatabaseOutlined,
  InboxOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  const [expiredNotice, setExpiredNotice] = useState(() => {
    try {
      const flag = sessionStorage.getItem('nx_session_expired') === '1';
      if (flag) sessionStorage.removeItem('nx_session_expired');
      return flag;
    } catch {
      return false;
    }
  });
  const [mfaRequired, setMfaRequired] = useState(false);
  const demoHint = useQuery({
    queryKey: ['auth', 'demo-hint'],
    queryFn: () => fetch('/api/v1/auth/demo-hint').then((r) => (r.ok ? r.json() as Promise<{ loginName: string; password: string } | null> : null)),
    retry: false,
  });
  const ssoProviders = useQuery({
    queryKey: ['sso', 'providers'],
    queryFn: () => fetch('/api/v1/auth/sso/providers').then((r) => (r.ok ? r.json() as Promise<{ id: string; name: string; providerType: string; loginUrl: string }[]> : [])),
    retry: false,
  });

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
            style={{ borderRadius: 6, fontWeight: 600, color: '#475569' }}
          >
            {locale === 'zh-CN' ? 'EN' : '中文'}
          </Button>
        </div>

        <div style={{ maxWidth: 560, margin: '28px 0' }}>
          <div className="nx-hero-eyebrow">{t('login.platform')}</div>
          <h1
            style={{
              margin: 0,
              fontSize: 36,
              fontWeight: 650,
              lineHeight: 1.25,
              color: '#0F172A',
              letterSpacing: -0.5,
            }}
          >
            {t('login.headline1')}
            <br />
            <span style={{ color: '#2563EB' }}>{t('login.headline2')}</span>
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
                      borderRadius: 6,
                      background: '#EFF4FF',
                      color: '#2563EB',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 14,
                    }}
                  >
                    {item.icon}
                  </span>
                  <span style={{ fontSize: 13.5, fontWeight: 600, color: '#0F172A' }}>{item.title}</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', lineHeight: 1.55 }}>{item.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#94A3B8', fontSize: 12 }}>
          <span>NEXUS ERP · {t('brand.sub')} v1.1</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <SafetyCertificateOutlined style={{ color: '#059669' }} />
            {t('login.footer')}
          </span>
        </div>
      </div>

      <div className="nx-login-panel">
        <div className="nx-login-card">
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 22, fontWeight: 650, color: '#0F172A', letterSpacing: -0.3 }}>{t('login.welcome')}</div>
            <div style={{ fontSize: 13.5, color: '#64748B', marginTop: 6 }}>{t('login.subtitle')}</div>
          </div>

          {expiredNotice && !error && (
            <Alert type="info" message={t('login.sessionExpired')} style={{ marginBottom: 18, borderRadius: 8 }} showIcon />
          )}
          {error && <Alert type="error" message={error} style={{ marginBottom: 18, borderRadius: 8 }} showIcon />}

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
                  prefix={<SafetyCertificateOutlined style={{ color: '#2563EB' }} />}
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
                height: 42,
                fontWeight: 600,
                marginTop: 4,
              }}
            >
              {t('login.submit')}
            </Button>
          </Form>

          {Array.isArray(ssoProviders.data) && ssoProviders.data.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 12, color: '#94A3B8', marginBottom: 8, textAlign: 'center' }}>
                {t('login.ssoOr')}
              </div>
              {ssoProviders.data.map((p) => (
                <Button
                  key={p.id}
                  block
                  size="large"
                  style={{ marginBottom: 8, height: 40, fontWeight: 600 }}
                  onClick={() => { window.location.href = p.loginUrl; }}
                >
                  {t('login.ssoLogin', { name: p.name, protocol: p.providerType })}
                </Button>
              ))}
            </div>
          )}

          {demoHint.data && (
            <div
              style={{
                marginTop: 20,
                padding: '10px 12px',
                borderRadius: 8,
                background: '#F8F9FA',
                border: '1px solid #E5E7EB',
                color: '#64748B',
                fontSize: 12,
                textAlign: 'center',
                lineHeight: 1.5,
              }}
            >
              {t('login.demo', demoHint.data)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
