import { MobileOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Input, Modal, Spin, Typography } from 'antd';
import { useState } from 'react';
import { ApiError, authApi } from '../services/api';

const { Text } = Typography;

export function MfaModal({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['mfa', 'status'], queryFn: authApi.mfaStatus });
  const [setupData, setSetupData] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');

  const setup = useMutation({
    mutationFn: authApi.mfaSetup,
    onSuccess: (res) => setSetupData(res),
    onError: (err) => message.error(err instanceof ApiError ? err.message : '生成密钥失败'),
  });
  const enable = useMutation({
    mutationFn: () => authApi.mfaEnable(code.trim()),
    onSuccess: async () => {
      message.success('两步验证已启用');
      setSetupData(null);
      setCode('');
      await qc.invalidateQueries({ queryKey: ['mfa', 'status'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '启用失败'),
  });
  const disable = useMutation({
    mutationFn: () => authApi.mfaDisable(code.trim()),
    onSuccess: async () => {
      message.success('两步验证已停用');
      setCode('');
      await qc.invalidateQueries({ queryKey: ['mfa', 'status'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '停用失败'),
  });

  const enabled = status.data?.enabled ?? false;
  const digits = (value: string) => value.replace(/\D/g, '').slice(0, 6);

  return (
    <Modal open title="账号安全 · 两步验证" footer={null} width={560} onCancel={onClose} destroyOnHidden>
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
              <div className="nx-modal-lead-title">两步验证已启用</div>
              登录时除密码外，还需要输入身份验证器生成的 6 位动态验证码。
            </div>
          </div>
          <div className="nx-modal-section" style={{ marginTop: 14 }}>
            <div className="nx-modal-section-title">
              停用两步验证
              <span className="nx-modal-section-extra">需输入当前 6 位动态码确认</span>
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
              <Button onClick={onClose}>关闭</Button>
              <Button danger loading={disable.isPending} disabled={code.length !== 6} onClick={() => disable.mutate()}>
                确认停用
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
              <div className="nx-modal-lead-title">在身份验证器中添加密钥</div>
              打开 Google Authenticator、企业微信等 App，手动录入下方密钥或复制 otpauth 链接完成绑定。
            </div>
          </div>
          <div className="nx-modal-section" style={{ marginTop: 14 }}>
            <div className="nx-modal-section-title">
              密钥与链接
              <span className="nx-modal-section-extra">点击图标复制</span>
            </div>
            <dl className="nx-modal-kv">
              <dt>密钥</dt>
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
            <div className="nx-modal-section-title">验证并启用</div>
            <Input
              className="nx-code-input"
              value={code}
              onChange={(e) => setCode(digits(e.target.value))}
              placeholder="000000"
              maxLength={6}
              autoComplete="one-time-code"
            />
            <div className="nx-modal-actions">
              <Button onClick={onClose}>取消</Button>
              <Button type="primary" loading={enable.isPending} disabled={code.length !== 6} onClick={() => enable.mutate()}>
                确认启用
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
              <div className="nx-modal-lead-title">什么是两步验证</div>
              启用后，登录时除密码外还需输入身份验证器（TOTP）生成的 6 位动态验证码，可显著降低账号被撞库与凭证泄露的风险。
            </div>
          </div>
          <div className="nx-modal-actions">
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" loading={setup.isPending} onClick={() => setup.mutate()}>
              生成密钥并启用
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
