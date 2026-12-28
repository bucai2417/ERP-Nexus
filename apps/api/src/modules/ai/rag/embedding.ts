const DIM = 384;

export const BUILTIN_DIM = DIM;
export const BUILTIN_MODEL = 'local_hash';
export const BUILTIN_FINGERPRINT = `local_hash:${fingerprint('nexus-rag-v1')}`;
export const PGVECTOR_DIM = 1536;

function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function fingerprint(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function normalizeVector(vec: number[], decimals = 6): number[] {
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return vec.map(v => Number((v / norm).toFixed(decimals)));
}

/** 生成 pgvector 文本字面量：不足 1536 维补零，补零不改变余弦相似度。 */
export function toPgVectorLiteral(vec: number[], targetDim = PGVECTOR_DIM): string {
  if (vec.length > targetDim) throw new Error(`向量维度 ${vec.length} 超过 pgvector 列上限 ${targetDim}`);
  const parts: string[] = [];
  for (let i = 0; i < targetDim; i++) {
    parts.push(i < vec.length ? String(Number(vec[i].toFixed(6))) : '0');
  }
  return `[${parts.join(',')}]`;
}

/** 轻量确定性语义哈希嵌入：字符 n-gram + 词项双通道投影，适合无 GPU 的私有化部署。 */
export function localEmbed(text: string, dim = DIM): number[] {
  const vec = new Float64Array(dim);
  const clean = text.toLowerCase().replace(/\s+/g, ' ').trim();
  const tokens = clean.match(/[a-z0-9_]+|[一-鿿]/g) ?? [];
  for (const token of tokens) {
    const h = hashToken(token);
    vec[h % dim] += 1;
    vec[(h >>> 9) % dim] += 0.5;
  }
  for (let i = 0; i + 1 < clean.length; i++) {
    const gram = clean.slice(i, i + 2);
    if (gram.trim().length < 2) continue;
    const h = hashToken(gram);
    vec[h % dim] += 0.35;
  }
  let norm = 0;
  for (let i = 0; i < dim; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, v => Number((v / norm).toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (!len) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return dot;
}

export function bm25Score(questionTokens: string[], docTokens: string[], avgLen: number, idf: Map<string, number>): number {
  const counts = new Map<string, number>();
  for (const token of docTokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  let score = 0;
  for (const token of new Set(questionTokens)) {
    const tf = counts.get(token) ?? 0;
    if (!tf) continue;
    const weight = idf.get(token) ?? 1;
    score += weight * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (docTokens.length / Math.max(avgLen, 1))));
  }
  return score;
}

export function reciprocalRankFusion(lists: { ids: string[]; weight: number }[], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.ids.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + list.weight / (k + index + 1));
    });
  }
  return scores;
}
