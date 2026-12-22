export function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function toCSV(rows: any[], columns: Array<{ key: string; label: string }>): string {
  const esc = (v: any) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map(c => esc(c.label)).join(';');
  const body = rows.map(r => columns.map(c => esc(r[c.key])).join(';')).join('\n');
  return '\uFEFF' + header + '\n' + body; // BOM для Excel
}

export function toJSON(rows: any[]): string {
  return JSON.stringify(rows, null, 2);
}