import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Flex, Form, Input, Select, Space, Switch, Typography } from 'antd';
import { useEffect } from 'react';
import { useI18n } from '../../i18n';
import { ApiError, notificationApi } from '../../services/api';

export function ChannelTab() {
  const { t } = useI18n();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [form] = Form.useForm<{ channelType: string; webhookUrl: string; secret?: string; enabled: boolean }>();
  const channel = useQuery({ queryKey: ['notifications', 'channel'], queryFn: notificationApi.channel });

  useEffect(() => {
    if (channel.data) {
      form.setFieldsValue({
        channelType: channel.data.channelType,
        webhookUrl: channel.data.webhookUrl,
        enabled: channel.data.enabled,
        secret: '',
      });
    } else if (channel.isSuccess) {
      form.setFieldsValue({ channelType: 'WECOM', enabled: true, webhookUrl: '', secret: '' });
    }
  }, [channel.data, channel.isSuccess, form]);

  const save = useMutation({
    mutationFn: (values: { channelType: string; webhookUrl: string; secret?: string; enabled: boolean }) =>
      notificationApi.upsertChannel({ ...values, secret: values.secret ? values.secret : undefined }),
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

  return (
    <Flex vertical gap={14} style={{ maxWidth: 640 }}>
      <Alert
        type="info"
        showIcon
        message={t('channel.notice')}
      />
      <Card size="small">
        <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)} initialValues={{ channelType: 'WECOM', enabled: true }}>
          <Form.Item name="channelType" label={t('channel.type')} rules={[{ required: true, message: t('channel.typeRequired') }]}>
            <Select
              options={[
                { value: 'WECOM', label: t('channel.wecom') },
                { value: 'DINGTALK', label: t('channel.dingtalk') },
                { value: 'GENERIC', label: t('channel.generic') },
              ]}
            />
          </Form.Item>
          <Form.Item name="webhookUrl" label={t('channel.url')} rules={[{ required: true, message: t('channel.urlRequired') }, { type: 'url', message: t('channel.urlInvalid') }]}>
            <Input placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..." maxLength={500} />
          </Form.Item>
          <Form.Item name="secret" label={t('channel.secret')} extra={channel.data?.hasSecret ? t('channel.secretSaved') : t('channel.secretHint')}>
            <Input.Password placeholder={t('channel.optional')} maxLength={200} autoComplete="new-password" />
          </Form.Item>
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
