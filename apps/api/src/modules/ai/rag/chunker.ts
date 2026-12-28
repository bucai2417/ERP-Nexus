export interface RagChunk {
  chunkIndex: number;
  heading: string | null;
  content: string;
  tokens: number;
}

export interface ChunkOptions {
  size?: number;
  overlap?: number;
}

const STOP_WORDS = new Set(['的', '了', '和', '是', '在', '有', '与', '及', '或', '我', '你', '他', '吗', '呢', '啊', '请', '查', '问', '一下', '怎么', '什么', '如何', 'the', 'a', 'an', 'of', 'to', 'in', 'for', 'and', 'or', 'is']);

export function tokenize(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens: string[] = [];
  for (const word of lower.match(/[a-z0-9_]+/g) ?? []) {
    if (word.length >= 2 && !STOP_WORDS.has(word)) tokens.push(word);
  }
  for (const segment of lower.match(/[一-鿿]+/g) ?? []) {
    for (let i = 0; i < segment.length - 1; i++) {
      const bi = segment.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) tokens.push(bi);
    }
    if (segment.length === 1 && !STOP_WORDS.has(segment)) tokens.push(segment);
  }
  return tokens;
}

function splitLongParagraph(text: string, size: number, overlap: number): string[] {
  const out: string[] = [];
  const step = Math.max(1, size - overlap);
  for (let start = 0; start < text.length; start += step) {
    const end = Math.min(start + size, text.length);
    let piece = text.slice(start, end);
    if (end < text.length) {
      const breakAt = Math.max(piece.lastIndexOf('。'), piece.lastIndexOf('；'), piece.lastIndexOf('，'), piece.lastIndexOf(' '));
      if (breakAt > size * 0.6) piece = piece.slice(0, breakAt + 1);
    }
    const trimmed = piece.trim();
    if (trimmed) out.push(trimmed);
    if (end >= text.length) break;
  }
  return out;
}

export function chunkDocument(content: string, options: ChunkOptions = {}): RagChunk[] {
  const size = Math.min(2000, Math.max(200, options.size ?? 700));
  const overlap = Math.min(200, Math.max(0, options.overlap ?? 80));
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: { heading: string | null; text: string }[] = [];
  let heading: string | null = null;
  let buffer: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];

  const flush = () => {
    const text = buffer.join('\n').trim();
    if (text) blocks.push({ heading, text });
    buffer = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^```/.test(line.trim())) {
      if (inCode) {
        if (codeLines.join('\n').trim()) blocks.push({ heading, text: codeLines.join('\n') });
        codeLines = [];
        inCode = false;
      } else {
        flush();
        inCode = true;
      }
      continue;
    }
    if (inCode) { codeLines.push(line); continue; }
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flush();
      heading = headingMatch[2].trim().slice(0, 200);
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    buffer.push(line);
  }
  flush();
  if (codeLines.length) blocks.push({ heading, text: codeLines.join('\n') });

  const expanded: { heading: string | null; text: string }[] = [];
  for (const block of blocks) {
    if (block.text.length <= size) {
      expanded.push(block);
      continue;
    }
    const tableLines = block.text.split('\n');
    if (tableLines.length > 2 && tableLines.filter(l => l.includes('|')).length > tableLines.length * 0.6) {
      const header = tableLines[0];
      let current: string[] = [header];
      let currentLen = header.length;
      for (const row of tableLines.slice(1)) {
        if (currentLen + row.length + 1 > size && current.length > 1) {
          expanded.push({ heading: block.heading, text: current.join('\n') });
          current = [header, row];
          currentLen = header.length + row.length + 1;
        } else {
          current.push(row);
          currentLen += row.length + 1;
        }
      }
      if (current.length > 1) expanded.push({ heading: block.heading, text: current.join('\n') });
      continue;
    }
    for (const piece of splitLongParagraph(block.text, size, overlap)) {
      expanded.push({ heading: block.heading, text: piece });
    }
  }

  const chunks: RagChunk[] = [];
  for (const item of expanded) {
    const text = item.text.trim();
    if (!text) continue;
    chunks.push({
      chunkIndex: chunks.length,
      heading: item.heading,
      content: text,
      tokens: tokenize(text).length,
    });
  }
  return chunks;
}
