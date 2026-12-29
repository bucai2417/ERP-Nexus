import { useI18n } from '../../i18n';
import {
  ArrowDownOutlined, ArrowUpOutlined, AudioOutlined, BookOutlined, BulbOutlined, CheckOutlined, CloseOutlined, CopyOutlined, DeleteOutlined,
  DislikeFilled, DislikeOutlined, DownloadOutlined, EditOutlined, ExportOutlined, FileImageOutlined, FileOutlined,
  FilePdfOutlined, FileTextOutlined, FolderOutlined, LikeFilled, LikeOutlined, LinkOutlined, LoadingOutlined, MenuOutlined,
  MessageOutlined, PaperClipOutlined, PlusOutlined, PushpinFilled, PushpinOutlined, ReloadOutlined,
  RobotOutlined, SafetyCertificateOutlined, SearchOutlined, SendOutlined, SettingOutlined, ShareAltOutlined, ApiOutlined, StopOutlined,
  SwapOutlined, ThunderboltOutlined, ScheduleOutlined, ToolOutlined, UndoOutlined, VideoCameraOutlined, WarningOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, App, Avatar, Button, Drawer, Dropdown, Empty, Form, Image, Input, InputNumber, Modal, Popconfirm, Popover,
  Progress, Result, Segmented, Select, Space, Spin, Switch, Tag, Tooltip, Typography,
} from 'antd';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { PERMISSIONS } from '@nexus/shared';
import {
  aiApi, aiScheduledTaskApi, authApi, chatApi, ApiError, identityApi, modelApi, ragApi,
  type AgentPendingConfirm, type AiPromptLibraryItem, type ChatActiveRun, type ChatAttachment, type ChatAttachmentKind,
  type ChatCitation, type ChatConversation, type ChatFeedback, type ChatOutputStyle, type ChatRagMode, type ChatRequest,
  type ChatToolSource, type ChatTraceEntry, type ChatTurn, type AiTaskScheduleConfig,
} from '../../services/api';
import { AiScheduleFields, inferScheduleFromText, scheduleConfigFromForm, scheduleFormValues } from '../automation/AiScheduleFields';
import { useIsMobile } from '../../hooks/useIsMobile';
import { DocDetailDrawer } from '../knowledge/DocDetailDrawer';
import { AnswerMarkdown } from './AnswerMarkdown';
import { CompareModal } from './CompareModal';
import { FeedbackModal } from './FeedbackModal';
import { PromptLibraryDrawer } from './PromptLibraryDrawer';
import { ShareModal } from './ShareModal';
import { ToolSourceDrawer } from './ToolSourceDrawer';
import { ExternalAgentAccessDrawer } from '../../components/ExternalAgentAccessDrawer';

const { Title, Text } = Typography;

interface ChatSettings {
  providerId: string | null;
  model: string | null;
  ragMode: ChatRagMode;
  outputStyle: ChatOutputStyle;
  kbIds: string[];
}

interface TurnFailure {
  code: string;
  message: string;
  retryable: boolean;
}

interface RetryState {
  attempt: number;
  max: number;
}

interface PendingTurn {
  question: string;
  answer: string;
  reasoning?: string;
  citations: ChatCitation[];
  attachments?: ChatAttachment[];
  toolSources?: ChatToolSource[];
  insufficient?: boolean;
  ragMode?: ChatRagMode;
  context?: { usedTokens: number; maxTokens: number; ratio: number } | null;
  compact?: { compactedTurns: number; savedTokens: number } | null;
  usage?: { inputTokens: number; outputTokens: number };
  durationMs?: number;
  mode?: string;
  trace?: ChatTraceEntry[];
  pendingConfirm?: AgentPendingConfirm | null;
  runId?: string;
  failure?: TurnFailure | null;
  retry?: RetryState | null;
  warning?: { code?: string; message: string } | null;
}

type RunStatus = 'starting' | 'running' | 'suspended' | 'error';

/** 单个会话的独立运行：与服务端 run 解耦，本地连接断开不会中止后台生成。 */
interface RunEntry {
  key: string;
  viewKey: string;
  conversationId: string | null;
  runId: string | null;
  question: string;
  attachments?: ChatAttachment[];
  pending: PendingTurn;
  status: RunStatus;
  controller: AbortController;
  streaming: boolean;
  stopRequested: boolean;
  lastSeq: number;
  terminal: boolean;
  serverFailed: boolean;
  failure: TurnFailure | null;
  body?: ChatRequest;
  createdAt: number;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function failureFromEvent(data: Record<string, unknown>, fallback: string): TurnFailure {
  return {
    code: typeof data.code === 'string' && data.code ? data.code : 'UNKNOWN',
    message: typeof data.message === 'string' && data.message ? data.message : fallback,
    retryable: Boolean(data.retryable),
  };
}

function failureFromClient(err: unknown, fallback: string, networkFallback: string): TurnFailure {
  if (err instanceof ApiError) {
    return {
      code: err.status ? `HTTP_${err.status}` : 'UNKNOWN',
      message: err.message || fallback,
      retryable: err.status >= 500 || err.status === 429,
    };
  }
  return { code: 'NETWORK', message: networkFallback, retryable: true };
}

/** 模型已经产出内容或调用过工具时不再自动重发请求，避免重复消耗 tokens 与重复工具副作用。 */
function hasModelOutput(entry: RunEntry): boolean {
  return Boolean(
    entry.pending.answer || entry.pending.reasoning || entry.pending.pendingConfirm
      || (entry.pending.trace?.length ?? 0) > 0 || (entry.pending.toolSources?.length ?? 0) > 0
      || (entry.pending.usage?.inputTokens ?? 0) > 0 || (entry.pending.usage?.outputTokens ?? 0) > 0,
  );
}

const DEFAULT_SETTINGS: ChatSettings = { providerId: null, model: null, ragMode: 'auto', outputStyle: 'concise', kbIds: [] };
const MAX_ATTACHMENT_BYTES = 7 * 1024 * 1024;
const MAX_ATTACHMENTS = 6;

function formatFileSize(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '0 B';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

function attachmentKindIcon(kind: ChatAttachmentKind) {
  if (kind === 'image') return <FileImageOutlined />;
  if (kind === 'video') return <VideoCameraOutlined />;
  if (kind === 'audio') return <AudioOutlined />;
  if (kind === 'document' || kind === 'text') return <FileTextOutlined />;
  return <FileOutlined />;
}

function AttachmentCards({ items }: { items: ChatAttachment[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div className="nx-ai-attach-grid">
      {items.map((item) => {
        if (item.kind === 'image') {
          return (
            <div key={item.id} className="nx-ai-attach-image-tile">
              <Image
                src={item.url}
                alt={item.fileName}
                style={{ maxWidth: 220, maxHeight: 240, objectFit: 'cover', borderRadius: 10, border: '1px solid #E5E7EB' }}
                preview={{ mask: t('ai.chat.attach.preview') }}
              />
              <div className="nx-ai-attach-caption">
                <span className="nx-ai-attach-name" title={item.fileName}>{item.fileName}</span>
                <span className="nx-ai-attach-meta">{formatFileSize(item.size)}</span>
              </div>
            </div>
          );
        }
        if (item.kind === 'video') {
          return (
            <div key={item.id} className="nx-ai-attach-media-wrap">
              <video className="nx-ai-attach-video" controls preload="metadata" src={item.url} />
              <div className="nx-ai-attach-caption">
                <span className="nx-ai-attach-name" title={item.fileName}>{item.fileName}</span>
                <span className="nx-ai-attach-meta">{formatFileSize(item.size)}</span>
              </div>
            </div>
          );
        }
        if (item.kind === 'audio') {
          return (
            <div key={item.id} className="nx-ai-attach-card">
              <span className="nx-ai-attach-card-icon"><AudioOutlined /></span>
              <div className="nx-ai-attach-card-main">
                <div className="nx-ai-attach-name" title={item.fileName}>{item.fileName}</div>
                <audio className="nx-ai-attach-audio" controls preload="none" src={item.url} />
              </div>
            </div>
          );
        }
        return (
          <div key={item.id} className="nx-ai-attach-card">
            <span className="nx-ai-attach-card-icon">{attachmentKindIcon(item.kind)}</span>
            <div className="nx-ai-attach-card-main">
              <div className="nx-ai-attach-name" title={item.fileName}>{item.fileName}</div>
              <div className="nx-ai-attach-meta">
                <span>{t(`ai.chat.attach.kind.${item.kind}`)}</span>
                <span>{formatFileSize(item.size)}</span>
                <span>{item.parsed ? t('ai.chat.attach.parsed') : t('ai.chat.attach.notParsed')}</span>
                {item.warnings?.length ? (
                  <Tooltip title={item.warnings.join('；')}>
                    <WarningOutlined style={{ color: '#F59E0B' }} />
                  </Tooltip>
                ) : null}
              </div>
            </div>
            <a
              className="nx-ai-attach-download"
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              download={item.fileName}
              title={t('ai.chat.attach.download')}
              aria-label={t('ai.chat.attach.download')}
            >
              <DownloadOutlined />
            </a>
          </div>
        );
      })}
    </div>
  );
}

function PendingAttachmentStrip({ items, uploading, onRemove }: {
  items: ChatAttachment[];
  uploading: number;
  onRemove: (item: ChatAttachment) => void;
}) {
  const { t } = useI18n();
  if (!items.length && uploading <= 0) return null;
  return (
    <div className="nx-ai-pending-attach">
      {items.map((item) => (
        <div key={item.id} className="nx-ai-pending-item">
          {item.kind === 'image'
            ? <img className="nx-ai-pending-item-thumb" src={item.url} alt={item.fileName} />
            : <span className="nx-ai-attach-card-icon">{attachmentKindIcon(item.kind)}</span>}
          <div className="nx-ai-attach-card-main">
            <div className="nx-ai-attach-name" title={item.fileName}>{item.fileName}</div>
            <div className="nx-ai-attach-meta">
              {t(`ai.chat.attach.kind.${item.kind}`)} · {formatFileSize(item.size)}
            </div>
          </div>
          <Tooltip title={t('ai.chat.attach.remove')}>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              onClick={() => onRemove(item)}
              aria-label={t('ai.chat.attach.remove')}
            />
          </Tooltip>
        </div>
      ))}
      {uploading > 0 && (
        <div className="nx-ai-pending-item">
          <span className="nx-ai-attach-card-icon"><LoadingOutlined /></span>
          <div className="nx-ai-attach-card-main">
            <div className="nx-ai-attach-name">{t('ai.chat.attach.uploading')}</div>
          </div>
        </div>
      )}
    </div>
  );
}

const SUGGESTIONS = [
  { titleKey: 'ai.chat.suggest.policy.title', descKey: 'ai.chat.suggest.policy.desc', question: '差旅报销需要哪些材料和审批流程？' },
  { titleKey: 'ai.chat.suggest.sales.title', descKey: 'ai.chat.suggest.sales.desc', question: '销售订单审批需要谁确认？' },
  { titleKey: 'ai.chat.suggest.finance.title', descKey: 'ai.chat.suggest.finance.desc', question: '请概述知识库中的财务制度要点' },
  { titleKey: 'ai.agent.suggest.overview.title', descKey: 'ai.agent.suggest.overview.desc', question: '请汇总本月的销售、采购与库存关键指标' },
  { titleKey: 'ai.agent.suggest.tasks.title', descKey: 'ai.agent.suggest.tasks.desc', question: '查看当前待办任务和风险预警' },
  { titleKey: 'ai.agent.suggest.draft.title', descKey: 'ai.agent.suggest.draft.desc', question: '帮我起草一张销售订单草稿，请先查询可用的客户和物料' },
];

const SLASH_COMMANDS = [
  { cmd: 'compact', labelKey: 'ai.chat.cmd.compact' },
  { cmd: 'clear', labelKey: 'ai.chat.cmd.clear' },
  { cmd: 'export', labelKey: 'ai.chat.cmd.export' },
  { cmd: 'new', labelKey: 'ai.chat.cmd.new' },
  { cmd: 'context', labelKey: 'ai.chat.cmd.context' },
  { cmd: 'help', labelKey: 'ai.chat.cmd.help' },
  { cmd: 'top', labelKey: 'ai.chat.cmd.top' },
  { cmd: 'bottom', labelKey: 'ai.chat.cmd.bottom' },
  { cmd: 'find', labelKey: 'ai.chat.cmd.find' },
  { cmd: 'retry', labelKey: 'ai.chat.cmd.retry' },
  { cmd: 'model', labelKey: 'ai.chat.cmd.model' },
  { cmd: 'mode', labelKey: 'ai.chat.cmd.mode' },
  { cmd: 'tools', labelKey: 'ai.chat.cmd.tools' },
  { cmd: 'usage', labelKey: 'ai.chat.cmd.usage' },
  { cmd: 'title', labelKey: 'ai.chat.cmd.title' },
  { cmd: 'schedule', labelKey: 'ai.chat.cmd.schedule' },
  { cmd: 'taskcmd', labelKey: 'ai.chat.cmd.taskcmd' },
  { cmd: 'template', labelKey: 'ai.chat.cmd.template' },
];

const MODE_META: Record<string, { key: string; color: string }> = {
  RAG: { key: 'ai.chat.mode.RAG', color: 'geekblue' },
  AGENT: { key: 'ai.chat.mode.AGENT', color: 'purple' },
  LOCAL: { key: 'ai.chat.mode.LOCAL', color: 'default' },
  FALLBACK: { key: 'ai.chat.mode.FALLBACK', color: 'orange' },
  RAG_PARTIAL: { key: 'ai.chat.mode.RAG_PARTIAL', color: 'gold' },
  REVIEW: { key: 'ai.chat.mode.REVIEW', color: 'red' },
  STOPPED: { key: 'ai.chat.mode.STOPPED', color: 'default' },
};

const TRACE_STATUS_META: Record<string, { key: string; color: string }> = {
  ok: { key: 'ai.agent.traceStatus.ok', color: 'green' },
  running: { key: 'ai.agent.traceStatus.running', color: 'blue' },
  confirm_required: { key: 'ai.agent.traceStatus.confirm_required', color: 'orange' },
  denied: { key: 'ai.agent.traceStatus.denied', color: 'red' },
  error: { key: 'ai.agent.traceStatus.error', color: 'red' },
};

const CITATION_KIND_META: Record<string, { key: string; color: string }> = {
  doc: { key: 'ai.chat.citationKindDoc', color: 'geekblue' },
  qa: { key: 'ai.chat.citationKindQa', color: 'purple' },
  file: { key: 'ai.chat.citationKindFile', color: 'cyan' },
  url: { key: 'ai.chat.citationKindUrl', color: 'green' },
};

/** 仅允许 http/https 外链，避免引用数据里的异常协议进入 href。 */
function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

interface NavMark {
  id: string;
  index: number;
  preview: string;
  compacted: boolean;
}

function groupConversations(items: ChatConversation[]) {
  const pinned = items.filter(c => c.pinned);
  const rest = items.filter(c => !c.pinned);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86400000;
  const buckets: Record<'today' | 'yesterday' | 'week' | 'earlier', ChatConversation[]> = {
    today: [], yesterday: [], week: [], earlier: [],
  };
  for (const c of rest) {
    const ts = new Date(c.updatedAt).getTime();
    if (ts >= startOfToday) buckets.today.push(c);
    else if (ts >= startOfToday - day) buckets.yesterday.push(c);
    else if (ts >= startOfToday - 6 * day) buckets.week.push(c);
    else buckets.earlier.push(c);
  }
  const groups: { key: string; labelKey: string; items: ChatConversation[] }[] = [];
  if (pinned.length) groups.push({ key: 'pinned', labelKey: 'ai.chat.group.pinned', items: pinned });
  for (const key of ['today', 'yesterday', 'week', 'earlier'] as const) {
    if (buckets[key].length) groups.push({ key, labelKey: `ai.chat.group.${key}`, items: buckets[key] });
  }
  return groups;
}

function CitationSources({ citations, onOpen }: { citations: ChatCitation[]; onOpen: (index: number) => void }) {
  const { t } = useI18n();
  if (!citations.length) return null;
  return (
    <div className="nx-ai-cite-row">
      <span className="nx-ai-cite-label"><BookOutlined /> {t('ai.chat.citations')}</span>
      {citations.map((c, i) => (
        <button key={`${c.chunkId}-${i}`} type="button" className="nx-ai-cite-chip" onClick={() => onOpen(i)}>
          <span className="nx-ai-cite-chip-num">[{i + 1}]</span>
          <span className="nx-ai-cite-chip-title">{c.title}{c.heading ? ` · ${c.heading}` : ''}</span>
        </button>
      ))}
    </div>
  );
}

function TraceList({ trace }: { trace: ChatTraceEntry[] }) {
  const { t } = useI18n();
  return (
    <div className="nx-ai-trace-list">
      {trace.map((item, index) => {
        const statusMeta = TRACE_STATUS_META[item.status];
        const statusLabel = statusMeta ? t(statusMeta.key) : item.status;
        const sourceLabel = item.source === 'explicit' || item.source === 'openapi'
          ? t(`ai.agent.toolSource.${item.source}`)
          : item.source;
        return (
          <div key={`${item.tool}-${index}`} className="nx-ai-trace-item">
            <div className="nx-ai-trace-row">
              <span className="nx-ai-trace-tool">{item.tool}</span>
              <Tag bordered={false} style={{ margin: 0 }}>{sourceLabel}</Tag>
              <Tag bordered={false} color={statusMeta?.color ?? 'default'} style={{ margin: 0 }}>{statusLabel}</Tag>
              {item.durationMs > 0 && (
                <span className="num nx-ai-trace-duration">{t('ai.agent.traceDuration', { ms: item.durationMs })}</span>
              )}
            </div>
            {item.summary && <div className="nx-ai-trace-summary">{item.summary}</div>}
            {item.permissions?.length ? (
              <div className="nx-ai-trace-meta">
                {t('ai.agent.tracePermissions')}：{item.permissions.join('、')}
              </div>
            ) : null}
            {item.args && Object.keys(item.args).length > 0 && (
              <pre className="nx-ai-trace-args">{JSON.stringify(item.args, null, 2).slice(0, 600)}</pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

function RetrievalSummary({ mode, hits, insufficient }: { mode: ChatRagMode; hits: number; insufficient?: boolean }) {
  const { t } = useI18n();
  let detail: string;
  if (mode === 'off') detail = t('ai.chat.thinking.off');
  else if (hits > 0) {
    detail = insufficient ? t('ai.chat.thinking.notEnough', { n: hits }) : t('ai.chat.thinking.hits', { n: hits });
  } else detail = t('ai.chat.thinking.miss');
  return (
    <div className="nx-ai-thinking-meta">
      <BookOutlined />
      <span>{t('ai.chat.thinking.retrieval')}</span>
      <span className="nx-ai-thinking-mode">{t(`ai.chat.ragMode.${mode}`)}</span>
      <span className="nx-ai-thinking-detail">{detail}</span>
    </div>
  );
}

function ThinkingPanel({ reasoning, live = false, trace = [], retrieval }: {
  reasoning?: string;
  live?: boolean;
  trace?: ChatTraceEntry[];
  retrieval?: { mode: ChatRagMode; hits: number; insufficient?: boolean } | null;
}) {
  const { t } = useI18n();
  const [override, setOverride] = useState<boolean | null>(null);
  const wasLive = useRef(false);
  if (live) wasLive.current = true;
  const text = (reasoning ?? '').trim();
  const hasTrace = trace.length > 0;
  if (!text && !hasTrace && !live) return null;
  const open = override ?? (live || wasLive.current);
  return (
    <div className="nx-ai-thinking">
      <button
        type="button"
        className="nx-ai-thinking-toggle"
        onClick={() => setOverride(!open)}
        aria-expanded={open}
      >
        <BulbOutlined />
        <span className="nx-ai-thinking-title">{t('ai.chat.thinking.title')}</span>
        {live && (
          <span className="nx-ai-thinking-live"><LoadingOutlined spin /> {t('ai.chat.thinking.live')}</span>
        )}
        {text && <span className="nx-ai-thinking-count">{t('ai.chat.thinking.chars', { n: text.length })}</span>}
        {hasTrace && (
          <span className="nx-ai-thinking-count"><ToolOutlined /> {t('ai.chat.thinking.toolCalls', { n: trace.length })}</span>
        )}
        <span className="nx-ai-thinking-caret">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="nx-ai-thinking-body">
          {retrieval && <RetrievalSummary mode={retrieval.mode} hits={retrieval.hits} insufficient={retrieval.insufficient} />}
          {text ? (
            <div className="nx-ai-thinking-text">{text}</div>
          ) : live ? (
            <div className="nx-ai-thinking-wait">
              <LoadingOutlined spin />
              <span>{t('ai.chat.thinking.analyzing')}</span>
            </div>
          ) : null}
          {hasTrace && (
            <div className="nx-ai-thinking-traces">
              <div className="nx-ai-thinking-subtitle">{t('ai.agent.traceTitle', { n: trace.length })}</div>
              <TraceList trace={trace} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ErrorCard({ failure, maxRetries, partial, onRetry, onCopy }: {
  failure: TurnFailure;
  maxRetries: number;
  partial: boolean;
  onRetry: () => void;
  onCopy: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="nx-ai-error-card" role="alert">
      <div className="nx-ai-error-head">
        <WarningOutlined />
        <span>{t('ai.chat.errorTitle')}</span>
        <Tag bordered={false} color={failure.retryable ? 'orange' : 'red'} style={{ margin: 0 }}>{failure.code}</Tag>
        {failure.retryable && maxRetries > 0 && (
          <span className="nx-ai-error-exhausted">{t('ai.chat.errorRetryExhausted', { max: maxRetries })}</span>
        )}
      </div>
      <div className="nx-ai-error-msg">{failure.message}</div>
      {partial && <div className="nx-ai-error-msg" style={{ color: '#64748B' }}>{t('ai.chat.errorPartialHint')}</div>}
      <div className="nx-ai-error-actions">
        <Button size="small" type="primary" icon={<ReloadOutlined />} onClick={onRetry}>
          {t('ai.chat.errorRetry')}
        </Button>
        <Button size="small" icon={<CopyOutlined />} onClick={onCopy}>
          {t('ai.chat.copy')}
        </Button>
      </div>
    </div>
  );
}

function formatShortTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch));
}

function ToolSourceChips({ sources, onOpen }: { sources: ChatToolSource[]; onOpen: (source: ChatToolSource) => void }) {
  const { t } = useI18n();
  if (!sources.length) return null;
  return (
    <div className="nx-ai-cite-row">
      <span className="nx-ai-cite-label"><ToolOutlined /> {t('ai.chat.toolSources.label')}</span>
      {sources.map(source => (
        <button key={source.id} type="button" className="nx-ai-toolsource-chip" onClick={() => onOpen(source)}>
          <span className="nx-ai-toolsource-chip-id">[{source.id}]</span>
          <span className="nx-ai-toolsource-chip-title">
            {source.title}
            {source.recordCount !== null ? ` · ${t('ai.chat.toolSources.records', { n: source.recordCount })}` : ''}
          </span>
        </button>
      ))}
    </div>
  );
}

interface TurnViewProps {
  turn: ChatTurn;
  onOpenCitation: (citations: ChatCitation[], index: number) => void;
  onCopy: (text: string) => void;
  onEdit: (turn: ChatTurn) => void;
  onRegenerate: (turn: ChatTurn) => void;
  onFeedback: (turn: ChatTurn, rating: 'up' | 'down') => void;
  onOpenToolSources: (sources: ChatToolSource[], focusId: string | null) => void;
  feedbackBusyId?: string | null;
  disabled: boolean;
}

function TurnView({
  turn, onOpenCitation, onCopy, onEdit, onRegenerate, onFeedback, onOpenToolSources, feedbackBusyId, disabled,
}: TurnViewProps) {
  const { t } = useI18n();
  const meta = MODE_META[turn.mode] ?? { key: 'ai.chat.mode.LOCAL', color: 'default' };
  const stats = turn.ragStats;
  const usage = turn.usage ?? { inputTokens: 0, outputTokens: 0 };
  const toolSources = turn.toolSources ?? [];
  const rating = turn.feedback?.rating ?? null;
  const busy = feedbackBusyId === turn.id;
  return (
    <div className="nx-ai-turn" data-turn-id={turn.id}>
      {turn.compacted && (
        <div className="nx-ai-compacted-divider">
          <span>{t('ai.chat.compactedDivider')}</span>
        </div>
      )}
      <div className="nx-ai-msg-user">
        <div className="nx-ai-msg-user-actions">
          <Tooltip title={t('ai.chat.copy')}>
            <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => onCopy(turn.question)} />
          </Tooltip>
          <Tooltip title={t('ai.chat.edit')}>
            <Button type="text" size="small" icon={<EditOutlined />} disabled={disabled} onClick={() => onEdit(turn)} />
          </Tooltip>
        </div>
        <div className="nx-ai-msg-user-body">
          <div className="nx-ai-bubble-user">{turn.question}</div>
          <AttachmentCards items={turn.attachments ?? []} />
        </div>
      </div>
      <div className="nx-ai-msg-assistant">
        <Avatar icon={<RobotOutlined />} size={30} className="nx-ai-avatar" />
        <div className="nx-ai-assistant-body">
          <ThinkingPanel
            reasoning={turn.reasoning}
            trace={turn.trace ?? []}
            retrieval={stats ? { mode: stats.mode, hits: stats.hits, insufficient: stats.insufficient } : null}
          />
          <div className="nx-ai-bubble-assistant">
            <AnswerMarkdown
              text={turn.answer}
              citationCount={turn.citations.length}
              onCitation={(index) => onOpenCitation(turn.citations, index)}
              toolSources={toolSources}
              onToolSource={(id) => onOpenToolSources(toolSources, id)}
            />
          </div>
          {stats?.insufficient && ((stats?.hits ?? 0) > 0 || stats?.mode === 'force') && (
            <div><Tag bordered={false} color="orange" style={{ margin: 0 }}>{t('ai.chat.insufficient')}</Tag></div>
          )}
          {stats?.uncited && (
            <div><Tag bordered={false} color="gold" style={{ margin: 0 }}>{t('ai.chat.uncited')}</Tag></div>
          )}
          {Boolean(stats?.invalidCitations) && (
            <div>
              <Tag bordered={false} color="volcano" style={{ margin: 0 }}>
                {t('ai.chat.invalidCitations', { n: stats?.invalidCitations ?? 0 })}
              </Tag>
            </div>
          )}
          {stats?.modelError && (
            <div className="nx-ai-warning-note">
              <WarningOutlined />
              <span>{t('ai.chat.modelFallbackNotice', { message: stats.modelError })}</span>
            </div>
          )}
          <CitationSources citations={turn.citations} onOpen={(index) => onOpenCitation(turn.citations, index)} />
          <ToolSourceChips
            sources={toolSources}
            onOpen={(source) => onOpenToolSources(toolSources, source.id)}
          />
          <div className="nx-ai-meta">
            <Tag bordered={false} color={meta.color} style={{ margin: 0 }}>{t(meta.key)}</Tag>
            {stats?.model && <span className="nx-ai-meta-model">{stats.model}</span>}
            {stats?.compacted && <span>{t('ai.chat.memoryCompacted')}</span>}
            {(usage.inputTokens > 0 || usage.outputTokens > 0) && (
              <span className="num">{t('ai.chat.usage', { in: usage.inputTokens, out: usage.outputTokens, ms: turn.durationMs })}</span>
            )}
            <span className="num">{formatShortTime(turn.createdAt)}</span>
            <span className="nx-ai-meta-actions">
              <Tooltip title={t('ai.feedback.like')}>
                <Button
                  type="text"
                  size="small"
                  className={rating === 'up' ? 'nx-ai-feedback-on is-up' : undefined}
                  loading={busy}
                  icon={rating === 'up' ? <LikeFilled /> : <LikeOutlined />}
                  onClick={() => onFeedback(turn, 'up')}
                  aria-label={t('ai.feedback.like')}
                />
              </Tooltip>
              <Tooltip title={t('ai.feedback.dislike')}>
                <Button
                  type="text"
                  size="small"
                  className={rating === 'down' ? 'nx-ai-feedback-on is-down' : undefined}
                  loading={busy}
                  icon={rating === 'down' ? <DislikeFilled /> : <DislikeOutlined />}
                  onClick={() => onFeedback(turn, 'down')}
                  aria-label={t('ai.feedback.dislike')}
                />
              </Tooltip>
              <Tooltip title={t('ai.chat.copy')}>
                <Button type="text" size="small" icon={<CopyOutlined />} onClick={() => onCopy(turn.answer)} />
              </Tooltip>
              <Tooltip title={t('ai.chat.regenerate')}>
                <Button type="text" size="small" icon={<ReloadOutlined />} disabled={disabled} onClick={() => onRegenerate(turn)} />
              </Tooltip>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiCenter() {
  const { message, modal } = App.useApp();
  const { t } = useI18n();
  const qc = useQueryClient();
  const isMobile = useIsMobile(1024);
  const me = useQuery({ queryKey: ['me'], queryFn: authApi.me });
  const permissions = me.data?.user.permissions ?? [];
  const allowed = permissions.includes(PERMISSIONS.AI_ASSISTANT_USE);
  const canConfirm = permissions.includes(PERMISSIONS.AI_PROPOSAL_CONFIRM);
  const modelUseAllowed = permissions.includes(PERMISSIONS.AI_MODEL_USE);
  const canManageTasks = permissions.includes(PERMISSIONS.AUTOMATION_MANAGE)
    || permissions.includes(PERMISSIONS.SYSTEM_JOB_MANAGE);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState(() => `draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [archivedView, setArchivedView] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [input, setInput] = useState('');
  const [settings, setSettings] = useState<ChatSettings>(DEFAULT_SETTINGS);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [extAgentOpen, setExtAgentOpen] = useState(false);
  const [editing, setEditing] = useState<{ turnId: string; question: string } | null>(null);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [renameTarget, setRenameTarget] = useState<ChatConversation | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [citationView, setCitationView] = useState<{ citations: ChatCitation[]; index: number } | null>(null);
  const [docViewId, setDocViewId] = useState<string | null>(null);
  const canManageDocs = Boolean(me.data?.user.permissions?.includes(PERMISSIONS.AI_CONFIG_MANAGE));
  const [showBack, setShowBack] = useState(false);
  const [resumingKey, setResumingKey] = useState<string | null>(null);
  const [navHover, setNavHover] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedulePreviewConfig, setSchedulePreviewConfig] = useState<AiTaskScheduleConfig | null>(null);
  const [scheduleSubmitting, setScheduleSubmitting] = useState(false);
  const [scheduleForm] = Form.useForm();
  const scheduleKind = Form.useWatch('kind', scheduleForm) ?? 'DAILY';
  const [compareOpen, setCompareOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [toolSourceView, setToolSourceView] = useState<{ sources: ChatToolSource[]; focusId: string | null } | null>(null);
  const [feedbackTarget, setFeedbackTarget] = useState<ChatTurn | null>(null);
  const [feedbackBusyId, setFeedbackBusyId] = useState<string | null>(null);
  const [prefForm] = Form.useForm();
  const prefsSynced = useRef(false);
  const prefsSeedRef = useRef<Record<string, unknown> | null>(null);
  const runsRef = useRef<Map<string, RunEntry>>(new Map());
  const [, setRunsTick] = useState(0);
  const activeIdRef = useRef<string | null>(null);
  const draftKeyRef = useRef(draftKey);
  const maxRetriesRef = useRef(2);
  const streamingPrefRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const freshIdsRef = useRef<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);

  const prefsQuery = useQuery({ queryKey: ['ai', 'chat', 'preferences'], queryFn: chatApi.preferences, enabled: allowed });
  const modelsQuery = useQuery({ queryKey: ['ai', 'models'], queryFn: modelApi.catalog, enabled: allowed });
  const spacesQuery = useQuery({ queryKey: ['ai', 'rag', 'spaces'], queryFn: ragApi.spaces, enabled: allowed });
  const toolsQuery = useQuery({ queryKey: ['ai', 'tools'], queryFn: aiApi.tools, enabled: allowed });
  const usageQuery = useQuery({ queryKey: ['ai', 'usage', 1], queryFn: () => aiApi.usage(1), enabled: allowed });
  const schedulePreview = useQuery({
    queryKey: ['ai', 'scheduled-tasks', 'schedule-preview', JSON.stringify(schedulePreviewConfig)],
    queryFn: () => aiScheduledTaskApi.previewSchedule(schedulePreviewConfig!),
    enabled: scheduleOpen && Boolean(schedulePreviewConfig),
    retry: false,
  });
  const scheduleUsers = useQuery({
    queryKey: ['identity', 'users', 'task-notify'],
    queryFn: () => identityApi.users({ page: 1, size: 100 }),
    enabled: scheduleOpen && canManageTasks,
  });
  const convsQuery = useQuery({
    queryKey: ['ai', 'chat', 'conversations', archivedView ? 'archived' : 'active', keyword.trim()],
    queryFn: () => chatApi.conversations({ keyword: keyword.trim() || undefined, archived: archivedView, page: 1, size: 100 }),
    enabled: allowed,
  });
  const historyQuery = useQuery({
    queryKey: ['ai', 'chat', 'history', activeId],
    queryFn: () => chatApi.history(activeId!, 100),
    enabled: allowed && Boolean(activeId),
  });
  const streamingPref = prefsQuery.data?.streaming ?? true;
  const maxRetries = prefsQuery.data?.maxRetries ?? 2;
  maxRetriesRef.current = maxRetries;
  streamingPrefRef.current = streamingPref;
  activeIdRef.current = activeId;
  draftKeyRef.current = draftKey;

  useEffect(() => {
    if (prefsQuery.data && !prefsSynced.current) {
      prefsSynced.current = true;
      setSettings({
        providerId: prefsQuery.data.providerId,
        model: prefsQuery.data.model ?? null,
        ragMode: prefsQuery.data.ragMode,
        outputStyle: prefsQuery.data.outputStyle,
        kbIds: prefsQuery.data.kbIds ?? [],
      });
    }
  }, [prefsQuery.data]);

  const openedConversation = historyQuery.data?.conversation;
  useEffect(() => {
    if (!openedConversation || openedConversation.id !== activeId) return;
    setSettings({
      providerId: openedConversation.providerId ?? null,
      model: openedConversation.model ?? null,
      ragMode: openedConversation.ragMode,
      outputStyle: openedConversation.outputStyle,
      kbIds: openedConversation.kbIds ?? [],
    });
  }, [openedConversation?.id, activeId]);

  const models = modelsQuery.data?.items ?? [];
  const envFallback = modelsQuery.data?.envFallback ?? null;
  const spaces = spacesQuery.data ?? [];
  const agentTools = toolsQuery.data?.tools ?? [];
  const conversations = convsQuery.data?.items ?? [];
  const turns = historyQuery.data?.items ?? [];
  const navMarks = useMemo<NavMark[]>(() => turns.map((turn, index) => ({
    id: turn.id,
    index: index + 1,
    preview: turn.question.replace(/\s+/g, ' ').trim().slice(0, 120) || t('ai.chat.navEmptyQuestion'),
    compacted: Boolean(turn.compacted),
  })), [turns, t]);
  const activeNavId = useMemo(() => {
    if (!turns.length) return null;
    const container = messagesRef.current;
    if (!container) return turns[turns.length - 1].id;
    const threshold = container.getBoundingClientRect().top + 120;
    for (const mark of navMarks) {
      const node = container.querySelector<HTMLElement>(`[data-turn-id="${mark.id}"]`);
      if (node && node.getBoundingClientRect().bottom >= threshold) return mark.id;
    }
    return navMarks[navMarks.length - 1]?.id ?? null;
  }, [turns, navMarks, showBack]);
  const parseModelKey = (key: string): { providerId: string | null; model: string | null } => {
    if (key === '__auto__' || !key.includes('::')) return { providerId: null, model: null };
    const index = key.indexOf('::');
    return { providerId: key.slice(0, index), model: key.slice(index + 2) };
  };
  const modelKeyFor = (providerId: string | null, model: string | null): string => {
    if (!providerId) return '__auto__';
    const hit = (model ? models.find(m => m.providerId === providerId && m.model === model) : undefined)
      ?? models.find(m => m.providerId === providerId && m.isDefault)
      ?? models.find(m => m.providerId === providerId);
    return hit ? `${hit.providerId}::${hit.model}` : '__auto__';
  };

  const invalidateHistory = (conversationId?: string | null) => {
    if (conversationId) void qc.invalidateQueries({ queryKey: ['ai', 'chat', 'history', conversationId] });
  };

  const refreshRuns = () => setRunsTick(tick => tick + 1);
  const runs = [...runsRef.current.values()];
  const visibleEntry = (() => {
    const matches = activeId
      ? runs.filter(run => run.conversationId === activeId)
      : runs.filter(run => run.viewKey === `draft:${draftKey}`);
    if (!matches.length) return null;
    const weight: Record<RunStatus, number> = { starting: 0, running: 0, suspended: 1, error: 2 };
    return [...matches].sort((a, b) => weight[a.status] - weight[b.status] || b.createdAt - a.createdAt)[0];
  })();
  const visiblePending = visibleEntry?.pending ?? null;
  const pendingToolName = visiblePending?.pendingConfirm?.tool ?? null;
  const pendingToolMeta = pendingToolName ? agentTools.find(tool => tool.name === pendingToolName) : undefined;
  const streamingHere = Boolean(visibleEntry && (visibleEntry.status === 'starting' || visibleEntry.status === 'running'));
  const composerBlocked = Boolean(visibleEntry && (
    visibleEntry.status === 'starting' || visibleEntry.status === 'running' || visibleEntry.status === 'suspended'
  ));
  const activeRunCount = runs.filter(run => run.status === 'starting' || run.status === 'running').length;
  const runsByConversation = new Map<string, RunEntry>();
  for (const run of runs) {
    if (!run.conversationId) continue;
    if (run.status !== 'starting' && run.status !== 'running' && run.status !== 'suspended') continue;
    const prior = runsByConversation.get(run.conversationId);
    if (!prior || prior.status === 'suspended') runsByConversation.set(run.conversationId, run);
  }

  const lastTurn = turns.length ? turns[turns.length - 1] : undefined;
  const context = visiblePending?.context ?? (
    lastTurn?.ragStats?.contextUsed && lastTurn.ragStats.contextWindow
      ? {
          usedTokens: lastTurn.ragStats.contextUsed,
          maxTokens: lastTurn.ragStats.contextWindow,
          ratio: Number((lastTurn.ragStats.contextUsed / lastTurn.ragStats.contextWindow).toFixed(3)),
        }
      : null
  );
  const quota = usageQuery.data?.quota;
  const quotaBanner = (() => {
    if (!quota || quota.limit <= 0) return null;
    const vars = {
      used: quota.used, limit: quota.limit, remaining: quota.remaining, percent: Math.round(quota.ratio * 100),
    };
    if (quota.level === 'exceeded') return { type: 'error' as const, message: t('ai.quota.exceeded', vars) };
    if (quota.level === 'critical') return { type: 'error' as const, message: t('ai.quota.critical', vars) };
    if (quota.level === 'warning') return { type: 'warning' as const, message: t('ai.quota.warning', vars) };
    return null;
  })();
  const maxStepsPref = prefsQuery.data?.maxSteps ?? 0;
  const totals = useMemo(() => {
    let inputTokens = 0;
    let outputTokens = 0;
    let durationMs = 0;
    for (const turn of turns) {
      inputTokens += turn.usage?.inputTokens ?? 0;
      outputTokens += turn.usage?.outputTokens ?? 0;
      durationMs += turn.durationMs ?? 0;
    }
    if (visiblePending?.usage) {
      inputTokens += visiblePending.usage.inputTokens;
      outputTokens += visiblePending.usage.outputTokens;
    }
    return {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      avgMs: turns.length ? Math.round(durationMs / turns.length) : 0,
    };
  }, [turns, visiblePending?.usage]);
  const activeModelLabel = useMemo(() => {
    if (!modelUseAllowed) return t('ai.chat.modelLocalOnly');
    const hit = settings.providerId && settings.model
      ? models.find(m => m.providerId === settings.providerId && m.model === settings.model)
      : undefined;
    if (hit) return hit.displayName || hit.model;
    if (settings.model) return settings.model;
    const preferred = (settings.providerId ? models.find(m => m.providerId === settings.providerId && m.isDefault) : undefined)
      ?? models.find(m => m.isDefault)
      ?? models[0];
    if (preferred) return `${preferred.name} · ${preferred.model}`;
    if (envFallback) return `ENV · ${envFallback.model}`;
    return t('ai.chat.modelUnset');
  }, [settings.providerId, settings.model, models, envFallback, modelUseAllowed, t]);

  const makeRunKey = () => `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const freshPending = (entry: RunEntry): PendingTurn => ({
    question: entry.question,
    answer: '',
    reasoning: '',
    citations: [],
    attachments: entry.attachments,
    ragMode: entry.pending.ragMode ?? entry.body?.ragMode,
  });

  const applyEndTurn = (turn: ChatTurn, entry?: RunEntry) => {
    const stayInDraft = activeIdRef.current === null
      && (!entry || entry.viewKey === `draft:${draftKeyRef.current}`);
    if (stayInDraft) setActiveId(turn.conversationId);
    qc.setQueryData(
      ['ai', 'chat', 'history', turn.conversationId],
      (old: { conversation: ChatConversation; items: ChatTurn[] } | undefined) => {
        if (!old) return old;
        if (old.items.some(item => item.id === turn.id)) return old;
        return { ...old, items: [...old.items, turn] };
      },
    );
    void qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
    void qc.invalidateQueries({ queryKey: ['ai', 'usage'] });
    invalidateHistory(turn.conversationId);
  };

  const applyTurnFeedback = (turnId: string, conversationId: string, feedback: ChatFeedback | null) => {
    qc.setQueryData(
      ['ai', 'chat', 'history', conversationId],
      (old: { conversation: ChatConversation; items: ChatTurn[] } | undefined) => old
        ? { ...old, items: old.items.map(item => (item.id === turnId ? { ...item, feedback } : item)) }
        : old,
    );
  };

  const submitFeedback = async (turn: ChatTurn, rating: 'up' | 'down') => {
    if (feedbackBusyId) return;
    const current = turn.feedback?.rating ?? null;
    const next = current === rating ? null : rating;
    setFeedbackBusyId(turn.id);
    try {
      const res = await chatApi.submitFeedback(turn.id, {
        rating: next,
        reason: next === 'down' ? (turn.feedback?.reason ?? 'other') : null,
        comment: next === 'down' ? (turn.feedback?.comment ?? null) : null,
      });
      applyTurnFeedback(turn.id, turn.conversationId, res.feedback);
      message.success(next === null
        ? t('ai.feedback.clearDone')
        : next === 'up' ? t('ai.feedback.likeDone') : t('ai.feedback.dislikeDone'));
      void qc.invalidateQueries({ queryKey: ['ai', 'feedback'] });
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('ai.feedback.failed'));
    } finally {
      setFeedbackBusyId(null);
    }
  };

  const handleFeedbackSubmitted = (turnId: string, feedback: ChatFeedback | null) => {
    if (feedbackTarget) applyTurnFeedback(turnId, feedbackTarget.conversationId, feedback);
    void qc.invalidateQueries({ queryKey: ['ai', 'feedback'] });
  };

  const applyToolToPending = (pending: PendingTurn, event: string, data: Record<string, unknown>): PendingTurn => {
    if (event === 'tool_call') {
      const tool = String(data.tool ?? '');
      const source = String(data.source ?? 'explicit');
      const args = data.args && typeof data.args === 'object' ? data.args as Record<string, unknown> : undefined;
      return { ...pending, trace: [...(pending.trace ?? []), { tool, source, args, status: 'running', durationMs: 0 }] };
    }
    if (event === 'tool_result') {
      const tool = String(data.tool ?? '');
      const durationMs = Number(data.durationMs ?? 0);
      const failed = Boolean(data.error);
      const trace = [...(pending.trace ?? [])];
      for (let i = trace.length - 1; i >= 0; i--) {
        if (trace[i].tool === tool && trace[i].status === 'running') {
          trace[i] = { ...trace[i], status: failed ? 'error' : 'ok', durationMs };
          break;
        }
      }
      const rawSource = data.toolSource as ChatToolSource | undefined;
      const toolSources = rawSource && typeof rawSource === 'object' && typeof rawSource.id === 'string'
        ? [...(pending.toolSources ?? []), rawSource]
        : pending.toolSources;
      return { ...pending, trace, toolSources };
    }
    if (event === 'reset') {
      const reasoning = pending.reasoning ? `${pending.reasoning}\n\n` : '';
      return { ...pending, answer: '', reasoning };
    }
    if (event === 'confirm') {
      const pendingConfirm = { ...(data as unknown as AgentPendingConfirm) };
      const runId = typeof data.runId === 'string' ? data.runId : pendingConfirm.runId;
      const trace = [...(pending.trace ?? [])];
      for (let i = trace.length - 1; i >= 0; i--) {
        if (trace[i].tool === pendingConfirm.tool && trace[i].status === 'running') {
          trace[i] = { ...trace[i], status: 'confirm_required', confirmKey: pendingConfirm.confirmKey };
          break;
        }
      }
      return {
        ...pending,
        trace,
        pendingConfirm: { ...pendingConfirm, runId },
        runId,
        answer: pending.answer || t('ai.agent.confirmHint'),
      };
    }
    if (event === 'suspended') {
      const pendingConfirm = data.pendingConfirm as unknown as AgentPendingConfirm | undefined;
      const runId = typeof data.runId === 'string' ? data.runId : undefined;
      return {
        ...pending,
        pendingConfirm: pendingConfirm ? { ...pendingConfirm, runId: runId ?? pendingConfirm.runId } : pending.pendingConfirm,
        runId: runId ?? pending.runId,
        answer: typeof data.answer === 'string' && data.answer ? data.answer : pending.answer,
      };
    }
    return pending;
  };

  const handleRunEvent = (entry: RunEntry, event: string, data: Record<string, unknown>) => {
    if (typeof data.runId === 'string' && data.runId) entry.runId = data.runId;
    if (typeof data.seq === 'number') entry.lastSeq = Math.max(entry.lastSeq, data.seq);
    const pending = entry.pending;
    if (event === 'error') {
      entry.failure = failureFromEvent(data, t('ai.requestFailed'));
      entry.serverFailed = true;
    } else if (event === 'citations') {
      const items = Array.isArray(data.items) ? data.items as ChatCitation[] : [];
      entry.pending = { ...pending, citations: items, insufficient: Boolean(data.insufficient) };
    } else if (event === 'context') {
      const ctx = data.context as { usedTokens: number; maxTokens: number; ratio: number } | undefined;
      if (typeof data.conversationId === 'string' && data.conversationId) entry.conversationId = data.conversationId;
      const ragMode = data.ragMode === 'off' || data.ragMode === 'auto' || data.ragMode === 'force'
        ? data.ragMode
        : pending.ragMode;
      entry.pending = { ...pending, ragMode, context: ctx ?? pending.context ?? null };
    } else if (event === 'compact') {
      entry.pending = {
        ...pending,
        compact: { compactedTurns: Number(data.compactedTurns ?? 0), savedTokens: Number(data.savedTokens ?? 0) },
      };
    } else if (event === 'warning') {
      entry.pending = {
        ...pending,
        warning: { code: typeof data.code === 'string' ? data.code : undefined, message: String(data.message ?? '') },
      };
    } else if (event === 'thinking') {
      const text = String(data.text ?? '');
      if (text) entry.pending = { ...pending, reasoning: `${pending.reasoning ?? ''}${text}` };
    } else if (event === 'delta') {
      const text = String(data.text ?? '');
      if (text) entry.pending = { ...pending, answer: pending.answer + text };
    } else if (event === 'usage') {
      entry.pending = {
        ...pending,
        usage: { inputTokens: Number(data.inputTokens ?? 0), outputTokens: Number(data.outputTokens ?? 0) },
        durationMs: Number(data.durationMs ?? pending.durationMs ?? 0),
      };
    } else if (event === 'tool_call' || event === 'tool_result' || event === 'reset' || event === 'confirm' || event === 'suspended') {
      entry.pending = applyToolToPending(pending, event, data);
      if (event === 'confirm' || event === 'suspended') {
        entry.terminal = true;
        entry.status = 'suspended';
      }
    } else if (event === 'end') {
      entry.terminal = true;
      const turn = data.turn as ChatTurn | undefined;
      const endTitle = typeof data.title === 'string' ? data.title : '';
      runsRef.current.delete(entry.key);
      if (turn) {
        applyEndTurn(turn, entry);
        if (endTitle) {
          qc.setQueryData(
            ['ai', 'chat', 'history', turn.conversationId],
            (old: { conversation: ChatConversation; items: ChatTurn[] } | undefined) => old
              ? { ...old, conversation: { ...old.conversation, title: endTitle } }
              : old,
          );
        }
      } else {
        const cid = entry.conversationId ?? (typeof data.conversationId === 'string' ? data.conversationId : null);
        if (cid) invalidateHistory(cid);
        void qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
      }
    }
    refreshRuns();
  };

  const requestServerStop = (entry: RunEntry) => {
    if (!entry.runId) return;
    void chatApi.stopRun(entry.runId).catch(() => undefined);
  };

  const stopRunEntry = (entry: RunEntry) => {
    if (entry.status !== 'starting' && entry.status !== 'running') return;
    if (!entry.streaming) {
      entry.controller.abort();
      return;
    }
    if (entry.stopRequested) return;
    entry.stopRequested = true;
    refreshRuns();
    if (entry.runId) requestServerStop(entry);
  };

  const runLifecycle = async (entry: RunEntry) => {
    const maxAttempts = (maxRetriesRef.current ?? 2) + 1;
    let attempt = 0;
    while (!entry.terminal && !entry.controller.signal.aborted && runsRef.current.get(entry.key) === entry) {
      attempt += 1;
      entry.failure = null;
      entry.serverFailed = false;
      if (attempt > 1) {
        entry.pending = { ...entry.pending, retry: { attempt: attempt - 1, max: maxAttempts - 1 }, failure: null };
        refreshRuns();
      }
      try {
        if (entry.runId) {
          await chatApi.streamRun(
            entry.runId, entry.lastSeq, (event, data) => handleRunEvent(entry, event, data), entry.controller.signal,
          );
        } else if (entry.body) {
          await chatApi.streamAsk(
            entry.body,
            (event, data) => handleRunEvent(entry, event, data),
            entry.controller.signal,
            (runId) => {
              if (!entry.runId) entry.runId = runId;
              if (entry.status === 'starting') entry.status = 'running';
              if (entry.stopRequested) requestServerStop(entry);
              refreshRuns();
            },
          );
        } else {
          break;
        }
      } catch (err) {
        if (entry.controller.signal.aborted) break;
        if (!entry.failure) entry.failure = failureFromClient(err, t('ai.requestFailed'), t('ai.chat.networkError'));
      }
      if (entry.terminal || entry.controller.signal.aborted || runsRef.current.get(entry.key) !== entry) break;
      if (entry.stopRequested && !entry.runId) {
        runsRef.current.delete(entry.key);
        refreshRuns();
        message.info(t('ai.streamCancelled'));
        break;
      }
      const failure: TurnFailure = entry.failure ?? {
        code: 'NETWORK', message: t('ai.chat.networkError'), retryable: true,
      };
      if (failure.code === 'HTTP_409' && entry.conversationId) {
        const adopted = await adoptConversationRun(entry.conversationId);
        if (adopted) {
          runsRef.current.delete(entry.key);
          refreshRuns();
          break;
        }
      }
      const canReattach = Boolean(entry.runId) && !entry.serverFailed;
      const canRetryFresh = Boolean(entry.body) && !hasModelOutput(entry);
      if (failure.retryable !== false && (canReattach || canRetryFresh) && attempt < maxAttempts) {
        if (!canReattach) {
          if (entry.body) {
            entry.body = { ...entry.body };
            delete entry.body.editTurnId;
            delete entry.body.regenerateTurnId;
          }
          entry.runId = null;
          entry.lastSeq = 0;
          entry.pending = { ...freshPending(entry), retry: entry.pending.retry };
        }
        await sleep(Math.min(800 * 2 ** (attempt - 1), 4000), entry.controller.signal);
        continue;
      }
      entry.failure = failure;
      entry.status = 'error';
      entry.pending = { ...entry.pending, retry: null, failure };
      refreshRuns();
      break;
    }
  };

  const adoptConversationRun = async (conversationId: string): Promise<boolean> => {
    try {
      const { items } = await chatApi.activeRuns();
      const hit = items.find(item => item.conversationId === conversationId);
      if (!hit) return false;
      adoptExternalRun(hit);
      return true;
    } catch {
      return false;
    }
  };

  const adoptExternalRun = (item: ChatActiveRun) => {
    for (const run of runsRef.current.values()) {
      if (run.runId === item.runId) return;
      if (item.conversationId && run.conversationId === item.conversationId
        && (run.status === 'starting' || run.status === 'running')) return;
    }
    const entry: RunEntry = {
      key: makeRunKey(),
      viewKey: item.conversationId ? `conv:${item.conversationId}` : `draft:${draftKeyRef.current}`,
      conversationId: item.conversationId,
      runId: item.runId,
      question: item.question,
      pending: { question: item.question, answer: '', reasoning: '', citations: [] },
      status: 'running',
      controller: new AbortController(),
      streaming: true,
      stopRequested: false,
      lastSeq: 0,
      terminal: false,
      serverFailed: false,
      failure: null,
      createdAt: Date.now(),
    };
    runsRef.current.set(entry.key, entry);
    refreshRuns();
    void runLifecycle(entry);
  };

  const runNonStreaming = async (entry: RunEntry) => {
    const maxAttempts = (maxRetriesRef.current ?? 2) + 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (entry.controller.signal.aborted || !entry.body || runsRef.current.get(entry.key) !== entry) break;
      entry.pending = { ...freshPending(entry), retry: attempt > 1 ? { attempt: attempt - 1, max: maxAttempts - 1 } : null };
      refreshRuns();
      try {
        const result = await chatApi.ask(entry.body, entry.controller.signal);
        if (runsRef.current.get(entry.key) !== entry) return;
        if ('status' in result) {
          entry.terminal = true;
          entry.status = 'suspended';
          entry.runId = result.runId;
          entry.pending = {
            ...entry.pending,
            answer: result.answer || entry.pending.answer,
            pendingConfirm: { ...result.pendingConfirm, runId: result.runId },
            runId: result.runId,
          };
          refreshRuns();
        } else {
          entry.terminal = true;
          runsRef.current.delete(entry.key);
          applyEndTurn(result, entry);
          refreshRuns();
        }
        return;
      } catch (err) {
        if (entry.controller.signal.aborted) break;
        const failure = failureFromClient(err, t('ai.requestFailed'), t('ai.chat.networkError'));
        if (!failure.retryable || attempt >= maxAttempts) {
          entry.status = 'error';
          entry.pending = { ...entry.pending, retry: null, failure };
          refreshRuns();
          return;
        }
        await sleep(Math.min(800 * 2 ** (attempt - 1), 4000), entry.controller.signal);
      }
    }
    if (entry.controller.signal.aborted && runsRef.current.get(entry.key) === entry) {
      runsRef.current.delete(entry.key);
      refreshRuns();
      message.info(t('ai.streamCancelled'));
      if (entry.conversationId) setTimeout(() => invalidateHistory(entry.conversationId), 800);
    }
  };

  useEffect(() => {
    if (atBottomRef.current) endRef.current?.scrollIntoView({ block: 'end' });
  }, [turns.length, visiblePending?.answer, visiblePending?.reasoning, visiblePending?.citations.length, activeId]);

  useEffect(() => () => {
    for (const entry of runsRef.current.values()) entry.controller.abort();
    runsRef.current.clear();
  }, []);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    const sync = async () => {
      try {
        const { items } = await chatApi.activeRuns();
        if (cancelled) return;
        for (const item of items) adoptExternalRun(item);
      } catch {
        // 轮询活跃运行失败时静默跳过，下个周期再试
      }
    };
    void sync();
    const timer = window.setInterval(() => { void sync(); }, 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [allowed]);

  const applySettings = (patch: Partial<ChatSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    const prefPatch: Record<string, unknown> = { ...patch };
    const modelChanged = patch.providerId !== undefined || patch.model !== undefined;
    if (modelChanged) {
      prefPatch.providerId = next.providerId;
      prefPatch.model = next.model;
    }
    void chatApi.updatePreferences(prefPatch)
      .then(() => qc.invalidateQueries({ queryKey: ['ai', 'chat', 'preferences'] }))
      .catch(() => undefined);
    if (activeId) {
      const convPatch: Record<string, unknown> = { ...patch };
      if (modelChanged) {
        convPatch.providerId = next.providerId;
        convPatch.model = next.model;
      }
      void chatApi.patchConversation(activeId, convPatch)
        .then(() => {
          invalidateHistory(activeId);
          return qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
        })
        .catch(() => undefined);
    }
  };

  const cancelConversationRuns = (conversationId: string) => {
    for (const entry of [...runsRef.current.values()]) {
      if (entry.conversationId !== conversationId) continue;
      if (entry.runId && (entry.status === 'starting' || entry.status === 'running')) requestServerStop(entry);
      if (!entry.controller.signal.aborted) entry.controller.abort();
      runsRef.current.delete(entry.key);
    }
    refreshRuns();
  };

  const patchConv = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => chatApi.patchConversation(id, body),
    onSuccess: async (_, vars) => {
      const body = vars.body;
      if (body.archived === true) {
        message.success(t('ai.chat.archivedDone'));
        cancelConversationRuns(vars.id);
        if (activeId === vars.id) startNew();
      } else if (body.archived === false) {
        message.success(t('ai.chat.restoredDone'));
      } else if (activeId === vars.id) {
        invalidateHistory(vars.id);
      }
      await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.requestFailed')),
  });

  const removeConv = useMutation({
    mutationFn: (id: string) => chatApi.deleteConversation(id),
    onSuccess: async (_, id) => {
      cancelConversationRuns(id);
      if (activeId === id) startNew();
      message.success(t('ai.chatDeleted'));
      await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.requestFailed')),
  });

  const savePrefs = useMutation({
    mutationFn: (values: Record<string, unknown>) => {
      const picked = parseModelKey(String(values.modelKey ?? '__auto__'));
      return chatApi.updatePreferences({
        providerId: picked.providerId,
        model: picked.model,
        ragMode: values.ragMode as ChatRagMode,
        outputStyle: values.outputStyle as ChatOutputStyle,
        kbIds: (values.kbIds as string[] | undefined) ?? [],
        maxSteps: Number(values.maxSteps) > 0 ? Number(values.maxSteps) : null,
        streaming: Boolean(values.streaming),
        maxRetries: Number(values.maxRetries ?? 2),
      });
    },
    onSuccess: async (data) => {
      const next: ChatSettings = {
        providerId: data.providerId, model: data.model ?? null,
        ragMode: data.ragMode, outputStyle: data.outputStyle, kbIds: data.kbIds ?? [],
      };
      qc.setQueryData(['ai', 'chat', 'preferences'], data);
      setSettings(next);
      message.success(t('ai.config.saved'));
      setPrefsOpen(false);
      await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'preferences'] });
      if (activeId) {
        await chatApi.patchConversation(activeId, { ...next })
          .then(() => {
            invalidateHistory(activeId);
            return qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
          })
          .catch(() => undefined);
      }
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.config.failed')),
  });

  const saveQuickPrefs = useMutation({
    mutationFn: (patch: { autoApproveDanger: boolean }) => chatApi.updatePreferences(patch),
    onSuccess: async (data) => {
      qc.setQueryData(['ai', 'chat', 'preferences'], data);
      message.success(data.autoApproveDanger ? t('ai.chat.autoApproveOn') : t('ai.chat.autoApproveOff'));
      await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'preferences'] });
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.requestFailed')),
  });

  const clearComposerAttachments = (removeFresh: boolean) => {
    if (removeFresh) {
      for (const id of freshIdsRef.current) void chatApi.deleteAttachment(id).catch(() => undefined);
    }
    freshIdsRef.current.clear();
    setAttachments([]);
  };

  const uploadFiles = async (rawFiles: File[]) => {
    if (!rawFiles.length || streamingHere) return;
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      message.warning(t('ai.chat.attach.maxCount', { max: MAX_ATTACHMENTS }));
      return;
    }
    const files = rawFiles.slice(0, room);
    if (rawFiles.length > files.length) message.warning(t('ai.chat.attach.maxCount', { max: MAX_ATTACHMENTS }));
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        message.error(t('ai.chat.attach.tooLarge', { max: '7MB', name: file.name }));
        continue;
      }
      setUploadingCount(count => count + 1);
      try {
        const contentBase64 = await readFileAsBase64(file);
        const uploaded = await chatApi.uploadAttachment({
          fileName: file.name, mimeType: file.type || undefined, contentBase64,
        });
        freshIdsRef.current.add(uploaded.id);
        setAttachments(prev => [...prev, uploaded]);
      } catch (err) {
        message.error(err instanceof ApiError
          ? err.message
          : t('ai.chat.attach.uploadFailed', { name: file.name }));
      } finally {
        setUploadingCount(count => Math.max(0, count - 1));
      }
    }
  };

  const removePendingAttachment = (item: ChatAttachment) => {
    setAttachments(prev => prev.filter(att => att.id !== item.id));
    if (freshIdsRef.current.has(item.id)) {
      freshIdsRef.current.delete(item.id);
      void chatApi.deleteAttachment(item.id).catch(() => undefined);
    }
  };

  const onFilePicked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void uploadFiles(files);
  };

  const startNew = () => {
    clearComposerAttachments(true);
    setActiveId(null);
    setDraftKey(`draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
    setInput('');
    setEditing(null);
    setSidebarOpen(false);
    atBottomRef.current = true;
    const prefs = prefsQuery.data;
    setSettings(prefs ? {
      providerId: prefs.providerId,
      model: prefs.model ?? null,
      ragMode: prefs.ragMode,
      outputStyle: prefs.outputStyle,
      kbIds: prefs.kbIds ?? [],
    } : DEFAULT_SETTINGS);
  };

  const openConversation = (id: string) => {
    clearComposerAttachments(true);
    setActiveId(id);
    setEditing(null);
    setSidebarOpen(false);
    atBottomRef.current = true;
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(t('ai.chat.copied'));
    } catch {
      message.warning(t('ai.chat.copyFailed'));
    }
  };

  const retryPending = () => {
    const current = visibleEntry;
    if (!current || current.status !== 'error') return;
    const q = current.pending.question.trim();
    if (!q) return;
    startRun(q, { attachments: current.pending.attachments ?? [], fromRetry: true });
  };

  const resumeConfirm = async (decision: 'approve' | 'reject') => {
    const current = visibleEntry;
    if (!current?.pending.pendingConfirm || !current.runId || resumingKey) return;
    setResumingKey(current.key);
    try {
      const result = await chatApi.resumeRun(current.runId, {
        decision, confirmKey: current.pending.pendingConfirm.confirmKey,
      });
      if (result.status === 'SUSPENDED' && result.pendingConfirm) {
        message.info(t('ai.agent.awaitingConfirm'));
        current.pending = {
          ...current.pending,
          pendingConfirm: { ...result.pendingConfirm, runId: result.runId },
          runId: result.runId,
          answer: result.answer || current.pending.answer,
        };
        current.runId = result.runId;
        current.terminal = true;
        current.status = 'suspended';
        refreshRuns();
        return;
      }
      message.success(decision === 'approve' ? t('ai.agent.confirmApproved') : t('ai.agent.confirmRejected'));
      runsRef.current.delete(current.key);
      if (result.turn) {
        applyEndTurn(result.turn, current);
        refreshRuns();
        return;
      }
      refreshRuns();
      invalidateHistory(current.conversationId ?? activeIdRef.current);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('ai.agent.confirmFailed'));
    } finally {
      setResumingKey(null);
    }
  };

  const startRun = (
    question: string,
    opts?: { editTurnId?: string; regenerateTurnId?: string; attachments?: ChatAttachment[]; fromRetry?: boolean },
  ) => {
    const q = question.trim();
    if (!q || uploadingCount > 0) return;
    const viewKey = activeId ? `conv:${activeId}` : `draft:${draftKey}`;
    const existing = [...runsRef.current.values()].find(entry => (activeId
      ? entry.conversationId === activeId
      : entry.viewKey === viewKey));
    if (existing && (existing.status === 'starting' || existing.status === 'running' || existing.status === 'suspended')) return;
    if (existing) {
      runsRef.current.delete(existing.key);
      if (!existing.controller.signal.aborted) existing.controller.abort();
    }
    const isRegenerate = Boolean(opts?.regenerateTurnId);
    const outgoing = opts?.attachments ?? attachments;
    const attachmentIds = outgoing.map(item => item.id).filter(Boolean);
    if (!isRegenerate && !opts?.fromRetry) {
      setInput('');
      setEditing(null);
      clearComposerAttachments(false);
    }
    const body: ChatRequest = {
      conversationId: activeId ?? undefined,
      question: q,
      providerId: settings.providerId ?? undefined,
      model: settings.model ?? undefined,
      ragMode: settings.ragMode,
      outputStyle: settings.outputStyle,
      kbIds: settings.kbIds.length ? settings.kbIds : undefined,
      ...(attachmentIds.length ? { attachmentIds } : {}),
      ...(opts?.editTurnId ? { editTurnId: opts.editTurnId } : {}),
      ...(opts?.regenerateTurnId ? { regenerateTurnId: opts.regenerateTurnId } : {}),
    };
    const entry: RunEntry = {
      key: makeRunKey(),
      viewKey,
      conversationId: activeId,
      runId: null,
      question: q,
      attachments: outgoing.length ? outgoing : undefined,
      pending: {
        question: q,
        answer: '',
        reasoning: '',
        citations: [],
        attachments: outgoing,
        ragMode: settings.ragMode,
      },
      status: 'starting',
      controller: new AbortController(),
      streaming: streamingPrefRef.current,
      stopRequested: false,
      lastSeq: 0,
      terminal: false,
      serverFailed: false,
      failure: null,
      body,
      createdAt: Date.now(),
    };
    runsRef.current.set(entry.key, entry);
    refreshRuns();
    atBottomRef.current = true;
    if (entry.streaming) void runLifecycle(entry);
    else void runNonStreaming(entry);
  };

  const autoTitle = useMutation({
    mutationFn: (id: string) => chatApi.autoTitle(id),
    onSuccess: async (res) => {
      message.success(t('ai.chat.autoTitleDone', { title: res.title }));
      qc.setQueryData(
        ['ai', 'chat', 'history', res.id],
        (old: { conversation: ChatConversation; items: ChatTurn[] } | undefined) => old
          ? { ...old, conversation: { ...old.conversation, title: res.title } }
          : old,
      );
      await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
      invalidateHistory(res.id);
    },
    onError: (err) => message.error(err instanceof ApiError ? err.message : t('ai.chat.autoTitleFailed')),
  });

  const exportActive = async () => {
    if (!activeId) {
      message.info(t('ai.chat.noActive'));
      return;
    }
    try {
      const data = await chatApi.exportConversation(activeId);
      const blob = new Blob([data.markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = data.fileName;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      message.success(t('ai.chat.exported'));
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('ai.chat.exportFailed'));
    }
  };

  const exportPdf = async () => {
    if (!activeId) {
      message.info(t('ai.chat.noActive'));
      return;
    }
    try {
      const data = await chatApi.history(activeId, 100);
      const win = window.open('', '_blank');
      if (!win) {
        message.warning(t('ai.chat.pdfBlocked'));
        return;
      }
      const title = escapeHtml(data.conversation.title);
      const turnsHtml = data.items.map((turn, index) => {
        const sources = (turn.toolSources ?? []).map(source =>
          `<li>[${escapeHtml(source.id)}] ${escapeHtml(source.title)}${source.endpoint ? ` · ${escapeHtml(source.endpoint)}` : ''}</li>`).join('');
        const cites = (turn.citations ?? []).map((citation, citeIndex) =>
          `<li>[${citeIndex + 1}] ${escapeHtml(citation.title)}${citation.heading ? ` · ${escapeHtml(citation.heading)}` : ''}</li>`).join('');
        return `<section class="turn">
          <div class="q"><b>${escapeHtml(t('ai.chat.pdfQuestion'))} ${index + 1}</b><div>${escapeHtml(turn.question)}</div></div>
          <div class="a">${escapeHtml(turn.answer)}</div>
          ${cites ? `<div class="meta"><b>${escapeHtml(t('ai.chat.citations'))}</b><ul>${cites}</ul></div>` : ''}
          ${sources ? `<div class="meta"><b>${escapeHtml(t('ai.chat.toolSources.label'))}</b><ul>${sources}</ul></div>` : ''}
          <div class="meta">${escapeHtml(turn.ragStats?.model ?? '')} · ${escapeHtml(formatShortTime(turn.createdAt))}</div>
        </section>`;
      }).join('');
      win.document.open();
      win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>${title}</title><style>
        body{font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:#0F172A;margin:32px;line-height:1.7;font-size:13px}
        h1{font-size:20px;margin:0 0 6px} .sub{color:#64748B;font-size:12px;margin-bottom:20px}
        .turn{page-break-inside:avoid;border-top:1px solid #E2E8F0;padding:14px 0}
        .q{background:#F1F5F9;border-radius:8px;padding:10px 12px;margin-bottom:10px;white-space:pre-wrap}
        .a{white-space:pre-wrap;word-break:break-word}
        .meta{color:#475569;font-size:12px;margin-top:8px} .meta ul{margin:4px 0 0 18px;padding:0}
      </style></head><body><h1>${title}</h1><div class="sub">${escapeHtml(t('ai.chat.pdfSub'))}</div>${turnsHtml}</body></html>`);
      win.document.close();
      win.focus();
      setTimeout(() => { try { win.print(); } catch { /* 打印被取消时忽略 */ } }, 300);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('ai.chat.exportFailed'));
    }
  };

  const applyLibraryItem = (item: AiPromptLibraryItem) => {
    setInput(item.content);
    setLibraryOpen(false);
    message.success(t('ai.library.applied'));
  };

  const scrollToTurn = (turnId: string) => {
    const container = messagesRef.current;
    const node = container?.querySelector<HTMLElement>(`[data-turn-id="${turnId}"]`);
    if (!container || !node) return;
    atBottomRef.current = false;
    setShowBack(true);
    container.scrollTo({
      top: Math.max(0, node.offsetTop - container.offsetTop - 24),
      behavior: 'smooth',
    });
    node.classList.remove('nx-ai-turn-flash');
    void node.offsetWidth;
    node.classList.add('nx-ai-turn-flash');
    setTimeout(() => node.classList.remove('nx-ai-turn-flash'), 1300);
  };

  const scrollMessages = (to: 'top' | 'bottom') => {
    const container = messagesRef.current;
    if (!container) return;
    if (to === 'top') {
      atBottomRef.current = false;
      setShowBack(true);
      container.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      atBottomRef.current = true;
      setShowBack(false);
      endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
    }
  };

  const compactActive = async () => {
    if (!activeId) { message.info(t('ai.chat.noActive')); return; }
    try {
      const result = await chatApi.compactConversation(activeId);
      if (result.compactedTurns > 0) message.success(t('ai.chat.compactDone', { turns: result.compactedTurns, tokens: result.savedTokens }));
      else message.info(t('ai.chat.compactNothing'));
      invalidateHistory(activeId);
      await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('ai.requestFailed'));
    }
  };

  const openScheduleModal = (seedQuestion = '') => {
    const question = seedQuestion || input.trim() || t('ai.chat.scheduleDefaultQuestion');
    const guessed = inferScheduleFromText(question);
    scheduleForm.setFieldsValue({
      ...scheduleFormValues(guessed),
      name: question.slice(0, 40),
      question,
      status: 'ACTIVE',
      conversationId: activeId,
      ragMode: settings.ragMode,
      outputStyle: settings.outputStyle,
      kbIds: settings.kbIds,
      notifyOnSuccess: false,
      notifyOnFailure: true,
      notifyUserId: null,
      timeoutSeconds: 120,
      maxRuns: null,
    });
    setSchedulePreviewConfig(guessed);
    setScheduleOpen(true);
  };

  const submitSchedule = async (values: Record<string, unknown>) => {
    setScheduleSubmitting(true);
    try {
      await aiScheduledTaskApi.createFromChat({
        name: String(values.name),
        question: String(values.question),
        scheduleConfig: scheduleConfigFromForm(values as Parameters<typeof scheduleConfigFromForm>[0]),
        conversationId: (values.conversationId as string | null) || null,
        ragMode: (values.ragMode as 'off' | 'auto' | 'force' | null) ?? null,
        outputStyle: (values.outputStyle as 'concise' | 'standard' | 'detailed' | null) ?? null,
        kbIds: (values.kbIds as string[] | null) ?? null,
        notifyUserId: canManageTasks ? ((values.notifyUserId as string | null) || null) : null,
        notifyOnSuccess: Boolean(values.notifyOnSuccess),
        notifyOnFailure: Boolean(values.notifyOnFailure),
        timeoutSeconds: Number(values.timeoutSeconds ?? 120),
        maxRuns: canManageTasks && values.maxRuns ? Number(values.maxRuns) : null,
        status: (values.status as 'ACTIVE' | 'PAUSED' | undefined) ?? 'ACTIVE',
      });
      setScheduleOpen(false);
      message.success(t('ai.chat.scheduleCreated'));
      setInput('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ai', 'scheduled-tasks'] }),
        qc.invalidateQueries({ queryKey: ['automation'] }),
      ]);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : t('ai.requestFailed'));
    } finally {
      setScheduleSubmitting(false);
    }
  };

  const runSlash = async (cmd: string, arg = '') => {
    if (cmd === 'new') { startNew(); return; }
    if (cmd === 'help') { setHelpOpen(true); return; }
    if (cmd === 'find') { setFindOpen(true); setFindText(arg.trim()); return; }
    if (cmd === 'top') { scrollMessages('top'); return; }
    if (cmd === 'bottom') { scrollMessages('bottom'); return; }
    if (cmd === 'tools') { setInput('/'); return; }
    if (cmd === 'schedule') { openScheduleModal(arg.trim()); return; }
    if (cmd === 'taskcmd' || cmd === 'template') {
      const text = arg.trim();
      if (!text) { message.info(t('auto.aiTask.commandTip')); return; }
      try {
        const res = await aiScheduledTaskApi.command(text, false);
        const intent = String(res.intent ?? 'UNKNOWN');
        modal.confirm({
          title: t('auto.aiTask.commandTitle'),
          content: `${t('auto.aiTask.commandPreview', { intent })} · ${String(res.targetTaskName ?? '')} ${String(res.timeOfDay ?? '')} · ${String(res.note ?? '')}`,
          okText: t('common.confirm'),
          cancelText: t('common.cancel'),
          onOk: async () => {
            await aiScheduledTaskApi.command(text, true);
            message.success(t('auto.aiTask.commandExecuted'));
            await qc.invalidateQueries({ queryKey: ['automation'] });
          },
        });
      } catch (err) {
        message.error(err instanceof ApiError ? err.message : t('ai.requestFailed'));
      }
      return;
    }
    if (cmd === 'context') {
      if (context) {
        message.info(t('ai.chat.contextTip', {
          used: context.usedTokens, max: context.maxTokens, percent: Math.round(context.ratio * 100),
        }));
      } else {
        message.info(t('ai.chat.contextEmpty'));
      }
      return;
    }
    if (cmd === 'usage') {
      const u = usageQuery.data;
      message.info(u ? t('ai.chat.cmd.usageInfo', { used: u.today.totalTokens, limit: u.dailyTokenLimit, requests: u.totals.requests }) : t('ai.chat.contextEmpty'));
      return;
    }
    if (cmd === 'model') {
      setInput('/');
      message.info(t('ai.chat.cmd.modelHint', { model: activeModelLabel }));
      return;
    }
    if (cmd === 'mode') {
      const next: ChatRagMode = settings.ragMode === 'auto' ? 'force' : settings.ragMode === 'force' ? 'off' : 'auto';
      applySettings({ ragMode: next });
      message.success(t('ai.chat.cmd.modeChanged', { mode: t(`ai.chat.ragMode.${next}`) }));
      return;
    }
    if (!activeId) { message.info(t('ai.chat.noActive')); return; }
    if (cmd === 'export') { await exportActive(); return; }
    if (cmd === 'compact') { await compactActive(); return; }
    if (cmd === 'title') { autoTitle.mutate(activeId); return; }
    if (cmd === 'retry') {
      const last = turns[turns.length - 1];
      if (!last) { message.info(t('ai.chat.noActive')); return; }
      startRun(last.question, { regenerateTurnId: last.id, attachments: last.attachments ?? [] });
      return;
    }
    if (cmd === 'clear') {
      modal.confirm({
        title: t('ai.chat.clearConfirm'),
        okText: t('common.confirm'),
        cancelText: t('common.cancel'),
        onOk: async () => {
          try {
            await chatApi.clearConversation(activeId);
            message.success(t('ai.chat.cleared'));
            invalidateHistory(activeId);
            await qc.invalidateQueries({ queryKey: ['ai', 'chat', 'conversations'] });
          } catch (err) {
            message.error(err instanceof ApiError ? err.message : t('ai.requestFailed'));
          }
        },
      });
    }
  };

  const slashMatches = useMemo(() => {
    if (!input.startsWith('/') || input.includes('\n')) return [];
    const query = input.slice(1).trim().toLowerCase();
    if (query.includes(' ')) return [];
    return SLASH_COMMANDS.filter(c => c.cmd.startsWith(query));
  }, [input]);
  const findMatches = useMemo(() => {
    const q = findText.trim().toLowerCase();
    if (!q) return [];
    return turns
      .map((turn, index) => ({ turn, index: index + 1 }))
      .filter(({ turn }) => turn.question.toLowerCase().includes(q) || turn.answer.toLowerCase().includes(q));
  }, [turns, findText]);

  const send = () => {
    const q = input.trim();
    if (!q || composerBlocked || uploadingCount > 0) return;
    if (editing) {
      const editTurnId = editing.turnId;
      setEditing(null);
      startRun(q, { editTurnId });
      return;
    }
    if (q.startsWith('/')) {
      const [rawCmd, ...rest] = q.slice(1).split(/\s+/);
      const cmd = rawCmd.toLowerCase();
      if (SLASH_COMMANDS.some(c => c.cmd === cmd)) {
        setInput('');
        void runSlash(cmd, rest.join(' '));
        return;
      }
    }
    startRun(q);
  };

  const stop = () => {
    if (visibleEntry) stopRunEntry(visibleEntry);
  };

  const openCitation = (citations: ChatCitation[], index: number) => {
    if (citations[index]) setCitationView({ citations, index });
  };

  const editTurn = (turn: ChatTurn) => {
    setEditing({ turnId: turn.id, question: turn.question });
    setInput(turn.question);
    setAttachments(turn.attachments ?? []);
  };

  const openRename = (conv: ChatConversation) => {
    setRenameTarget(conv);
    setRenameValue(conv.title);
  };

  useEffect(() => {
    if (!prefsOpen || !prefsSeedRef.current) return;
    prefForm.setFieldsValue(prefsSeedRef.current);
  }, [prefsOpen, prefForm]);

  const openPrefs = () => {
    prefsSeedRef.current = {
      modelKey: modelKeyFor(settings.providerId, settings.model),
      ragMode: settings.ragMode,
      outputStyle: settings.outputStyle,
      kbIds: settings.kbIds,
      maxSteps: prefsQuery.data?.maxSteps ?? 0,
      streaming: prefsQuery.data?.streaming ?? true,
      maxRetries: prefsQuery.data?.maxRetries ?? 2,
    };
    setPrefsOpen(true);
  };

  const sidebarContent = (
    <>
      <div className="nx-ai-sidebar-head">
        <Button type="primary" block icon={<PlusOutlined />} onClick={startNew} style={{ height: 34, borderRadius: 8, fontWeight: 500 }}>
          {t('ai.newChat')}
        </Button>
        <Input
          allowClear
          size="small"
          prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
          placeholder={t('ai.chat.searchPlaceholder')}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ marginTop: 10 }}
        />
        <Segmented
          block
          size="small"
          className="nx-ai-archived-seg"
          value={archivedView ? 'archived' : 'active'}
          onChange={(value) => setArchivedView(value === 'archived')}
          options={[
            { value: 'active', label: t('ai.chat.active') },
            { value: 'archived', label: t('ai.chat.archived') },
          ]}
        />
      </div>
      <div className="nx-ai-conv-list">
        {conversations.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={archivedView ? t('ai.chat.archivedEmpty') : t('ai.noChats')}
            style={{ marginTop: 28 }}
          />
        ) : groupConversations(conversations).map(group => (
          <div key={group.key}>
            <div className="nx-ai-group-label">{t(group.labelKey)}</div>
            {group.items.map((c) => {
              const active = c.id === activeId;
              const activeRun = runsByConversation.get(c.id);
              return (
                <div key={c.id} onClick={() => openConversation(c.id)} className={`nx-ai-conv-item${active ? ' is-active' : ''}`}>
                  {c.pinned
                    ? <PushpinFilled style={{ color: '#2563EB', fontSize: 12, flexShrink: 0 }} />
                    : <MessageOutlined style={{ color: active ? '#2563EB' : '#94A3B8', fontSize: 13, flexShrink: 0 }} />}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="nx-ai-conv-title" style={{ fontWeight: active ? 600 : 450, color: active ? '#1D4ED8' : '#0F172A' }}>
                      <span className="nx-ai-conv-title-text" title={c.title}>{c.title}</span>
                      {activeRun && (
                        <Tooltip title={activeRun.status === 'suspended' ? t('ai.agent.awaitingConfirm') : t('ai.chat.runningConvTip')}>
                          {activeRun.status === 'suspended'
                            ? <SafetyCertificateOutlined style={{ color: '#D97706', fontSize: 12, flexShrink: 0 }} />
                            : <LoadingOutlined spin style={{ color: '#2563EB', fontSize: 12, flexShrink: 0 }} />}
                        </Tooltip>
                      )}
                    </div>
                    <div className="nx-ai-conv-time num">
                      {new Date(c.updatedAt).toLocaleString('zh-CN', { hour12: false }).replace(/^\d{4}\//, '')}
                      {Boolean(c.hasSummary) && <span className="nx-ai-conv-badge">{t('ai.chat.summaryBadge')}</span>}
                    </div>
                  </div>
                  <Space size={0} className="nx-ai-conv-actions" onClick={(e) => e.stopPropagation()}>
                    {archivedView ? (
                      <Tooltip title={t('ai.chat.restore')}>
                        <Button
                          type="text"
                          size="small"
                          icon={<UndoOutlined />}
                          onClick={() => patchConv.mutate({ id: c.id, body: { archived: false } })}
                        />
                      </Tooltip>
                    ) : (
                      <>
                        <Tooltip title={t(c.pinned ? 'ai.chat.unpin' : 'ai.chat.pin')}>
                          <Button
                            type="text"
                            size="small"
                            icon={c.pinned ? <PushpinFilled /> : <PushpinOutlined />}
                            onClick={() => patchConv.mutate({ id: c.id, body: { pinned: !c.pinned } })}
                          />
                        </Tooltip>
                        <Tooltip title={t('ai.chatRename')}>
                          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openRename(c)} />
                        </Tooltip>
                        <Tooltip title={t('ai.chat.archive')}>
                          <Button
                            type="text"
                            size="small"
                            icon={<FolderOutlined />}
                            onClick={() => patchConv.mutate({ id: c.id, body: { archived: true } })}
                          />
                        </Tooltip>
                      </>
                    )}
                    <Popconfirm
                      title={t('ai.chatDeleteConfirm')}
                      okText={t('common.confirm')}
                      cancelText={t('common.cancel')}
                      onConfirm={() => removeConv.mutate(c.id)}
                    >
                      <Tooltip title={t('ai.chatDelete')}>
                        <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                      </Tooltip>
                    </Popconfirm>
                  </Space>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );

  if (me.isLoading) return <Spin />;
  if (!allowed) {
    return (
      <Result
        status="403"
        title={t('ai.noPermission')}
        subTitle={t('ai.noPermissionSub')}
      />
    );
  }

  const modelOptions = [
    { value: '__auto__', label: t('ai.chat.modelAuto') },
    ...models.map(m => ({
      value: `${m.providerId}::${m.model}`,
      label: `${m.name} · ${m.displayName ? `${m.displayName} (${m.model})` : m.model}${m.isDefault ? ` · ${t('ai.models.defaultTag')}` : ''}`,
    })),
  ];

  return (
    <div className="nx-ai-shell">
      {!isMobile && <aside className="nx-ai-sidebar">{sidebarContent}</aside>}
      {isMobile && (
        <Drawer
          placement="left"
          width="min(300px, 86vw)"
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
          title={t('ai.chat.conversations')}
        >
          {sidebarContent}
        </Drawer>
      )}

      <section className="nx-ai-main">
        <div className="nx-ai-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            {isMobile && (
              <Button type="text" icon={<MenuOutlined />} onClick={() => setSidebarOpen(true)} aria-label={t('ai.chat.conversations')} />
            )}
            <span className="nx-ai-brand-orb"><RobotOutlined /></span>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                <div className="nx-ai-topbar-title">{activeId ? (historyQuery.data?.conversation.title ?? t('ai.title')) : t('ai.title')}</div>
                {activeId && (
                  <Tooltip title={t('ai.chat.autoTitle')}>
                    <Button
                      type="text"
                      size="small"
                      icon={<ReloadOutlined />}
                      loading={autoTitle.isPending}
                      onClick={() => autoTitle.mutate(activeId)}
                      aria-label={t('ai.chat.autoTitle')}
                    />
                  </Tooltip>
                )}
              </div>
              <div className="nx-ai-topbar-sub">{t('ai.chat.subtitle')}</div>
            </div>
          </div>
          <Space size={8} wrap>
            {activeRunCount > 0 && (
              <Tooltip title={t('ai.chat.runningConvTip')}>
                <Tag bordered={false} color="blue" className="nx-ai-running-pill" style={{ margin: 0 }}>
                  <LoadingOutlined spin /> {t('ai.chat.runningCount', { n: activeRunCount })}
                </Tag>
              </Tooltip>
            )}
            <Popover
                trigger="click"
                placement="bottomRight"
                title={t('ai.agent.toolsTitle', { n: agentTools.length })}
                content={(
                  <div className="nx-ai-tools-panel">
                    {agentTools.length === 0 ? (
                      <div className="nx-ai-tools-empty">{t('ai.agent.toolsEmpty')}</div>
                    ) : agentTools.map(tool => (
                      <div key={tool.name} className="nx-ai-tool-item">
                        <div className="nx-ai-tool-head">
                          <span className="nx-ai-tool-title">{tool.title || tool.name}</span>
                          <Tag
                            bordered={false}
                            color={tool.risk === 'safe' ? 'green' : tool.risk === 'write' ? 'orange' : 'red'}
                            style={{ margin: 0 }}
                          >
                            {t(`ai.agent.toolRisk.${tool.risk}`)}
                          </Tag>
                          {(tool.needsConfirm || tool.requireConfirm) && (
                            <Tag bordered={false} color="gold" style={{ margin: 0 }}>{t('ai.agent.needConfirmTag')}</Tag>
                          )}
                        </div>
                        <div className="nx-ai-tool-name">
                          {tool.name} · {tool.source === 'openapi' ? t('ai.agent.toolSource.openapi') : t('ai.agent.toolSource.explicit')}
                        </div>
                        <div className="nx-ai-tool-desc">{tool.description}</div>
                        {(tool.requiredPermissions.length > 0 || (tool.requiredAnyPermissions?.length ?? 0) > 0) && (
                          <div className="nx-ai-tool-perm">
                            {t('ai.agent.toolPermissions', {
                              perms: [
                                ...tool.requiredPermissions,
                                ...(tool.requiredAnyPermissions?.length ? [tool.requiredAnyPermissions.join(' / ')] : []),
                              ].join(' · '),
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              >
                <Button size="small" icon={<ToolOutlined />} loading={toolsQuery.isLoading}>
                  {!isMobile && t('ai.agent.toolsButton', { n: agentTools.length })}
                </Button>
              </Popover>
            {activeId && (
              <Dropdown
                menu={{
                  items: [
                    { key: 'markdown', icon: <DownloadOutlined />, label: t('ai.chat.exportMarkdown') },
                    { key: 'pdf', icon: <FilePdfOutlined />, label: t('ai.chat.exportPdf') },
                  ],
                  onClick: ({ key }) => {
                    if (key === 'markdown') void exportActive();
                    else void exportPdf();
                  },
                }}
              >
                <Button size="small" icon={<ExportOutlined />}>
                  {!isMobile && t('ai.chat.export')}
                </Button>
              </Dropdown>
            )}
            {activeId && (
              <Tooltip title={t('ai.share.button')}>
                <Button size="small" icon={<ShareAltOutlined />} onClick={() => setShareOpen(true)}>
                  {!isMobile && t('ai.share.button')}
                </Button>
              </Tooltip>
            )}
            <Tooltip title={models.length < 2 ? t('ai.compare.needTwoModels') : t('ai.compare.button')}>
              <Button size="small" icon={<SwapOutlined />} disabled={models.length < 2} onClick={() => setCompareOpen(true)}>
                {!isMobile && t('ai.compare.button')}
              </Button>
            </Tooltip>
            <Tooltip title={t('ai.library.button')}>
              <Button size="small" icon={<BookOutlined />} onClick={() => setLibraryOpen(true)}>
                {!isMobile && t('ai.library.button')}
              </Button>
            </Tooltip>
          </Space>
        </div>

        <div className="nx-ai-chat-body">
        <div
          ref={messagesRef}
          className="nx-ai-messages"
          onScroll={(e) => {
            const el = e.currentTarget;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
            atBottomRef.current = near;
            setShowBack(!near);
            if (near) setNavHover(null);
          }}
        >
          {!activeId && !visiblePending ? (
            <div className="nx-ai-welcome">
              <span className="nx-ai-welcome-orb"><RobotOutlined /></span>
              <Title level={3} style={{ marginTop: 16, marginBottom: 6, fontWeight: 650, color: '#0F172A' }}>
                {t('ai.chat.welcomeTitle')}
              </Title>
              <Text style={{ color: '#64748B', maxWidth: 560, lineHeight: 1.65 }}>
                {t('ai.chat.welcomeSub')}
              </Text>
              {!spacesQuery.isLoading && (
                <div className="nx-ai-welcome-kb">
                  {spaces.length > 0 ? (
                    <>
                      <span className="nx-ai-welcome-kb-dot" />
                      <span>
                        {t('ai.chat.welcomeKbHint', {
                          spaces: spaces.length,
                          docs: spaces.reduce((sum, s) => sum + (s.documents ?? 0), 0),
                        })}
                      </span>
                    </>
                  ) : (
                    <span>{t('ai.chat.welcomeKbEmpty')}</span>
                  )}
                </div>
              )}
              <div className="nx-ai-prompt-grid">
                {SUGGESTIONS.map((s) => (
                  <div key={s.titleKey} className="nx-ai-prompt-card" onClick={() => { if (!composerBlocked) startRun(s.question); }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, color: '#0F172A', fontSize: 13.5 }}>
                      <ThunderboltOutlined style={{ color: '#2563EB', fontSize: 13 }} />
                      {t(s.titleKey)}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{t(s.descKey)}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : historyQuery.isError ? (
            <Result
              status="error"
              title={t('ai.historyFailed')}
              subTitle={historyQuery.error instanceof ApiError ? historyQuery.error.message : undefined}
            />
          ) : (
            <div className="nx-ai-turns">
              {activeId && historyQuery.isLoading && <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>}
              {turns.map((turn) => (
                <TurnView
                  key={turn.id}
                  turn={turn}
                  disabled={composerBlocked}
                  onOpenCitation={openCitation}
                  onCopy={(text) => void copyText(text)}
                  onEdit={editTurn}
                  onRegenerate={(target) => startRun(target.question, {
                    regenerateTurnId: target.id, attachments: target.attachments ?? [],
                  })}
                  onFeedback={(target, rating) => {
                    if (rating === 'up' || target.feedback?.rating === 'down') void submitFeedback(target, rating);
                    else setFeedbackTarget(target);
                  }}
                  onOpenToolSources={(sources, focusId) => setToolSourceView({ sources, focusId })}
                  feedbackBusyId={feedbackBusyId}
                />
              ))}
              {visiblePending && visibleEntry && (
                <div className="nx-ai-turn">
                  <div className="nx-ai-msg-user">
                    <div className="nx-ai-msg-user-body">
                      <div className="nx-ai-bubble-user">{visiblePending.question}</div>
                      <AttachmentCards items={visiblePending.attachments ?? []} />
                    </div>
                  </div>
                  <div className="nx-ai-msg-assistant">
                    <Avatar icon={<RobotOutlined />} size={30} className="nx-ai-avatar" />
                    <div className="nx-ai-assistant-body">
                      <ThinkingPanel
                        reasoning={visiblePending.reasoning}
                        live={streamingHere}
                        trace={visiblePending.trace ?? []}
                        retrieval={visiblePending.ragMode ? {
                          mode: visiblePending.ragMode,
                          hits: visiblePending.citations.length,
                          insufficient: visiblePending.insufficient,
                        } : null}
                      />
                      <div className="nx-ai-bubble-assistant">
                        {visiblePending.compact && (
                          <div className="nx-ai-compact-note">
                            {t('ai.chat.compacted', { turns: visiblePending.compact.compactedTurns, tokens: visiblePending.compact.savedTokens })}
                          </div>
                        )}
                        {visiblePending.retry && !visiblePending.answer ? (
                          <Space size={8}>
                            <Spin size="small" />
                            <span className="nx-ai-retrying">
                              {t('ai.chat.errorRetrying', { attempt: visiblePending.retry.attempt, max: visiblePending.retry.max })}
                            </span>
                          </Space>
                        ) : visiblePending.answer ? (
                          <AnswerMarkdown
                            text={visiblePending.answer}
                            citationCount={visiblePending.citations.length}
                            onCitation={(index) => openCitation(visiblePending.citations, index)}
                            toolSources={visiblePending.toolSources ?? []}
                            onToolSource={(id) => setToolSourceView({ sources: visiblePending.toolSources ?? [], focusId: id })}
                          />
                        ) : visiblePending.failure ? null : (
                          <Space size={8}><Spin size="small" /> {t('ai.chat.thinking')}</Space>
                        )}
                      </div>
                      {visiblePending.failure && (
                        <ErrorCard
                          failure={visiblePending.failure}
                          maxRetries={maxRetries}
                          partial={Boolean(visiblePending.answer || visiblePending.reasoning || (visiblePending.trace?.length ?? 0) > 0 || (visiblePending.toolSources?.length ?? 0) > 0 || visiblePending.pendingConfirm || (visiblePending.usage?.inputTokens ?? 0) > 0 || (visiblePending.usage?.outputTokens ?? 0) > 0)}
                          onRetry={retryPending}
                          onCopy={() => void copyText(visiblePending.failure?.message ?? '')}
                        />
                      )}
                      {visiblePending.warning && (
                        <div className="nx-ai-warning-note">
                          <WarningOutlined />
                          <span>{t('ai.chat.modelFallbackNotice', { message: visiblePending.warning.message })}</span>
                          {!streamingHere && (
                            <Button type="link" size="small" onClick={retryPending}>{t('ai.chat.retryModel')}</Button>
                          )}
                        </div>
                      )}
                      {visiblePending.insufficient && (
                        <div><Tag bordered={false} color="orange" style={{ margin: 0 }}>{t('ai.chat.insufficient')}</Tag></div>
                      )}
                      <CitationSources citations={visiblePending.citations} onOpen={(index) => openCitation(visiblePending.citations, index)} />
                      <ToolSourceChips
                        sources={visiblePending.toolSources ?? []}
                        onOpen={(source) => setToolSourceView({ sources: visiblePending.toolSources ?? [], focusId: source.id })}
                      />
                      {visiblePending.pendingConfirm && (
                        <div className="nx-ai-confirm-card">
                          <div className="nx-ai-confirm-head">
                            <SafetyCertificateOutlined />
                            <span>{t('ai.agent.confirmTitle')}</span>
                            <Tag bordered={false} color="orange" style={{ margin: 0 }}>{visiblePending.pendingConfirm.tool}</Tag>
                            {pendingToolMeta && (
                              <Tag bordered={false} color={pendingToolMeta.risk === 'danger' ? 'red' : 'orange'} style={{ margin: 0 }}>
                                {t(`ai.agent.confirmRisk.${pendingToolMeta.risk}`)}
                              </Tag>
                            )}
                          </div>
                          {pendingToolMeta?.title && (
                            <div className="nx-ai-confirm-desc" style={{ fontWeight: 600, marginBottom: 2 }}>{pendingToolMeta.title}</div>
                          )}
                          <div className="nx-ai-confirm-desc">
                            {visiblePending.pendingConfirm.description || t('ai.agent.confirmHint')}
                          </div>
                          <div className="nx-ai-confirm-hint">{canConfirm ? t('ai.agent.confirmHint') : t('ai.agent.confirmNoPerm')}</div>
                          {!prefsQuery.data?.autoApproveDanger && (
                            <div className="nx-ai-confirm-hint">{t('ai.agent.confirmAutoApproveTip')}</div>
                          )}
                          {visiblePending.pendingConfirm.args && Object.keys(visiblePending.pendingConfirm.args).length > 0 && (
                            <pre className="nx-ai-confirm-args">
                              {JSON.stringify(visiblePending.pendingConfirm.args, null, 2).slice(0, 1200)}
                            </pre>
                          )}
                          <div className="nx-ai-confirm-actions">
                            <Button
                              type="primary"
                              icon={<CheckOutlined />}
                              disabled={!canConfirm}
                              loading={resumingKey === visibleEntry.key}
                              onClick={() => void resumeConfirm('approve')}
                            >
                              {t('ai.agent.confirmApprove')}
                            </Button>
                            <Button
                              icon={<CloseOutlined />}
                              loading={resumingKey === visibleEntry.key}
                              onClick={() => void resumeConfirm('reject')}
                            >
                              {t('ai.agent.confirmReject')}
                            </Button>
                          </div>
                        </div>
                      )}
                      <div className="nx-ai-meta">
                        {streamingHere ? (
                          <Button
                            size="small"
                            icon={<StopOutlined />}
                            loading={visibleEntry.stopRequested}
                            onClick={stop}
                          >
                            {t('ai.streamCancel')}
                          </Button>
                        ) : visiblePending.pendingConfirm ? (
                          <Tag bordered={false} color="orange" style={{ margin: 0 }}>{t('ai.agent.awaitingConfirm')}</Tag>
                        ) : visiblePending.failure ? (
                          <Tag bordered={false} color="red" style={{ margin: 0 }}>{t('ai.chat.errorTitle')}</Tag>
                        ) : (
                          <Tag bordered={false} color="geekblue" style={{ margin: 0 }}>{t('ai.chat.pendingTag')}</Tag>
                        )}
                        {visiblePending.usage && (visiblePending.usage.inputTokens > 0 || visiblePending.usage.outputTokens > 0) && (
                          <span className="num">{t('ai.chat.usage', {
                            in: visiblePending.usage.inputTokens, out: visiblePending.usage.outputTokens, ms: visiblePending.durationMs ?? 0,
                          })}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>
        </div>

        {navMarks.length > 1 && !isMobile && (
          <nav className="nx-ai-msg-nav" aria-label={t('ai.chat.msgNavLabel')}>
            <div className={`nx-ai-nav-track${navMarks.length > 26 ? ' is-dense' : ''}${navMarks.length > 60 ? ' is-denser' : ''}`}>
              {navMarks.map((mark) => (
                <button
                  key={mark.id}
                  type="button"
                  className={`nx-ai-nav-mark${activeNavId === mark.id ? ' is-active' : ''}`}
                  aria-label={t('ai.chat.msgNavItem', { n: mark.index })}
                  onMouseEnter={() => setNavHover(mark.id)}
                  onMouseLeave={() => setNavHover(null)}
                  onClick={() => scrollToTurn(mark.id)}
                >
                  <span className={`nx-ai-nav-bar${mark.compacted ? ' is-compacted' : ''}`} />
                  {navHover === mark.id && (
                    <span className="nx-ai-nav-tip">
                      <span className="nx-ai-nav-tip-idx num">{mark.index}</span>
                      <span className="nx-ai-nav-tip-text">{mark.preview}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </nav>
        )}

        {showBack && (
          <button
            type="button"
            className="nx-ai-back-bottom"
            onClick={() => scrollMessages('bottom')}
          >
            <ArrowDownOutlined /> {t('ai.chat.backToBottom')}
          </button>
        )}
        {!showBack && navMarks.length > 3 && !isMobile && (
          <button
            type="button"
            className="nx-ai-back-top"
            onClick={() => scrollMessages('top')}
            aria-label={t('ai.chat.cmd.top')}
          >
            <ArrowUpOutlined />
          </button>
        )}

        <div className="nx-ai-composer">
          {findOpen && (
            <div className="nx-ai-find-bar">
              <Input
                size="small"
                allowClear
                autoFocus
                prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                placeholder={t('ai.chat.findPlaceholder')}
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                onPressEnter={() => { if (findMatches[0]) scrollToTurn(findMatches[0].turn.id); }}
              />
              <span className="num nx-ai-find-count">
                {findText.trim() ? t('ai.chat.findCount', { n: findMatches.length }) : ''}
              </span>
              <Button size="small" type="link" disabled={!findMatches.length} onClick={() => scrollToTurn(findMatches[0].turn.id)}>
                {t('ai.chat.findNext')}
              </Button>
              <Button size="small" type="text" icon={<CloseOutlined />} onClick={() => { setFindOpen(false); setFindText(''); }} />
            </div>
          )}
          {quotaBanner && (
            <Alert
              className="nx-ai-quota-banner"
              type={quotaBanner.type}
              showIcon
              message={quotaBanner.message}
            />
          )}
          {slashMatches.length > 0 && (
            <div className="nx-ai-slash">
              {slashMatches.map(item => (
                <button
                  key={item.cmd}
                  type="button"
                  className="nx-ai-slash-item"
                  onClick={() => { setInput(''); void runSlash(item.cmd, input.slice(1).trim().split(/\s+/).slice(1).join(' ')); }}
                >
                  <span className="nx-ai-slash-cmd">/{item.cmd}</span>
                  <span className="nx-ai-slash-label">{t(item.labelKey)}</span>
                </button>
              ))}
            </div>
          )}
          {editing && (
            <div className="nx-ai-edit-banner">
              <span><EditOutlined /> {t('ai.chat.editBanner')}</span>
              <Button
                type="link"
                size="small"
                onClick={() => { setEditing(null); setInput(''); clearComposerAttachments(true); }}
              >
                {t('ai.chat.editCancel')}
              </Button>
            </div>
          )}
          <div className="nx-ai-composer-toolbar">
            <Tooltip title={t('ai.chat.autoApproveStatusTip')}>
              <Switch
                size="small"
                checked={Boolean(prefsQuery.data?.autoApproveDanger)}
                loading={saveQuickPrefs.isPending}
                onChange={(checked) => saveQuickPrefs.mutate({ autoApproveDanger: checked })}
              />
            </Tooltip>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {prefsQuery.data?.autoApproveDanger ? t('ai.chat.autoApproveOn') : t('ai.chat.autoApproveOff')}
            </Text>
            <Tooltip title={!modelUseAllowed ? t('ai.chat.modelNoPermTitle') : undefined}>
              <span>
                <Select
                  size="small"
                  value={modelKeyFor(settings.providerId, settings.model)}
                  onChange={(value) => {
                    const picked = parseModelKey(value);
                    applySettings({ providerId: picked.providerId, model: picked.model });
                  }}
                  options={modelOptions}
                  className="nx-ai-tb-model"
                  style={{ width: 200 }}
                  popupMatchSelectWidth={false}
                  disabled={!modelUseAllowed}
                />
              </span>
            </Tooltip>
            <Tooltip title={t('ai.chat.retrievalTip')}>
              <Button size="small" icon={<SettingOutlined />} onClick={openPrefs}>
                {t('ai.chat.retrievalButton', { mode: t(`ai.chat.ragMode.${settings.ragMode}`) })}
              </Button>
            </Tooltip>
            {allowed && (
              <Tooltip title={canManageTasks ? t('ai.chat.scheduleTipManage') : t('ai.chat.scheduleTip')}>
                <Button size="small" icon={<ScheduleOutlined />} onClick={() => openScheduleModal()}>
                  {t('ai.chat.cmd.schedule')}
                </Button>
              </Tooltip>
            )}
            {allowed && (
              <Tooltip title={t('extAgent.title')}>
                <Button size="small" icon={<ApiOutlined />} onClick={() => setExtAgentOpen(true)}>
                  {t('ai.chat.extAgent')}
                </Button>
              </Tooltip>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={onFilePicked}
          />
          <PendingAttachmentStrip
            items={attachments}
            uploading={uploadingCount}
            onRemove={removePendingAttachment}
          />
          <div className="nx-ai-composer-box">
            <Input.TextArea
              variant="borderless"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('ai.chat.placeholder')}
              autoSize={{ minRows: 1, maxRows: 5 }}
              style={{ padding: '4px 0' }}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.files ?? []);
                if (files.length) {
                  e.preventDefault();
                  void uploadFiles(files);
                }
              }}
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <Tooltip title={t('ai.chat.attach.button')}>
              <Button
                type="text"
                icon={<PaperClipOutlined />}
                loading={uploadingCount > 0}
                disabled={streamingHere || attachments.length >= MAX_ATTACHMENTS}
                onClick={() => fileInputRef.current?.click()}
                aria-label={t('ai.chat.attach.button')}
                style={{ flexShrink: 0 }}
              />
            </Tooltip>
            {streamingHere ? (
              <Button
                danger
                icon={<StopOutlined />}
                loading={Boolean(visibleEntry?.stopRequested)}
                onClick={stop}
                style={{ borderRadius: 10, height: 36, fontWeight: 600 }}
              >
                {t('ai.streamCancel')}
              </Button>
            ) : (
              <Button
                type="primary"
                icon={<SendOutlined />}
                onClick={send}
                disabled={!input.trim() || uploadingCount > 0 || composerBlocked}
                style={{ borderRadius: 10, height: 36, fontWeight: 600 }}
              >
                {t('ai.send')}
              </Button>
            )}
          </div>
          <div className="nx-ai-statusbar">
            <div className="nx-ai-statusbar-group">
              <span className="nx-ai-statusbar-model" title={activeModelLabel}>{activeModelLabel}</span>
              <span>
                {t('ai.chat.statusKb', {
                  mode: t(`ai.chat.ragMode.${settings.ragMode}`),
                  scoped: settings.kbIds.length ? t('ai.chat.statusKbCount', { n: settings.kbIds.length }) : '',
                })}
              </span>
              <span>
                {maxStepsPref > 0
                  ? t('ai.chat.statusSteps', { n: maxStepsPref })
                  : t('ai.chat.statusStepsUnlimited')}
              </span>
            </div>
            <div className="nx-ai-statusbar-group num">
              <Tooltip title={context
                ? t('ai.chat.contextTip', { used: context.usedTokens, max: context.maxTokens, percent: Math.round(context.ratio * 100) })
                : t('ai.chat.contextEmpty')}
              >
                <span className="nx-ai-context-ring">
                  <Progress
                    type="circle"
                    size={16}
                    percent={context ? Math.min(100, Math.round(context.ratio * 100)) : 0}
                    showInfo={false}
                    strokeColor={context && context.ratio > 0.75 ? '#F59E0B' : '#2563EB'}
                    trailColor="#E5E7EB"
                  />
                  <span className="num">{context ? `${Math.round(context.ratio * 100)}%` : '0%'}</span>
                </span>
              </Tooltip>
              <Tooltip title={`${t('ai.chat.statusTokensTip', { in: totals.inputTokens, out: totals.outputTokens })}${totals.avgMs ? ` · ${t('ai.chat.statusAvgMs', { ms: totals.avgMs })}` : ''}`}>
                <span className="nx-ai-statusbar-tokens">{t('ai.chat.statusTokens', { total: totals.totalTokens })}</span>
              </Tooltip>
              <span>{t('ai.chat.statusTurns', { n: turns.length })}</span>
            </div>
          </div>
        </div>
      </section>

      <Modal
        open={helpOpen}
        title={t('ai.chat.cmd.helpTitle')}
        footer={null}
        onCancel={() => setHelpOpen(false)}
        destroyOnHidden
      >
        <div className="nx-ai-cmd-help">
          {SLASH_COMMANDS.map(item => (
            <div key={item.cmd} className="nx-ai-cmd-help-row">
              <code>/{item.cmd}</code>
              <span>{t(item.labelKey)}</span>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={scheduleOpen}
        title={t('ai.chat.scheduleTitle')}
        okText={t('common.create')}
        cancelText={t('common.cancel')}
        confirmLoading={scheduleSubmitting}
        onCancel={() => setScheduleOpen(false)}
        onOk={() => { void scheduleForm.submit(); }}
        width={620}
        destroyOnHidden
      >
        <Alert type="info" showIcon style={{ marginBottom: 14, fontSize: 12.5 }} message={t('ai.chat.scheduleDesc')} />
        <Form
          form={scheduleForm}
          layout="vertical"
          onValuesChange={(_, all) => {
            try { setSchedulePreviewConfig(scheduleConfigFromForm(all)); } catch { setSchedulePreviewConfig(null); }
          }}
          onFinish={(values) => { void submitSchedule(values); }}
        >
          <Form.Item label={t('auto.aiTask.name')} name="name" rules={[{ required: true, max: 100 }]}>
            <Input maxLength={100} />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.question')} name="question" rules={[{ required: true, max: 2000 }]}>
            <Input.TextArea rows={3} maxLength={2000} />
          </Form.Item>
          <AiScheduleFields t={t} kind={scheduleKind} />
          <div style={{ marginTop: -4, marginBottom: 14, fontSize: 12, color: '#64748B' }}>
            <div>{t('auto.aiTask.nextRuns')}</div>
            {schedulePreview.isError || !schedulePreviewConfig ? (
              <span style={{ color: '#DC2626' }}>{t('auto.aiTask.invalidSchedule')}</span>
            ) : (
              (schedulePreview.data?.items ?? []).map((iso) => (
                <div key={iso} className="num">{new Date(iso).toLocaleString('zh-CN', { hour12: false })}</div>
              ))
            )}
          </div>
          <Space size={12} wrap style={{ marginBottom: 14 }}>
            <Form.Item label={t('auto.aiTask.ragMode')} name="ragMode" style={{ marginBottom: 0 }}>
              <Select
                style={{ width: 120 }}
                options={[
                  { value: 'auto', label: t('ai.chat.ragMode.auto') },
                  { value: 'force', label: t('ai.chat.ragMode.force') },
                  { value: 'off', label: t('ai.chat.ragMode.off') },
                ]}
              />
            </Form.Item>
            <Form.Item label={t('auto.aiTask.outputStyle')} name="outputStyle" style={{ marginBottom: 0 }}>
              <Select
                style={{ width: 120 }}
                options={[
                  { value: 'concise', label: t('ai.chat.style.concise') },
                  { value: 'standard', label: t('ai.chat.style.standard') },
                  { value: 'detailed', label: t('ai.chat.style.detailed') },
                ]}
              />
            </Form.Item>
            <Form.Item label={t('auto.aiTask.timeoutSeconds')} name="timeoutSeconds" style={{ marginBottom: 0 }}>
              <InputNumber min={10} max={canManageTasks ? 600 : 180} style={{ width: 100 }} />
            </Form.Item>
            {canManageTasks && (
              <Form.Item label={t('auto.aiTask.maxRuns')} name="maxRuns" style={{ marginBottom: 0 }}>
                <InputNumber min={1} max={1000} style={{ width: 100 }} />
              </Form.Item>
            )}
          </Space>
          <Form.Item label={t('auto.aiTask.status')} name="status">
            <Select
              style={{ width: 120 }}
              options={[
                { value: 'ACTIVE', label: t('auto.aiTask.statusActive') },
                { value: 'PAUSED', label: t('auto.aiTask.statusPaused') },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('auto.aiTask.kbIds')} name="kbIds">
            <Select
              mode="multiple"
              allowClear
              placeholder={t('ai.chat.kbAll')}
              options={spaces.map(s => ({ value: s.id, label: s.name }))}
            />
          </Form.Item>
          <Space size={16} wrap>
            <Form.Item label={t('auto.aiTask.notifyOnSuccess')} name="notifyOnSuccess" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch size="small" />
            </Form.Item>
            <Form.Item label={t('auto.aiTask.notifyOnFailure')} name="notifyOnFailure" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch size="small" />
            </Form.Item>
            {canManageTasks && (
              <Form.Item label={t('auto.aiTask.notifyUserId')} name="notifyUserId" style={{ marginBottom: 0 }}>
                <Select
                  allowClear
                  style={{ width: 180 }}
                  placeholder={t('auto.aiTask.notifySelf')}
                  options={(scheduleUsers.data?.items ?? []).map(u => ({ value: u.id, label: u.displayName || u.loginName }))}
                />
              </Form.Item>
            )}
          </Space>
        </Form>
      </Modal>

      <Modal
        open={prefsOpen}
        title={t('ai.preferences')}
        onCancel={() => setPrefsOpen(false)}
        footer={null}
        destroyOnHidden
      >
        <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 14 }}>{t('ai.chat.preferencesDesc')}</div>
        <div className="nx-ai-perm-card">
          <div className="nx-ai-perm-title">{t('ai.chat.permTitle')}</div>
          <Space size={[6, 6]} wrap>
            <Tag bordered={false} color={modelUseAllowed ? 'green' : 'default'}>
              {t('ai.chat.permModel')} · {modelUseAllowed ? t('ai.chat.permGranted') : t('ai.chat.permDenied')}
            </Tag>
            <Tag bordered={false} color={canConfirm ? 'green' : 'orange'}>
              {t('ai.chat.permConfirm')} · {canConfirm ? t('ai.chat.permGranted') : t('ai.chat.permDenied')}
            </Tag>
            <Tag bordered={false} color="blue">
              {t('ai.chat.permTools')} · {t('ai.chat.permToolsCount', { n: agentTools.length })}
            </Tag>
            {usageQuery.data && (
              <>
                <Tag bordered={false}>
                  {t('ai.chat.permUsage')} · {usageQuery.data.today.totalTokens} / {usageQuery.data.dailyTokenLimit}
                </Tag>
                <Tag bordered={false}>
                  {t('ai.chat.permRequests', { n: usageQuery.data.totals.requests })}
                </Tag>
                {usageQuery.data.costMicros > 0 && (
                  <Tag bordered={false} color="gold">
                    {t('ai.chat.permCost', { cost: `$${(usageQuery.data.costMicros / 1_000_000).toFixed(4)}` })}
                  </Tag>
                )}
              </>
            )}
          </Space>
        </div>
        <Form form={prefForm} layout="vertical" onFinish={(values) => savePrefs.mutate(values)}>
          <Form.Item
            label={t('ai.chat.model')}
            name="modelKey"
            extra={!modelUseAllowed
              ? t('ai.chat.modelNoPermTitle')
              : models.length === 0
                ? (envFallback ? t('ai.chat.envFallbackHint', { model: envFallback.model }) : t('ai.chat.noModelsHint'))
                : undefined}
          >
            <Select options={modelOptions} disabled={!modelUseAllowed} />
          </Form.Item>
          <Form.Item label={t('ai.chat.ragMode')} name="ragMode">
            <Select
              options={[
                { value: 'off', label: t('ai.chat.ragMode.off') },
                { value: 'auto', label: t('ai.chat.ragMode.auto') },
                { value: 'force', label: t('ai.chat.ragMode.force') },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('ai.chat.outputStyle')} name="outputStyle">
            <Select
              options={[
                { value: 'concise', label: t('ai.chat.style.concise') },
                { value: 'standard', label: t('ai.chat.style.standard') },
                { value: 'detailed', label: t('ai.chat.style.detailed') },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('ai.agent.steps')} name="maxSteps" extra={t('ai.agent.stepsHint')}>
            <InputNumber min={0} max={200} precision={0} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label={t('ai.chat.retryCount')} name="maxRetries" extra={t('ai.chat.retryCountHint')}>
            <Select
              options={[0, 1, 2, 3, 4, 5].map(n => ({ value: n, label: t('ai.chat.retryCountOption', { n }) }))}
            />
          </Form.Item>
          <Form.Item label={t('ai.chat.kbScope')} name="kbIds">
            <Select
              mode="multiple"
              allowClear
              placeholder={t('ai.chat.kbAll')}
              options={spaces.map(s => ({ value: s.id, label: `${s.name} · ${t('ai.chat.kbDocs', { n: s.documents ?? 0 })}` }))}
            />
          </Form.Item>
          <Form.Item
            label={t('ai.preferencesStream')}
            name="streaming"
            valuePropName="checked"
            extra={t('ai.chat.nonStreamingHint')}
          >
            <Switch />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={savePrefs.isPending}>{t('common.save')}</Button>
        </Form>
      </Modal>

      <Modal
        open={Boolean(renameTarget)}
        title={t('ai.chatRename')}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        confirmLoading={patchConv.isPending}
        onCancel={() => setRenameTarget(null)}
        onOk={() => {
          const title = renameValue.trim();
          if (!title || !renameTarget) return;
          patchConv.mutate({ id: renameTarget.id, body: { title } }, {
            onSuccess: () => {
              message.success(t('ai.chatRenamed'));
              setRenameTarget(null);
            },
          });
        }}
        destroyOnHidden
      >
        <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={100} onPressEnter={() => {
          const title = renameValue.trim();
          if (!title || !renameTarget) return;
          patchConv.mutate({ id: renameTarget.id, body: { title } }, {
            onSuccess: () => {
              message.success(t('ai.chatRenamed'));
              setRenameTarget(null);
            },
          });
        }} />
      </Modal>

      <Modal
        open={Boolean(visiblePending?.pendingConfirm)}
        title={(
          <Space>
            <SafetyCertificateOutlined style={{ color: '#D97706' }} />
            <span>{t('ai.agent.confirmTitle')}</span>
            {visiblePending?.pendingConfirm && (
              <Tag bordered={false} color="orange" style={{ margin: 0 }}>{visiblePending.pendingConfirm.tool}</Tag>
            )}
            {pendingToolMeta && (
              <Tag bordered={false} color={pendingToolMeta.risk === 'danger' ? 'red' : 'orange'} style={{ margin: 0 }}>
                {t(`ai.agent.confirmRisk.${pendingToolMeta.risk}`)}
              </Tag>
            )}
          </Space>
        )}
        closable={false}
        maskClosable={false}
        keyboard={false}
        destroyOnHidden
        footer={[
          <Button
            key="reject"
            icon={<CloseOutlined />}
            loading={resumingKey === visibleEntry?.key}
            onClick={() => void resumeConfirm('reject')}
          >
            {t('ai.agent.confirmReject')}
          </Button>,
          <Button
            key="approve"
            type="primary"
            icon={<CheckOutlined />}
            disabled={!canConfirm}
            loading={resumingKey === visibleEntry?.key}
            onClick={() => void resumeConfirm('approve')}
          >
            {t('ai.agent.confirmApprove')}
          </Button>,
        ]}
      >
        {visiblePending?.pendingConfirm && (
          <div>
            {pendingToolMeta?.title && (
              <div className="nx-ai-confirm-desc" style={{ fontWeight: 600, marginBottom: 2 }}>{pendingToolMeta.title}</div>
            )}
            <div className="nx-ai-confirm-desc">
              {visiblePending.pendingConfirm.description || t('ai.agent.confirmHint')}
            </div>
            <div className="nx-ai-confirm-hint">{canConfirm ? t('ai.agent.confirmHint') : t('ai.agent.confirmNoPerm')}</div>
            {!prefsQuery.data?.autoApproveDanger && (
              <div className="nx-ai-confirm-hint">{t('ai.agent.confirmAutoApproveTip')}</div>
            )}
            {visiblePending.pendingConfirm.args && Object.keys(visiblePending.pendingConfirm.args).length > 0 && (
              <pre className="nx-ai-confirm-args">
                {JSON.stringify(visiblePending.pendingConfirm.args, null, 2).slice(0, 2000)}
              </pre>
            )}
          </div>
        )}
      </Modal>

      <Drawer
        open={Boolean(citationView)}
        title={t('ai.chat.citationDetail')}
        placement="right"
        width={isMobile ? '100%' : 440}
        onClose={() => setCitationView(null)}
      >
        {citationView && (
          <div className="nx-ai-citation-list">
            {citationView.citations.map((c, i) => {
              const kindMeta = c.kind ? CITATION_KIND_META[c.kind] : undefined;
              const sourceHref = safeHttpUrl(c.sourceUrl);
              const sourceLabel = c.sourceName || sourceHref;
              return (
                <div key={`${c.chunkId}-${i}`} className={`nx-ai-citation-card${i === citationView.index ? ' is-active' : ''}`}>
                  <div className="nx-ai-citation-head">
                    <span className="nx-ai-cite-chip-num">[{i + 1}]</span>
                    <span style={{ fontWeight: 600, color: '#0F172A' }}>{c.title}</span>
                    {kindMeta && <Tag bordered={false} color={kindMeta.color} style={{ margin: 0 }}>{t(kindMeta.key)}</Tag>}
                    <Tag bordered={false} style={{ margin: 0 }}>{c.category}</Tag>
                  </div>
                  <div className="nx-ai-citation-meta">
                    {c.heading && <span>{t('ai.chat.citationHeading')}：{c.heading}</span>}
                    <span>{t('ai.chat.citationChunk', { n: c.chunkIndex + 1 })}</span>
                    {c.docVersion ? <span>{t('ai.chat.citationVersion', { n: c.docVersion })}</span> : null}
                    <span className="num">{t('ai.chat.citationScore', { score: c.score })}</span>
                  </div>
                  {sourceLabel && (
                    <div className="nx-ai-citation-source">
                      <LinkOutlined />
                      <span className="nx-ai-citation-source-label">{t('ai.chat.citationSource')}</span>
                      {sourceHref ? (
                        <a href={sourceHref} target="_blank" rel="noopener noreferrer" title={t('ai.chat.openSource')}>
                          {sourceLabel}
                          <ExportOutlined style={{ fontSize: 11, marginLeft: 4 }} />
                        </a>
                      ) : (
                        <span>{sourceLabel}</span>
                      )}
                    </div>
                  )}
                  <div className="nx-ai-citation-excerpt">{c.excerpt}</div>
                  <div className="nx-ai-citation-actions">
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      icon={<FileTextOutlined />}
                      onClick={() => { setDocViewId(c.docId); setCitationView(null); }}
                    >
                      {t('ai.chat.viewDocument')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Drawer>

      {docViewId && (
        <DocDetailDrawer
          docId={docViewId}
          canManage={canManageDocs}
          onClose={() => setDocViewId(null)}
        />
      )}

      <FeedbackModal
        turn={feedbackTarget}
        onClose={() => setFeedbackTarget(null)}
        onSubmitted={handleFeedbackSubmitted}
      />

      <CompareModal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        models={models}
        spaces={spaces.map(space => ({ id: space.id, name: space.name }))}
        defaultQuestion={input.trim()}
        defaultRagMode={settings.ragMode}
        defaultOutputStyle={settings.outputStyle}
        defaultKbIds={settings.kbIds}
        onCopy={(text) => void copyText(text)}
      />

      <PromptLibraryDrawer
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        canManage={canManageDocs}
        onUse={applyLibraryItem}
      />

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        conversationId={activeId}
        onCopy={(text) => void copyText(text)}
      />

      <ToolSourceDrawer
        open={Boolean(toolSourceView)}
        sources={toolSourceView?.sources ?? []}
        focusId={toolSourceView?.focusId ?? null}
        onClose={() => setToolSourceView(null)}
      />

      <ExternalAgentAccessDrawer open={extAgentOpen} onClose={() => setExtAgentOpen(false)} />
    </div>
  );
}
