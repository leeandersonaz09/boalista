/**
 * Serviço de leitura, decodificação e enriquecimento de Notas Fiscais Eletrônicas brasileiras
 * (NFC-e modelo 65, NF-e modelo 55, CF-e SAT modelo 59) por QR Code ou Código de Barras (44 dígitos).
 */

import { inferStoreGroupId, normalizeBrazilianState } from './locationService';
import { normalizeText } from './catalogEngine';

export const UF_CODE_MAP = {
  '11': 'RO',
  '12': 'AC',
  '13': 'AM',
  '14': 'RR',
  '15': 'PA',
  '16': 'AP',
  '17': 'TO',
  '21': 'MA',
  '22': 'PI',
  '23': 'CE',
  '24': 'RN',
  '25': 'PB',
  '26': 'PE',
  '27': 'AL',
  '28': 'SE',
  '29': 'BA',
  '31': 'MG',
  '32': 'ES',
  '33': 'RJ',
  '35': 'SP',
  '41': 'PR',
  '42': 'SC',
  '43': 'RS',
  '50': 'MS',
  '51': 'MT',
  '52': 'GO',
  '53': 'DF',
};

const MODEL_LABELS = {
  '65': 'NFC-e',
  '55': 'NF-e',
  '59': 'CF-e SAT',
};

const NAMED_HTML_ENTITIES = {
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lt: '<',
  gt: '>',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  agrave: 'à',
  egrave: 'è',
  igrave: 'ì',
  ograve: 'ò',
  ugrave: 'ù',
  atilde: 'ã',
  otilde: 'õ',
  ntilde: 'ñ',
  acirc: 'â',
  ecirc: 'ê',
  icirc: 'î',
  ocirc: 'ô',
  ucirc: 'û',
  ccedil: 'ç',
  uuml: 'ü',
};

function decodeHtmlText(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => {
      const lower = name.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)) {
        const ch = NAMED_HTML_ENTITIES[lower];
        return name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase()
          ? ch.toUpperCase()
          : ch;
      }
      return full;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBrDecimal(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const stripped = decodeHtmlText(raw);
  if (!stripped) return null;
  const tokens = stripped.match(/\d[\d.,]*/g);
  if (!tokens || tokens.length === 0) return null;
  const s = tokens[tokens.length - 1].replace(/[.,]+$/g, '').trim();
  if (!s) return null;

  let normalized = s;
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    normalized = s.replace(',', '.');
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, '');
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function formatCnpj(cnpj14) {
  const d = String(cnpj14 || '').replace(/\D/g, '');
  if (d.length !== 14) return d;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
}

export function formatAccessKey(key44) {
  const d = String(key44 || '').replace(/\D/g, '');
  if (d.length !== 44) return d;
  return d.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/**
 * Valida o dígito verificador da chave de acesso de 44 dígitos (Módulo 11 oficial SEFAZ).
 */
export function validateAccessKeyMod11(key44) {
  const clean = String(key44 || '').replace(/\D/g, '');
  if (clean.length !== 44) return false;

  let sum = 0;
  let weight = 2;
  for (let i = 42; i >= 0; i--) {
    sum += Number(clean[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const remainder = sum % 11;
  const expectedDv = remainder < 2 ? 0 : 11 - remainder;
  return Number(clean[43]) === expectedDv;
}

/**
 * Decodifica os campos estruturados da chave de acesso de 44 dígitos.
 */
export function parseAccessKey44(key44) {
  const clean = String(key44 || '').replace(/\D/g, '');
  if (clean.length !== 44) return null;

  const ufCode = clean.slice(0, 2);
  const yy = clean.slice(2, 4);
  const mm = clean.slice(4, 6);
  const cnpj = clean.slice(6, 20);
  const modelCode = clean.slice(20, 22);
  const series = String(parseInt(clean.slice(22, 25), 10) || 0);
  const number = String(parseInt(clean.slice(25, 34), 10) || clean.slice(25, 34));
  const emissionType = clean.slice(34, 35);

  return {
    accessKey: clean,
    ufCode,
    state: UF_CODE_MAP[ufCode] || '',
    yearMonth: `${mm}/20${yy}`,
    yy,
    mm,
    cnpj,
    cnpjFormatted: formatCnpj(cnpj),
    modelCode,
    modelLabel: MODEL_LABELS[modelCode] || `Modelo ${modelCode}`,
    series,
    number,
    emissionType,
    validChecksum: validateAccessKeyMod11(clean),
  };
}

function getQueryParam(urlStr, paramName) {
  const re = new RegExp(`[?&]${paramName}=([^&#]+)`, 'i');
  const m = String(urlStr || '').match(re);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, ' '));
  } catch (e) {
    return m[1];
  }
}

function parseIsoOrCompactDateTime(raw) {
  let s = String(raw || '').trim();
  // QR Code v1 da SEFAZ às vezes traz dhEmi codificado em hexadecimal ASCII
  if (/^[0-9a-fA-F]{20,}$/.test(s) && s.length % 2 === 0) {
    let decodedHex = '';
    for (let i = 0; i < s.length; i += 2) {
      decodedHex += String.fromCharCode(parseInt(s.slice(i, i + 2), 16));
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(decodedHex)) {
      s = decodedHex.trim();
    }
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)/);
  if (iso) {
    return { issueDate: `${iso[3]}/${iso[2]}/${iso[1]}`, issueTime: iso[4] };
  }
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (compact) {
    return {
      issueDate: `${compact[3]}/${compact[2]}/${compact[1]}`,
      issueTime: `${compact[4]}:${compact[5]}:${compact[6]}`,
    };
  }
  return { issueDate: null, issueTime: null };
}

export function normalizePaymentMethod(raw) {
  const s = normalizeText(raw);
  if (!s || s === 'nao informado') return 'Pix';
  if (s === '17' || s.includes('pix') || s.includes('instant')) return 'Pix';
  if (s === '03' || s.includes('credito')) return 'Cartão Crédito';
  if (s === '04' || s.includes('debito')) return 'Cartão Débito';
  if (s === '01' || s.includes('dinheiro')) return 'Dinheiro';
  if (s === '10' || s === '11' || s.includes('vale') || s.includes('alimenta') || s.includes('refei')) {
    return 'Vale Alimentação';
  }
  return String(raw).trim();
}

export function nowTimeBR() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Faz o parse universal do conteúdo lido por QR Code (NFC-e v1/v2, SAT CF-e) ou Código de Barras (44 dígitos).
 */
export function parseInvoiceCodeInput(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return { ok: false, error: 'Leitura vazia. Aponte para o QR Code ou código de barras da nota.' };
  }

  let accessKey = null;
  let qrUrl = null;
  let totalValue = null;
  let issueDate = null;
  let issueTime = null;
  let format = 'barcode_44';

  const isUrl = /^https?:\/\//i.test(raw) || raw.includes('?p=') || /chNFe=/i.test(raw);

  if (isUrl) {
    qrUrl = /^https?:\/\//i.test(raw) ? raw : null;
    const pParam = getQueryParam(raw, 'p');
    if (pParam) {
      format = 'nfce_qr_v2';
      const parts = pParam.split('|');
      const candKey = String(parts[0] || '').replace(/\D/g, '');
      if (candKey.length === 44) {
        accessKey = candKey;
      }
      // Contingência NFC-e v2.00 offline embute dia (idx 3) e valor vNF (idx 4) antes do hash
      if (parts.length >= 7) {
        const val = parseBrDecimal(parts[4]);
        if (val !== null && val > 0) totalValue = val;
        const parsedKey = accessKey ? parseAccessKey44(accessKey) : null;
        if (parsedKey && /^\d{2}$/.test(String(parts[3] || ''))) {
          issueDate = `${parts[3]}/${parsedKey.mm}/20${parsedKey.yy}`;
        }
      }
    }

    const chNFe = getQueryParam(raw, 'chNFe');
    if (!accessKey && chNFe) {
      format = 'nfce_qr_v1';
      const candKey = chNFe.replace(/\D/g, '');
      if (candKey.length === 44) accessKey = candKey;
      const vNF = parseBrDecimal(getQueryParam(raw, 'vNF'));
      if (vNF !== null && vNF > 0) totalValue = vNF;
      const dhEmi = getQueryParam(raw, 'dhEmi');
      if (dhEmi) {
        const dt = parseIsoOrCompactDateTime(dhEmi);
        if (dt.issueDate) issueDate = dt.issueDate;
        if (dt.issueTime) issueTime = dt.issueTime;
      }
    }
  } else if (raw.includes('|')) {
    const parts = raw.split('|');
    const candKey = String(parts[0] || '').replace(/\D/g, '');
    if (candKey.length === 44) {
      format = 'sat_cfe_qr';
      accessKey = candKey;
      const dt = parseIsoOrCompactDateTime(parts[1]);
      if (dt.issueDate) issueDate = dt.issueDate;
      if (dt.issueTime) issueTime = dt.issueTime;
      const val = parseBrDecimal(parts[2]);
      if (val !== null && val > 0) totalValue = val;
    }
  }

  if (!accessKey) {
    const keyMatch = raw.replace(/[\s.-]/g, '').match(/\d{44}/);
    if (keyMatch) {
      accessKey = keyMatch[0];
      if (!isUrl) format = 'barcode_44';
    }
  }

  if (!accessKey) {
    return {
      ok: false,
      error: 'Não foi encontrada uma chave fiscal válida de 44 dígitos neste QR Code ou código de barras.',
    };
  }

  const parsedKey = parseAccessKey44(accessKey);
  return {
    ok: true,
    accessKey,
    qrUrl,
    parsedKey,
    totalValue,
    issueDate,
    issueTime,
    format,
  };
}

/**
 * Parser do HTML dos portais SEFAZ NFC-e nos 3 leiautes oficiais (BA e demais UFs):
 * 1) Mobile XSLT (nfce.xsl: #u20/.txtTopo, #tabResult, #Item + N, .totalNumb)
 * 2) DANFE Desktop (NFCEC_consulta_danfe.aspx / sefaz_nfce.css: .NFCCabecalho, .NFCDetalhe_Item)
 * 3) Visão em Abas (nfe.xsl + ProdutosServicos.xsl + Totais.xsl: <table class="toggle">)
 */
export function parseSefazNfceHtml(html) {
  const text = String(html || '');
  if (!text) return { ok: false, blocked: false };

  const hasCaptcha = /(?:g-recaptcha|hcaptcha|cf-turnstile|recaptcha\/api|validar\s+captcha|antirobo|NFCEC_anti_robo|txt_cod_antirobo|img_captcha|c(?:o|ó|&oacute;|\uFFFD)digo\s+impresso\s+ao\s+lado)/i.test(text);
  const hasContent =
    text.includes('tabResult') ||
    text.includes('txtTopo') ||
    text.includes('totalNumb') ||
    text.includes('NFCDetalhe_Item') ||
    text.includes('NFCCabecalho') ||
    text.includes('fixo-prod-serv-descricao') ||
    text.includes('linhaShade') ||
    /Valor\s+Total\s+da\s+(?:NFe|NFC-?e|Nota\s+Fiscal)/i.test(text) ||
    (/Valor\s+Prod\.?/i.test(text) && /Valor\s+Unit\.?/i.test(text)) ||
    (/Dados\s+da\s+NF-?e/i.test(text) && /Valor\s+total/i.test(text));

  if (hasCaptcha && !hasContent) {
    return { ok: false, blocked: true, reason: 'CAPTCHA exigido pelo portal SEFAZ' };
  }

  if (!hasContent) {
    const infoSpan = text.match(/<span[^>]*id=["']lblInformacao["'][^>]*>([\s\S]*?)<\/span>/i);
    if (infoSpan) {
      const msg = decodeHtmlText(infoSpan[1]);
      if (msg) {
        return { ok: false, blocked: false, sefazError: msg };
      }
    }
    const errMatch =
      text.match(/\[QRCode[^\]]*\][^<]{3,140}/i) ||
      text.match(/Hash\s+QR\s*Code\s+inv[aá\uFFFD]lido[^<]{0,60}/i) ||
      text.match(/Par[aâ\uFFFD]metros\s+essenciais\s+ausentes[^<]{0,60}/i) ||
      text.match(/NFC-?e\s+n[aã\uFFFD]o\s+encontrada[^<]{0,60}/i);
    if (errMatch) {
      return { ok: false, blocked: false, sefazError: decodeHtmlText(errMatch[0]) };
    }
  }

  // 1) Estabelecimento
  const storeMatch =
    text.match(/<div[^>]*id=["']u20["'][^>]*>([\s\S]*?)<\/div>/i) ||
    text.match(/<div[^>]*class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
    text.match(/class=["'][^"']*NFCCabecalho_Titulo[^"']*["'][^>]*>([\s\S]*?)<\/(?:td|div|span|b|strong)>/i) ||
    text.match(/<label>\s*Nome\s*\/\s*Raz.{1,3}o\s*Social\s*<\/label>\s*<(?:span|p)[^>]*class=["'][^"']*(?:linha|multiline)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|p)>/i) ||
    text.match(/Emitente[\s\S]{0,420}?Nome\s*\/\s*Raz.{1,3}o\s*Social[\s\S]{0,140}?<(?:span|p|td)[^>]*>([\s\S]*?)<\/(?:span|p|td)>/i) ||
    text.match(/<label>\s*Nome\s+Fantasia\s*<\/label>\s*<(?:span|p)[^>]*>([\s\S]*?)<\/(?:span|p)>/i);
  const storeNameRaw = storeMatch ? decodeHtmlText(storeMatch[1]) : null;
  const storeName = storeNameRaw && !/^Dados\s+d[aeo]\s+/i.test(storeNameRaw) ? storeNameRaw : null;

  const cnpjMatch =
    text.match(/CNPJ\s*:?\s*([\d./-]{14,18})/i) ||
    text.match(/<label>\s*CNPJ\s*<\/label>\s*<span[^>]*class=["'][^"']*linha[^"']*["'][^>]*>([\d./-]{14,18})<\/span>/i);
  const cnpj = cnpjMatch ? cnpjMatch[1].replace(/\D/g, '') : null;

  const dateMatch =
    text.match(/<strong>\s*Emiss.{1,3}o:\s*<\/strong>\s*[\s\S]{0,80}?(\d{2}\/\d{2}\/\d{4})\s+(?:[àa\uFFFD]s\s+)?(\d{2}:\d{2}(?::\d{2})?)/i) ||
    text.match(/Emiss.{1,3}o:\s*[\s\S]{0,80}?(\d{2}\/\d{2}\/\d{4})\s+(?:[àa\uFFFD]s\s+)?(\d{2}:\d{2}(?::\d{2})?)/i) ||
    text.match(/Data\s+de\s+Emiss.{1,3}o[\s\S]{0,120}?(\d{2}\/\d{2}\/\d{4})(?:\s+[àa\uFFFD]s\s+|\s+|<[^>]+>)*(\d{2}:\d{2}(?::\d{2})?)?/i) ||
    text.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}:\d{2})/);
  const issueDate = dateMatch ? dateMatch[1] : null;
  const issueTime = dateMatch && dateMatch[2] ? dateMatch[2] : null;

  // 2) Valor total e descontos
  const totalPayMatch =
    text.match(/Valor\s+a\s+pagar[\s\S]{0,240}?totalNumb[^>]*>([\s\S]*?)<\/span>/i) ||
    text.match(/class=["'][^"']*totalNumb[^"']*txtMax[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) ||
    text.match(/Valor\s+Total\s+da\s+(?:NFe|NFC-?e|Nota\s+Fiscal)[\s\S]{0,180}?<span[^>]*>([\s\S]*?)<\/span>/i) ||
    text.match(/Valor\s+a\s+pagar\s*R?\$?:?[\s\S]{0,140}?<(?:td|span|b|strong|div)[^>]*>\s*R?\$?\s*([\d.,]+)\s*<\//i) ||
    text.match(/Valor\s+total\s*R?\$?:?[\s\S]{0,180}?totalNumb[^>]*>([\s\S]*?)<\/span>/i) ||
    text.match(/Valor\s+(?:a\s+pagar|Total)\s*R?\$?:?\s*<\/(?:td|th|label|span|strong|b)>[\s\S]{0,140}?>\s*R?\$?\s*([\d.,]+)\s*</i) ||
    text.match(/Valor\s+total\s*<\/(?:td|th|label|span|strong|b)>[\s\S]{0,120}?<(?:td|span|p)[^>]*>\s*R?\$?\s*([\d.,]+)\s*<\/(?:td|span|p)>/i) ||
    text.match(/Valor\s+Total\s+dos\s+Produtos[\s\S]{0,180}?<span[^>]*>([\s\S]*?)<\/span>/i);
  let totalValue = totalPayMatch ? parseBrDecimal(totalPayMatch[1]) : null;

  const discMatch =
    text.match(/Descontos[\s\S]{0,180}?totalNumb[^>]*>([\s\S]*?)<\/span>/i) ||
    text.match(/Valor\s+Total\s+dos\s+Descontos[\s\S]{0,180}?<span[^>]*class=["'][^"']*linha[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) ||
    text.match(/Descontos\s*R?\$?:?\s*<\/(?:td|th|label|span|strong|b)>[\s\S]{0,100}?>\s*R?\$?\s*([\d.,]+)\s*</i);
  const discountValue = discMatch ? (parseBrDecimal(discMatch[1]) ?? 0) : 0;

  const payMatch =
    text.match(/Forma\s+de\s+pagamento[\s\S]{0,420}?<label[^>]*class=["'][^"']*tx[^"']*["'][^>]*>([\s\S]*?)<\/label>/i) ||
    text.match(/Dinheiro|Pix|Cart[aã\uFFFD]o\s+de\s+Cr[eé\uFFFD]dito|Cart[aã\uFFFD]o\s+de\s+D[eé\uFFFD]bito|Vale\s+Alimenta[cç\uFFFD][aã\uFFFD]o/i);
  const paymentRaw = payMatch ? decodeHtmlText(payMatch[1] || payMatch[0]) : null;
  const paymentMethod = paymentRaw ? normalizePaymentMethod(paymentRaw) : null;

  const itemsCountMatch =
    text.match(/Qtd\.?\s*total\s*de\s*itens[\s\S]{0,160}?totalNumb[^>]*>(\d+)<\/span>/i) ||
    text.match(/Qtd\.?\s*Total\s*de\s*Itens[\s\S]{0,120}?>(\d+)</i);

  const items = [];

  const parseMobileRow = (rowHtml) => {
    const nameM = rowHtml.match(/class=["'][^"']*txtTit2?[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    if (!nameM) return null;
    const name = decodeHtmlText(nameM[1]);
    if (!name) return null;
    const codeM = rowHtml.match(/class=["'][^"']*RCod[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const qtyM = rowHtml.match(/class=["'][^"']*Rqtd[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const unitM = rowHtml.match(/class=["'][^"']*RUN[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const unitPriceM = rowHtml.match(/class=["'][^"']*RvlUnit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const totalItemM = rowHtml.match(/class=["'][^"']*valor[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

    const codeClean = codeM
      ? decodeHtmlText(codeM[1]).replace(/c(?:o|ó|&oacute;|\uFFFD)d(?:igo)?\s*:?/gi, '').replace(/[()]/g, '').trim()
      : '';
    const qty = qtyM ? (parseBrDecimal(qtyM[1]) ?? 1) : 1;
    const unitRaw = unitM ? decodeHtmlText(unitM[1]).replace(/^UN\s*:?\s*/i, '').trim() : '';
    const unit = unitRaw || 'UN';
    const unitPrice = unitPriceM ? (parseBrDecimal(unitPriceM[1]) ?? 0) : 0;
    const totalItem = totalItemM
      ? (parseBrDecimal(totalItemM[1]) ?? Number((qty * unitPrice).toFixed(2)))
      : Number((qty * unitPrice).toFixed(2));

    return {
      name,
      code: codeClean,
      qty,
      unit,
      unitPrice: unitPrice > 0 ? unitPrice : qty > 0 ? Number((totalItem / qty).toFixed(2)) : totalItem,
      total: totalItem,
    };
  };

  // Layout A: Mobile XSLT (tr id="Item + N")
  const rowRegex = /<tr[^>]*id=["']Item[\s+]*\d+["'][^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRegex.exec(text)) !== null) {
    const parsedItem = parseMobileRow(m[1]);
    if (parsedItem) items.push(parsedItem);
  }

  // Fallback Layout A: qualquer <tr> dentro de <table id="tabResult"> contendo txtTit
  if (items.length === 0) {
    const tabResultM = text.match(/<table[^>]*id=["']tabResult["'][^>]*>([\s\S]*?)<\/table>/i);
    if (tabResultM) {
      const trs = tabResultM[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
      for (const tr of trs) {
        if (!/txtTit/i.test(tr[1])) continue;
        const parsedItem = parseMobileRow(tr[1]);
        if (parsedItem) items.push(parsedItem);
      }
    }
  }

  // Layout B: ProdutosServicos.xsl (Abas NFe/NFCe: <table class="toggle"> + <table class="toggable">)
  if (items.length === 0 && text.includes('fixo-prod-serv-descricao')) {
    const abasRegex =
      /<table[^>]*class=["'][^"']*toggle[^"']*["'][^>]*>([\s\S]*?)<\/table>(?:\s*<table[^>]*class=["'][^"']*toggable[^"']*["'][^>]*>([\s\S]*?)<\/table>|\s*<div[^>]*id=["']table-\d+["'][\s\S]*?<\/div>)?/gi;
    while ((m = abasRegex.exec(text)) !== null) {
      const block = m[1];
      const detailBlock = m[2] || '';
      const descM = block.match(/fixo-prod-serv-descricao[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      if (!descM) continue;
      const qM = block.match(/fixo-prod-serv-qtd[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      const uM = block.match(/fixo-prod-serv-uc[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      const vM = block.match(/fixo-prod-serv-vb[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);

      const eanM = detailBlock.match(/C.{1,3}digo\s+EAN\s+Comercial\s*<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/i);
      const cProdM = detailBlock.match(/C.{1,3}digo\s+do\s+Produto\s*<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/i);
      const vUnM = detailBlock.match(/Valor\s+unit.{1,3}rio\s+de\s+comercializa.{1,4}o\s*<\/label>\s*<span[^>]*>([\s\S]*?)<\/span>/i);

      const eanRaw = eanM ? decodeHtmlText(eanM[1]).trim() : '';
      const cProdRaw = cProdM ? decodeHtmlText(cProdM[1]).trim() : '';
      const code = eanRaw && !/^sem\s*gtin$/i.test(eanRaw) ? eanRaw : cProdRaw;

      const qty = qM ? (parseBrDecimal(qM[1]) ?? 1) : 1;
      const totalItem = vM ? (parseBrDecimal(vM[1]) ?? 0) : 0;
      const unitPriceParsed = vUnM ? parseBrDecimal(vUnM[1]) : null;
      const unit = uM ? decodeHtmlText(uM[1]) || 'UN' : 'UN';
      items.push({
        name: decodeHtmlText(descM[1]),
        code,
        qty,
        unit,
        unitPrice:
          unitPriceParsed !== null && unitPriceParsed > 0
            ? unitPriceParsed
            : qty > 0
              ? Number((totalItem / qty).toFixed(2))
              : totalItem,
        total: totalItem,
      });
    }
  }

  // Layout C: Tabela DANFE Desktop (sefaz_nfce.css / .NFCDetalhe_Item*)
  if (items.length === 0 && text.includes('NFCDetalhe_Item')) {
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    while ((m = trRegex.exec(text)) !== null) {
      const rowHtml = m[1];
      if (!rowHtml.includes('NFCDetalhe_Item')) continue;
      const tds = Array.from(rowHtml.matchAll(/<td[^>]*class=["'][^"']*NFCDetalhe_Item[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi))
        .map((x) => decodeHtmlText(x[1]))
        .filter((x) => x.length > 0);
      if (tds.length < 4) continue;

      const isHeaderRow = tds.some((c) => /^(?:c[oó\uFFFD]d(?:igo)?|descri[cç\uFFFD][aã\uFFFD]o|qtde?\.?|vl\.?\s*unit\.?|vl\.?\s*total)/i.test(c));
      if (isHeaderRow) continue;

      const nameCell = tds.find((c) => /[A-Za-zÀ-ÿ]{3,}/.test(c) && !/^(UN|KG|PC|CX|LT|L|G|ML|R\$)$/i.test(c) && !/^R\$\s*[\d.,]+$/i.test(c));
      if (!nameCell) continue;

      const unitCell = tds.find((c) => /^(UN|KG|PC|CX|LT|L|G|ML)$/i.test(c)) || 'UN';
      let codeCell = '';
      const numericCells = [];

      for (let i = 0; i < tds.length; i++) {
        const cell = tds[i];
        if (cell === nameCell || cell === unitCell) continue;
        if (!codeCell && tds.length >= 5 && /^\d{4,14}$/.test(cell) && i <= 1) {
          codeCell = cell;
          continue;
        }
        if (/^(?:R\$\s*)?\d[\d.,]*$/i.test(cell)) {
          const val = parseBrDecimal(cell);
          if (val !== null) numericCells.push(val);
        }
      }

      if (numericCells.length >= 1) {
        const totalItem = numericCells[numericCells.length - 1] || 0;
        const unitPrice = numericCells.length >= 2 ? numericCells[numericCells.length - 2] : totalItem;
        const qty = numericCells.length >= 3 ? numericCells[numericCells.length - 3] || 1 : 1;
        items.push({
          name: nameCell,
          code: codeCell,
          qty,
          unit: unitCell,
          unitPrice: unitPrice > 0 ? unitPrice : qty > 0 ? Number((totalItem / qty).toFixed(2)) : totalItem,
          total: totalItem,
        });
      }
    }
  }

  // Layout D: Portal Nacional NF-e Resumida / SEFAZ-BA nfenc Resumida (produtos com Valor Unit. & Valor Prod.)
  let maskedItems = false;
  let maskedCount = 0;
  if (items.length === 0 && /Valor\s+Unit\.?/i.test(text) && /Valor\s+Prod\.?/i.test(text)) {
    const tableMatches = text.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi);
    for (const tm of tableMatches) {
      const tableHtml = tm[1];
      if (!/Valor\s+Unit\.?/i.test(tableHtml) || !/Valor\s+Prod\.?/i.test(tableHtml)) continue;
      const parsedRows = [];
      let maskedRows = 0;
      const trs = tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
      for (const tr of trs) {
        const rowHtml = tr[1];
        if (/<th\b/i.test(rowHtml)) continue;
        const cells = Array.from(rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi))
          .map((c) => decodeHtmlText(c[1]))
          .filter((c) => c.length > 0);
        if (cells.length < 5) continue;
        if (/^Valor\s+total/i.test(cells[0])) {
          const tVal = parseBrDecimal(cells[cells.length - 1]);
          if (tVal !== null && tVal > 0 && !(totalValue > 0)) totalValue = tVal;
          continue;
        }
        const hasIndex = cells.length >= 6 && /^\d{1,4}$/.test(cells[0]);
        const desc = hasIndex ? cells[1] : cells[0];
        const qty = parseBrDecimal(hasIndex ? cells[2] : cells[1]) ?? 1;
        const unit = (hasIndex ? cells[3] : cells[2]) || 'UN';
        const unitPrice = parseBrDecimal(hasIndex ? cells[4] : cells[3]) ?? 0;
        const totalItem = parseBrDecimal(hasIndex ? cells[5] : cells[4]) ?? Number((qty * unitPrice).toFixed(2));
        if (!desc) continue;

        const isMasked = /^[A-Za-z0-9À-ÿ]{1,2}\.{2,3}$|^[A-Za-z0-9À-ÿ]\*{2,}$/.test(desc.trim());
        if (isMasked) maskedRows++;
        parsedRows.push({
          name: desc,
          code: '',
          qty,
          unit: unit.toUpperCase(),
          unitPrice: unitPrice > 0 ? unitPrice : qty > 0 ? Number((totalItem / qty).toFixed(2)) : totalItem,
          total: totalItem,
        });
      }
      if (parsedRows.length > 0) {
        if (maskedRows > 0 && maskedRows >= Math.ceil(parsedRows.length * 0.5)) {
          maskedItems = true;
          maskedCount = parsedRows.length;
        } else {
          items.push(...parsedRows);
        }
        break;
      }
    }
  }

  if ((totalValue === null || totalValue === 0) && items.length > 0) {
    const sumItems = items.reduce((acc, it) => acc + (Number(it.total) || Number(it.qty) * Number(it.unitPrice) || 0), 0);
    if (sumItems > 0) {
      totalValue = Number(sumItems.toFixed(2));
    }
  }

  const parsedCount = Math.max(
    itemsCountMatch ? parseInt(itemsCountMatch[1], 10) : 0,
    items.length,
    maskedCount
  );
  const computedSub = totalValue !== null && discountValue ? Number((totalValue + discountValue).toFixed(2)) : totalValue;

  if (!storeName && totalValue === null && items.length === 0 && !maskedItems) {
    return { ok: false, blocked: hasCaptcha };
  }

  return {
    ok: true,
    blocked: false,
    maskedItems,
    storeName,
    cnpj,
    issueDate,
    issueTime,
    totalValue,
    subtotalValue: computedSub,
    discountValue: discountValue || 0,
    paymentMethod,
    items,
    itemsCount: parsedCount,
  };
}

const UF_NFCE_PORTAL_MAP = {
  BA: 'http://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_chave_acesso.aspx',
  SP: 'https://www.nfce.fazenda.sp.gov.br/NFCeConsultaPublica/Paginas/ConsultaPublica.aspx',
  RJ: 'https://consultadfe.fazenda.rj.gov.br/consultaDFe/paginas/consultaChaveAcesso.faces',
  RS: 'https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx',
  MG: 'https://portalsped.fazenda.mg.gov.br/portalnfce',
  PR: 'http://www.fazenda.pr.gov.br/nfce/consulta',
  SC: 'https://sat.sef.sc.gov.br/nfce/consulta',
  PE: 'https://nfce.sefaz.pe.gov.br/nfce/consulta',
  CE: 'https://consultapublica.sefaz.ce.gov.br/nfce/consultar',
  SE: 'http://www.nfce.se.gov.br/portal/portalNoticias.jsp',
  GO: 'https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe',
  DF: 'https://www.fazenda.df.gov.br/nfce/consulta',
  ES: 'https://app.sefaz.es.gov.br/ConsultaNFCe',
  MT: 'https://www.sefaz.mt.gov.br/nfce/consultanfce',
  MS: 'https://www.dfe.ms.gov.br/nfce/consulta',
  AM: 'https://sistemas.sefaz.am.gov.br/nfceweb/formConsulta.do',
  PA: 'https://appnfc.sefa.pa.gov.br/portal/view/consultas/nfce/consultanfce.seam',
  MA: 'https://www.nfce.sefaz.ma.gov.br/portal/consultaNFe.do?method=preFilterCupom',
  RN: 'https://nfce.set.rn.gov.br/consultarNFCe.aspx',
  PB: 'https://www.sefaz.pb.gov.br/nfce',
  AL: 'https://nfce.sefaz.al.gov.br/consultaNFCe.htm',
};

const NFE_BA_PORTAL_URL =
  'http://nfe.sefaz.ba.gov.br/servicos/nfenc/Modulos/Geral/NFENC_consulta_chave_acesso.aspx';

const NFE_NATIONAL_PORTAL_URL =
  'https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx?tipoConsulta=resumo&tipoConteudo=7PhJ+gAVw2g=';

function rewriteSefazBaHttpsToHttp(url) {
  const s = String(url || '').trim();
  if (!s) return s;
  if (/^https:\/\/(?:h?nfe\.sefaz\.ba\.gov\.br)/i.test(s)) {
    return s.replace(/^https:\/\//i, 'http://');
  }
  if (/^https?:\/\/www\.sefaz\.ba\.gov\.br/i.test(s) && /[?&]p=/i.test(s)) {
    const rawP = getQueryParam(s, 'p');
    if (rawP) {
      return `http://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p=${encodeURIComponent(rawP)}`;
    }
  }
  return s;
}

export function buildSefazLookupUrl(accessKey = '', qrUrl = '', state = '') {
  const cleanQr = String(qrUrl || '').trim();
  if (cleanQr) {
    return rewriteSefazBaHttpsToHttp(cleanQr);
  }
  const cleanKey = String(accessKey || '').replace(/\D/g, '');
  if (cleanKey.length === 44) {
    const ufCode = cleanKey.slice(0, 2);
    const modelCode = cleanKey.slice(20, 22);
    if (modelCode === '55') {
      if (ufCode === '29') {
        return NFE_BA_PORTAL_URL;
      }
      return NFE_NATIONAL_PORTAL_URL;
    }
    if (ufCode === '29') {
      return UF_NFCE_PORTAL_MAP.BA;
    }
    const uf = UF_CODE_MAP[ufCode] || String(state || '').toUpperCase();
    if (uf && UF_NFCE_PORTAL_MAP[uf]) {
      return UF_NFCE_PORTAL_MAP[uf];
    }
  }
  const ufFallback = String(state || '').toUpperCase();
  if (ufFallback === 'BA') {
    return UF_NFCE_PORTAL_MAP.BA;
  }
  if (ufFallback && UF_NFCE_PORTAL_MAP[ufFallback]) {
    return UF_NFCE_PORTAL_MAP[ufFallback];
  }
  return NFE_NATIONAL_PORTAL_URL;
}

function captureSetCookies(resp, cookieJar) {
  if (!cookieJar || !resp?.headers) return;
  const rawList = [];
  if (typeof resp.headers.getSetCookie === 'function') {
    rawList.push(...resp.headers.getSetCookie());
  } else {
    const single = resp.headers.get('set-cookie');
    if (single) {
      rawList.push(...String(single).split(/,(?=\s*[^;=,\s]+=[^;,]*)/));
    }
  }
  for (const cookieStr of rawList) {
    const pair = String(cookieStr || '').split(';')[0]?.trim();
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    if (name) cookieJar.set(name, value);
  }
}

function buildCookieHeader(cookieJar) {
  if (!cookieJar || cookieJar.size === 0) return '';
  return Array.from(cookieJar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function readResponseTextWithCharset(resp) {
  const ct = String(resp?.headers?.get?.('content-type') || '').toLowerCase();
  if ((ct.includes('iso-8859-1') || ct.includes('windows-1252') || ct.includes('latin1')) && typeof resp.arrayBuffer === 'function') {
    try {
      const buf = await resp.arrayBuffer();
      if (typeof TextDecoder !== 'undefined') {
        const enc = ct.includes('windows-1252') ? 'windows-1252' : 'iso-8859-1';
        return new TextDecoder(enc).decode(buf);
      }
      const bytes = new Uint8Array(buf);
      let out = '';
      for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
      return out;
    } catch (e) {
      // fallback para resp.text()
    }
  }
  return resp.text();
}

async function fetchWithTimeout(url, timeoutMs = 7000, accept = 'application/json', cookieJar = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = url;
    for (let hop = 0; hop <= 6; hop++) {
      const headers = {
        Accept: accept,
        'Accept-Language': 'pt-BR,pt;q=0.9',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      };
      const cookieHeader = buildCookieHeader(cookieJar);
      if (cookieHeader) {
        headers.Cookie = cookieHeader;
      }

      const resp = await fetch(currentUrl, {
        method: 'GET',
        credentials: 'include',
        redirect: 'manual',
        signal: controller.signal,
        headers,
      });

      captureSetCookies(resp, cookieJar);

      const isRedirect = resp.status >= 300 && resp.status < 400;
      const location = resp.headers?.get?.('location');
      if (isRedirect && location && hop < 6) {
        const nextRaw = resolveRelativeUrl(currentUrl, location);
        if (!nextRaw) break;
        currentUrl = rewriteSefazBaHttpsToHttp(nextRaw);
        continue;
      }

      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return { text: await readResponseTextWithCharset(resp), finalUrl: resp.url || currentUrl };
    }
    throw new Error('Excesso de redirecionamentos HTTP');
  } finally {
    clearTimeout(timer);
  }
}

function resolveRelativeUrl(baseUrl, rel) {
  const s = String(rel || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  try {
    return new URL(s, baseUrl).toString();
  } catch (e) {
    return null;
  }
}

function buildSefazUrlCandidates(qrUrl) {
  const raw = String(qrUrl || '').trim();
  if (!raw) return [];
  const list = [];
  const rewritten = rewriteSefazBaHttpsToHttp(raw);
  if (rewritten && rewritten !== raw) {
    list.push(rewritten);
  }
  if (/^https:\/\/(?:h?nfe\.sefaz\.ba\.gov\.br)/i.test(raw)) {
    list.push(raw.replace(/^https:\/\//i, 'http://'));
  }
  list.push(raw);
  return Array.from(new Set(list));
}

function extractClientRedirectUrls(html, baseUrl) {
  const found = [];
  const metaMatches = html.matchAll(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"';\s]+)/gi);
  for (const mm of metaMatches) {
    const abs = resolveRelativeUrl(baseUrl, mm[1]);
    if (abs) found.push(rewriteSefazBaHttpsToHttp(abs));
  }
  const jsLocMatches = html.matchAll(/(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/gi);
  for (const jm of jsLocMatches) {
    const candidate = jm[1].trim();
    if (!candidate || candidate.startsWith('#') || candidate.toLowerCase().startsWith('javascript:')) continue;
    const abs = resolveRelativeUrl(baseUrl, candidate);
    if (abs) found.push(rewriteSefazBaHttpsToHttp(abs));
  }
  return Array.from(new Set(found));
}

async function fetchSefazDocumentCascade(qrUrl) {
  const candidates = buildSefazUrlCandidates(qrUrl);
  let bestParsed = null;
  let sawBlocked = false;
  let lastSefazError = null;

  for (const url of candidates) {
    const cookieJar = new Map();
    try {
      const { text: html, finalUrl } = await fetchWithTimeout(
        url,
        8500,
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        cookieJar
      );
      const parsed = parseSefazNfceHtml(html);
      if (parsed.blocked) sawBlocked = true;
      if (parsed.sefazError) lastSefazError = parsed.sefazError;
      if (parsed.ok) {
        bestParsed = parsed;
      }

      // Se a página inicial retornou redirect JS/meta, iframe ou tela intermediária sem itens ainda, consulta na mesma sessão (cookieJar)
      if (!bestParsed || !bestParsed.items?.length || !(bestParsed.totalValue > 0)) {
        const subUrls = new Set();
        for (const rUrl of extractClientRedirectUrls(html, finalUrl)) {
          subUrls.add(rUrl);
        }
        const iframeMatches = html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi);
        for (const im of iframeMatches) {
          const abs = resolveRelativeUrl(finalUrl, im[1]);
          if (abs) subUrls.add(rewriteSefazBaHttpsToHttp(abs));
        }
        if (/sefaz\.ba\.gov\.br/i.test(finalUrl) && !parsed.sefazError && !parsed.blocked) {
          subUrls.add('http://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_danfe.aspx');
          subUrls.add('http://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_abas.aspx');
        }
        for (const sub of subUrls) {
          try {
            const subRes = await fetchWithTimeout(
              sub,
              6500,
              'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              cookieJar
            );
            const subParsed = parseSefazNfceHtml(subRes.text);
            if (subParsed.blocked) sawBlocked = true;
            if (subParsed.sefazError && !lastSefazError) lastSefazError = subParsed.sefazError;
            if (subParsed.ok && (subParsed.items?.length > (bestParsed?.items?.length || 0) || (subParsed.totalValue > 0 && !(bestParsed?.totalValue > 0)))) {
              bestParsed = {
                ...(bestParsed || {}),
                ...subParsed,
                storeName: subParsed.storeName || bestParsed?.storeName,
                cnpj: subParsed.cnpj || bestParsed?.cnpj,
                issueDate: subParsed.issueDate || bestParsed?.issueDate,
                issueTime: subParsed.issueTime || bestParsed?.issueTime,
                paymentMethod: subParsed.paymentMethod || bestParsed?.paymentMethod,
                items: subParsed.items?.length ? subParsed.items : bestParsed?.items || [],
                totalValue: subParsed.totalValue ?? bestParsed?.totalValue ?? null,
              };
            }
          } catch (e) {
            // ignora erro isolado de subpágina
          }
        }
      }

      if (bestParsed?.ok && bestParsed.items?.length > 0 && bestParsed.totalValue > 0) {
        return { parsed: bestParsed, status: 'sefaz_ok', sefazError: null };
      }
    } catch (e) {
      // tenta próximo candidato
    }
  }

  if (bestParsed?.ok) {
    return { parsed: bestParsed, status: 'sefaz_ok', sefazError: null };
  }
  if (lastSefazError) {
    return { parsed: null, status: 'sefaz_error', sefazError: lastSefazError };
  }
  return { parsed: null, status: sawBlocked ? 'sefaz_captcha' : 'sefaz_offline', sefazError: null };
}

/**
 * Consulta gratuita de CNPJ na BrasilAPI para identificar nome fantasia e cidade do emissor da nota.
 */
export async function lookupCnpjPublic(cnpj14) {
  const clean = String(cnpj14 || '').replace(/\D/g, '');
  if (clean.length !== 14) return { ok: false };
  try {
    const { text: raw } = await fetchWithTimeout(`https://brasilapi.com.br/api/cnpj/v1/${clean}`, 7000, 'application/json');
    const data = JSON.parse(raw);
    const storeName = (data?.nome_fantasia || data?.razao_social || '').trim();
    if (!storeName) return { ok: false };
    return {
      ok: true,
      storeName,
      legalName: data.razao_social || storeName,
      city: data.municipio || '',
      state: normalizeBrazilianState(data.uf || ''),
      neighborhood: data.bairro || '',
      street: data.logradouro || '',
    };
  } catch (e) {
    return { ok: false };
  }
}

function inferInvoiceCategory(storeName) {
  const n = String(storeName || '').toLowerCase();
  if (/atacad|assai|assaí|atakarejo|total|mateus|makro|fort|sam'?s/.test(n)) return 'Atacarejo';
  if (/drog|farm|pague\s*menos|raia|pacheco|sao paulo|extrabom/.test(n)) return 'Farmácia';
  if (/posto|combust|ipiranga|shell|petrobras/.test(n)) return 'Combustível';
  if (/mercado|hiper|super|carrefour|extra|pao de acucar|gbarbosa|redemix|perini|novo mix/.test(n)) return 'Supermercado';
  return 'Outros';
}

function todayFormattedBR() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/**
 * Normaliza os metadados básicos da nota fiscal sem inventar itens ou valores fictícios.
 * Quando já existem itens reais extraídos da SEFAZ e o valor total está zerado, soma apenas os itens reais.
 */
export async function enrichInvoiceWithSefazAndCatalog(
  baseInvoice = {},
  userLocation = null,
  localState = null
) {
  const groupId = baseInvoice.groupId && baseInvoice.groupId !== 'outras'
    ? baseInvoice.groupId
    : inferStoreGroupId(baseInvoice.storeName || '');
  const items = Array.isArray(baseInvoice.items) ? [...baseInvoice.items] : [];
  let totalValue = Number(baseInvoice.totalValue) || 0;
  const discountValue = Number(baseInvoice.discountValue) || 0;
  let subtotalValue = Number(baseInvoice.subtotalValue) || totalValue;
  const notes = String(baseInvoice.notes || '').trim();

  if (!(totalValue > 0) && items.length > 0) {
    const sum = items.reduce(
      (acc, it) => acc + (Number(it.total) || Number(it.qty) * Number(it.unitPrice) || 0),
      0
    );
    if (sum > 0) {
      totalValue = Number(sum.toFixed(2));
      subtotalValue = Number((totalValue + discountValue).toFixed(2));
    }
  }

  const issueTime = baseInvoice.issueTime && String(baseInvoice.issueTime).trim()
    ? baseInvoice.issueTime
    : nowTimeBR();

  return {
    ...baseInvoice,
    groupId,
    city: baseInvoice.city || userLocation?.city || '',
    state: baseInvoice.state || userLocation?.state || '',
    model: baseInvoice.model || 'NFC-e',
    issueDate: baseInvoice.issueDate || todayFormattedBR(),
    issueTime,
    paymentMethod: normalizePaymentMethod(baseInvoice.paymentMethod),
    category: baseInvoice.category || inferInvoiceCategory(baseInvoice.storeName),
    items,
    itemsCount: items.length > 0 ? items.length : Number(baseInvoice.itemsCount) || 0,
    totalValue: Number((Number(totalValue) || 0).toFixed(2)),
    subtotalValue: Number((Number(subtotalValue) || Number(totalValue) || 0).toFixed(2)),
    discountValue: Number((Number(discountValue) || 0).toFixed(2)),
    notes,
  };
}

/**
 * Pipeline completo ao escanear um QR Code ou código de barras de nota fiscal:
 * 1) Decodifica chave 44 dígitos + dados embutidos
 * 2) Tenta ler HTML público da SEFAZ se houver QR URL (HTTP + HTTPS + cookieJar + subpáginas DANFE/Abas)
 * 3) Completa nome da loja e cidade via BrasilAPI CNPJ quando necessário
 * 4) Normaliza metadados sem inventar itens/valores quando a SEFAZ exigir CAPTCHA ou falhar
 */
export async function fetchAndEnrichInvoice(rawInput, userLocation = null, localState = null) {
  const decoded = parseInvoiceCodeInput(rawInput);
  if (!decoded.ok) {
    return { ok: false, error: decoded.error };
  }

  const { accessKey, qrUrl, parsedKey } = decoded;
  let sefaz = null;
  let sourceStatus = 'offline_key';
  let sefazError = null;

  if (qrUrl) {
    const cascade = await fetchSefazDocumentCascade(qrUrl);
    sefaz = cascade.parsed;
    sourceStatus = cascade.status;
    sefazError = cascade.sefazError || null;
  }

  let cnpjInfo = null;
  if ((!sefaz?.storeName || !sefaz?.city) && parsedKey?.cnpj) {
    cnpjInfo = await lookupCnpjPublic(parsedKey.cnpj);
    if (cnpjInfo.ok && sourceStatus === 'offline_key') {
      sourceStatus = 'cnpj_only';
    }
  }

  const resolvedStore = sefaz?.storeName || cnpjInfo?.storeName || `CNPJ ${parsedKey.cnpjFormatted}`;
  const groupId = inferStoreGroupId(resolvedStore);

  let invoice = {
    accessKey,
    model: parsedKey.modelLabel,
    number: parsedKey.number,
    series: parsedKey.series,
    storeName: resolvedStore,
    cnpj: sefaz?.cnpj ? formatCnpj(sefaz.cnpj) : parsedKey.cnpjFormatted,
    groupId,
    city: cnpjInfo?.city || userLocation?.city || '',
    state: parsedKey.state || cnpjInfo?.state || userLocation?.state || '',
    issueDate: sefaz?.issueDate || decoded.issueDate || todayFormattedBR(),
    issueTime: sefaz?.issueTime || decoded.issueTime || nowTimeBR(),
    totalValue: sefaz?.totalValue ?? decoded.totalValue ?? 0,
    subtotalValue: sefaz?.subtotalValue ?? sefaz?.totalValue ?? decoded.totalValue ?? 0,
    discountValue: sefaz?.discountValue ?? 0,
    paymentMethod: normalizePaymentMethod(sefaz?.paymentMethod || 'Pix'),
    category: inferInvoiceCategory(resolvedStore),
    items: sefaz?.items || [],
    itemsCount: sefaz?.itemsCount ?? (sefaz?.items?.length || 0),
    qrUrl: qrUrl || '',
    notes: sefazError ? `SEFAZ: ${sefazError}` : '',
    sourceStatus,
  };

  invoice = await enrichInvoiceWithSefazAndCatalog(invoice, userLocation, localState);

  return {
    ok: true,
    invoice,
    validChecksum: parsedKey.validChecksum,
    sefazError: sefazError || null,
    needsWebViewFallback: Boolean(qrUrl && (!sefaz || !sefaz.items?.length || !(sefaz.totalValue > 0))),
    needsInteractiveSefaz: Boolean(
      sourceStatus === 'sefaz_captcha' ||
      (!qrUrl && accessKey) ||
      (qrUrl && (!sefaz || !sefaz.items?.length))
    ),
    sefazPortalUrl: buildSefazLookupUrl(accessKey, qrUrl, parsedKey?.state),
  };
}
