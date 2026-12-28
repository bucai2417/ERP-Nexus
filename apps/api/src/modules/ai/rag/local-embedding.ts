import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { t } from '../../../common/i18n';
import { fingerprint, normalizeVector } from './embedding';

export interface LocalModelInfo {
  id: string;
  label: string;
  dim: number;
  size: string;
  note: string;
}

export const LOCAL_EMBEDDING_MODELS: LocalModelInfo[] = [
  {
    id: 'BAAI/bge-small-zh-v1.5', label: 'BGE Small 中文 v1.5', dim: 512, size: '~95 MB',
    note: '中文语义检索推荐，体积小、速度快，适合大多数企业知识库',
  },
  {
    id: 'BAAI/bge-base-zh-v1.5', label: 'BGE Base 中文 v1.5', dim: 768, size: '~400 MB',
    note: '中文检索精度更高，适合文档量大、专业术语多的知识库',
  },
  {
    id: 'shibing624/text2vec-base-chinese', label: 'text2vec 中文 Base', dim: 768, size: '~400 MB',
    note: '中文句向量模型，对短文本与问答匹配表现稳定',
  },
  {
    id: 'sentence-transformers/all-MiniLM-L6-v2', label: 'MiniLM-L6-v2 英文', dim: 384, size: '~90 MB',
    note: '英文知识库首选，轻量且通用',
  },
];

const LOCAL_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\/[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/;

export function isSafeLocalModelId(value: string): boolean {
  return LOCAL_MODEL_ID_PATTERN.test(value) && !value.includes('..');
}

/** 本地模型指纹：与 OpenAI 指纹隔离命名空间，切换模型/维度后空间会提示重建索引。 */
export function localModelEmbeddingFingerprint(providerId: string, model: string, dim: number): string {
  return `local:${fingerprint(`${providerId}:${model}:${dim}`)}:${dim}`;
}

export type LocalRuntimeStatus = 'READY' | 'PYTHON_MISSING' | 'SCRIPT_MISSING' | 'DEPENDENCY_MISSING' | 'ERROR';

export interface LocalRuntimeInfo {
  status: LocalRuntimeStatus;
  python: string | null;
  pythonDetected: boolean;
  version: string | null;
  torch: string | null;
  scriptPath: string;
  modelsDir: string;
  mirror: string;
  error: string | null;
}

export interface LocalDownloadState {
  model: string;
  status: 'DOWNLOADING' | 'READY' | 'FAILED';
  error?: string;
  startedAt: string;
}

export interface LocalModelEntry extends LocalModelInfo {
  cached: boolean;
  download: LocalDownloadState | null;
}

export interface WorkerResponse {
  id?: number;
  ok?: boolean;
  dim?: number;
  vectors?: unknown;
  error?: string;
}

interface PendingCall {
  resolve: (response: WorkerResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

function scrubError(text: string, max = 240): string {
  return text
    .replace(/(sk-[A-Za-z0-9_-]{8,}|hf_[A-Za-z0-9]{10,}|Bearer\s+\S+)/g, '[REDACTED]')
    .slice(0, max);
}

function parseLastJson(text: string): Record<string, unknown> | null {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    } catch { /* 忽略非协议行 */ }
  }
  return null;
}

/**
 * 本地向量模型运行时：通过 stdio JSON 行协议桥接参考项目的 sentence-transformers 环境。
 * 全部子进程使用参数数组 spawn，不经 shell；模型 ID 白名单校验，推理仅离线读取本地缓存。
 */
@Injectable()
export class LocalEmbeddingRuntime implements OnModuleDestroy {
  private readonly logger = new Logger(LocalEmbeddingRuntime.name);
  private worker: ChildProcessWithoutNullStreams | null = null;
  private workerReady: Promise<ChildProcessWithoutNullStreams> | null = null;
  private workerStderr = '';
  private pending = new Map<number, PendingCall>();
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private downloads = new Map<string, LocalDownloadState>();
  private children = new Set<ChildProcess>();
  private probeCache: { at: number; info: LocalRuntimeInfo } | null = null;

  private scriptCandidates(): string[] {
    const env = process.env.NEXUS_LOCAL_EMBED_SCRIPT?.trim();
    const candidates = [
      ...(env ? [path.resolve(env)] : []),
      path.resolve(__dirname, '../../../../scripts/local-embed.py'),
      path.resolve(process.cwd(), 'scripts/local-embed.py'),
      path.resolve(process.cwd(), 'apps/api/scripts/local-embed.py'),
    ];
    return candidates;
  }

  private scriptPath(): string {
    const candidates = this.scriptCandidates();
    return candidates.find(candidate => fs.existsSync(candidate)) ?? candidates[0];
  }

  private pythonCandidates(): { python: string | null; detected: boolean } {
    const envPython = process.env.NEXUS_LOCAL_EMBED_PYTHON?.trim();
    if (envPython) return { python: path.resolve(envPython), detected: fs.existsSync(envPython) };
    const refVenv = path.resolve(__dirname, '../../../../../../../agent框架/backend/.venv');
    const candidates = [
      path.join(refVenv, 'Scripts', 'python.exe'),
      path.join(refVenv, 'bin', 'python'),
      path.join(refVenv, 'bin', 'python3'),
    ];
    const found = candidates.find(candidate => fs.existsSync(candidate));
    if (found) return { python: found, detected: true };
    return { python: process.platform === 'win32' ? 'python' : 'python3', detected: false };
  }

  modelsDir(): string {
    const env = process.env.NEXUS_LOCAL_EMBED_MODELS_DIR?.trim();
    if (env) return path.resolve(env);
    const refModels = path.resolve(__dirname, '../../../../../../../agent框架/data/models');
    if (fs.existsSync(refModels)) return refModels;
    return path.resolve(__dirname, '../../../../.data/local-models');
  }

  mirror(): string {
    const raw = process.env.NEXUS_LOCAL_EMBED_MIRROR?.trim();
    if (raw) {
      try {
        const url = new URL(raw);
        if (url.protocol === 'https:') return raw.replace(/\/$/, '');
      } catch { /* 回退默认镜像 */ }
    }
    return 'https://hf-mirror.com';
  }

  private timeoutMs(): number {
    const raw = Number(process.env.NEXUS_LOCAL_EMBED_TIMEOUT_MS ?? 60000);
    return Number.isFinite(raw) && raw >= 1000 && raw <= 600000 ? raw : 60000;
  }

  private baseEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      HF_HUB_DISABLE_TELEMETRY: '1',
      HF_HUB_DISABLE_XET: '1',
    };
  }

  private runCollect(
    python: string, args: string[], timeoutMs: number, env: NodeJS.ProcessEnv,
  ): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; spawnError: string | null }> {
    return new Promise(resolve => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let settled = false;
      let child: ChildProcess;
      try {
        child = spawn(python, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error) {
        resolve({ code: null, stdout: '', stderr: '', timedOut: false, spawnError: error instanceof Error ? error.message : String(error) });
        return;
      }
      const finish = (code: number | null, spawnError: string | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ code, stdout, stderr, timedOut, spawnError });
      };
      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill(); } catch { /* ignore */ }
      }, timeoutMs);
      child.stdout?.on('data', (chunk: Buffer) => { stdout = (stdout + chunk.toString('utf8')).slice(-8192); });
      child.stderr?.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString('utf8')).slice(-4096); });
      child.on('error', error => finish(null, error.message));
      child.on('close', code => finish(code, null));
    });
  }

  /** 探测 Python/sentence-transformers 环境（30 秒缓存）；force 强制刷新。 */
  async probe(force = false): Promise<LocalRuntimeInfo> {
    if (!force && this.probeCache && Date.now() - this.probeCache.at < 30000) {
      return this.probeCache.info;
    }
    const { python, detected } = this.pythonCandidates();
    const script = this.scriptPath();
    const base: LocalRuntimeInfo = {
      status: 'ERROR', python, pythonDetected: detected, version: null, torch: null,
      scriptPath: script, modelsDir: this.modelsDir(), mirror: this.mirror(), error: null,
    };
    let info: LocalRuntimeInfo;
    if (!fs.existsSync(script)) {
      info = { ...base, status: 'SCRIPT_MISSING' };
    } else {
      const result = await this.runCollect(
        python!, [script, 'probe'], 8000,
        { ...this.baseEnv(), PYTHONIOENCODING: 'utf-8' },
      );
      const parsed = parseLastJson(result.stdout);
      if (parsed && parsed.ok === true) {
        const installed = parsed.installed === true;
        info = {
          ...base,
          status: installed ? 'READY' : 'DEPENDENCY_MISSING',
          pythonDetected: true,
          version: typeof parsed.version === 'string' ? parsed.version : null,
          torch: typeof parsed.torch === 'string' ? parsed.torch : null,
          error: installed ? null : null,
        };
      } else {
        const spawnFailed = Boolean(result.spawnError) || (result.code !== 0 && !result.timedOut);
        info = {
          ...base,
          status: spawnFailed ? 'PYTHON_MISSING' : 'ERROR',
          error: result.timedOut
            ? t('ai.embedding.localTimeout', { seconds: 8 })
            : scrubError(result.spawnError || result.stderr || `python exit ${result.code ?? -1}`),
        };
      }
    }
    this.probeCache = { at: Date.now(), info };
    return info;
  }

  /** 扫描 HuggingFace 缓存目录中已完整落盘的模型（存在 snapshots/<rev>/config.json）。 */
  cachedModels(): Set<string> {
    const dir = this.modelsDir();
    const found = new Set<string>();
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.startsWith('models--')) continue;
        const parts = entry.name.slice('models--'.length).split('--');
        if (parts.length < 2) continue;
        const id = `${parts[0]}/${parts.slice(1).join('--')}`;
        const snaps = path.join(dir, entry.name, 'snapshots');
        try {
          const revisions = fs.readdirSync(snaps);
          if (revisions.some(rev => fs.existsSync(path.join(snaps, rev, 'config.json')))) found.add(id);
        } catch { /* 未下载完成 */ }
      }
    } catch { /* 目录不存在 */ }
    return found;
  }

  async listModels(force = false): Promise<{ runtime: LocalRuntimeInfo; models: LocalModelEntry[]; cachedIds: string[] }> {
    const runtime = await this.probe(force);
    const cached = this.cachedModels();
    const models: LocalModelEntry[] = LOCAL_EMBEDDING_MODELS.map(model => ({
      ...model,
      cached: cached.has(model.id),
      download: this.downloads.get(model.id) ?? null,
    }));
    for (const id of cached) {
      if (models.some(model => model.id === id)) continue;
      models.push({
        id, label: id, dim: 0, size: '', note: t('ai.embedding.localCustomModel'),
        cached: true, download: null,
      });
    }
    return { runtime, models, cachedIds: [...cached] };
  }

  private async ensureWorker(): Promise<ChildProcessWithoutNullStreams> {
    if (this.worker && this.worker.exitCode === null) return this.worker;
    if (this.workerReady) return this.workerReady;
    this.workerReady = (async () => {
      const info = await this.probe();
      if (info.status !== 'READY' || !info.python) {
        throw new Error(this.runtimeError(info));
      }
      const child = spawn(info.python, ['-u', info.scriptPath, 'serve', info.modelsDir], {
        env: { ...this.baseEnv(), HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.worker = child;
      this.workerStderr = '';
      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', line => this.onWorkerLine(line));
      child.stderr.on('data', (chunk: Buffer) => {
        this.workerStderr = (this.workerStderr + chunk.toString('utf8')).slice(-2000);
      });
      child.stdin.on('error', () => { /* 进程关闭时忽略写入错误 */ });
      const cleanup = (reason: string) => {
        if (this.worker === child) {
          this.worker = null;
          this.workerReady = null;
        }
        for (const [id, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error(reason));
          this.pending.delete(id);
        }
      };
      child.on('error', error => {
        this.logger.warn(`local embedding worker error: ${scrubError(error.message)}`);
        cleanup(t('ai.embedding.localWorkerFailed'));
      });
      child.on('close', code => cleanup(t('ai.embedding.localWorkerExited', { code: code ?? -1 })));
      return child;
    })().catch(error => {
      this.workerReady = null;
      throw error;
    });
    return this.workerReady;
  }

  private runtimeError(info: LocalRuntimeInfo): string {
    if (info.status === 'PYTHON_MISSING' || info.status === 'SCRIPT_MISSING') {
      return t('ai.embedding.localRuntimeMissing');
    }
    if (info.status === 'DEPENDENCY_MISSING') return t('ai.embedding.localDependencyMissing');
    return info.error || t('ai.embedding.localRuntimeUnavailable');
  }

  private onWorkerLine(line: string) {
    let parsed: WorkerResponse;
    try {
      parsed = JSON.parse(line) as WorkerResponse;
    } catch {
      return;
    }
    if (!parsed || typeof parsed.id !== 'number') return;
    const entry = this.pending.get(parsed.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(parsed.id);
    entry.resolve(parsed);
  }

  private callWorker(
    payload: { action: 'ping' | 'embed'; model: string; texts?: string[] }, timeoutMs: number,
  ): Promise<WorkerResponse> {
    return this.ensureWorker().then(child => new Promise<WorkerResponse>((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(t('ai.embedding.localTimeout', { seconds: Math.round(timeoutMs / 1000) })));
        try { child.kill(); } catch { /* ignore */ }
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(scrubError(error instanceof Error ? error.message : String(error))));
      }
    }));
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  /** 串行队列调用本地模型编码；返回归一化向量。 */
  async embed(modelId: string, texts: string[]): Promise<{ dim: number; vectors: number[][] }> {
    if (!isSafeLocalModelId(modelId)) throw new Error(t('ai.embedding.localModelInvalid'));
    if (!texts.length) return { dim: 0, vectors: [] };
    const timeoutMs = this.timeoutMs();
    return this.enqueue(async () => {
      const vectors: number[][] = [];
      let dim = 0;
      for (let start = 0; start < texts.length; start += 32) {
        const batch = texts.slice(start, start + 32).map(text => String(text).slice(0, 4000));
        const response = await this.callWorker({ action: 'embed', model: modelId, texts: batch }, timeoutMs);
        if (!response.ok) {
          const detail = this.workerStderr ? ` (${scrubError(this.workerStderr)})` : '';
          throw new Error(scrubError(`${response.error || t('ai.embedding.localWorkerFailed')}${detail}`));
        }
        const rows = response.vectors;
        if (!Array.isArray(rows) || rows.length !== batch.length) throw new Error(t('ai.embedding.badResponse'));
        for (const row of rows) {
          if (!Array.isArray(row) || row.length < 8 || row.length > 4096
            || !row.every(value => typeof value === 'number' && Number.isFinite(value))) {
            throw new Error(t('ai.embedding.badResponse'));
          }
          if (dim && row.length !== dim) throw new Error(t('ai.embedding.localDimMismatch'));
          dim = row.length;
          vectors.push(normalizeVector(row as number[]));
        }
      }
      return { dim, vectors };
    });
  }

  /** 后台下载模型到缓存目录；进度通过 listModels().download 查询。 */
  async download(modelId: string): Promise<LocalDownloadState> {
    if (!isSafeLocalModelId(modelId)) throw new Error(t('ai.embedding.localModelInvalid'));
    if (this.cachedModels().has(modelId)) {
      const state: LocalDownloadState = { model: modelId, status: 'READY', startedAt: new Date().toISOString() };
      return state;
    }
    const existing = this.downloads.get(modelId);
    if (existing?.status === 'DOWNLOADING') return existing;
    const info = await this.probe();
    if (info.status !== 'READY' || !info.python) throw new Error(this.runtimeError(info));
    const startedAt = new Date().toISOString();
    const state: LocalDownloadState = { model: modelId, status: 'DOWNLOADING', startedAt };
    this.downloads.set(modelId, state);
    let stdout = '';
    let stderr = '';
    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(info.python, ['-u', info.scriptPath, 'download', info.modelsDir, modelId], {
        env: { ...this.baseEnv(), HF_ENDPOINT: info.mirror },
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      this.downloads.set(modelId, {
        ...state, status: 'FAILED', error: scrubError(error instanceof Error ? error.message : String(error)),
      });
      return this.downloads.get(modelId)!;
    }
    this.children.add(child);
    const finish = (failed: string | null) => {
      if (settled) return;
      settled = true;
      this.children.delete(child);
      if (failed) {
        this.downloads.set(modelId, { ...state, status: 'FAILED', error: scrubError(failed) });
      } else {
        this.downloads.delete(modelId);
      }
    };
    child.stdout?.on('data', (chunk: Buffer) => { stdout = (stdout + chunk.toString('utf8')).slice(-8192); });
    child.stderr?.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString('utf8')).slice(-4096); });
    child.on('error', error => finish(error.message));
    child.on('close', code => {
      const parsed = parseLastJson(stdout);
      if (code === 0 && parsed?.ok === true) finish(null);
      else finish(`${typeof parsed?.error === 'string' ? parsed.error : stderr || `exit ${code ?? -1}`}`);
    });
    return state;
  }

  onModuleDestroy() {
    for (const child of this.children) {
      try { child.kill(); } catch { /* ignore */ }
    }
    this.children.clear();
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(t('ai.embedding.localWorkerExited', { code: -1 })));
      this.pending.delete(id);
    }
    if (this.worker) {
      try { this.worker.kill(); } catch { /* ignore */ }
      this.worker = null;
      this.workerReady = null;
    }
  }
}
