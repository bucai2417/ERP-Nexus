import { useI18n } from '../i18n';
import { MobileOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Input, Modal, Spin, Typography } from 'antd';
import { useState } from 'react';
import { ApiError, authApi } from '../services/api';

const { Text } = Typography;

export function MfaModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['mfa', 'status'], queryFn: authApi.mfaStatus });
  const [setupData, setSetupData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');

  const setup = useMutation({
    mutationFn: authApi.mfaSetup,
    onSuccess: (res) => setSetupData(res),
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('mfa.generateFailed')),
  });
  const enable = useMutation({
    mutationFn: () => authApi.mfaEnable(code.trim()),
    onSuccess: async () => {
      message.success(t('mfa.enabled'));
      setSetupData(null);
      setCode('');
      await qc.invalidateQueries({ queryKey: ['mfa', 'status'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('mfa.enableFailed')),
  });
  const disable = useMutation({
    mutationFn: () => authApi.mfaDisable(code.trim()),
    onSuccess: async () => {
      message.success(t('mfa.disabled'));
      setCode('');
      await qc.invalidateQueries({ queryKey: ['mfa', 'status'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('mfa.disableFailed')),
  });

  const enabled = status.data?.enabled ?? false;
  const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6);

  return (
    <Modal open title={t('mfa.title')} footer={null} width={560} onCancel={onClose} destroyOnHidden>
      {status.isLoading ? (
        <div style={{ padding: '32px 0', textAlign: 'center' }}>
          <Spin />
        </div>
      ) : enabled ? (
        <>
          <div className="nx-modal-lead">
            <span className="nx-modal-lead-icon">
              <SafetyCertificateOutlined />
            </span>
            <div className="nx-modal-lead-body">
              <div className="nx-modal-lead-title">{t('mfa.enabled')}</div>
              {t('mfa.enabledDesc')}
            </div>
          </div>
          <div className="nx-modal-section" style={{ marginTop: 14 }}>
            <div className="nx-modal-section-title">
              {t('mfa.disable')}
              <span className="nx-modal-section-extra">{t('mfa.disableExtra')}</span>
            </div>
            <Input
              className="nx-code-input"
              value={code}
              onChange={(e) => setCode(digits(e.target.value))}
              placeholder="000000"
              maxLength={6}
              autoComplete="one-time-code"
            />
            <div className="nx-modal-actions">
              <Button onClick={onClose}>{t('common.close')}</Button>
              <Button danger loading={disable.isPending} disabled={code.length !== 6} onClick={() => disable.mutate()}>
                {t('mfa.confirmDisable')}
              </Button>
            </div>
          </div>
        </>
      ) : setupData ? (
        <>
          <div className="nx-modal-lead">
            <span className="nx-modal-lead-icon">
              <MobileOutlined />
            </span>
            <div className="nx-modal-lead-body">
              <div className="nx-modal-lead-title">{t('mfa.addTitle')}</div>
              {t('mfa.addDesc')}
            </div>
          </div>
          <div className="nx-modal-section" style={{ marginTop: 14 }}>
            <div className="nx-modal-section-title">
              {t('mfa.secretTitle')}
              <span className="nx-modal-section-extra">{t('mfa.copyHint')}</span>
            </div>
            <dl className="nx-modal-kv">
              <dt>{t('mfa.secret')}</dt>
              <dd>
                <Text copyable code>
                  {setupData.secret}
                </Text>
              </dd>
              <dt>otpauth</dt>
              <dd>
                <Text copyable style={{ fontSize: 12 }}>
                  {setupData.otpauthUrl}
                </Text>
              </dd>
            </dl>
          </div>
          <div className="nx-modal-section">
            <div className="nx-modal-section-title">{t('mfa.verifyTitle')}</div>
            <Input
              className="nx-code-input"
              value={code}
              onChange={(e) => setCode(digits(e.target.value))}
              placeholder="000000"
              maxLength={6}
              autoComplete="one-time-code"
            />
            <div className="nx-modal-actions">
              <Button onClick={onClose}>{t('common.cancel')}</Button>
              <Button type="primary" loading={enable.isPending} disabled={code.length !== 6} onClick={() => enable.mutate()}>
                {t('mfa.confirmEnable')}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="nx-modal-lead">
            <span className="nx-modal-lead-icon">
              <SafetyCertificateOutlined />
            </span>
            <div className="nx-modal-lead-body">
              <div className="nx-modal-lead-title">{t('mfa.whatTitle')}</div>
              {t('mfa.whatDesc')}
            </div>
          </div>
          <div className="nx-modal-actions">
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="primary" loading={setup.isPending} onClick={() => setup.mutate()}>
              {t('mfa.generate')}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
