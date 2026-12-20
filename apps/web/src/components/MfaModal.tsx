import { SafetyCertificateOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Input, Modal, Space, Typography } from 'antd';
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
    <Modal
      open
      title={<span><SafetyCertificateOutlined /> 账号安全 · 两步验证</span>}
      footer={null}
      width={540}
      onCancel={onClose}
      destroyOnHidden
    >
      {status.isLoading ? (
        '加载中…'
      ) : enabled ? (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Alert type="success" showIcon message="已启用两步验证" description="登录时需要输入身份验证器生成的 6 位动态验证码。" />
          <Text type="secondary">停用验证码（输入当前 6 位动态码确认）</Text>
          <Space>
            <Input
              value={code}
              onChange={(e) => setCode(digits(e.target.value))}
              placeholder="6 位动态验证码"
              maxLength={6}
              style={{ width: 190 }}
            />
            <Button danger loading={disable.isPending} disabled={code.length !== 6} onClick={() => disable.mutate()}>
              停用
            </Button>
          </Space>
        </Space>
      ) : setupData ? (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Alert type="info" showIcon message="在身份验证器 App（Google Authenticator / 企业微信等）中手动添加密钥，或复制 otpauth 链接" />
          <div>
            密钥：<Text copyable code>{setupData.secret}</Text>
          </div>
          <div style={{ wordBreak: 'break-all' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>otpauth 链接：</Text>
            <Text copyable style={{ fontSize: 12 }}>{setupData.otpauthUrl}</Text>
          </div>
          <Space>
            <Input
              value={code}
              onChange={(e) => setCode(digits(e.target.value))}
              placeholder="输入 App 显示的 6 位验证码"
              maxLength={6}
              style={{ width: 230 }}
            />
            <Button type="primary" loading={enable.isPending} disabled={code.length !== 6} onClick={() => enable.mutate()}>
              确认启用
            </Button>
          </Space>
        </Space>
      ) : (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Text type="secondary">
            启用后，登录时除密码外还需输入身份验证器（TOTP）生成的 6 位动态验证码，提升账号安全。
          </Text>
          <Button type="primary" loading={setup.isPending} onClick={() => setup.mutate()}>
            启用两步验证
          </Button>
        </Space>
      )}
    </Modal>
  );
}
