// Excel, CSV, Word, PDF, Markdown and plain-text export. Libraries load only when used.
import { tagName } from './tags.js';
import { live } from './db.js';
import { reminderOf } from './reminders.js';
import { fmt, today } from './dates.js';
import { CONFIG } from './config.js';

const scripts = {};
const load = src => scripts[src] ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; no(new Error('The export tool could not load. Reload the app and try again.')); }; document.head.append(s); });
export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}
const local = iso => { const d = new Date(iso); return `${d.toLocaleDateString('en-CA')} ${d.toTimeString().slice(0, 5)}`; };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const HEAD = ['Type', 'Date', 'Time', 'Text', 'Tags', 'Priority', 'Status', 'Completed', 'Repeats', 'Reminder', 'Entered on', 'Attachments'];
const WIDTH = [9, 12, 8, 60, 20, 10, 11, 17, 10, 17, 17, 30];
export function rows(list) {
  const files = {}; for (const a of live('attachments')) (files[a.owner_id] ||= []).push(a.name);
  return list.map(e => {
    const task = e.kind === 'task', r = task && reminderOf(e.id);
    return [task ? 'Task' : 'Event', (task ? e.due_date : e.event_date) || '', (task ? e.due_time : e.event_time) || '', e.text,
      (e.tag_ids || []).map(tagName).filter(Boolean).join(', '), task ? cap(e.priority) : '',
      task ? (e.status === 'done' ? 'Done' : e.due_date && e.due_date < today() ? 'Overdue' : 'Open') : '',
      e.completed_at ? local(e.completed_at) : '', task && e.repeat !== 'none' ? cap(e.repeat) : '', r ? local(r.remind_at) : '',
      local(e.entry_timestamp), (files[e.id] || []).join(', ')];
  });
}
// A leading = + - @ would run as a formula when a CSV is opened in Excel.
const cell = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
export const toCSV = list => '\ufeff' + [HEAD, ...rows(list)].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

const meta = r => [r[2], r[4], r[5] && `${r[5]} priority`, r[6], r[7] && `completed ${r[7]}`, r[8] && `repeats ${r[8].toLowerCase()}`, r[11] && `files: ${r[11]}`].filter(Boolean).join(', ');
function groups(list) {
  const g = new Map();
  for (const r of rows(list)) { const k = r[1] || 'No date'; g.has(k) ? g.get(k).push(r) : g.set(k, [r]); }
  return [...g].map(([k, v]) => [k === 'No date' ? k : fmt(k, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), v]);
}
export function toMarkdown(list, title) {
  return `# ${title}\n\n` + groups(list).map(([d, rs]) => `## ${d}\n\n` + rs.map(r => {
    const box = r[0] === 'Task' ? (r[6] === 'Done' ? '[x] ' : '[ ] ') : '';
    return `- ${box}${r[3].replace(/\n/g, '  \n  ')}${meta(r) ? `  \n  *${meta(r)}*` : ''}`;
  }).join('\n')).join('\n\n') + '\n';
}
export function toText(list, title) {
  return `${title}\n${'='.repeat(title.length)}\n\n` + groups(list).map(([d, rs]) => `${d}\n` + rs.map(r =>
    `  ${r[0] === 'Task' ? (r[6] === 'Done' ? '[x]' : '[ ]') : '-'} ${r[3].replace(/\n/g, '\n    ')}${meta(r) ? `\n    (${meta(r)})` : ''}`).join('\n')).join('\n\n').replace(/\n/g, '\r\n') + '\r\n';
}
async function toExcel(list) {
  await load('vendor/exceljs.min.js');
  const wb = new ExcelJS.Workbook(); wb.creator = CONFIG.APP_NAME;
  const ws = wb.addWorksheet('Records', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = HEAD.map((h, i) => ({ header: h, width: WIDTH[i] }));
  const day = s => s ? new Date(s.slice(0, 10) + 'T' + (s.slice(11) || '00:00') + ':00Z') : null; // real Excel dates, no zone shift
  for (const r of rows(list)) {
    const x = ws.addRow(r.map((v, i) => i === 1 || i === 7 || i === 9 || i === 10 ? day(v) : v || null));
    x.getCell(2).numFmt = 'dd-mmm-yyyy'; for (const c of [8, 10, 11]) x.getCell(c).numFmt = 'dd-mmm-yyyy hh:mm';
    x.eachCell(c => { c.alignment = { vertical: 'top', wrapText: true }; });
  }
  ws.getRow(1).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D3A6B' } }; });
  ws.autoFilter = { from: 'A1', to: { row: 1, column: HEAD.length } };
  Object.assign(ws.pageSetup, { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 });
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
async function toWord(list, title) {
  await load('vendor/docx.min.js');
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = docx;
  const kids = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  for (const [d, rs] of groups(list)) {
    kids.push(new Paragraph({ text: d, heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 80 }, keepNext: true }));
    for (const r of rs) {
      const m = meta(r), lines = ((r[0] === 'Task' ? (r[6] === 'Done' ? '☑ ' : '☐ ') : '') + r[3]).split('\n');
      kids.push(new Paragraph({ keepNext: !!m, spacing: { after: m ? 0 : 120 }, children: lines.map((t, i) => new TextRun({ text: t, break: i ? 1 : 0 })) }));
      if (m) kids.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: m, italics: true, color: '555555', size: 19 })] }));
    }
  }
  return Packer.toBlob(new Document({ creator: CONFIG.APP_NAME, title, styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } }, sections: [{ children: kids }] }));
}
const plain = s => s.replace(/₹\s*/g, 'Rs. ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/\u00a0/g, ' ');
/** Returns null when the text needs Hindi or other scripts, which jsPDF cannot shape; the browser's own print engine can. */
export async function toPDF(list, title) {
  const data = rows(list).map(r => [r[1] ? fmt(r[1]) + (r[2] ? '\n' + r[2] : '') : 'No date', plain(r[3]), plain(r[4]),
    r[0] === 'Task' ? [`Task, ${r[6].toLowerCase()}`, r[5] + ' priority', r[8] && 'Repeats ' + r[8].toLowerCase()].filter(Boolean).join('\n') : 'Event']);
  if (/[^\n\x20-\x7e\xa0-\xff]/.test(plain(title) + data.flat().join(''))) return null;
  await load('vendor/jspdf.umd.min.js'); await load('vendor/jspdf.plugin.autotable.min.js');
  const doc = new jspdf.jsPDF({ unit: 'pt', format: 'a4' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(plain(title), 40, 48);
  doc.autoTable({ startY: 64, head: [['Date', 'Entry', 'Tags', 'Type']], body: data, margin: 40, theme: 'grid',
    styles: { fontSize: 10, cellPadding: 5, lineColor: [203, 217, 234] }, headStyles: { fillColor: [29, 58, 107] },
    columnStyles: { 0: { cellWidth: 92 }, 2: { cellWidth: 72 }, 3: { cellWidth: 92 } } });
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(`Page ${i} of ${n}`, 555, 822, { align: 'right' }); }
  return doc.output('blob');
}
function print(list, title) {
  const e = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let p = document.getElementById('print'); if (!p) { p = document.createElement('div'); p.id = 'print'; document.body.append(p); }
  p.innerHTML = `<h1>${e(title)}</h1>` + groups(list).map(([d, rs]) => `<h2>${d}</h2>` + rs.map(r => `<p>${r[0] === 'Task' ? (r[6] === 'Done' ? '☑ ' : '☐ ') : ''}${e(r[3])}${meta(r) ? `<br><small>${e(meta(r))}</small>` : ''}</p>`).join('')).join('');
  window.print();
}
/** Returns a message for the user. */
export async function exportAs(type, list, title) {
  const name = `dkdiary-${today()}`, n = `${list.length} ${list.length === 1 ? 'record' : 'records'}`;
  const text = (s, m) => new Blob([s], { type: m + ';charset=utf-8' });
  if (type === 'pdf') {
    const b = await toPDF(list, title);
    if (!b) { print(list, title); return 'Choose “Save as PDF” in the print window.'; }
    download(b, name + '.pdf');
  } else {
    const make = { xlsx: () => toExcel(list), docx: () => toWord(list, title), csv: () => text(toCSV(list), 'text/csv'), md: () => text(toMarkdown(list, title), 'text/markdown'), txt: () => text(toText(list, title), 'text/plain') }[type];
    download(await make(), `${name}.${type}`);
  }
  return `Exported ${n}.`;
}
