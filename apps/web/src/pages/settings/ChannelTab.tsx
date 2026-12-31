import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Flex, Form, Input, InputNumber, Select, Space, Switch, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, notificationApi } from '../../services/api';

interface ChannelForm {
  channelType: string;
  webhookUrl?: string;
  secret?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPassword?: string;
  smtpFrom?: string;
  smtpSecure?: boolean;
  enabled: boolean;
}

export function ChannelTab() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<ChannelForm>();
  const [channelType, setChannelType] = useState('WECOM');
  const channel = useQuery({ queryKey: ['notifications', 'channel'], queryFn: notificationApi.channel });

  useEffect(() => {
    const d = channel.data;
    if (d) {
      const type = d.channelType;
      setChannelType(type);
      form.setFieldsValue({
        channelType: type,
        webhookUrl: d.webhookUrl ?? '',
        enabled: d.enabled,
        secret: '',
        smtpHost: d.smtpHost ?? undefined,
        smtpPort: d.smtpPort ?? 587,
        smtpUser: d.smtpUser ?? undefined,
        smtpPassword: '',
        smtpFrom: d.smtpFrom ?? undefined,
        smtpSecure: Boolean(d.smtpSecure),
      });
    } else if (channel.isSuccess) {
      setChannelType('WECOM');
      form.setFieldsValue({ channelType: 'WECOM', enabled: true, webhookUrl: '', secret: '', smtpPort: 587, smtpSecure: false });
    }
  }, [channel.data, channel.isSuccess, form]);

  const save = useMutation({
    mutationFn: (values: ChannelForm) => {
      const body: Record<string, unknown> = {
        channelType: values.channelType,
        enabled: values.enabled,
      };
      if (values.channelType === 'EMAIL') {
        body.smtpHost = values.smtpHost;
        body.smtpPort = values.smtpPort;
        body.smtpUser = values.smtpUser;
        body.smtpFrom = values.smtpFrom;
        body.smtpSecure = Boolean(values.smtpSecure);
        if (values.smtpPassword) body.smtpPassword = values.smtpPassword;
      } else {
        body.webhookUrl = values.webhookUrl;
        if (values.secret) body.secret = values.secret;
      }
      return notificationApi.upsertChannel(body);
    },
    onSuccess: async () => {
      message.success(t('channel.saved'));
      await qc.invalidateQueries({ queryKey: ['notifications', 'channel'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('channel.saveFailed')),
  });

  const test = useMutation({
    mutationFn: notificationApi.testChannel,
    onSuccess: (res) => {
      if (res.ok) message.success(t('channel.testSent'));
      else message.error(t('channel.sendFailed', { error: res.error ?? t('channel.unknownError') }));
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('channel.sendFailedPlain')),
  });

  const isEmail = channelType === 'EMAIL';

  return (
    <Flex vertical gap={14} style={{ maxWidth: 640 }}>
      <Alert type="info" showIcon message={t('channel.notice')} />
      <Card size="small">
        <Form
          form={form}
          layout="vertical"
          onValuesChange={(changed) => { if ('channelType' in changed) setChannelType(String(changed.channelType)); }}
          onFinish={(values) => save.mutate(values)}
          initialValues={{ channelType: 'WECOM', enabled: true, smtpPort: 587, smtpSecure: false }}
        >
          <Form.Item name="channelType" label={t('channel.type')} rules={[{ required: true, message: t('channel.typeRequired') }]}>
            <Select
              options={[
                { value: 'WECOM', label: t('channel.wecom') },
                { value: 'DINGTALK', label: t('channel.dingtalk') },
                { value: 'GENERIC', label: t('channel.generic') },
                { value: 'EMAIL', label: t('channel.email') },
              ]}
            />
          </Form.Item>
          {!isEmail && (
            <>
              <Form.Item name="webhookUrl" label={t('channel.url')} rules={[{ required: true, message: t('channel.urlRequired') }, { type: 'url', message: t('channel.urlInvalid') }]}>
                <Input placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..." maxLength={500} />
              </Form.Item>
              <Form.Item name="secret" label={t('channel.secret')} extra={channel.data?.hasSecret ? t('channel.secretSaved') : t('channel.secretHint')}>
                <Input.Password placeholder={t('channel.optional')} maxLength={200} autoComplete="new-password" />
              </Form.Item>
            </>
          )}
          {isEmail && (
            <>
              <Alert type="info" showIcon style={{ marginBottom: 12, padding: '6px 10px' }} message={t('channel.smtpHint')} />
              <Form.Item name="smtpHost" label={t('channel.smtpHost')} rules={[{ required: true, message: t('channel.smtpHost') }]}>
                <Input placeholder="smtp.example.com" maxLength={200} />
              </Form.Item>
              <Space size={12} align="start" style={{ display: 'flex' }}>
                <Form.Item name="smtpPort" label={t('channel.smtpPort')} rules={[{ required: true }]} style={{ flex: 1 }}>
                  <InputNumber min={1} max={65535} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="smtpSecure" label=" " valuePropName="checked" style={{ flex: 2, marginTop: 30 }}>
                  <Switch checkedChildren="SSL/TLS" unCheckedChildren="STARTTLS" />
                </Form.Item>
              </Space>
              <Form.Item name="smtpUser" label={t('channel.smtpUser')}>
                <Input maxLength={200} autoComplete="off" />
              </Form.Item>
              <Form.Item name="smtpPassword" label={t('channel.smtpPassword')} extra={channel.data?.hasSmtpPassword ? t('channel.secretSaved') : undefined}>
                <Input.Password maxLength={200} autoComplete="new-password" />
              </Form.Item>
              <Form.Item name="smtpFrom" label={t('channel.smtpFrom')} rules={[{ required: true, type: 'email', message: t('channel.smtpFrom') }]}>
                <Input placeholder="noreply@example.com" maxLength={200} />
              </Form.Item>
            </>
          )}
          <Form.Item name="enabled" label={t('channel.enabled')} valuePropName="checked">
            <Switch />
          </Form.Item>
          <Space>
            <Button type="primary" htmlType="submit" loading={save.isPending}>{t('channel.save')}</Button>
            <Button loading={test.isPending} disabled={!channel.data} onClick={() => test.mutate()}>{t('channel.test')}</Button>
          </Space>
        </Form>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 12, marginBottom: 0 }}>
          {t('channel.footer')}
        </Typography.Paragraph>
      </Card>
    </Flex>
  );
}
