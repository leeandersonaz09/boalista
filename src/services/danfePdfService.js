/**
 * Gerador puro em JavaScript de espelho DANFE (estilo NF-e / NFC-e A4) em PDF 1.4 vetorial,
 * sem dependências nativas (funciona em React Native Hermes, Web e Node).
 * Inclui código de barras Code128C vetorial da chave de acesso de 44 dígitos e paginação automática.
 */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 24;
const CONTENT_W = PAGE_W - MARGIN * 2; // 547.28 pt

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Tabela oficial Code128 (símbolos 0..106: 6 larguras somando 11; 106 STOP = 7 larguras somando 13)
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const WINANSI_EXTRA_MAP = {
  '–': 0x96,
  '—': 0x97,
  '•': 0x95,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '…': 0x85,
  'º': 0xba,
  'ª': 0xaa,
  '°': 0xb0,
  '×': 0xd7,
  '§': 0xa7,
  '€': 0x80,
};

function bytesToBase64(bytes) {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(n >> 18) & 63];
    out += B64_CHARS[(n >> 12) & 63];
    out += i + 1 < len ? B64_CHARS[(n >> 6) & 63] : '=';
    out += i + 2 < len ? B64_CHARS[n & 63] : '=';
  }
  return out;
}

function asciiToBytes(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function encodePdfWinAnsi(raw) {
  const s = String(raw ?? '').replace(/[\r\n\t]+/g, ' ');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    let code = s.charCodeAt(i);
    if (Object.prototype.hasOwnProperty.call(WINANSI_EXTRA_MAP, ch)) {
      code = WINANSI_EXTRA_MAP[ch];
    } else if (code > 0xff) {
      code = 0x3f; // '?'
    }
    if (code === 0x5c) {
      out += '\\\\';
    } else if (code === 0x28) {
      out += '\\(';
    } else if (code === 0x29) {
      out += '\\)';
    } else if (code < 0x20) {
      out += ' ';
    } else if (code >= 0x80) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += ch;
    }
  }
  return out;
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

function formatMoneyBr(val) {
  const n = toNum(val);
  const fixed = n.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${withDots},${decPart}`;
}

function formatQtyBr(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '1';
  if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n));
  return n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

function formatAccessKeySpaced(key44) {
  const clean = String(key44 || '').replace(/\D/g, '');
  if (clean.length !== 44) return clean || 'NAO INFORMADA';
  return clean.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatInvoiceNumber(num) {
  const clean = String(num || '').replace(/\D/g, '');
  if (!clean) return '000.000.000';
  const padded = clean.padStart(9, '0').slice(-9);
  return `${padded.slice(0, 3)}.${padded.slice(3, 6)}.${padded.slice(6, 9)}`;
}

function wrapText(text, maxChars, maxLines = 4) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      if (w.length <= maxChars) {
        cur = w;
      } else {
        let rest = w;
        while (rest.length > maxChars && lines.length < maxLines - 1) {
          lines.push(rest.slice(0, maxChars));
          rest = rest.slice(maxChars);
        }
        cur = rest;
      }
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      if (lines.length >= maxLines - 1) {
        cur = w;
        break;
      }
      if (w.length <= maxChars) {
        cur = w;
      } else {
        let rest = w;
        while (rest.length > maxChars && lines.length < maxLines - 1) {
          lines.push(rest.slice(0, maxChars));
          rest = rest.slice(maxChars);
        }
        cur = rest;
      }
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  if (lines.length === maxLines && lines[maxLines - 1].length > maxChars) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(1, maxChars - 3))}...`;
  }
  return lines;
}

function buildSafePdfFilename(prefix = 'danfe_boalista') {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const safePrefix = String(prefix || 'danfe_boalista').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safePrefix}_${stamp}.pdf`;
}

function buildStatusLabel(status) {
  if (status === 'sefaz_ok') return 'AUTORIZADA / SEFAZ COMPLETA';
  if (status === 'cnpj_only') return 'DADOS BASICOS (CNPJ)';
  if (status === 'sefaz_captcha') return 'AGUARDANDO CONFIRMACAO SEFAZ';
  if (status === 'manual') return 'LANCAMENTO MANUAL';
  return 'CHAVE DECODIFICADA';
}

/**
 * Codifica uma string numérica par (como chave de acesso de 44 dígitos) em Code128C.
 * Retorna string binária de módulos ('1' = barra preta, '0' = espaço branco).
 */
export function encodeCode128C(digitsRaw) {
  const digits = String(digitsRaw || '').replace(/\D/g, '');
  if (!digits || digits.length % 2 !== 0) return '';

  const values = [105]; // START_C
  for (let i = 0; i < digits.length; i += 2) {
    values.push(parseInt(digits.slice(i, i + 2), 10));
  }

  let checksum = values[0];
  for (let i = 1; i < values.length; i++) {
    checksum += values[i] * i;
  }
  values.push(checksum % 103);
  values.push(106); // STOP

  let bits = '';
  for (const val of values) {
    const pattern = CODE128_PATTERNS[val];
    if (!pattern) return '';
    for (let j = 0; j < pattern.length; j++) {
      const width = parseInt(pattern[j], 10);
      const isBar = j % 2 === 0;
      bits += (isBar ? '1' : '0').repeat(width);
    }
  }
  return bits;
}

class PdfPageDrawer {
  constructor() {
    this.cmds = [];
  }

  f(n) {
    return Number(n).toFixed(2);
  }

  setStrokeGray(g) {
    this.cmds.push(`${this.f(g)} G`);
  }

  setFillGray(g) {
    this.cmds.push(`${this.f(g)} g`);
  }

  setFillRgb(r, g, b) {
    this.cmds.push(`${this.f(r)} ${this.f(g)} ${this.f(b)} rg`);
  }

  setLineWidth(w) {
    this.cmds.push(`${this.f(w)} w`);
  }

  setDash(pattern = '') {
    this.cmds.push(pattern ? `[${pattern}] 0 d` : '[] 0 d');
  }

  line(x1, y1, x2, y2) {
    this.cmds.push(`${this.f(x1)} ${this.f(y1)} m ${this.f(x2)} ${this.f(y2)} l S`);
  }

  rect(x, y, w, h, stroke = true, fill = false) {
    const op = stroke && fill ? 'B' : fill ? 'f' : 'S';
    this.cmds.push(`${this.f(x)} ${this.f(y)} ${this.f(w)} ${this.f(h)} re ${op}`);
  }

  text(str, x, y, size = 8, font = 'F1', align = 'left', maxWidth = 0) {
    const content = String(str ?? '');
    if (!content) return;
    const avgCharW = font === 'F3' ? size * 0.6 : font === 'F2' ? size * 0.54 : size * 0.49;
    const estW = content.length * avgCharW;
    let drawX = x;
    if (align === 'center' && maxWidth > 0) {
      drawX = x + Math.max(0, (maxWidth - estW) / 2);
    } else if (align === 'right' && maxWidth > 0) {
      drawX = x + Math.max(0, maxWidth - estW);
    }
    const encoded = encodePdfWinAnsi(content);
    this.cmds.push(`BT /${font} ${this.f(size)} Tf ${this.f(drawX)} ${this.f(y)} Td (${encoded}) Tj ET`);
  }

  fieldBox(x, y, w, h, label, value, opts = {}) {
    const {
      fillRgb = null,
      valueFont = 'F2',
      valueSize = 8,
      valueAlign = 'left',
      labelSize = 5.0,
      maxLines = 1,
      maxChars = Math.max(6, Math.floor((w - 8) / (valueSize * 0.52))),
    } = opts;
    if (fillRgb) {
      this.setFillRgb(fillRgb[0], fillRgb[1], fillRgb[2]);
      this.rect(x, y, w, h, true, true);
    } else {
      this.rect(x, y, w, h, true, false);
    }
    this.setFillGray(0.22);
    if (label) {
      this.text(label, x + 3.5, y + h - 7.0, labelSize, 'F1');
    }
    this.setFillGray(0);
    const lines = maxLines > 1 ? wrapText(value, maxChars, maxLines) : [String(value ?? '')];
    const lineStep = valueSize + 1.5;
    const startY = maxLines > 1 ? y + h - 7.5 - valueSize : y + 4.5;
    for (let i = 0; i < lines.length; i++) {
      this.text(lines[i], x + 3.5, startY - i * lineStep, valueSize, valueFont, valueAlign, w - 7);
    }
  }

  drawBarcodeCode128C(digits44, x, y, w, h) {
    const bits = encodeCode128C(digits44);
    if (!bits) {
      this.setFillGray(0.45);
      this.text('SEM CODIGO DE BARRAS (CHAVE 44 DIGITOS NAO INFORMADA)', x, y + h / 2 - 2, 5.5, 'F1', 'center', w);
      this.setFillGray(0);
      return;
    }
    const quietModules = 4;
    const moduleW = w / (bits.length + quietModules * 2);
    const startX = x + quietModules * moduleW;
    this.setFillGray(0);
    let i = 0;
    while (i < bits.length) {
      if (bits[i] === '1') {
        let run = 1;
        while (i + run < bits.length && bits[i + run] === '1') run++;
        const bx = startX + i * moduleW;
        const bw = run * moduleW;
        this.cmds.push(`${this.f(bx)} ${this.f(y)} ${this.f(bw)} ${this.f(h)} re f`);
        i += run;
      } else {
        i++;
      }
    }
  }

  toStream() {
    return this.cmds.join('\n');
  }
}

function resolveInvoiceData(inv) {
  const rawItems = Array.isArray(inv?.items) ? inv.items : [];
  const items = rawItems.map((it) => {
    const qty = Number(it?.qty) || 1;
    const unitPrice = toNum(it?.unitPrice);
    const total = toNum(it?.total) || Number((qty * unitPrice).toFixed(2));
    return {
      code: String(it?.code || '').trim(),
      name: String(it?.name || 'PRODUTO').trim(),
      unit: String(it?.unit || 'UN').trim().toUpperCase(),
      qty,
      unitPrice: unitPrice > 0 ? unitPrice : qty > 0 ? Number((total / qty).toFixed(2)) : total,
      total,
    };
  });
  const itemsSum = items.reduce((acc, it) => acc + it.total, 0);
  const totRaw = toNum(inv?.totalValue);
  const disc = toNum(inv?.discountValue);
  const totalValue = totRaw > 0 ? totRaw : Number(itemsSum.toFixed(2));
  const subRaw = toNum(inv?.subtotalValue);
  const subtotalValue = subRaw > 0 ? subRaw : totalValue > 0 ? Number((totalValue + disc).toFixed(2)) : 0;
  const qItems = Number(inv?.itemsCount) || items.length;
  const cleanKey = String(inv?.accessKey || '').replace(/\D/g, '');
  const model = String(inv?.model || 'NFC-e').trim();
  const isNfce = /nfc/i.test(model);
  return {
    storeName: String(inv?.storeName || 'ESTABELECIMENTO').trim(),
    cnpj: String(inv?.cnpj || 'NAO INFORMADO').trim(),
    city: String(inv?.city || '').trim(),
    state: String(inv?.state || '').trim().toUpperCase(),
    category: String(inv?.category || 'Supermercado').trim(),
    model,
    isNfce,
    number: formatInvoiceNumber(inv?.number),
    series: String(inv?.series || '1').trim(),
    issueDate: String(inv?.issueDate || '--/--/----').trim(),
    issueTime: String(inv?.issueTime || '').trim(),
    paymentMethod: String(inv?.paymentMethod || 'Nao informado').trim(),
    accessKey: cleanKey,
    qrUrl: String(inv?.qrUrl || '').trim(),
    notes: String(inv?.notes || '').trim(),
    statusLabel: buildStatusLabel(inv?.sourceStatus),
    items,
    itemsCount: qItems,
    itemsSum: Number(itemsSum.toFixed(2)),
    subtotalValue,
    discountValue: disc,
    totalValue,
  };
}

function drawMainDanfeHeader(d, data, pageNum, totalPages, isContinuation) {
  const x0 = MARGIN;
  let yTop = PAGE_H - MARGIN;

  d.setStrokeGray(0.1);
  d.setLineWidth(0.75);

  if (!isContinuation) {
    // 1) Canhoto destacável no topo (y: 817.89 .. 777.89)
    const canhotoH = 40;
    const rightBoxW = 104;
    const leftW = CONTENT_W - rightBoxW;
    const canhotoY = yTop - canhotoH;

    d.rect(x0, canhotoY, leftW, canhotoH, true, false);
    d.line(x0, canhotoY + 19, x0 + leftW, canhotoY + 19);
    d.line(x0 + 135, canhotoY, x0 + 135, canhotoY + 19);

    d.setFillGray(0);
    const canhotoLines = wrapText(
      `RECEBEMOS DE ${data.storeName} OS PRODUTOS / SERVICOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO`,
      86,
      2
    );
    d.text(canhotoLines[0], x0 + 4, canhotoY + 31.5, 5.8, 'F1');
    if (canhotoLines[1]) d.text(canhotoLines[1], x0 + 4, canhotoY + 24, 5.8, 'F1');

    d.setFillGray(0.25);
    d.text('DATA DE RECEBIMENTO', x0 + 4, canhotoY + 12.5, 4.8, 'F1');
    d.text('IDENTIFICACAO E ASSINATURA DO RECEBEDOR', x0 + 139, canhotoY + 12.5, 4.8, 'F1');

    d.setFillGray(0.95);
    d.rect(x0 + leftW, canhotoY, rightBoxW, canhotoH, true, true);
    d.setFillGray(0);
    d.text(data.isNfce ? 'NFC-e' : 'NF-e', x0 + leftW, canhotoY + 28, 10, 'F2', 'center', rightBoxW);
    d.text(`N. ${data.number}`, x0 + leftW, canhotoY + 16, 7.2, 'F2', 'center', rightBoxW);
    d.text(`SERIE ${data.series}`, x0 + leftW, canhotoY + 7, 6.8, 'F2', 'center', rightBoxW);

    // Linha pontilhada de corte
    d.setDash('3 2.5');
    d.setLineWidth(0.5);
    d.setStrokeGray(0.35);
    d.line(x0, canhotoY - 5, x0 + CONTENT_W, canhotoY - 5);
    d.setDash('');
    d.setStrokeGray(0.1);
    d.setLineWidth(0.75);

    yTop = canhotoY - 10;
  }

  // 2) Quadro Principal 3 Colunas (Emitente | DANFE | Barcode + Chave)
  const mainH = isContinuation ? 62 : 98;
  const mainY = yTop - mainH;
  const col1W = 202;
  const col2W = 104;
  const col3W = CONTENT_W - col1W - col2W; // 241.28

  // Coluna 1: Identificação do Emitente
  d.rect(x0, mainY, col1W, mainH, true, false);
  d.setFillGray(0.3);
  d.text('IDENTIFICACAO DO EMITENTE', x0 + 5, mainY + mainH - 9, 5.2, 'F1');
  d.setFillGray(0);
  const storeLines = wrapText(data.storeName, 31, isContinuation ? 2 : 3);
  let sy = mainY + mainH - 22;
  for (const ln of storeLines) {
    d.text(ln, x0 + 5, sy, isContinuation ? 8.2 : 9.4, 'F2');
    sy -= isContinuation ? 10 : 11.5;
  }
  d.setFillGray(0.15);
  d.text(`CNPJ: ${data.cnpj}`, x0 + 5, Math.max(mainY + 18, sy - 2), 7.2, 'F1');
  const cityUf = [data.city, data.state].filter(Boolean).join(' - ') || 'NAO INFORMADO';
  d.text(`MUNICIPIO/UF: ${cityUf}`, x0 + 5, Math.max(mainY + 9, sy - 11.5), 6.8, 'F1');
  if (!isContinuation) {
    d.text(`CATEGORIA: ${data.category}`, x0 + 5, mainY + 8, 6.4, 'F1');
  }

  // Coluna 2: DANFE
  const c2x = x0 + col1W;
  d.setFillGray(0.97);
  d.rect(c2x, mainY, col2W, mainH, true, true);
  d.setFillGray(0);
  d.text('DANFE', c2x, mainY + mainH - 16, 13.5, 'F2', 'center', col2W);
  if (isContinuation) {
    d.text('CONTINUACAO', c2x, mainY + mainH - 26, 5.6, 'F1', 'center', col2W);
  } else {
    d.text('Documento Auxiliar da', c2x, mainY + mainH - 26, 5.8, 'F1', 'center', col2W);
    d.text(data.isNfce ? 'Nota Fiscal de Consumidor' : 'Nota Fiscal Eletronica', c2x, mainY + mainH - 33, 5.8, 'F1', 'center', col2W);
    d.text('Eletronica', c2x, mainY + mainH - 40, 5.8, 'F1', 'center', col2W);
    d.text('0 - ENTRADA', c2x + 7, mainY + 42, 5.6, 'F1');
    d.text('1 - SAIDA', c2x + 7, mainY + 34.5, 5.6, 'F1');
    d.setFillGray(1);
    d.rect(c2x + col2W - 24, mainY + 33, 14, 15, true, true);
    d.setFillGray(0);
    d.text('1', c2x + col2W - 24, mainY + 37, 9, 'F2', 'center', 14);
  }
  d.text(`N. ${data.number}`, c2x, mainY + 21, 7.6, 'F2', 'center', col2W);
  d.text(`SERIE ${data.series}`, c2x, mainY + 13, 6.8, 'F2', 'center', col2W);
  d.text(`FOLHA ${pageNum} / ${totalPages}`, c2x, mainY + 5, 6.4, 'F1', 'center', col2W);

  // Coluna 3: Código de Barras + Chave de Acesso
  const c3x = c2x + col2W;
  d.rect(c3x, mainY, col3W, mainH, true, false);
  const bcH = isContinuation ? 24 : 38;
  const bcY = mainY + mainH - 5 - bcH;
  d.drawBarcodeCode128C(data.accessKey, c3x + 8, bcY, col3W - 16, bcH);

  const keyBoxY = mainY + (isContinuation ? 4 : 26);
  const keyBoxH = isContinuation ? 24 : 25;
  d.line(c3x, keyBoxY + keyBoxH, c3x + col3W, keyBoxY + keyBoxH);
  d.setFillGray(0.25);
  d.text('CHAVE DE ACESSO', c3x + 5, keyBoxY + keyBoxH - 7.5, 5.0, 'F1');
  d.setFillGray(0);
  d.text(formatAccessKeySpaced(data.accessKey), c3x + 3, keyBoxY + 6.5, 6.8, 'F3', 'center', col3W - 6);

  if (!isContinuation) {
    d.line(c3x, mainY + 26, c3x + col3W, mainY + 26);
    d.setFillGray(0.22);
    d.text('Consulta de autenticidade no portal nacional da NF-e', c3x, mainY + 16.5, 5.6, 'F1', 'center', col3W);
    d.text('www.nfe.fazenda.gov.br/portal ou no site da SEFAZ Autorizadora', c3x, mainY + 8.5, 5.4, 'F1', 'center', col3W);
    d.setFillGray(0);
  }

  let curY = mainY;

  if (!isContinuation) {
    // 3) Faixa Natureza da Operação / Data Emissão
    const natH = 22;
    curY -= natH;
    d.fieldBox(x0, curY, 276, natH, 'NATUREZA DA OPERACAO', 'VENDA DE MERCADORIAS / CONSUMO', { valueSize: 7.4 });
    d.fieldBox(x0 + 276, curY, 151, natH, 'STATUS / ORIGEM DOS DADOS', data.statusLabel, { valueSize: 6.2 });
    const dtStr = [data.issueDate, data.issueTime].filter(Boolean).join(' ');
    d.fieldBox(x0 + 427, curY, CONTENT_W - 427, natH, 'DATA / HORA EMISSAO', dtStr || '--', { valueSize: 6.8, valueAlign: 'center' });

    // 4) Seção Identificação e Pagamento
    curY -= 11;
    d.setFillGray(0);
    d.text('DESTINATARIO / IDENTIFICACAO E PAGAMENTO', x0 + 2, curY + 2.5, 6.0, 'F2');
    const idH = 22;
    curY -= idH;
    d.fieldBox(x0, curY, 146, idH, 'CNPJ DO EMITENTE', data.cnpj, { valueSize: 7.4 });
    d.fieldBox(x0 + 146, curY, 166, idH, 'MUNICIPIO / UF', [data.city, data.state].filter(Boolean).join(' - ') || 'NAO INFORMADO', { valueSize: 7.4 });
    d.fieldBox(x0 + 312, curY, 85, idH, 'MODELO', data.model, { valueSize: 7.4, valueAlign: 'center' });
    d.fieldBox(x0 + 397, curY, CONTENT_W - 397, idH, 'FORMA DE PAGAMENTO', data.paymentMethod.toUpperCase(), { valueSize: 7.4 });

    // 5) Seção Cálculo do Valor da Nota (Totais)
    curY -= 11;
    d.text('CALCULO DO VALOR DA NOTA (TOTAIS)', x0 + 2, curY + 2.5, 6.0, 'F2');
    const totH = 26;
    curY -= totH;
    const tColW = CONTENT_W / 4;
    d.fieldBox(x0, curY, tColW, totH, 'QTD. TOTAL DE ITENS', String(data.itemsCount), { valueSize: 9.2, valueAlign: 'center' });
    d.fieldBox(x0 + tColW, curY, tColW, totH, 'VALOR TOTAL DOS PRODUTOS (R$)', formatMoneyBr(data.subtotalValue), { valueSize: 9.2, valueAlign: 'right' });
    d.fieldBox(x0 + tColW * 2, curY, tColW, totH, 'VALOR DO DESCONTO (R$)', formatMoneyBr(data.discountValue), { valueSize: 9.2, valueAlign: 'right' });
    d.fieldBox(x0 + tColW * 3, curY, CONTENT_W - tColW * 3, totH, 'VALOR TOTAL DA NOTA (R$)', formatMoneyBr(data.totalValue), {
      fillRgb: [0.92, 0.96, 0.93],
      valueSize: 10.6,
      valueAlign: 'right',
    });
  }

  return curY;
}

const PRODUCT_COLS = [
  { key: 'code', label: 'COD. PROD.', w: 66, align: 'left' },
  { key: 'name', label: 'DESCRICAO DO PRODUTO / SERVICO', w: 263.28, align: 'left' },
  { key: 'unit', label: 'UN', w: 36, align: 'center' },
  { key: 'qty', label: 'QUANT.', w: 48, align: 'right' },
  { key: 'unitPrice', label: 'VL. UNIT. (R$)', w: 66, align: 'right' },
  { key: 'total', label: 'VL. TOTAL (R$)', w: 68, align: 'right' },
];

function drawProductsTableHeader(d, yTop) {
  let y = yTop - 11;
  d.setFillGray(0);
  d.text('DADOS DOS PRODUTOS / SERVICOS', MARGIN + 2, y + 2.5, 6.0, 'F2');

  const hdrH = 16;
  y -= hdrH;
  d.setFillRgb(0.90, 0.92, 0.94);
  d.setStrokeGray(0.15);
  d.setLineWidth(0.6);
  d.rect(MARGIN, y, CONTENT_W, hdrH, true, true);

  let cx = MARGIN;
  d.setFillGray(0);
  for (let i = 0; i < PRODUCT_COLS.length; i++) {
    const col = PRODUCT_COLS[i];
    if (i > 0) d.line(cx, y, cx, y + hdrH);
    d.text(col.label, cx + 3, y + 5.5, 5.4, 'F2', col.align, col.w - 6);
    cx += col.w;
  }
  return y;
}

function drawAdditionalDataFooter(d, data, yBottomBox = MARGIN) {
  const boxH = 56;
  const y = yBottomBox;
  const leftW = 392;
  const rightW = CONTENT_W - leftW;

  d.setFillGray(0);
  d.text('DADOS ADICIONAIS', MARGIN + 2, y + boxH + 3, 6.0, 'F2');

  d.setStrokeGray(0.15);
  d.setLineWidth(0.7);
  d.rect(MARGIN, y, leftW, boxH, true, false);
  d.rect(MARGIN + leftW, y, rightW, boxH, true, false);

  d.setFillGray(0.28);
  d.text('INFORMACOES COMPLEMENTARES', MARGIN + 4, y + boxH - 8, 4.9, 'F1');
  d.text('RESERVADO AO FISCO', MARGIN + leftW + 4, y + boxH - 8, 4.9, 'F1');

  const extraLines = [];
  if (data.notes) extraLines.push(...wrapText(`Obs.: ${data.notes}`, 98, 2));
  if (data.qrUrl) extraLines.push(...wrapText(`Link QR SEFAZ: ${data.qrUrl}`, 98, 2));
  extraLines.push(
    'Espelho visual em estilo DANFE gerado pelo aplicativo BoaLista com base nos dados lidos da nota fiscal.'
  );
  d.setFillGray(0.12);
  let ty = y + boxH - 17;
  for (let i = 0; i < Math.min(4, extraLines.length); i++) {
    d.text(extraLines[i], MARGIN + 4, ty, 5.6, 'F1');
    ty -= 8.4;
  }

  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const genStr = `${pad(today.getDate())}/${pad(today.getMonth() + 1)}/${today.getFullYear()} ${pad(today.getHours())}:${pad(today.getMinutes())}`;
  d.setFillGray(0);
  d.text('BOALISTA', MARGIN + leftW, y + 31, 9.5, 'F2', 'center', rightW);
  d.setFillGray(0.25);
  d.text('ESPELHO DANFE', MARGIN + leftW, y + 21.5, 6.2, 'F2', 'center', rightW);
  d.text(`GERADO EM ${genStr}`, MARGIN + leftW, y + 11, 5.4, 'F1', 'center', rightW);
}

function paginateInvoiceRows(data) {
  const rowsToRender =
    data.items.length > 0
      ? data.items
      : [
          {
            code: data.accessKey ? data.accessKey.slice(-8) : '-',
            name: `Resumo da Nota Fiscal - ${data.storeName} (${data.itemsCount} item(ns))`,
            unit: 'UN',
            qty: Math.max(1, data.itemsCount || 1),
            unitPrice: data.totalValue,
            total: data.totalValue,
          },
        ];

  const prepared = rowsToRender.map((it) => {
    const descLines = wrapText(it.name, 56, 3);
    const codeLines = wrapText(it.code || '-', 13, 2);
    const maxL = Math.max(descLines.length, codeLines.length, 1);
    const rowH = Math.max(15, 6 + maxL * 8.2);
    return { ...it, descLines, codeLines, rowH };
  });

  // Altura útil estimada para itens na folha 1 (header + canhoto + totais + cabeçalho tabela + rodapé resumo + dados adicionais)
  const firstPageAvail = 468;
  const contPageAvail = 635;

  const pages = [];
  let cursor = 0;
  let pageIndex = 0;
  while (cursor < prepared.length) {
    const avail = pageIndex === 0 ? firstPageAvail : contPageAvail;
    const pageRows = [];
    let used = 0;
    while (cursor < prepared.length) {
      const r = prepared[cursor];
      if (pageRows.length > 0 && used + r.rowH > avail) break;
      pageRows.push(r);
      used += r.rowH;
      cursor++;
    }
    pages.push(pageRows);
    pageIndex++;
  }
  return pages;
}

function renderInvoicePages(data) {
  const rowPages = paginateInvoiceRows(data);
  const totalPages = rowPages.length;
  const streams = [];

  for (let p = 0; p < totalPages; p++) {
    const d = new PdfPageDrawer();
    const isContinuation = p > 0;
    const isLastPage = p === totalPages - 1;

    let y = drawMainDanfeHeader(d, data, p + 1, totalPages, isContinuation);
    y = drawProductsTableHeader(d, y);

    const rows = rowPages[p];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      y -= row.rowH;
      if (i % 2 === 1) {
        d.setFillRgb(0.97, 0.98, 0.99);
        d.rect(MARGIN, y, CONTENT_W, row.rowH, true, true);
      } else {
        d.setStrokeGray(0.25);
        d.setLineWidth(0.45);
        d.rect(MARGIN, y, CONTENT_W, row.rowH, true, false);
      }

      let cx = MARGIN;
      d.setStrokeGray(0.35);
      d.setLineWidth(0.4);
      for (let c = 0; c < PRODUCT_COLS.length; c++) {
        if (c > 0) d.line(cx, y, cx, y + row.rowH);
        cx += PRODUCT_COLS[c].w;
      }

      d.setFillGray(0);
      cx = MARGIN;
      const topTextY = y + row.rowH - 9.8;

      // Código
      for (let l = 0; l < row.codeLines.length; l++) {
        d.text(row.codeLines[l], cx + 3, topTextY - l * 8.0, 6.2, 'F1');
      }
      cx += PRODUCT_COLS[0].w;

      // Descrição
      for (let l = 0; l < row.descLines.length; l++) {
        d.text(row.descLines[l], cx + 3, topTextY - l * 8.0, 6.7, l === 0 ? 'F2' : 'F1');
      }
      cx += PRODUCT_COLS[1].w;

      // UN
      d.text(row.unit, cx + 3, topTextY, 6.5, 'F1', 'center', PRODUCT_COLS[2].w - 6);
      cx += PRODUCT_COLS[2].w;

      // QTD
      d.text(formatQtyBr(row.qty), cx + 3, topTextY, 6.7, 'F1', 'right', PRODUCT_COLS[3].w - 6);
      cx += PRODUCT_COLS[3].w;

      // VL. UNIT.
      d.text(formatMoneyBr(row.unitPrice), cx + 3, topTextY, 6.7, 'F1', 'right', PRODUCT_COLS[4].w - 6);
      cx += PRODUCT_COLS[4].w;

      // VL. TOTAL
      d.text(formatMoneyBr(row.total), cx + 3, topTextY, 6.8, 'F2', 'right', PRODUCT_COLS[5].w - 6);
    }

    if (isLastPage) {
      // Linha de fechamento dos totais da tabela
      const sumRowH = 20;
      y -= sumRowH;
      d.setFillRgb(0.92, 0.96, 0.93);
      d.setStrokeGray(0.15);
      d.setLineWidth(0.7);
      d.rect(MARGIN, y, CONTENT_W, sumRowH, true, true);
      d.setFillGray(0);
      d.text(
        `SUBTOTAL: R$ ${formatMoneyBr(data.subtotalValue)}   |   DESCONTO: R$ ${formatMoneyBr(data.discountValue)}   |   ITENS: ${data.itemsCount}`,
        MARGIN + 5,
        y + 7,
        6.6,
        'F1'
      );
      d.text(
        `VALOR A PAGAR: R$ ${formatMoneyBr(data.totalValue)}`,
        MARGIN + 340,
        y + 6.5,
        8.4,
        'F2',
        'right',
        CONTENT_W - 345
      );

      drawAdditionalDataFooter(d, data, MARGIN);
    } else {
      d.setFillGray(0.35);
      d.text(`Continua na folha ${p + 2} / ${totalPages}...`, MARGIN, MARGIN + 8, 6.5, 'F1', 'right', CONTENT_W);
    }

    streams.push(d.toStream());
  }

  return streams;
}

function assemblePdfDocument(pageStreams) {
  // Objetos: 1=Catalog, 2=Pages, 3=F1, 4=F2, 5=F3, depois pares (Page, Content)
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  addObj(''); // placeholder 1: Catalog
  addObj(''); // placeholder 2: Pages
  const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');

  const pageIds = [];
  for (const stream of pageStreams) {
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF\n`;
  return pdf;
}

/**
 * Gera um PDF 1.4 em Base64 no formato DANFE (espelho A4 estilo NF-e/NFC-e) para 1 ou mais notas fiscais.
 */
export function generateDanfePdfBase64(invoices = [], filenamePrefix = 'danfe_boalista') {
  const list = Array.isArray(invoices) ? invoices : [];
  const allStreams = [];
  let sumTotal = 0;

  for (const inv of list) {
    const data = resolveInvoiceData(inv);
    sumTotal += data.totalValue;
    const streams = renderInvoicePages(data);
    allStreams.push(...streams);
  }

  if (allStreams.length === 0) {
    const d = new PdfPageDrawer();
    d.setFillGray(0);
    d.text('DANFE - Nenhuma nota fiscal selecionada', MARGIN, PAGE_H - 80, 12, 'F2');
    allStreams.push(d.toStream());
  }

  const pdfString = assemblePdfDocument(allStreams);
  const bytes = asciiToBytes(pdfString);
  return {
    base64: bytesToBase64(bytes),
    filename: buildSafePdfFilename(filenamePrefix),
    pageCount: allStreams.length,
    totalRows: list.length,
    totalValue: Number(sumTotal.toFixed(2)),
  };
}
