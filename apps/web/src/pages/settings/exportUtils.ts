function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : JSON.stringify(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadCsvFile(fileName: string, rows: unknown[][]): void {
  const content = String.fromCharCode(0xFEFF) + rows.map(row => row.map(csvCell).join(',')).join(String.fromCharCode(13, 10));
  triggerDownload(new Blob([content], { type: 'text/csv;charset=utf-8' }), fileName);
}

export function downloadJsonFile(fileName: string, data: unknown): void {
  triggerDownload(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }), fileName);
}

export function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}
