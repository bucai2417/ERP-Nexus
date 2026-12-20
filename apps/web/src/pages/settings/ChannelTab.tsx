import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Card, Flex, Form, Input, Select, Space, Switch, Typography } from 'antd';
import { useEffect } from 'react';
import { ApiError, notificationApi } from '../../services/api';

export function ChannelTab() {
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
      message.success('消息通道已保存');
      await qc.invalidateQueries({ queryKey: ['notifications', 'channel'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '保存失败'),
  });

  const test = useMutation({
    mutationFn: notificationApi.testChannel,
    onSuccess: (res) => {
      if (res.ok) message.success('测试消息已发送，请检查群机器人');
      else message.error(`发送失败：${res.error ?? '未知错误'}`);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : '发送失败'),
  });

  return (
    <Flex vertical gap={14} style={{ maxWidth: 640 }}>
      <Alert
        type="info"
        showIcon
        message="企业内部通知（审批派单、审批结果、超时提醒等）在生成站内消息的同时，会通过本通道推送到企业微信群机器人或钉钉群机器人；投递失败自动重试，最多 3 次。"
      />
      <Card size="small">
        <Form form={form} layout="vertical" onFinish={(values) => save.mutate(values)} initialValues={{ channelType: 'WECOM', enabled: true }}>
          <Form.Item name="channelType" label="通道类型" rules={[{ required: true, message: '请选择通道类型' }]}>
            <Select
              options={[
                { value: 'WECOM', label: '企业微信群机器人' },
                { value: 'DINGTALK', label: '钉钉群机器人' },
                { value: 'GENERIC', label: '通用 Webhook（JSON）' },
              ]}
            />
          </Form.Item>
          <Form.Item name="webhookUrl" label="Webhook 地址" rules={[{ required: true, message: '请输入 Webhook 地址' }, { type: 'url', message: '请输入合法的 URL' }]}>
            <Input placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..." maxLength={500} />
          </Form.Item>
          <Form.Item name="secret" label="加签密钥（钉钉可选）" extra={channel.data?.hasSecret ? '已保存密钥；留空保持不变，填写则覆盖。' : '钉钉机器人开启加签时填写。'}>
            <Input.Password placeholder="可选" maxLength={200} autoComplete="new-password" />
          </Form.Item>
          <Form.Item name="enabled" label="启用推送" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Space>
            <Button type="primary" htmlType="submit" loading={save.isPending}>保存配置</Button>
            <Button loading={test.isPending} disabled={!channel.data} onClick={() => test.mutate()}>发送测试消息</Button>
          </Space>
        </Form>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 12, marginBottom: 0 }}>
          保存后，新产生的通知会自动进入外发队列；配置变更与测试发送仅限拥有「消息通道配置」权限的账号。
        </Typography.Paragraph>
      </Card>
    </Flex>
  );
}
