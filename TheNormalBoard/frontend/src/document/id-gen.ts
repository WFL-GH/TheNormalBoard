/**
 * ID 生成器 — 严格按 03-白板前端 §4.3 格式
 *   Document : doc-YYYYMMDD-NNNN
 *   Page     : page-NNN
 *   Block    : obj-YYYYMMDD-NNNN
 */

let blockCounter = 0;
let pageCounter = 0;
let docCounter = 0;

export function resetIdCounters(): void {
  blockCounter = 0;
  pageCounter = 0;
  docCounter = 0;
}

function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function generateDocumentId(): string {
  docCounter++;
  return `doc-${fmtDate(new Date())}-${String(docCounter).padStart(4, '0')}`;
}

export function generatePageId(): string {
  pageCounter++;
  return `page-${String(pageCounter).padStart(3, '0')}`;
}

export function generateBlockId(): string {
  blockCounter++;
  return `obj-${fmtDate(new Date())}-${String(blockCounter).padStart(4, '0')}`;
}
