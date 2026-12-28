import { useMutation } from '@tanstack/react-query';
import { Alert, App, Button, Empty, Input, Modal, Select, Space, Spin, Tag } from 'antd';
import { CopyOutlined, SwapOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import {
  ApiError, chatApi,
  type AiCompareResult, type ChatModelOption, type ChatOutputStyle, type ChatRagMode,
} from '../../services/api';
import { AnswerMarkdown } from './AnswerMarkdown';

const MAX_COMPARE_MODELS = 3;

export function CompareModal({ open, onClose, models, spaces, defaultQuestion, defaultRagMode, defaultOutputStyle, defaultKbIds, onCopy }: {
  open: boolean;
  onClose: () => void;
  models: ChatModelOption[];
  spaces: { id: string; name: string }[];
  defaultQuestion: string;
  defaultRagMode: ChatRagMode;
  defaultOutputStyle: ChatOutputStyle;
  defaultKbIds: string[];
  onCopy: (text: string) => void;
}) {
  const { message } = App.useApp();
  const { t } = useI18n();
  const [question, setQuestion] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [ragMode, setRagMode] = useState<ChatRagMode>('auto');
  const [outputStyle, setOutputStyle] = useState<ChatOutputStyle>('concise');
  const [kbIds, setKbIds] = useState<string[]>([]);
  const [result, setResult] = useState<AiCompareResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuestion(defaultQuestion);
    setRagMode(defaultRagMode);
    setOutputStyle(defaultOutputStyle);
    setKbIds(defaultKbIds);
    setResult(null);
    const keys = models.map(item => `${item.providerId}::${item.model}`);
    const preferred = [
      ...models.filter(item => item.isDefault).map(item => `${item.providerId}::${item.model}`),
      ...keys,
    ];
    const unique = [...new Set(preferred)].slice(0, Math.min(2, MAX_COMPARE_MODELS));
    setSelected(unique);
    // 仅在打开时重置一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const options = models.map(item => ({
    value: `${item.providerId}::${item.model}`,
    label: `${item.name} · ${item.displayName ? `${item.displayName} (${item.model})` : item.model}${item.isDefault ? ` · ${t('ai.models.defaultTag')}` : ''}`,
  }));

  const run = useMutation({
    mutationFn: () => {
      const picked = selected.map((key) => {
        const index = key.indexOf('::');
        return { providerId: key.slice(0, index), model: key.slice(index + 2) };
      });
      return chatApi.compare({
        question: question.trim(), models: picked, ragMode, outputStyle,
        kbIds: kbIds.length ? kbIds : undefined,
      });
    },
    onSuccess: (data) => setResult(data),
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.compare.failed')),
  });

  const submit = () => {
    if (!question.trim()) {
      message.warning(t('ai.chat.emptyQuestion'));
      return;
    }
    if (selected.length < 2) {
      message.warning(t('ai.compare.selectMin'));
      return;
    }
    run.mutate();
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={1120}
      title={<Space><SwapOutlined />{t('ai.compare.title')}</Space>}
      destroyOnHidden
    >
      <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 12 }}>{t('ai.compare.desc')}</div>
      <Input.TextArea
        rows={3}
        maxLength={2000}
        showCount
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder={t('ai.compare.questionPlaceholder')}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 12 }}>
        <div>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>{t('ai.compare.models')}</div>
          <Select
            mode="multiple"
            style={{ width: '100%' }}
            value={selected}
            options={options}
            onChange={(values) => {
              if (values.length > MAX_COMPARE_MODELS) {
                message.warning(t('ai.compare.maxModels', { max: MAX_COMPARE_MODELS }));
                setSelected(values.slice(0, MAX_COMPARE_MODELS));
              } else {
                setSelected(values);
              }
            }}
            placeholder={models.length ? t('ai.compare.modelsHint') : t('ai.compare.noModels')}
          />
        </div>
        <div>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>{t('ai.chat.ragMode')}</div>
          <Select
            style={{ width: '100%' }}
            value={ragMode}
            onChange={(value) => setRagMode(value as ChatRagMode)}
            options={[
              { value: 'off', label: t('ai.chat.ragMode.off') },
              { value: 'auto', label: t('ai.chat.ragMode.auto') },
              { value: 'force', label: t('ai.chat.ragMode.force') },
            ]}
          />
        </div>
        <div>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>{t('ai.chat.outputStyle')}</div>
          <Select
            style={{ width: '100%' }}
            value={outputStyle}
            onChange={(value) => setOutputStyle(value as ChatOutputStyle)}
            options={[
              { value: 'concise', label: t('ai.chat.style.concise') },
              { value: 'standard', label: t('ai.chat.style.standard') },
              { value: 'detailed', label: t('ai.chat.style.detailed') },
            ]}
          />
        </div>
        <div>
          <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>{t('ai.chat.kbScope')}</div>
          <Select
            mode="multiple"
            allowClear
            style={{ width: '100%' }}
            value={kbIds}
            onChange={setKbIds}
            placeholder={t('ai.chat.kbAll')}
            options={spaces.map(space => ({ value: space.id, label: space.name }))}
          />
        </div>
      </div>
      <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
        <Button type="primary" icon={<SwapOutlined />} loading={run.isPending} disabled={models.length < 2} onClick={submit}>
          {run.isPending ? t('ai.compare.running') : t('ai.compare.run')}
        </Button>
        {models.length < 2 && <span style={{ fontSize: 12, color: '#94A3B8' }}>{t('ai.compare.needTwoModels')}</span>}
        {run.isPending && <Spin size="small" />}
      </div>

      {result && (
        <div style={{ marginTop: 16 }}>
          {result.insufficient && (
            <Alert type="warning" showIcon style={{ marginBottom: 10 }} message={t('ai.chat.insufficient')} />
          )}
          <div
            className="nx-ai-compare-grid"
            style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, result.results.length)}, minmax(0, 1fr))`, gap: 12 }}
          >
            {result.results.map((item) => (
              <div key={`${item.providerId}::${item.model}`} className="nx-ai-compare-card">
                <div className="nx-ai-compare-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="nx-ai-compare-name" title={item.displayName}>{item.displayName || item.model}</div>
                    <div className="nx-ai-compare-sub">{item.providerName} · {item.model}</div>
                  </div>
                  <Button
                    type="text"
                    size="small"
                    icon={<CopyOutlined />}
                    disabled={!item.answer}
                    onClick={() => onCopy(item.answer)}
                    aria-label={t('ai.chat.copy')}
                  />
                </div>
                {item.error ? (
                  <Alert type="error" showIcon message={item.error} />
                ) : (
                  <>
                    {item.reasoning ? (
                      <details className="nx-ai-compare-reasoning">
                        <summary>{t('ai.chat.thinking.title')}</summary>
                        <pre>{item.reasoning}</pre>
                      </details>
                    ) : null}
                    <div className="nx-ai-compare-answer">
                      <AnswerMarkdown text={item.answer} citationCount={result.citations.length} />
                    </div>
                  </>
                )}
                <div className="nx-ai-compare-meta">
                  <Tag bordered={false} style={{ margin: 0 }}>{t('ai.compare.duration', { ms: item.durationMs })}</Tag>
                  {(item.usage.inputTokens > 0 || item.usage.outputTokens > 0) && (
                    <span className="num">{t('ai.compare.usage', { in: item.usage.inputTokens, out: item.usage.outputTokens })}</span>
                  )}
                  {result.ragMode !== 'off' && !item.error && (
                    <Tag bordered={false} color={item.grounded ? 'green' : 'orange'} style={{ margin: 0 }}>
                      {item.grounded ? t('ai.compare.grounded') : t('ai.compare.ungrounded')}
                    </Tag>
                  )}
                  {!item.error && item.citedSources > 0 && (
                    <span className="num">{t('ai.compare.citations', { n: item.citedSources })}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          {result.citations.length > 0 && (
            <div className="nx-ai-compare-cites">
              <span className="nx-ai-cite-label">{t('ai.chat.citations')}</span>
              {result.citations.map((c, i) => (
                <Tag key={`${c.chunkId}-${i}`} bordered={false} style={{ margin: 0 }}>[{i + 1}] {c.title}</Tag>
              ))}
            </div>
          )}
        </div>
      )}

      {!result && !run.isPending && (
        <div style={{ marginTop: 24 }}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('ai.compare.empty')} />
        </div>
      )}
    </Modal>
  );
}
