/**
 * Serviço unificado de exportação para Excel (.xlsx), CSV (UTF-8 BOM),
 * Relatório Visual A4 (.html) e Backup (.json)
 * para Notas Fiscais, Estoque & Catálogo EAN e Listas de Compras.
 */

import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';
import { generateDanfePdfBase64 } from './danfePdfService';

export { generateDanfePdfBase64 };

export const INVENTORY_JSON_SCHEMA = 'boalista.inventory.v1';

function toSafeIso(ts) {
  const n = Number(ts);
  if (Number.isFinite(n) && n > 0) {
    try {
      return new Date(n).toISOString();
    } catch (e) {}
  }
  if (typeof ts === 'string' && ts.trim()) return ts.trim();
  return null;
}

export function buildInventoryJsonPayload(inventory = [], opts = {}) {
  const list = Array.isArray(inventory) ? inventory : [];
  const items = list.map((item = {}) => {
    const price = toNum(item.price);
    const rawQty = Number(item.stockQty ?? 1);
    const stockQty = Number.isFinite(rawQty) ? Math.max(0, Math.round(rawQty)) : 0;
    const totalValue = Number((price * stockQty).toFixed(2));
    const sefazVal =
      item.lowestSefazPrice !== null &&
      item.lowestSefazPrice !== undefined &&
      item.lowestSefazPrice !== '' &&
      Number.isFinite(Number(item.lowestSefazPrice)) &&
      Number(item.lowestSefazPrice) > 0
        ? Number(Number(item.lowestSefazPrice).toFixed(2))
        : null;
    return {
      id: item.id !== undefined && item.id !== null ? String(item.id) : '',
      barcode: String(item.barcode || '').trim(),
      name: String(item.name || '').trim(),
      brand: String(item.brand || '').trim(),
      quantity: String(item.quantity || '').trim(),
      category: String(item.category || item.categories || '').trim(),
      price,
      stockQty,
      totalValue,
      lowestSefazPrice: sefazVal,
      bestSefazStore: String(item.bestSefazStore || '').trim(),
      bestSefazAddress: String(item.bestSefazAddress || '').trim(),
      imageUrl: item.imageUrl ? String(item.imageUrl).trim() : null,
      notes: String(item.notes || '').trim(),
      createdAt: toSafeIso(item.createdAt),
      updatedAt: toSafeIso(item.updatedAt),
    };
  });
  const nowMs =
    Number.isFinite(Number(opts.updatedAtMs)) && Number(opts.updatedAtMs) > 0
      ? Math.round(Number(opts.updatedAtMs))
      : Date.now();
  let totalUnits = 0;
  let totalValue = 0;
  for (const it of items) {
    totalUnits += it.stockQty;
    totalValue += it.totalValue;
  }
  return {
    schema: INVENTORY_JSON_SCHEMA,
    app: 'BoaLista',
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
    summary: {
      totalProducts: items.length,
      totalUnits,
      totalValue: Number(totalValue.toFixed(2)),
    },
    items,
  };
}

export function serializeInventoryJson(inventory = [], opts = {}) {
  return JSON.stringify(buildInventoryJsonPayload(inventory, opts), null, 2);
}

function toNum(v) {
  if (typeof v === 'string') {
    const clean = v.replace(/[^\d.,-]/g, '').trim();
    if (!clean) return 0;
    const normalized =
      clean.includes(',') && clean.includes('.')
        ? clean.replace(/\./g, '').replace(',', '.')
        : clean.includes(',')
          ? clean.replace(',', '.')
          : clean;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
  }
  const n = Number(v);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function buildExportTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}-${m}-${d}_${hh}${mm}${ss}`;
}

function buildSafeFilename(prefix, fallbackPrefix, ext) {
  const safePrefix = String(prefix || fallbackPrefix).replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safePrefix}_${buildExportTimestamp()}.${ext}`;
}

function buildStatusLabel(status) {
  if (status === 'sefaz_ok') return 'SEFAZ Completa';
  if (status === 'cnpj_only') return 'CNPJ + Chave';
  if (status === 'sefaz_captcha') return 'Chave (SEFAZ c/ CAPTCHA)';
  if (status === 'manual') return 'Manual';
  return 'Chave / Offline';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeCsvCell(val) {
  const s = String(val ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r?\n/g, ' ')
    .trim();
  if (/[;,"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Mantém códigos EAN/CNPJ/Chave de Acesso limpos no CSV sem fórmulas ="..."
 * que quebram alinhamento ou aparecem truncadas no Google Sheets / mobile.
 */
function formatCsvCode(raw) {
  const clean = String(raw ?? '').trim();
  return escapeCsvCell(clean);
}

/**
 * Calcula largura automática (wch) de cada coluna com base em todas as linhas
 * (cabeçalho + todos os dados + TOTAL) para evitar texto cortado ou "###".
 */
function computeAutoFitCols(aoa = [], minWidths = [], maxWidths = []) {
  const colCount = aoa.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
  const cols = [];

  for (let c = 0; c < colCount; c++) {
    const minW = Number(minWidths[c]) || 10;
    const maxW = Number(maxWidths[c]) || 72;
    let maxLen = 0;

    for (let r = 0; r < aoa.length; r++) {
      const val = aoa[r]?.[c];
      if (val === undefined || val === null) continue;
      let str = '';
      if (typeof val === 'number' && Number.isFinite(val)) {
        str = val.toFixed(2);
      } else {
        str = String(val);
      }
      const lines = str.split(/\r?\n/);
      for (const line of lines) {
        if (line.length > maxLen) maxLen = line.length;
      }
    }

    cols.push({ wch: Math.min(maxW, Math.max(minW, maxLen + 4)) });
  }

  return cols;
}

/**
 * Força tipos e formatos explícitos em planilhas XLSX para evitar notação científica em EAN/Chave/CNPJ,
 * formatar colunas de moeda (R$) e inteiros e definir altura confortável em todas as linhas.
 */
function applySheetFormatting(ws, { textCols = [], moneyCols = [], intCols = [] } = {}) {
  if (!ws || !ws['!ref']) return ws;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const textSet = new Set(textCols);
  const moneySet = new Set(moneyCols);
  const intSet = new Set(intCols);

  const rowHeights = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    rowHeights.push({ hpt: r === range.s.r ? 24 : 20 });
  }
  ws['!rows'] = rowHeights;

  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell || cell.v === undefined || cell.v === null || cell.v === '') continue;

      if (textSet.has(c)) {
        cell.t = 's';
        cell.v = String(cell.v);
        delete cell.z;
      } else if (moneySet.has(c) && typeof cell.v === 'number' && Number.isFinite(cell.v)) {
        cell.t = 'n';
        cell.z = '#,##0.00';
      } else if (intSet.has(c) && typeof cell.v === 'number' && Number.isFinite(cell.v)) {
        cell.t = 'n';
        cell.z = '#,##0';
      }
    }
  }
  return ws;
}

function downloadWebBlob(bytesOrText, mimeType, filename) {
  if (typeof document === 'undefined') return false;
  const blob = new Blob([bytesOrText], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

async function saveAndShareExportedFile({ content, isBase64 = false, mimeType, filename, dialogTitle, uti }) {
  if (Platform.OS === 'web') {
    if (isBase64) {
      const bin = atob(content);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      downloadWebBlob(bytes, mimeType, filename);
    } else {
      downloadWebBlob(content, mimeType, filename);
    }
    return { ok: true, filename };
  }

  const baseDir = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  const fileUri = `${baseDir}${filename}`;
  await FileSystem.writeAsStringAsync(fileUri, content, {
    encoding: isBase64 ? FileSystem.EncodingType.Base64 : FileSystem.EncodingType.UTF8,
  });

  if (typeof FileSystem.getInfoAsync === 'function') {
    const info = await FileSystem.getInfoAsync(fileUri);
    if (!info?.exists || !(Number(info.size) > 0)) {
      return { ok: false, error: 'O arquivo exportado ficou vazio ou não pôde ser salvo.' };
    }
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType,
      dialogTitle,
      ...(uti ? { UTI: uti } : {}),
    });
  }

  return { ok: true, fileUri, filename };
}

/* ============================================================================
 * EXPORTAÇÃO DE NOTAS FISCAIS (.xlsx Excel 3 abas / .csv / .html A4)
 * ============================================================================ */

function resolveInvoiceAmounts(inv) {
  const items = Array.isArray(inv?.items) ? inv.items : [];
  const itemsSum = items.reduce(
    (acc, it) => acc + (toNum(it?.total) || Number(((toNum(it?.qty) || 1) * toNum(it?.unitPrice)).toFixed(2))),
    0
  );
  const totRaw = toNum(inv?.totalValue);
  const disc = toNum(inv?.discountValue);
  const tot = totRaw > 0 ? totRaw : Number(itemsSum.toFixed(2));
  const subRaw = toNum(inv?.subtotalValue);
  const sub = subRaw > 0 ? subRaw : tot > 0 ? Number((tot + disc).toFixed(2)) : 0;
  const qItems = Number(inv?.itemsCount) || items.length;
  return { items, tot, disc, sub, qItems };
}

/**
 * Monta o Workbook Excel (.xlsx) completo de Notas Fiscais com 3 abas:
 * 1) Notas Fiscais (resumo + linha de totais)
 * 2) Itens das Notas (itens detalhados ou linha resumo da nota + linha de totais)
 * 3) Resumo por Loja (gastos agrupados por estabelecimento + total geral)
 */
export function buildInvoicesWorkbook(invoices = []) {
  const list = Array.isArray(invoices) ? invoices : [];
  const wb = XLSX.utils.book_new();

  // Aba 1: Notas Fiscais
  const sheet1Header = [
    'ID',
    'Data',
    'Hora',
    'Estabelecimento',
    'CNPJ',
    'Cidade',
    'UF',
    'Modelo',
    'Número',
    'Série',
    'Qtd Itens',
    'Subtotal (R$)',
    'Desconto (R$)',
    'Valor Total (R$)',
    'Pagamento',
    'Categoria',
    'Chave de Acesso',
    'Status',
    'Observações',
    'Link SEFAZ',
  ];

  let sumSubtotal = 0;
  let sumDiscount = 0;
  let sumTotal = 0;
  let sumItems = 0;

  const sheet1Rows = list.map((inv, idx) => {
    const { tot, disc, sub, qItems } = resolveInvoiceAmounts(inv);
    sumSubtotal += sub;
    sumDiscount += disc;
    sumTotal += tot;
    sumItems += qItems;

    return [
      String(inv.id || idx + 1),
      String(inv.issueDate || ''),
      String(inv.issueTime || ''),
      String(inv.storeName || 'Estabelecimento'),
      String(inv.cnpj || ''),
      String(inv.city || ''),
      String(inv.state || ''),
      String(inv.model || 'NFC-e'),
      String(inv.number || ''),
      String(inv.series || ''),
      qItems,
      sub,
      disc,
      tot,
      String(inv.paymentMethod || 'Pix'),
      String(inv.category || 'Supermercado'),
      String(inv.accessKey || ''),
      buildStatusLabel(inv.sourceStatus),
      String(inv.notes || ''),
      String(inv.qrUrl || ''),
    ];
  });

  sheet1Rows.push([
    'TOTAL',
    '',
    '',
    `${list.length} nota(s)`,
    '',
    '',
    '',
    '',
    '',
    '',
    sumItems,
    Number(sumSubtotal.toFixed(2)),
    Number(sumDiscount.toFixed(2)),
    Number(sumTotal.toFixed(2)),
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const sheet1Aoa = [sheet1Header, ...sheet1Rows];
  const wsNotas = XLSX.utils.aoa_to_sheet(sheet1Aoa);
  wsNotas['!cols'] = computeAutoFitCols(
    sheet1Aoa,
    [16, 12, 10, 26, 20, 14, 6, 11, 12, 8, 11, 15, 15, 16, 18, 15, 48, 22, 24, 30],
    [28, 14, 12, 68, 24, 32, 8, 16, 18, 12, 14, 20, 20, 22, 24, 24, 52, 32, 72, 74]
  );
  applySheetFormatting(wsNotas, {
    textCols: [0, 1, 2, 4, 8, 9, 16],
    intCols: [10],
    moneyCols: [11, 12, 13],
  });
  XLSX.utils.book_append_sheet(wb, wsNotas, 'Notas Fiscais');

  // Aba 2: Itens das Notas
  const sheet2Header = [
    'Data',
    'Estabelecimento',
    'Número NF',
    'Código / Chave',
    'Produto / Descrição',
    'Qtd',
    'Unidade',
    'Valor Unit. (R$)',
    'Valor Total (R$)',
  ];
  const sheet2Rows = [];
  let sumItemsQty = 0;
  let sumItemsVal = 0;

  for (const inv of list) {
    const { items, tot, qItems } = resolveInvoiceAmounts(inv);
    if (items.length > 0) {
      for (const it of items) {
        const qty = Number(it.qty) || 1;
        const unitP = toNum(it.unitPrice);
        const totItem = toNum(it.total) || Number((qty * unitP).toFixed(2));
        sumItemsQty += qty;
        sumItemsVal += totItem;
        sheet2Rows.push([
          String(inv.issueDate || ''),
          String(inv.storeName || ''),
          String(inv.number || ''),
          String(it.code || ''),
          String(it.name || ''),
          qty,
          String(it.unit || 'UN'),
          unitP,
          totItem,
        ]);
      }
    } else {
      const qtySummary = Math.max(1, qItems || 1);
      sumItemsQty += qtySummary;
      sumItemsVal += tot;
      sheet2Rows.push([
        String(inv.issueDate || ''),
        String(inv.storeName || ''),
        String(inv.number || ''),
        String(inv.accessKey || ''),
        `Resumo da Nota Fiscal - ${inv.storeName || 'Estabelecimento'}`,
        qtySummary,
        'UN',
        tot,
        tot,
      ]);
    }
  }

  sheet2Rows.push([
    'TOTAL',
    `${list.length} nota(s)`,
    '',
    '',
    `${sheet2Rows.length} registro(s)`,
    Number(sumItemsQty.toFixed(2)),
    '',
    '',
    Number(sumItemsVal.toFixed(2)),
  ]);

  const sheet2Aoa = [sheet2Header, ...sheet2Rows];
  const wsItens = XLSX.utils.aoa_to_sheet(sheet2Aoa);
  wsItens['!cols'] = computeAutoFitCols(
    sheet2Aoa,
    [12, 26, 12, 20, 32, 9, 9, 16, 16],
    [14, 68, 18, 52, 74, 14, 12, 20, 22]
  );
  applySheetFormatting(wsItens, {
    textCols: [0, 2, 3, 6],
    moneyCols: [7, 8],
  });
  XLSX.utils.book_append_sheet(wb, wsItens, 'Itens das Notas');

  // Aba 3: Resumo por Loja
  const byStore = new Map();
  for (const inv of list) {
    const { tot, disc } = resolveInvoiceAmounts(inv);
    const name = inv.storeName || 'Estabelecimento';
    const cur = byStore.get(name) || { name, count: 0, total: 0, discount: 0 };
    cur.count += 1;
    cur.total += tot;
    cur.discount += disc;
    byStore.set(name, cur);
  }
  const sheet3Header = ['Estabelecimento', 'Qtd Notas', 'Descontos (R$)', 'Total Gasto (R$)', 'Ticket Médio (R$)'];
  const sheet3Rows = Array.from(byStore.values())
    .sort((a, b) => b.total - a.total)
    .map((s) => [
      s.name,
      s.count,
      Number(s.discount.toFixed(2)),
      Number(s.total.toFixed(2)),
      Number((s.total / Math.max(1, s.count)).toFixed(2)),
    ]);

  sheet3Rows.push([
    'TOTAL GERAL',
    list.length,
    Number(sumDiscount.toFixed(2)),
    Number(sumTotal.toFixed(2)),
    list.length > 0 ? Number((sumTotal / list.length).toFixed(2)) : 0,
  ]);

  const sheet3Aoa = [sheet3Header, ...sheet3Rows];
  const wsResumo = XLSX.utils.aoa_to_sheet(sheet3Aoa);
  wsResumo['!cols'] = computeAutoFitCols(
    sheet3Aoa,
    [28, 12, 16, 17, 17],
    [68, 16, 22, 24, 24]
  );
  applySheetFormatting(wsResumo, {
    intCols: [1],
    moneyCols: [2, 3, 4],
  });
  XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo por Loja');

  return {
    workbook: wb,
    totalRows: list.length,
    totalValue: Number(sumTotal.toFixed(2)),
    sheetNames: ['Notas Fiscais', 'Itens das Notas', 'Resumo por Loja'],
  };
}

export function generateInvoicesExcelBase64(invoices = [], filenamePrefix = 'notas_fiscais_boalista') {
  const { workbook, totalRows, totalValue, sheetNames } = buildInvoicesWorkbook(invoices);
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  return {
    base64,
    filename: buildSafeFilename(filenamePrefix, 'notas_fiscais_boalista', 'xlsx'),
    sheetNames,
    totalRows,
    totalValue,
  };
}

export function generateInvoicesCsv(invoices = []) {
  const list = Array.isArray(invoices) ? invoices : [];
  const header = [
    'Data',
    'Hora',
    'Estabelecimento',
    'CNPJ',
    'Cidade',
    'UF',
    'Modelo',
    'Numero',
    'Serie',
    'Qtd Itens',
    'Subtotal',
    'Desconto',
    'Valor Total',
    'Pagamento',
    'Categoria',
    'Chave de Acesso',
  ];
  const lines = [header.map(escapeCsvCell).join(';')];
  let sumTotal = 0;
  let sumDisc = 0;
  let sumSub = 0;
  let sumItems = 0;

  for (const inv of list) {
    const { tot, disc, sub, qItems } = resolveInvoiceAmounts(inv);
    sumTotal += tot;
    sumDisc += disc;
    sumSub += sub;
    sumItems += qItems;
    lines.push(
      [
        escapeCsvCell(inv.issueDate || ''),
        escapeCsvCell(inv.issueTime || ''),
        escapeCsvCell(inv.storeName || ''),
        escapeCsvCell(inv.cnpj || ''),
        escapeCsvCell(inv.city || ''),
        escapeCsvCell(inv.state || ''),
        escapeCsvCell(inv.model || 'NFC-e'),
        escapeCsvCell(inv.number || ''),
        escapeCsvCell(inv.series || ''),
        escapeCsvCell(qItems),
        escapeCsvCell(sub.toFixed(2).replace('.', ',')),
        escapeCsvCell(disc.toFixed(2).replace('.', ',')),
        escapeCsvCell(tot.toFixed(2).replace('.', ',')),
        escapeCsvCell(inv.paymentMethod || ''),
        escapeCsvCell(inv.category || ''),
        formatCsvCode(inv.accessKey || ''),
      ].join(';')
    );
  }

  lines.push(
    [
      'TOTAL',
      '',
      `${list.length} nota(s)`,
      '',
      '',
      '',
      '',
      '',
      '',
      sumItems,
      sumSub.toFixed(2).replace('.', ','),
      sumDisc.toFixed(2).replace('.', ','),
      sumTotal.toFixed(2).replace('.', ','),
      '',
      '',
      '',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  // Seção de itens detalhados logo abaixo
  lines.push('');
  lines.push(
    ['ITENS DAS NOTAS', 'Estabelecimento', 'Numero NF', 'Codigo', 'Produto', 'Qtd', 'Unidade', 'Valor Unit.', 'Valor Total']
      .map(escapeCsvCell)
      .join(';')
  );
  let sumDetailQty = 0;
  let sumDetailVal = 0;
  for (const inv of list) {
    const { items, tot, qItems } = resolveInvoiceAmounts(inv);
    if (items.length > 0) {
      for (const it of items) {
        const qty = Number(it.qty) || 1;
        const unitP = toNum(it.unitPrice);
        const totItem = toNum(it.total) || Number((qty * unitP).toFixed(2));
        sumDetailQty += qty;
        sumDetailVal += totItem;
        lines.push(
          [
            escapeCsvCell(inv.issueDate || ''),
            escapeCsvCell(inv.storeName || ''),
            escapeCsvCell(inv.number || ''),
            formatCsvCode(it.code || ''),
            escapeCsvCell(it.name || ''),
            escapeCsvCell(qty),
            escapeCsvCell(it.unit || 'UN'),
            escapeCsvCell(unitP.toFixed(2).replace('.', ',')),
            escapeCsvCell(totItem.toFixed(2).replace('.', ',')),
          ].join(';')
        );
      }
    } else {
      const qtySummary = Math.max(1, qItems || 1);
      sumDetailQty += qtySummary;
      sumDetailVal += tot;
      lines.push(
        [
          escapeCsvCell(inv.issueDate || ''),
          escapeCsvCell(inv.storeName || ''),
          escapeCsvCell(inv.number || ''),
          formatCsvCode(inv.accessKey || ''),
          escapeCsvCell(`Resumo da Nota Fiscal - ${inv.storeName || ''}`),
          escapeCsvCell(qtySummary),
          'UN',
          escapeCsvCell(tot.toFixed(2).replace('.', ',')),
          escapeCsvCell(tot.toFixed(2).replace('.', ',')),
        ].join(';')
      );
    }
  }
  lines.push(
    [
      'TOTAL ITENS',
      `${list.length} nota(s)`,
      '',
      '',
      '',
      sumDetailQty.toFixed(2).replace('.', ','),
      '',
      '',
      sumDetailVal.toFixed(2).replace('.', ','),
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return `\uFEFF${lines.join('\r\n')}`;
}

export function generateInvoicesHtmlReport(invoices = []) {
  const list = Array.isArray(invoices) ? invoices : [];
  let sumTotal = 0;
  let sumDiscount = 0;
  let sumItems = 0;

  const rowsHtml = list
    .map((inv) => {
      const { items, tot, disc, qItems } = resolveInvoiceAmounts(inv);
      sumTotal += tot;
      sumDiscount += disc;
      sumItems += qItems;
      const itemsHtml =
        items.length > 0
          ? `<ul style="margin:6px 0 0;padding-left:16px;color:#334155;font-size:11px;">${items
              .map(
                (it) =>
                  `<li>${escapeHtml(it.qty)} ${escapeHtml(it.unit || 'UN')} × ${escapeHtml(
                    it.name
                  )} — <strong>R$ ${toNum(it.total).toFixed(2).replace('.', ',')}</strong></li>`
              )
              .join('')}</ul>`
          : '';
      return `
        <tr>
          <td>
            <strong>${escapeHtml(inv.storeName || 'Estabelecimento')}</strong>
            <span>CNPJ ${escapeHtml(inv.cnpj || '--')} • ${escapeHtml(inv.city || '')} ${escapeHtml(inv.state || '')}</span>
            ${itemsHtml}
          </td>
          <td>${escapeHtml(inv.issueDate || '--')}<br/><span>${escapeHtml(inv.issueTime || '')}</span></td>
          <td>${escapeHtml(inv.model || 'NFC-e')} ${inv.number ? `Nº ${escapeHtml(inv.number)}` : ''}</td>
          <td>${escapeHtml(inv.paymentMethod || 'Pix')} • ${qItems} itens</td>
          <td style="text-align:right;white-space:nowrap;">
            <strong>R$ ${tot.toFixed(2).replace('.', ',')}</strong>
            ${disc > 0 ? `<span style="color:#DC2626;">-R$ ${disc.toFixed(2).replace('.', ',')}</span>` : ''}
          </td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Relatório de Notas Fiscais — BoaLista</title>
    <style>
      @page { size: A4; margin: 12mm; }
      body { font-family: Arial, sans-serif; color: #0F172A; margin: 20px; }
      h1 { color: #15803D; margin: 0; font-size: 20px; }
      .kpis { color: #334155; font-size: 13px; margin: 6px 0 16px; }
      .table-wrap { width: 100%; overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; }
      th { background: #ECFDF5; color: #065F46; text-align: left; font-size: 12px; padding: 8px; }
      td { border-bottom: 1px solid #E2E8F0; padding: 9px 8px; vertical-align: top; font-size: 12px; }
      td, th { overflow-wrap: anywhere; word-break: break-word; }
      tfoot td { background: #F0FDF4; color: #065F46; font-weight: bold; border-top: 2px solid #15803D; border-bottom: none; }
      span { display: block; color: #64748B; font-size: 11px; margin-top: 2px; }
      @media print {
        body { margin: 8mm; }
        thead { display: table-header-group; }
        tfoot { display: table-footer-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
      }
    </style>
  </head>
  <body>
    <h1>Relatório de Notas Fiscais — BoaLista</h1>
    <p class="kpis">${list.length} notas • ${sumItems} itens • Total gasto: <strong>R$ ${sumTotal.toFixed(2).replace('.', ',')}</strong> • Descontos: R$ ${sumDiscount.toFixed(2).replace('.', ',')} • Gerado em ${new Date().toLocaleDateString('pt-BR')}</p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Estabelecimento &amp; Itens</th><th>Data</th><th>Documento</th><th>Pagamento</th><th style="text-align:right;">Total</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="3">TOTAL (${list.length} nota(s))</td>
            <td>${sumItems} item(ns)</td>
            <td style="text-align:right;white-space:nowrap;">
              R$ ${sumTotal.toFixed(2).replace('.', ',')}
              ${sumDiscount > 0 ? `<span style="color:#DC2626;">Desc.: -R$ ${sumDiscount.toFixed(2).replace('.', ',')}</span>` : ''}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  </body>
</html>`;
}

export async function exportInvoicesToExcelFile(invoices = [], filenamePrefix = 'notas_fiscais_boalista') {
  if (!Array.isArray(invoices) || invoices.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 nota fiscal antes de exportar.' };
  }
  const { base64, filename, totalRows, totalValue } = generateInvoicesExcelBase64(invoices, filenamePrefix);
  const res = await saveAndShareExportedFile({
    content: base64,
    isBase64: true,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename,
    dialogTitle: 'Exportar Notas Fiscais (Excel .xlsx)',
    uti: 'org.openxmlformats.spreadsheetml.sheet',
  });
  return { ...res, totalRows, totalValue };
}

export async function exportInvoicesToCsvFile(invoices = [], filenamePrefix = 'notas_fiscais_boalista') {
  if (!Array.isArray(invoices) || invoices.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 nota fiscal antes de exportar.' };
  }
  const csv = generateInvoicesCsv(invoices);
  const filename = buildSafeFilename(filenamePrefix, 'notas_fiscais_boalista', 'csv');
  const res = await saveAndShareExportedFile({
    content: csv,
    isBase64: false,
    mimeType: 'text/csv',
    filename,
    dialogTitle: 'Exportar Notas Fiscais (CSV)',
  });
  return { ...res, totalRows: invoices.length };
}

export async function exportInvoicesToHtmlFile(invoices = [], filenamePrefix = 'relatorio_notas_boalista') {
  if (!Array.isArray(invoices) || invoices.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 nota fiscal antes de exportar.' };
  }
  const html = generateInvoicesHtmlReport(invoices);
  const filename = buildSafeFilename(filenamePrefix, 'relatorio_notas_boalista', 'html');
  const res = await saveAndShareExportedFile({
    content: html,
    isBase64: false,
    mimeType: 'text/html',
    filename,
    dialogTitle: 'Relatório Visual A4 das Notas Fiscais',
  });
  return { ...res, totalRows: invoices.length };
}

export async function exportInvoicesToDanfePdfFile(invoices = [], filenamePrefix = 'danfe_boalista') {
  if (!Array.isArray(invoices) || invoices.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 nota fiscal antes de exportar.' };
  }
  const { base64, filename, pageCount, totalRows, totalValue } = generateDanfePdfBase64(invoices, filenamePrefix);
  const res = await saveAndShareExportedFile({
    content: base64,
    isBase64: true,
    mimeType: 'application/pdf',
    filename,
    dialogTitle: 'Exportar DANFE / Nota Fiscal (.pdf)',
    uti: 'com.adobe.pdf',
  });
  return { ...res, pageCount, totalRows, totalValue };
}

/* ============================================================================
 * EXPORTAÇÃO DE ESTOQUE & CATÁLOGO EAN (.xlsx Excel / .csv / .html A4)
 * ============================================================================ */

export function buildInventoryWorkbook(items = []) {
  const list = Array.isArray(items) ? items : [];
  const wb = XLSX.utils.book_new();

  const header1 = [
    'EAN / Código de Barras',
    'Produto',
    'Marca',
    'Peso / Qtd Emb.',
    'Categoria',
    'Qtd Estoque',
    'Preço Unit. (R$)',
    'Valor Total Estoque (R$)',
    'Menor Preço SEFAZ-BA (R$)',
    'Mercado Mais Barato (SEFAZ-BA)',
    'Endereço do Mercado',
    'Atualizado em',
    'Observações',
  ];

  let totalUnits = 0;
  let totalStockValue = 0;

  const rows1 = list.map((it) => {
    const qty = Math.max(0, Number(it?.stockQty ?? 1));
    const unitPrice = toNum(it?.price);
    const totalVal = Number((qty * unitPrice).toFixed(2));
    const sefazLow = Number(it?.lowestSefazPrice) > 0 ? toNum(it.lowestSefazPrice) : '';
    const updatedStr = it?.updatedAt ? new Date(it.updatedAt).toLocaleDateString('pt-BR') : '';
    totalUnits += qty;
    totalStockValue += totalVal;

    return [
      String(it?.barcode || ''),
      String(it?.name || ''),
      String(it?.brand || ''),
      String(it?.quantity || ''),
      String(it?.categories || 'Mercearia'),
      qty,
      unitPrice,
      totalVal,
      sefazLow,
      String(it?.bestSefazStore || ''),
      String(it?.bestSefazAddress || ''),
      updatedStr,
      String(it?.notes || ''),
    ];
  });

  rows1.push([
    'TOTAL',
    `${list.length} produtos`,
    '',
    '',
    '',
    totalUnits,
    '',
    Number(totalStockValue.toFixed(2)),
    '',
    '',
    '',
    '',
    '',
  ]);

  const sheet1Aoa = [header1, ...rows1];
  const wsEstoque = XLSX.utils.aoa_to_sheet(sheet1Aoa);
  wsEstoque['!cols'] = computeAutoFitCols(
    sheet1Aoa,
    [18, 28, 16, 14, 18, 12, 16, 20, 22, 24, 34, 14, 24],
    [26, 74, 36, 22, 34, 16, 20, 24, 24, 68, 74, 18, 72]
  );
  applySheetFormatting(wsEstoque, {
    textCols: [0, 3, 11],
    intCols: [5],
    moneyCols: [6, 7, 8],
  });
  XLSX.utils.book_append_sheet(wb, wsEstoque, 'Estoque Produtos');

  // Aba 2: Resumo por Categoria
  const byCat = new Map();
  for (const it of list) {
    const cat = String(it?.categories || 'Geral').split('>')[0].split(',')[0].trim() || 'Geral';
    const cur = byCat.get(cat) || { cat, items: 0, units: 0, total: 0 };
    const q = Math.max(0, Number(it?.stockQty ?? 1));
    const val = q * toNum(it?.price);
    cur.items += 1;
    cur.units += q;
    cur.total += val;
    byCat.set(cat, cur);
  }
  const header2 = ['Categoria', 'Qtd Produtos', 'Unidades em Estoque', 'Valor Total (R$)'];
  const rows2 = Array.from(byCat.values())
    .sort((a, b) => b.total - a.total)
    .map((c) => [c.cat, c.items, c.units, Number(c.total.toFixed(2))]);
  rows2.push(['TOTAL', list.length, totalUnits, Number(totalStockValue.toFixed(2))]);

  const sheet2Aoa = [header2, ...rows2];
  const wsResumoCat = XLSX.utils.aoa_to_sheet(sheet2Aoa);
  wsResumoCat['!cols'] = computeAutoFitCols(
    sheet2Aoa,
    [24, 14, 20, 18],
    [52, 18, 22, 24]
  );
  applySheetFormatting(wsResumoCat, {
    intCols: [1, 2],
    moneyCols: [3],
  });
  XLSX.utils.book_append_sheet(wb, wsResumoCat, 'Resumo por Categoria');

  return {
    workbook: wb,
    totalItems: list.length,
    totalUnits,
    totalStockValue: Number(totalStockValue.toFixed(2)),
    sheetNames: ['Estoque Produtos', 'Resumo por Categoria'],
  };
}

export function generateInventoryExcelBase64(items = [], filenamePrefix = 'estoque_boalista') {
  const { workbook, totalItems, totalUnits, totalStockValue, sheetNames } = buildInventoryWorkbook(items);
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  return {
    base64,
    filename: buildSafeFilename(filenamePrefix, 'estoque_boalista', 'xlsx'),
    sheetNames,
    totalItems,
    totalUnits,
    totalStockValue,
  };
}

export function generateInventoryCsv(items = []) {
  const list = Array.isArray(items) ? items : [];
  const header = [
    'EAN',
    'Produto',
    'Marca',
    'Quantidade',
    'Categoria',
    'Qtd Estoque',
    'Preco Unit.',
    'Total Estoque',
    'Menor Preco SEFAZ-BA',
    'Mercado SEFAZ-BA',
    'Endereco do Mercado',
    'Observacoes',
  ];
  const lines = [header.map(escapeCsvCell).join(';')];
  let totalUnits = 0;
  let totalStockValue = 0;

  for (const it of list) {
    const qty = Math.max(0, Number(it?.stockQty ?? 1));
    const unitPrice = toNum(it?.price);
    const totalVal = Number((qty * unitPrice).toFixed(2));
    const sefazLow = Number(it?.lowestSefazPrice) > 0 ? toNum(it.lowestSefazPrice).toFixed(2).replace('.', ',') : '';
    totalUnits += qty;
    totalStockValue += totalVal;

    lines.push(
      [
        formatCsvCode(it?.barcode || ''),
        escapeCsvCell(it?.name || ''),
        escapeCsvCell(it?.brand || ''),
        escapeCsvCell(it?.quantity || ''),
        escapeCsvCell(it?.categories || 'Mercearia'),
        escapeCsvCell(qty),
        escapeCsvCell(unitPrice.toFixed(2).replace('.', ',')),
        escapeCsvCell(totalVal.toFixed(2).replace('.', ',')),
        escapeCsvCell(sefazLow),
        escapeCsvCell(it?.bestSefazStore || ''),
        escapeCsvCell(it?.bestSefazAddress || ''),
        escapeCsvCell(it?.notes || ''),
      ].join(';')
    );
  }

  lines.push(
    [
      'TOTAL',
      `${list.length} produtos`,
      '',
      '',
      '',
      totalUnits,
      '',
      totalStockValue.toFixed(2).replace('.', ','),
      '',
      '',
      '',
      '',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return `\uFEFF${lines.join('\r\n')}`;
}

export function generateInventoryHtmlReport(items = []) {
  const list = Array.isArray(items) ? items : [];
  let totalUnits = 0;
  let totalStockValue = 0;

  const rows = list
    .map((it) => {
      const qty = Math.max(0, Number(it?.stockQty ?? 1));
      const unitPrice = toNum(it?.price);
      const totalVal = Number((qty * unitPrice).toFixed(2));
      totalUnits += qty;
      totalStockValue += totalVal;
      const sefazLine =
        Number(it?.lowestSefazPrice) > 0
          ? `<div style="color:#15803D;font-size:11px;margin-top:2px;">SEFAZ-BA: R$ ${toNum(it.lowestSefazPrice).toFixed(2).replace('.', ',')} (${escapeHtml(it.bestSefazStore || 'Mercado')})${it.bestSefazAddress ? ` — ${escapeHtml(it.bestSefazAddress)}` : ''}</div>`
          : '';
      return `
        <tr>
          <td style="width:48px;">${it?.imageUrl ? `<img src="${escapeHtml(it.imageUrl)}" />` : ''}</td>
          <td>
            <strong>${escapeHtml(it?.name || '')}</strong>
            <span>${escapeHtml(it?.brand || 'Sem marca')} • ${escapeHtml(it?.quantity || '1 un')}</span>
            ${sefazLine}
          </td>
          <td>${escapeHtml(String(it?.categories || 'Mercearia').split('>')[0].split(',')[0].trim())}</td>
          <td><code>${escapeHtml(it?.barcode || '-')}</code></td>
          <td style="text-align:center;white-space:nowrap;">${qty}x</td>
          <td style="text-align:right;white-space:nowrap;">R$ ${unitPrice.toFixed(2).replace('.', ',')}</td>
          <td style="text-align:right;white-space:nowrap;"><strong>R$ ${totalVal.toFixed(2).replace('.', ',')}</strong></td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Relatório de Estoque BoaLista</title>
    <style>
      @page { size: A4; margin: 12mm; }
      body { font-family: Arial, sans-serif; color: #0F172A; margin: 20px; }
      h1 { color: #15803D; margin: 0; font-size: 20px; }
      p { color: #64748B; margin: 6px 0 16px; font-size: 13px; }
      .table-wrap { width: 100%; overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; }
      th { background: #F0FDF4; color: #0F5328; text-align: left; font-size: 12px; }
      th, td { border-bottom: 1px solid #E2E8F0; padding: 8px; vertical-align: middle; font-size: 12px; overflow-wrap: anywhere; word-break: break-word; }
      tfoot td { background: #ECFDF5; color: #065F46; font-weight: bold; border-top: 2px solid #15803D; border-bottom: none; }
      img { width: 40px; height: 40px; object-fit: contain; border-radius: 6px; background: #F8FAFC; }
      span { display: block; color: #64748B; font-size: 11px; margin-top: 2px; }
      code { font-family: monospace; font-size: 11px; }
      @media print {
        body { margin: 8mm; }
        thead { display: table-header-group; }
        tfoot { display: table-footer-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
      }
    </style>
  </head>
  <body>
    <h1>Estoque &amp; Catálogo EAN — BoaLista</h1>
    <p>${list.length} itens • ${totalUnits} unidades • Valor total em estoque: <strong>R$ ${totalStockValue.toFixed(2).replace('.', ',')}</strong> • Gerado em ${new Date().toLocaleDateString('pt-BR')}</p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Foto</th>
            <th>Produto / Marca / SEFAZ-BA</th>
            <th>Categoria</th>
            <th>EAN/UPC</th>
            <th style="text-align:center;">Qtd</th>
            <th style="text-align:right;">Preço Unit.</th>
            <th style="text-align:right;">Total Estoque</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr>
            <td colspan="4">TOTAL (${list.length} produto(s))</td>
            <td style="text-align:center;white-space:nowrap;">${totalUnits}x</td>
            <td></td>
            <td style="text-align:right;white-space:nowrap;">R$ ${totalStockValue.toFixed(2).replace('.', ',')}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </body>
</html>`;
}

export async function exportInventoryToExcelFile(items = [], filenamePrefix = 'estoque_boalista') {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 produto no estoque antes de exportar.' };
  }
  const { base64, filename, totalItems, totalStockValue } = generateInventoryExcelBase64(items, filenamePrefix);
  const res = await saveAndShareExportedFile({
    content: base64,
    isBase64: true,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename,
    dialogTitle: 'Exportar Estoque (Excel .xlsx)',
    uti: 'org.openxmlformats.spreadsheetml.sheet',
  });
  return { ...res, totalItems, totalStockValue };
}

export async function exportInventoryToCsvFile(items = [], filenamePrefix = 'estoque_boalista') {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 produto no estoque antes de exportar.' };
  }
  const csv = generateInventoryCsv(items);
  const filename = buildSafeFilename(filenamePrefix, 'estoque_boalista', 'csv');
  const res = await saveAndShareExportedFile({
    content: csv,
    isBase64: false,
    mimeType: 'text/csv',
    filename,
    dialogTitle: 'Exportar Estoque (CSV)',
  });
  return { ...res, totalItems: items.length };
}

export async function exportInventoryToHtmlFile(items = [], filenamePrefix = 'relatorio_estoque_boalista') {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: 'Adicione ou escaneie pelo menos 1 produto no estoque antes de exportar.' };
  }
  const html = generateInventoryHtmlReport(items);
  const filename = buildSafeFilename(filenamePrefix, 'relatorio_estoque_boalista', 'html');
  const res = await saveAndShareExportedFile({
    content: html,
    isBase64: false,
    mimeType: 'text/html',
    filename,
    dialogTitle: 'Compartilhar Relatório A4 do Estoque',
  });
  return { ...res, totalItems: items.length };
}

/* ============================================================================
 * EXPORTAÇÃO DE LISTA DE COMPRAS (.xlsx / .csv / .html A4)
 * ============================================================================ */

function resolveShopListRows(shopList) {
  const items = Array.isArray(shopList?.items) ? shopList.items : [];
  let totalUnits = 0;
  let totalEstimated = 0;

  const rows = items.map((it) => {
    const qty = Math.max(1, Number(it?.quantity ?? 1));
    const unitPrice = toNum(it?.minPrice);
    const subtotal = Number((qty * unitPrice).toFixed(2));
    totalUnits += qty;
    totalEstimated += subtotal;
    const bestStoreName =
      it?.bestStore?.groupName || it?.bestStore?.fullName || it?.bestStoreName || '';
    const bestStoreAddress =
      it?.bestStoreAddress || it?.bestStore?.formattedAddress || '';
    return {
      name: String(it?.name || 'Produto'),
      category: String(it?.categoryName || 'Mercearia'),
      qty,
      unitPrice,
      subtotal,
      bestStoreName: String(bestStoreName),
      bestStoreAddress: String(bestStoreAddress),
    };
  });

  return {
    listName: String(shopList?.name || 'Lista de Compras'),
    rows,
    totalItems: rows.length,
    totalUnits,
    totalEstimated: Number(totalEstimated.toFixed(2)),
  };
}

export function buildShopListWorkbook(shopList = {}) {
  const { listName, rows, totalItems, totalUnits, totalEstimated } = resolveShopListRows(shopList);
  const wb = XLSX.utils.book_new();

  const header = [
    'Produto',
    'Categoria',
    'Quantidade',
    'Menor Preço Unit. (R$)',
    'Subtotal Estimado (R$)',
    'Melhor Mercado',
    'Endereço do Mercado',
  ];

  const dataRows = rows.map((r) => [
    r.name,
    r.category,
    r.qty,
    r.unitPrice > 0 ? r.unitPrice : '',
    r.subtotal > 0 ? r.subtotal : '',
    r.bestStoreName,
    r.bestStoreAddress,
  ]);

  dataRows.push([
    'TOTAL',
    `${totalItems} produto(s)`,
    totalUnits,
    '',
    totalEstimated,
    '',
    '',
  ]);

  const aoa = [header, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = computeAutoFitCols(
    aoa,
    [28, 18, 12, 20, 20, 22, 34],
    [74, 34, 14, 24, 24, 60, 74]
  );
  applySheetFormatting(ws, {
    intCols: [2],
    moneyCols: [3, 4],
  });
  const safeSheet = listName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Lista de Compras';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);

  return {
    workbook: wb,
    listName,
    totalItems,
    totalUnits,
    totalEstimated,
    sheetNames: [safeSheet],
  };
}

export function generateShopListExcelBase64(shopList = {}, filenamePrefix = 'lista_compras_boalista') {
  const { workbook, totalItems, totalUnits, totalEstimated, sheetNames } = buildShopListWorkbook(shopList);
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  return {
    base64,
    filename: buildSafeFilename(filenamePrefix, 'lista_compras_boalista', 'xlsx'),
    sheetNames,
    totalItems,
    totalUnits,
    totalEstimated,
  };
}

export function generateShopListCsv(shopList = {}) {
  const { rows, totalItems, totalUnits, totalEstimated } = resolveShopListRows(shopList);
  const header = [
    'Produto',
    'Categoria',
    'Quantidade',
    'Menor Preco Unit.',
    'Subtotal Estimado',
    'Melhor Mercado',
    'Endereco do Mercado',
  ];
  const lines = [header.map(escapeCsvCell).join(';')];

  for (const r of rows) {
    lines.push(
      [
        escapeCsvCell(r.name),
        escapeCsvCell(r.category),
        escapeCsvCell(r.qty),
        escapeCsvCell(r.unitPrice > 0 ? r.unitPrice.toFixed(2).replace('.', ',') : ''),
        escapeCsvCell(r.subtotal > 0 ? r.subtotal.toFixed(2).replace('.', ',') : ''),
        escapeCsvCell(r.bestStoreName),
        escapeCsvCell(r.bestStoreAddress),
      ].join(';')
    );
  }

  lines.push(
    [
      'TOTAL',
      `${totalItems} produto(s)`,
      totalUnits,
      '',
      totalEstimated.toFixed(2).replace('.', ','),
      '',
      '',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  return `\uFEFF${lines.join('\r\n')}`;
}

export function generateShopListHtmlReport(shopList = {}) {
  const { listName, rows, totalItems, totalUnits, totalEstimated } = resolveShopListRows(shopList);
  const bodyHtml = rows
    .map(
      (r) => `
        <tr>
          <td><strong>${escapeHtml(r.name)}</strong></td>
          <td>${escapeHtml(r.category)}</td>
          <td style="text-align:center;white-space:nowrap;">${r.qty}x</td>
          <td style="text-align:right;white-space:nowrap;">${
            r.unitPrice > 0 ? `R$ ${r.unitPrice.toFixed(2).replace('.', ',')}` : '--'
          }</td>
          <td style="text-align:right;white-space:nowrap;"><strong>${
            r.subtotal > 0 ? `R$ ${r.subtotal.toFixed(2).replace('.', ',')}` : '--'
          }</strong></td>
          <td>
            ${r.bestStoreName ? `<strong>${escapeHtml(r.bestStoreName)}</strong>` : '--'}
            ${r.bestStoreAddress ? `<span>${escapeHtml(r.bestStoreAddress)}</span>` : ''}
          </td>
        </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(listName)} — BoaLista</title>
    <style>
      @page { size: A4; margin: 12mm; }
      body { font-family: Arial, sans-serif; color: #0F172A; margin: 20px; }
      h1 { color: #15803D; margin: 0; font-size: 20px; }
      p { color: #64748B; margin: 6px 0 16px; font-size: 13px; }
      .table-wrap { width: 100%; overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; }
      th { background: #F0FDF4; color: #0F5328; text-align: left; font-size: 12px; }
      th, td { border-bottom: 1px solid #E2E8F0; padding: 8px; vertical-align: top; font-size: 12px; overflow-wrap: anywhere; word-break: break-word; }
      tfoot td { background: #ECFDF5; color: #065F46; font-weight: bold; border-top: 2px solid #15803D; border-bottom: none; }
      span { display: block; color: #64748B; font-size: 11px; margin-top: 2px; }
      @media print {
        body { margin: 8mm; }
        thead { display: table-header-group; }
        tfoot { display: table-footer-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
      }
    </style>
  </head>
  <body>
    <h1>Lista: ${escapeHtml(listName)} — BoaLista</h1>
    <p>${totalItems} produto(s) • ${totalUnits} unidade(s) • Total estimado: <strong>R$ ${totalEstimated.toFixed(2).replace('.', ',')}</strong> • Gerado em ${new Date().toLocaleDateString('pt-BR')}</p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Produto</th>
            <th>Categoria</th>
            <th style="text-align:center;">Qtd</th>
            <th style="text-align:right;">Menor Unit.</th>
            <th style="text-align:right;">Subtotal</th>
            <th>Melhor Mercado / Endereço</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
        <tfoot>
          <tr>
            <td colspan="2">TOTAL (${totalItems} produto(s))</td>
            <td style="text-align:center;white-space:nowrap;">${totalUnits}x</td>
            <td></td>
            <td style="text-align:right;white-space:nowrap;">R$ ${totalEstimated.toFixed(2).replace('.', ',')}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>
  </body>
</html>`;
}

export async function exportShopListToExcelFile(shopList = {}, filenamePrefix = 'lista_compras_boalista') {
  const items = Array.isArray(shopList?.items) ? shopList.items : [];
  if (items.length === 0) {
    return { ok: false, error: 'Adicione pelo menos 1 produto na lista antes de exportar.' };
  }
  const { base64, filename, totalItems, totalEstimated } = generateShopListExcelBase64(shopList, filenamePrefix);
  const res = await saveAndShareExportedFile({
    content: base64,
    isBase64: true,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename,
    dialogTitle: 'Exportar Lista de Compras (Excel .xlsx)',
    uti: 'org.openxmlformats.spreadsheetml.sheet',
  });
  return { ...res, totalItems, totalEstimated };
}

export async function exportShopListToCsvFile(shopList = {}, filenamePrefix = 'lista_compras_boalista') {
  const items = Array.isArray(shopList?.items) ? shopList.items : [];
  if (items.length === 0) {
    return { ok: false, error: 'Adicione pelo menos 1 produto na lista antes de exportar.' };
  }
  const csv = generateShopListCsv(shopList);
  const filename = buildSafeFilename(filenamePrefix, 'lista_compras_boalista', 'csv');
  const res = await saveAndShareExportedFile({
    content: csv,
    isBase64: false,
    mimeType: 'text/csv',
    filename,
    dialogTitle: 'Exportar Lista de Compras (CSV)',
  });
  return { ...res, totalItems: items.length };
}

export async function exportShopListToHtmlFile(shopList = {}, filenamePrefix = 'relatorio_lista_boalista') {
  const items = Array.isArray(shopList?.items) ? shopList.items : [];
  if (items.length === 0) {
    return { ok: false, error: 'Adicione pelo menos 1 produto na lista antes de exportar.' };
  }
  const html = generateShopListHtmlReport(shopList);
  const filename = buildSafeFilename(filenamePrefix, 'relatorio_lista_boalista', 'html');
  const res = await saveAndShareExportedFile({
    content: html,
    isBase64: false,
    mimeType: 'text/html',
    filename,
    dialogTitle: 'Relatório Visual A4 da Lista de Compras',
  });
  return { ...res, totalItems: items.length };
}

/* ============================================================================
 * EXPORTAÇÃO DE BACKUP COMPLETO (.json)
 * ============================================================================ */

export async function exportBackupJsonFile(jsonString, filenamePrefix = 'backup_boalista') {
  const content = String(jsonString || '').trim();
  if (!content) {
    return { ok: false, error: 'Não há dados para exportar no backup.' };
  }
  const filename = buildSafeFilename(filenamePrefix, 'backup_boalista', 'json');
  return saveAndShareExportedFile({
    content,
    isBase64: false,
    mimeType: 'application/json',
    filename,
    dialogTitle: 'Exportar Backup BoaLista (.json)',
    uti: 'public.json',
  });
}

export async function exportInventoryToJsonFile(items = [], filenamePrefix = 'estoque_boalista') {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    return { ok: false, error: 'Não há produtos no estoque para exportar.' };
  }
  const content = serializeInventoryJson(list);
  const filename = buildSafeFilename(filenamePrefix, 'estoque_boalista', 'json');
  const res = await saveAndShareExportedFile({
    content,
    isBase64: false,
    mimeType: 'application/json',
    filename,
    dialogTitle: 'Exportar Estoque em JSON (.json)',
    uti: 'public.json',
  });
  return { ...res, totalItems: list.length };
}
