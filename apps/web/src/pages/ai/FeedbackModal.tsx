import { useMutation } from '@tanstack/react-query';
import { App, Form, Input, Modal, Select } from 'antd';
import { useI18n } from '../../i18n';
import { ApiError, chatApi, type ChatFeedback, type ChatTurn } from '../../services/api';

const REASONS = ['inaccurate', 'missing_citation', 'outdated', 'format', 'other'] as const;

export function FeedbackModal({ turn, onClose, onSubmitted }: {
  turn: ChatTurn | null;
  onClose: () => void;
  onSubmitted: (turnId: string, feedback: ChatFeedback | null) => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [form] = Form.useForm();

  const submit = useMutation({
    mutationFn: (values: { reason: string; comment?: string }) => chatApi.submitFeedback(turn!.id, {
      rating: 'down', reason: values.reason, comment: values.comment?.trim() || null,
    }),
    onSuccess: (res) => {
      onSubmitted(res.turnId, res.feedback);
      message.success(t('ai.feedback.dislikeDone'));
      onClose();
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.feedback.failed')),
  });

  return (
    <Modal
      open={Boolean(turn)}
      title={t('ai.feedback.modalTitle')}
      okText={t('ai.feedback.submit')}
      cancelText={t('common.cancel')}
      confirmLoading={submit.isPending}
      onCancel={onClose}
      onOk={() => form.submit()}
      destroyOnHidden
    >
      <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 12 }}>{t('ai.feedback.modalDesc')}</div>
      <Form
        key={turn?.id ?? 'none'}
        form={form}
        layout="vertical"
        initialValues={{ reason: 'inaccurate' }}
        onFinish={(values) => submit.mutate(values as { reason: string; comment?: string })}
      >
        <Form.Item
          label={t('ai.feedback.reason')}
          name="reason"
          rules={[{ required: true, message: t('ai.feedback.reasonRequired') }]}
        >
          <Select options={REASONS.map(value => ({ value, label: t(`ai.feedback.reason.${value}`) }))} />
        </Form.Item>
        <Form.Item label={t('ai.feedback.comment')} name="comment">
          <Input.TextArea rows={4} maxLength={1000} showCount placeholder={t('ai.feedback.commentPlaceholder')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
