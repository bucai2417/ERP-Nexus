import zlib from 'node:zlib';

export interface ParsedDocument {
  text: string;
  pageCount?: number;
  warnings: string[];
}

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_TEXT_CHARS = 400000;

function normalize(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\0/g, '').replace(/\n{4,}/g, '\n\n\n').trim();
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => {
      const point = parseInt(code, 16);
      return Number.isFinite(point) && point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/&#(\d+);/g, (_, code: string) => {
      const point = Number(code);
      return Number.isFinite(point) && point <= 0x10ffff ? String.fromCodePoint(point) : '';
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripTags(html: string): string {
  return decodeXmlEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** HTML 转 Markdown 风格纯文本：保留标题层级、列表、表格行与段落结构。 */
export function htmlToText(input: string): string {
  let html = input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  html = html.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) =>
    `\n\n${'#'.repeat(Number(level))} ${stripTags(inner)}\n\n`);
  html = html.replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_, row: string) => {
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => stripTags(m[1]));
    return cells.length ? `\n${cells.join(' | ')}` : '';
  });
  html = html.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => `\n- ${stripTags(inner)}`);
  html = html.replace(/<br\s*\/?>/gi, '\n');
  html = html.replace(/<\/(p|div|section|article|header|footer|blockquote|ul|ol|table|pre|figure|figcaption)>/gi, '\n\n');
  html = html.replace(/<(p|div|section|article|header|footer|blockquote|ul|ol|table|pre|figure|figcaption)[^>]*>/gi, '\n');
  html = html.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag: string, inner: string) => `**${stripTags(inner)}**`);
  html = html.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => `\`${stripTags(inner)}\``);
  html = html.replace(/<[^>]+>/g, ' ');
  return normalize(decodeXmlEntities(html).replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n'));
}

export function extractHtmlTitle(input: string): string {
  const match = input.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? stripTags(match[1]).slice(0, 200) : '';
}

function zipEntries(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  for (let i = 0; i + 30 <= buffer.length; i++) {
    if (buffer.readUInt32LE(i) !== 0x04034b50) continue;
    const method = buffer.readUInt16LE(i + 8);
    const compressedSize = buffer.readUInt32LE(i + 18);
    const nameLength = buffer.readUInt16LE(i + 26);
    const extraLength = buffer.readUInt16LE(i + 28);
    const nameStart = i + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) break;
    const name = buffer.toString('utf8', nameStart, nameStart + nameLength);
    let data = buffer.subarray(dataStart, dataEnd);
    if (method === 8) {
      try { data = zlib.inflateRawSync(data); } catch { continue; }
    } else if (method !== 0) {
      continue;
    }
    entries.set(name, data);
    i = dataEnd - 1;
  }
  return entries;
}

function paragraphText(xml: string): string {
  return decodeXmlEntities(xml
    .replace(/<w:tab\b[^>]*\/?>/g, '\t')
    .replace(/<w:br\b[^>]*\/?>/g, '\n')
    .replace(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g, '$1')
    .replace(/<[^>]+>/g, ''));
}

function parseDocx(buffer: Buffer): string {
  const entries = zipEntries(buffer);
  const xml = entries.get('word/document.xml');
  if (!xml) throw new Error('DOCX 缺少 word/document.xml');
  const body = xml.toString('utf8');
  const blocks: string[] = [];
  const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  for (const match of body.matchAll(tokenRe)) {
    const token = match[0];
    if (token.startsWith('<w:tbl')) {
      const rows: string[] = [];
      for (const row of token.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
        const cells = [...row[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)]
          .map(cell => paragraphText(cell[1]).replace(/\s+/g, ' ').trim());
        if (cells.some(cell => cell)) rows.push(cells.join(' | '));
      }
      if (rows.length) blocks.push(rows.join('\n'));
      continue;
    }
    const style = token.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/)?.[1] ?? '';
    const text = paragraphText(token.replace(/^<w:p\b[^>]*>/, '').replace(/<\/w:p>$/, '')).trim();
    if (!text) continue;
    const heading = style.match(/(?:Heading|标题)\s*(\d)/i);
    if (heading) blocks.push(`${'#'.repeat(Math.min(6, Math.max(1, Number(heading[1]))))} ${text}`);
    else if (/^Title$/i.test(style)) blocks.push(`# ${text}`);
    else if (/<w:numPr\b/.test(token)) blocks.push(`- ${text}`);
    else blocks.push(text);
  }
  return normalize(blocks.join('\n\n'));
}

function parseXlsx(buffer: Buffer): string {
  const entries = zipEntries(buffer);
  const shared = entries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m =>
    [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => decodeXmlEntities(x[1])).join(''));
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const relMap = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/Id="([^"]+)"/)?.[1];
    const target = m[0].match(/Target="([^"]+)"/)?.[1];
    if (id && target) relMap.set(id, target);
  }
  const workbook = entries.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const sheetList: { name: string; file: string }[] = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeXmlEntities(m[0].match(/name="([^"]*)"/)?.[1] ?? '');
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
    const target = rid ? relMap.get(rid) : undefined;
    if (!name || !target) continue;
    const file = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    if (entries.has(file)) sheetList.push({ name, file });
  }
  const sheets = sheetList.length
    ? sheetList
    : [...entries.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()
      .map(k => ({ name: k.replace(/^.*\//, '').replace(/\.xml$/, ''), file: k }));
  const out: string[] = [];
  for (const sheet of sheets) {
    const xml = entries.get(sheet.file)?.toString('utf8') ?? '';
    out.push(`### ${sheet.name}`);
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cell[1];
        const body = cell[2];
        const inline = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => decodeXmlEntities(x[1])).join('');
        const value = [...body.matchAll(/<v>([\s\S]*?)<\/v>/g)].map(x => decodeXmlEntities(x[1]))[0];
        if (attrs.includes('t="s"') && value !== undefined) cells.push(strings[Number(value)] ?? '');
        else if (inline) cells.push(inline);
        else if (value !== undefined) cells.push(value);
        else cells.push('');
      }
      if (cells.some(c => c.trim())) out.push(cells.join(' | '));
    }
  }
  return normalize(out.join('\n'));
}

function parsePptx(buffer: Buffer): string {
  const entries = zipEntries(buffer);
  const slides = [...entries.keys()].filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0));
  const out: string[] = [];
  slides.forEach((name, index) => {
    const xml = entries.get(name)!.toString('utf8');
    const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(m => decodeXmlEntities(m[1]));
    out.push(`### 幻灯片 ${index + 1}\n${texts.join(' ')}`);
  });
  return normalize(out.join('\n'));
}

type PdfCMap = Map<string, string>;

function hexToUnicode(hex: string): string {
  if (hex.length === 2) return String.fromCharCode(parseInt(hex, 16));
  let out = '';
  for (let i = 0; i + 4 <= hex.length; i += 4) {
    out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  }
  return out || String.fromCharCode(parseInt(hex, 16));
}

function parsePdfCMaps(streams: string[]): { cmap: PdfCMap; hexLen: number } {
  const cmap: PdfCMap = new Map();
  let hasTwoByteKey = false;
  let hasFourByteKey = false;
  for (const text of streams) {
    if (!text.includes('beginbfchar') && !text.includes('beginbfrange')) continue;
    for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const src = pair[1].toUpperCase();
        cmap.set(src, hexToUnicode(pair[2]));
        if (src.length === 4) hasFourByteKey = true;
        else if (src.length === 2) hasTwoByteKey = true;
      }
    }
    for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const range of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g)) {
        const startHex = range[1].toUpperCase();
        const start = parseInt(startHex, 16);
        const end = parseInt(range[2], 16);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 65535) continue;
        const width = startHex.length;
        if (width === 4) hasFourByteKey = true;
        else if (width === 2) hasTwoByteKey = true;
        if (range[3]) {
          const base = parseInt(range[3], 16);
          const dstWidth = range[3].length;
          for (let code = start; code <= end; code++) {
            const key = code.toString(16).toUpperCase().padStart(width, '0');
            const dst = (base + (code - start)).toString(16).toUpperCase().padStart(dstWidth, '0');
            cmap.set(key, hexToUnicode(dst));
          }
        } else if (range[4]) {
          const targets = [...range[4].matchAll(/<([0-9A-Fa-f]+)>/g)].map(x => x[1]);
          targets.forEach((target, index) => {
            if (start + index > end) return;
            cmap.set((start + index).toString(16).toUpperCase().padStart(width, '0'), hexToUnicode(target));
          });
        }
      }
    }
  }
  return { cmap, hexLen: hasFourByteKey || !hasTwoByteKey ? 4 : 2 };
}

function decodeHexString(hex: string, cmap: PdfCMap, hexLen: number): string {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (!clean) return '';
  const step = hexLen === 4 && clean.length % 4 === 0 ? 4 : 2;
  let out = '';
  for (let i = 0; i + step <= clean.length; i += step) {
    const code = clean.slice(i, i + step);
    const mapped = cmap.get(code);
    if (mapped !== undefined) out += mapped;
    else if (step === 4) out += String.fromCharCode(parseInt(code, 16));
    else out += String.fromCharCode(parseInt(code, 16));
  }
  return out;
}

function decodePdfBytes(latin1: string): string {
  const bytes = Buffer.from(latin1, 'latin1');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const evenLength = 2 + Math.floor((bytes.length - 2) / 2) * 2;
    const swapped = Buffer.from(bytes.subarray(2, evenLength));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return bytes.subarray(3).toString('utf8');
  }
  const utf8 = bytes.toString('utf8');
  return utf8.includes('�') ? bytes.toString('latin1') : utf8;
}

function decodePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') { out += ch; continue; }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next >= '0' && next <= '7') {
      let oct = next;
      for (let k = 0; k < 2 && raw[i + 1] >= '0' && raw[i + 1] <= '7'; k++) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (next === '\n') { /* 行续接 */ }
    else if (next === '\r') { if (raw[i + 1] === '\n') i++; }
    else out += next;
  }
  return decodePdfBytes(out);
}

function pdfStreams(buffer: Buffer): string[] {
  const raw = buffer.toString('latin1');
  const streams: string[] = [];
  let index = 0;
  while (true) {
    const start = raw.indexOf('stream', index);
    if (start < 0) break;
    if (start >= 3 && raw.slice(start - 3, start) === 'end') { index = start + 6; continue; }
    const header = raw.slice(Math.max(0, start - 800), start);
    let dataStart = start + 6;
    if (raw[dataStart] === '\r') dataStart++;
    if (raw[dataStart] === '\n') dataStart++;
    const end = raw.indexOf('endstream', dataStart);
    if (end < 0) break;
    let dataEnd = end;
    while (dataEnd > dataStart && (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')) dataEnd--;
    let bytes = buffer.subarray(dataStart, dataEnd);
    const dictStart = header.lastIndexOf('<<');
    const dict = dictStart >= 0 ? header.slice(dictStart) : header;
    if (/\/FlateDecode\b/.test(dict) && !/\/Image\b/.test(dict)) {
      try {
        bytes = zlib.inflateSync(bytes);
      } catch {
        try { bytes = zlib.inflateRawSync(bytes); } catch { index = end + 9; continue; }
      }
    }
    streams.push(bytes.toString('latin1'));
    index = end + 9;
  }
  return streams;
}

function extractPdfContentText(content: string, cmap: PdfCMap, hexLen: number): string {
  const parts: string[] = [];
  const re = /(\((?:\\.|[^\\)])*\))\s*(?:Tj|'|")|(\[(?:[^\[\]]|\((?:\\.|[^\\)])*\))*\])\s*TJ|(<[0-9A-Fa-f\s]+>)\s*Tj|(T\*|Td|TD|ET)/g;
  for (const match of content.matchAll(re)) {
    if (match[1]) {
      parts.push(decodePdfLiteral(match[1].slice(1, -1)));
    } else if (match[2]) {
      let piece = '';
      for (const inner of match[2].matchAll(/\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]+>/g)) {
        const token = inner[0];
        if (token.startsWith('(')) piece += decodePdfLiteral(token.slice(1, -1));
        else piece += decodeHexString(token.slice(1, -1), cmap, hexLen);
      }
      parts.push(piece);
    } else if (match[3]) {
      parts.push(decodeHexString(match[3].slice(1, -1), cmap, hexLen));
    } else if (match[4]) {
      parts.push('\n');
    }
  }
  return parts.join('');
}

function parsePdf(buffer: Buffer): string {
  const streams = pdfStreams(buffer);
  const { cmap, hexLen } = parsePdfCMaps(streams);
  const pages: string[] = [];
  for (const stream of streams) {
    if (!stream.includes('BT') && !stream.includes('Tj') && !stream.includes('TJ')) continue;
    if (stream.includes('beginbfchar') || stream.includes('beginbfrange')) continue;
    const text = normalize(extractPdfContentText(stream, cmap, hexLen)
      .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n'));
    if (text) pages.push(text);
  }
  return normalize(pages.join('\n\n'));
}

export function parseDocument(input: Buffer | string, fileName: string, mimeType?: string): ParsedDocument {
  const warnings: string[] = [];
  const lower = fileName.toLowerCase();
  const buffer = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  if (buffer.length > MAX_UPLOAD_BYTES) throw new Error('文件超过 8MB 上限');
  if (/\.(doc|xls|ppt)$/.test(lower)) {
    throw new Error('暂不支持旧版 Office 二进制格式（.doc/.xls/.ppt），请在 Office/WPS 中另存为 .docx/.xlsx/.pptx 后重新上传');
  }
  if (/\.(png|jpe?g|gif|bmp|webp|tiff?)$/.test(lower) || mimeType?.startsWith('image/')) {
    throw new Error('图片文件暂不支持直接解析，请先通过 OCR 转为文本，或上传 PDF/Word 文档');
  }
  let text: string;
  let pageCount: number | undefined;
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    text = parsePdf(buffer);
    pageCount = (buffer.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length || undefined;
    if (text.length < 20) warnings.push('PDF 可能为扫描件或加密文件，未能提取文本；请上传可复制文字的 PDF 或转换后重试');
  } else if (lower.endsWith('.docx') || mimeType?.includes('wordprocessingml')) {
    text = parseDocx(buffer);
  } else if (lower.endsWith('.xlsx') || mimeType?.includes('spreadsheetml')) {
    text = parseXlsx(buffer);
  } else if (lower.endsWith('.pptx') || mimeType?.includes('presentationml')) {
    text = parsePptx(buffer);
  } else if (lower.endsWith('.html') || lower.endsWith('.htm') || mimeType?.includes('html')) {
    text = htmlToText(buffer.toString('utf8'));
  } else {
    text = normalize(buffer.toString('utf8'));
    if (text.includes('�')) warnings.push('文件编码可能不是 UTF-8，建议另存为 UTF-8 后重新上传');
  }
  if (text.length > MAX_TEXT_CHARS) {
    text = text.slice(0, MAX_TEXT_CHARS);
    warnings.push(`文档内容超过 ${MAX_TEXT_CHARS} 字符，已截断`);
  }
  if (!text) throw new Error('未能从文件中提取可检索文本');
  return { text, pageCount, warnings };
}
