/**
 * Generador multipágina PDF 1.4 con tipografía Helvetica + Helvetica-Bold (/F1, /F2),
 * codificación WinAnsi (incluyendo símbolo Euro \200), tablas alineadas y gráficos vectoriales A4 (M03-034).
 */
export function encodeWinAnsiPdfText(text: string): string {
  const safe = text
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

  let out = '';
  for (let i = 0; i < safe.length; i++) {
    const code = safe.charCodeAt(i);
    if (code === 0x20ac) {
      // 0x80 en WinAnsiEncoding es el glifo oficial de Euro (€)
      out += '\\200';
    } else if (code >= 0x20 && code <= 0x7e) {
      out += safe[i];
    } else if (code >= 0xa0 && code <= 0xff) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += ' ';
    }
  }
  return out;
}

function wrapLines(lines: string[], maxChars: number = 88): string[] {
  const wrapped: string[] = [];
  for (const raw of lines) {
    if (!raw || raw.length <= maxChars) {
      wrapped.push(raw);
      continue;
    }
    let remaining = raw;
    while (remaining.length > maxChars) {
      let cut = remaining.lastIndexOf(' ', maxChars);
      if (cut <= 0) cut = maxChars;
      wrapped.push(remaining.slice(0, cut));
      remaining = remaining.slice(cut).trimStart();
    }
    if (remaining) wrapped.push(remaining);
  }
  return wrapped;
}

export interface PdfTableBlock {
  title: string;
  headers: string[];
  colWidths: number[]; // suman <= 515
  rows: string[][];
}

export interface PdfBarItem {
  label: string;
  value: number;
  maxValue: number;
  formattedValue: string;
}

export interface StructuredPdfReportInput {
  title: string;
  subtitle: string;
  licenseText: string;
  kpis: Array<{ label: string; value: string }>;
  highlights?: string[];
  tables?: PdfTableBlock[];
  barsSection?: { title: string; items: PdfBarItem[] };
  footerDisclaimer?: string;
}

function finalizePdfPages(pageStreams: string[]): Buffer {
  if (pageStreams.length === 0) pageStreams.push('');

  const f1Id = 3 + pageStreams.length * 2;
  const f2Id = f1Id + 1;
  const pageIds: number[] = [];
  const objects: string[] = ['', ''];

  for (let p = 0; p < pageStreams.length; p++) {
    const pageObjId = 3 + p * 2;
    const contentObjId = pageObjId + 1;
    pageIds.push(pageObjId);

    const stream = pageStreams[p];
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentObjId} 0 R /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  }

  objects[0] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`;
  objects.push(
    `${f1Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`
  );
  objects.push(
    `${f2Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`
  );

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

function drawTextOp(font: '/F1' | '/F2', size: number, x: number, y: number, text: string, rgb = '0.09 0.11 0.16'): string {
  return `BT ${rgb} rg ${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${encodeWinAnsiPdfText(text)}) Tj ET`;
}

/**
 * R3-M03-026: Trunca texto proporcionalmente al ancho real de columna/caja en puntos PDF.
 */
function fitTextToWidth(text: string, maxWidthPt: number, fontSize: number): string {
  const maxChars = Math.max(4, Math.floor(maxWidthPt / (fontSize * 0.54)));
  const clean = String(text || '');
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 3))}...`;
}

export function buildStructuredReportPdfBuffer(input: StructuredPdfReportInput): Buffer {
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = 785;

  const startPage = (isFirst: boolean) => {
    ops = [];
    // Cabecera corporativa superior
    ops.push('q 0.06 0.09 0.16 rg 0 792 595 50 re f Q');
    ops.push(drawTextOp('/F2', 11, 40, 814, 'PORTAL TRABAJO IT · INFORME SALARIAL', '1 1 1'));
    ops.push(drawTextOp('/F1', 8.5, 360, 814, 'portalempleoit.com', '0.78 0.84 0.94'));
    if (isFirst) {
      y = 762;
      const wrappedTitle = wrapLines([input.title], 58);
      for (const line of wrappedTitle) {
        ops.push(drawTextOp('/F2', 15, 40, y, line));
        y -= 20;
      }
      for (const subLine of wrapLines([input.subtitle], 92)) {
        ops.push(drawTextOp('/F1', 9.5, 40, y, subLine, '0.32 0.37 0.46'));
        y -= 13;
      }
      y -= 4;
      const licenseLines = wrapLines([input.licenseText], 98);
      const licBoxH = Math.max(20, licenseLines.length * 12 + 8);
      ops.push('q 0.93 0.95 0.98 rg 40 ' + (y - licBoxH) + ' 515 ' + licBoxH + ' re f Q');
      licenseLines.forEach((licLine, i) => {
        ops.push(drawTextOp('/F1', 8.5, 46, y - 12 - i * 12, licLine, '0.22 0.27 0.35'));
      });
      y -= licBoxH + 16;
    } else {
      y = 766;
    }
  };

  const pushPageAndNext = () => {
    pages.push(ops);
    startPage(false);
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < 56) {
      pushPageAndNext();
    }
  };

  startPage(true);

  // KPI Grid
  if (input.kpis.length > 0) {
    ensureSpace(58);
    const cols = Math.min(4, input.kpis.length);
    const cardW = Math.floor((515 - (cols - 1) * 10) / cols);
    input.kpis.slice(0, 4).forEach((kpi, idx) => {
      const kx = 40 + idx * (cardW + 10);
      ops.push(`q 0.96 0.97 0.99 rg ${kx} ${y - 38} ${cardW} 40 re f Q`);
      ops.push(`q 0.86 0.89 0.94 RG 0.6 w ${kx} ${y - 38} ${cardW} 40 re S Q`);
      ops.push(drawTextOp('/F1', 8, kx + 8, y - 12, fitTextToWidth(kpi.label.toUpperCase(), cardW - 16, 8), '0.39 0.45 0.54'));
      ops.push(drawTextOp('/F2', 12, kx + 8, y - 29, fitTextToWidth(kpi.value, cardW - 16, 12), '0.15 0.39 0.92'));
    });
    y -= 56;
  }

  // Highlights
  if (input.highlights && input.highlights.length > 0) {
    ensureSpace(30);
    ops.push(drawTextOp('/F2', 11, 40, y, 'CLAVES DE NEGOCIACIÓN Y CONTRATACIÓN IT'));
    y -= 16;
    for (const bullet of wrapLines(input.highlights.map((b) => `• ${b}`), 92)) {
      ensureSpace(16);
      ops.push(drawTextOp('/F1', 9.5, 44, y, bullet, '0.2 0.25 0.33'));
      y -= 14;
    }
    y -= 10;
  }

  // Vector Horizontal Bars
  if (input.barsSection && input.barsSection.items.length > 0) {
    ensureSpace(45);
    ops.push(drawTextOp('/F2', 11, 40, y, input.barsSection.title.toUpperCase()));
    y -= 18;
    for (const item of input.barsSection.items) {
      ensureSpace(20);
      const ratio = item.maxValue > 0 ? Math.max(0.05, Math.min(1, item.value / item.maxValue)) : 0;
      const barW = Math.round(ratio * 240);
      ops.push(drawTextOp('/F1', 9, 40, y, fitTextToWidth(item.label, 145, 9)));
      ops.push(`q 0.92 0.94 0.97 rg 195 ${y - 2} 240 9 re f Q`);
      ops.push(`q 0.23 0.51 0.96 rg 195 ${y - 2} ${barW} 9 re f Q`);
      ops.push(drawTextOp('/F2', 9, 445, y, item.formattedValue));
      y -= 17;
    }
    y -= 12;
  }

  // Tables
  for (const tbl of input.tables || []) {
    ensureSpace(50);
    ops.push(drawTextOp('/F2', 11, 40, y, tbl.title.toUpperCase()));
    y -= 16;

    const renderTableHeader = () => {
      ops.push(`q 0.12 0.16 0.24 rg 40 ${y - 4} 515 16 re f Q`);
      let cx = 46;
      tbl.headers.forEach((h, i) => {
        const colW = tbl.colWidths[i] || 100;
        ops.push(drawTextOp('/F2', 8.5, cx, y, fitTextToWidth(h, colW - 8, 8.5), '1 1 1'));
        cx += colW;
      });
      y -= 18;
    };

    renderTableHeader();

    tbl.rows.forEach((row, rIdx) => {
      if (y - 18 < 52) {
        pushPageAndNext();
        ops.push(drawTextOp('/F2', 10, 40, y, `${tbl.title.toUpperCase()} (cont.)`));
        y -= 15;
        renderTableHeader();
      }
      if (rIdx % 2 === 1) {
        ops.push(`q 0.96 0.97 0.98 rg 40 ${y - 4} 515 15 re f Q`);
      }
      let cx = 46;
      row.forEach((cell, i) => {
        const font = i === 0 ? '/F2' : '/F1';
        const colW = tbl.colWidths[i] || 100;
        ops.push(drawTextOp(font, 8.8, cx, y, fitTextToWidth(String(cell), colW - 8, 8.8)));
        cx += colW;
      });
      y -= 15;
    });
    y -= 12;
  }

  if (input.footerDisclaimer) {
    ensureSpace(24);
    for (const dLine of wrapLines([input.footerDisclaimer], 96)) {
      ops.push(drawTextOp('/F1', 8, 40, y, dLine, '0.45 0.5 0.58'));
      y -= 12;
    }
  }

  pages.push(ops);

  const totalPages = pages.length;
  const pageStreams = pages.map((pageOps, idx) => {
    const withFooter = [
      ...pageOps,
      'q 0.88 0.91 0.95 rg 40 34 515 0.7 re f Q',
      drawTextOp('/F1', 8, 40, 22, 'Portal Trabajo IT · Documento con licencia comercial', '0.45 0.5 0.58'),
      drawTextOp('/F2', 8, 475, 22, `Página ${idx + 1} de ${totalPages}`, '0.32 0.37 0.46'),
    ];
    return withFooter.join('\n');
  });

  return finalizePdfPages(pageStreams);
}

/**
 * Mantiene firma compatible con buildSimplePdfBuffer(title, lines) añadiendo cabecera,
 * negritas en encabezados y numeración Página X de Y.
 */
export function buildSimplePdfBuffer(title: string, lines: string[]): Buffer {
  const titleLines = wrapLines([title], 60);
  const bodyLines = wrapLines(lines, 88);
  const allLines = [...titleLines, '', ...bodyLines];
  const linesPerPage = 42;
  const pageChunks: string[][] = [];
  for (let i = 0; i < allLines.length; i += linesPerPage) {
    pageChunks.push(allLines.slice(i, i + linesPerPage));
  }
  if (pageChunks.length === 0) pageChunks.push(['']);

  const totalPages = pageChunks.length;
  const pageStreams: string[] = [];

  for (let p = 0; p < pageChunks.length; p++) {
    const chunk = pageChunks[p];
    const ops: string[] = [
      'q 0.06 0.09 0.16 rg 0 806 595 36 re f Q',
      drawTextOp('/F2', 10, 48, 820, 'PORTAL TRABAJO IT', '1 1 1'),
    ];
    let y = 782;
    for (let i = 0; i < chunk.length; i++) {
      const line = chunk[i] || '';
      const isHeading =
        (p === 0 && i < titleLines.length) ||
        (/^[A-ZÁÉÍÓÚÑ0-9\s\-()\/:€]{6,}$/.test(line.trim()) && !line.includes('---'));
      const font = isHeading ? '/F2' : '/F1';
      const size = p === 0 && i < titleLines.length ? 13 : 10;
      ops.push(drawTextOp(font, size, 48, y, line));
      y -= p === 0 && i < titleLines.length ? 18 : 16;
    }
    ops.push('q 0.88 0.91 0.95 rg 48 34 499 0.6 re f Q');
    ops.push(drawTextOp('/F2', 8, 470, 22, `Página ${p + 1} de ${totalPages}`, '0.35 0.4 0.48'));
    pageStreams.push(ops.join('\n'));
  }

  return finalizePdfPages(pageStreams);
}
