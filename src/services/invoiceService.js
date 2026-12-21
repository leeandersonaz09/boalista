/**
 * Serviço de leitura, decodificação e enriquecimento de Notas Fiscais Eletrônicas brasileiras
 * (NFC-e modelo 65, NF-e modelo 55, CF-e SAT modelo 59) por QR Code ou Código de Barras (44 dígitos).
 */

import { inferStoreGroupId, normalizeBrazilianState } from './locationService';
import { normalizeText } from './catalogEngine';
import { searchSefazBaPrecoDaHora } from './sefazBaService';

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

function decodeHtmlText(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBrDecimal(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const s = String(raw || '').replace(/[^\d.,]/g, '').trim();
  if (!s) return null;
  const normalized = s.includes(',') && s.includes('.')
    ? s.replace(/\./g, '').replace(',', '.')
    : s.includes(',')
      ? s.replace(',', '.')
      : s;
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

  const hasCaptcha = /(?:g-recaptcha|hcaptcha|cf-turnstile|recaptcha\/api|validar\s+captcha|antirobo|NFCEC_anti_robo)/i.test(text);
  const hasContent =
    text.includes('tabResult') ||
    text.includes('txtTopo') ||
    text.includes('totalNumb') ||
    text.includes('NFCDetalhe_Item') ||
    text.includes('NFCCabecalho') ||
    text.includes('fixo-prod-serv-descricao');
  if (hasCaptcha && !hasContent) {
    return { ok: false, blocked: true, reason: 'CAPTCHA exigido pelo portal SEFAZ' };
  }

  // 1) Estabelecimento
  const storeMatch =
    text.match(/<div[^>]*id=["']u20["'][^>]*>([\s\S]*?)<\/div>/i) ||
    text.match(/<div[^>]*class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
    text.match(/class=["'][^"']*NFCCabecalho_Titulo[^"']*["'][^>]*>([\s\S]*?)<\/(?:td|div|span)>/i) ||
    text.match(/<label>\s*Nome\s*\/\s*Raz[aã]o\s*Social\s*<\/label>\s*<span[^>]*class=["']linha["'][^>]*>([\s\S]*?)<\/span>/i);
  const storeName = storeMatch ? decodeHtmlText(storeMatch[1]) : null;

  const cnpjMatch =
    text.match(/CNPJ\s*:?\s*([\d./-]{14,18})/i) ||
    text.match(/<label>\s*CNPJ\s*<\/label>\s*<span[^>]*class=["']linha["'][^>]*>([\d./-]{14,18})<\/span>/i);
  const cnpj = cnpjMatch ? cnpjMatch[1].replace(/\D/g, '') : null;

  const dateMatch =
    text.match(/Emiss[aã]o:\s*[\s\S]{0,80}?(\d{2}\/\d{2}\/\d{4})\s+(?:[àa]s\s+)?(\d{2}:\d{2}(?::\d{2})?)/i) ||
    text.match(/Data\s+de\s+Emiss[aã]o[\s\S]{0,120}?(\d{2}\/\d{2}\/\d{4})(?:\s+[àa]s\s+|\s+|<[^>]+>)*(\d{2}:\d{2}(?::\d{2})?)?/i) ||
    text.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}:\d{2}:\d{2})/);
  const issueDate = dateMatch ? dateMatch[1] : null;
  const issueTime = dateMatch && dateMatch[2] ? dateMatch[2] : null;

  // 2) Valor total e descontos
  const totalPayMatch =
    text.match(/Valor\s+a\s+pagar[\s\S]{0,220}?totalNumb[^>]*>([\d.,]+)<\/span>/i) ||
    text.match(/totalNumb\s+txtMax[^>]*>([\d.,]+)<\/span>/i) ||
    text.match(/Valor\s+total\s+R\$:[\s\S]{0,180}?totalNumb[^>]*>([\d.,]+)<\/span>/i) ||
    text.match(/Valor\s+Total\s+da\s+Nota\s+Fiscal[\s\S]{0,160}?<span[^>]*class=["']linha["'][^>]*>([\d.,]+)<\/span>/i) ||
    text.match(/Valor\s+(?:a\s+pagar|Total)\s*R?\$?:?\s*<\/(?:td|th|label|span|strong)>[\s\S]{0,120}?>\s*R?\$?\s*([\d.,]+)\s*</i);
  let totalValue = totalPayMatch ? parseBrDecimal(totalPayMatch[1]) : null;

  const discMatch =
    text.match(/Descontos[\s\S]{0,180}?totalNumb[^>]*>([\d.,]+)<\/span>/i) ||
    text.match(/Valor\s+Total\s+dos\s+Descontos[\s\S]{0,160}?<span[^>]*class=["']linha["'][^>]*>([\d.,]+)<\/span>/i) ||
    text.match(/Descontos\s*R?\$?:?\s*<\/(?:td|th|label|span|strong)>[\s\S]{0,100}?>\s*R?\$?\s*([\d.,]+)\s*</i);
  const discountValue = discMatch ? (parseBrDecimal(discMatch[1]) ?? 0) : 0;

  const payMatch =
    text.match(/Forma\s+de\s+pagamento[\s\S]{0,420}?<label[^>]*class=["'][^"']*tx[^"']*["'][^>]*>([\s\S]*?)<\/label>/i) ||
    text.match(/Dinheiro|Pix|Cart[aã]o\s+de\s+Cr[eé]dito|Cart[aã]o\s+de\s+D[eé]bito|Vale\s+Alimenta[cç][aã]o/i);
  const paymentRaw = payMatch ? decodeHtmlText(payMatch[1] || payMatch[0]) : null;
  const paymentMethod = paymentRaw ? normalizePaymentMethod(paymentRaw) : null;

  const itemsCountMatch =
    text.match(/Qtd\.?\s*total\s*de\s*itens[\s\S]{0,160}?totalNumb[^>]*>(\d+)<\/span>/i) ||
    text.match(/Qtd\.?\s*Total\s*de\s*Itens[\s\S]{0,120}?>(\d+)</i);

  const items = [];

  // Layout A: Mobile XSLT (tr id="Item + N")
  const rowRegex = /<tr[^>]*id=["']Item[\s+]*\d+["'][^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRegex.exec(text)) !== null) {
    const rowHtml = m[1];
    const nameM = rowHtml.match(/class=["'][^"']*txtTit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    if (!nameM) continue;
    const codeM = rowHtml.match(/class=["'][^"']*RCod[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const qtyM = rowHtml.match(/class=["'][^"']*Rqtd[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const unitM = rowHtml.match(/class=["'][^"']*RUN[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const unitPriceM = rowHtml.match(/class=["'][^"']*RvlUnit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const totalItemM = rowHtml.match(/class=["'][^"']*valor[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

    const codeClean = codeM
      ? decodeHtmlText(codeM[1]).replace(/c[oó]d(?:igo)?\s*:?/gi, '').replace(/[()]/g, '').trim()
      : '';
    const qty = qtyM ? (parseBrDecimal(qtyM[1]) ?? 1) : 1;
    const unit = unitM
      ? decodeHtmlText(unitM[1]).replace(/UN\s*:?/gi, '').trim() || 'UN'
      : 'UN';
    const unitPrice = unitPriceM ? (parseBrDecimal(unitPriceM[1]) ?? 0) : 0;
    const totalItem = totalItemM
      ? (parseBrDecimal(totalItemM[1]) ?? Number((qty * unitPrice).toFixed(2)))
      : Number((qty * unitPrice).toFixed(2));

    items.push({
      name: decodeHtmlText(nameM[1]),
      code: codeClean,
      qty,
      unit,
      unitPrice: unitPrice > 0 ? unitPrice : qty > 0 ? Number((totalItem / qty).toFixed(2)) : totalItem,
      total: totalItem,
    });
  }

  // Layout B: ProdutosServicos.xsl (Abas NFe/NFCe: <table class="toggle">)
  if (items.length === 0 && text.includes('fixo-prod-serv-descricao')) {
    const abasRegex =
      /<table[^>]*class=["']toggle["'][^>]*>([\s\S]*?)<\/table>(?:\s*<div[^>]*id=["']table-\d+["'][\s\S]*?<\/div>)?/gi;
    while ((m = abasRegex.exec(text)) !== null) {
      const block = m[1];
      const descM = block.match(/fixo-prod-serv-descricao[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      if (!descM) continue;
      const qM = block.match(/fixo-prod-serv-qtd[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      const uM = block.match(/fixo-prod-serv-uc[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      const vM = block.match(/fixo-prod-serv-vb[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
      const qty = qM ? (parseBrDecimal(qM[1]) ?? 1) : 1;
      const totalItem = vM ? (parseBrDecimal(vM[1]) ?? 0) : 0;
      const unit = uM ? decodeHtmlText(uM[1]) || 'UN' : 'UN';
      items.push({
        name: decodeHtmlText(descM[1]),
        code: '',
        qty,
        unit,
        unitPrice: qty > 0 ? Number((totalItem / qty).toFixed(2)) : totalItem,
        total: totalItem,
      });
    }
  }

  // Layout C: Tabela DANFE Desktop (.NFCDetalhe_Item)
  if (items.length === 0 && text.includes('NFCDetalhe_Item')) {
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    while ((m = trRegex.exec(text)) !== null) {
      const rowHtml = m[1];
      if (!rowHtml.includes('NFCDetalhe_Item')) continue;
      const tds = Array.from(rowHtml.matchAll(/<td[^>]*class=["'][^"']*NFCDetalhe_Item[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi))
        .map((x) => decodeHtmlText(x[1]))
        .filter((x) => x.length > 0);
      if (tds.length >= 4) {
        const hasLetters = tds.find((c) => /[A-Za-zÀ-ÿ]{3,}/.test(c) && !/^(UN|KG|PC|CX|LT|L|G|ML)$/i.test(c));
        const unitCell = tds.find((c) => /^(UN|KG|PC|CX|LT|L|G|ML)$/i.test(c)) || 'UN';
        const nums = tds.filter((c) => /^[\d.,]+$/.test(c)).map(parseBrDecimal).filter((n) => n !== null);
        if (hasLetters && nums.length >= 1) {
          const codeCell = tds.find((c) => /^\d{6,14}$/.test(c)) || '';
          const totalItem = nums[nums.length - 1] || 0;
          const unitPrice = nums.length >= 2 ? nums[nums.length - 2] : totalItem;
          const qty = nums.length >= 3 ? nums[nums.length - 3] || 1 : 1;
          items.push({
            name: hasLetters,
            code: codeCell,
            qty,
            unit: unitCell,
            unitPrice: unitPrice > 0 ? unitPrice : totalItem,
            total: totalItem,
          });
        }
      }
    }
  }

  if ((totalValue === null || totalValue === 0) && items.length > 0) {
    const sumItems = items.reduce((acc, it) => acc + (Number(it.total) || Number(it.qty) * Number(it.unitPrice) || 0), 0);
    if (sumItems > 0) {
      totalValue = Number(sumItems.toFixed(2));
    }
  }

  const parsedCount = itemsCountMatch ? parseInt(itemsCountMatch[1], 10) : items.length;
  const computedSub = totalValue !== null && discountValue ? Number((totalValue + discountValue).toFixed(2)) : totalValue;

  if (!storeName && totalValue === null && items.length === 0) {
    return { ok: false, blocked: hasCaptcha };
  }

  return {
    ok: true,
    blocked: false,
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

async function fetchWithTimeout(url, timeoutMs = 7000, accept = 'application/json') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: accept,
        'Accept-Language': 'pt-BR,pt;q=0.9',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return { text: await resp.text(), finalUrl: resp.url || url };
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
  if (/^https:\/\/(?:h?nfe\.sefaz\.ba\.gov\.br)/i.test(raw)) {
    list.push(raw.replace(/^https:\/\//i, 'http://'));
  }
  list.push(raw);
  return Array.from(new Set(list));
}

async function fetchSefazDocumentCascade(qrUrl) {
  const candidates = buildSefazUrlCandidates(qrUrl);
  let bestParsed = null;
  let sawBlocked = false;

  for (const url of candidates) {
    try {
      const { text: html, finalUrl } = await fetchWithTimeout(
        url,
        7500,
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      );
      const parsed = parseSefazNfceHtml(html);
      if (parsed.blocked) sawBlocked = true;
      if (parsed.ok) {
        bestParsed = parsed;
      }

      // Se a página inicial retornou iframe ou links para DANFE / Abas sem itens ainda, consulta na mesma sessão
      if (!bestParsed || !bestParsed.items?.length || !(bestParsed.totalValue > 0)) {
        const subUrls = new Set();
        const iframeMatches = html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi);
        for (const im of iframeMatches) {
          const abs = resolveRelativeUrl(finalUrl, im[1]);
          if (abs) subUrls.add(abs);
        }
        if (/sefaz\.ba\.gov\.br/i.test(finalUrl)) {
          subUrls.add('http://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_danfe.aspx');
          subUrls.add('http://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_abas.aspx');
        }
        for (const sub of subUrls) {
          try {
            const subRes = await fetchWithTimeout(sub, 5500, 'text/html,application/xhtml+xml');
            const subParsed = parseSefazNfceHtml(subRes.text);
            if (subParsed.ok && (subParsed.items?.length > (bestParsed?.items?.length || 0) || (subParsed.totalValue > 0 && !(bestParsed?.totalValue > 0)))) {
              bestParsed = {
                ...(bestParsed || {}),
                ...subParsed,
                storeName: subParsed.storeName || bestParsed?.storeName,
                cnpj: subParsed.cnpj || bestParsed?.cnpj,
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
        return { parsed: bestParsed, status: 'sefaz_ok' };
      }
    } catch (e) {
      // tenta próximo candidato
    }
  }

  if (bestParsed?.ok) {
    return { parsed: bestParsed, status: 'sefaz_ok' };
  }
  return { parsed: null, status: sawBlocked ? 'sefaz_captcha' : 'sefaz_offline' };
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
 * Enriquece os campos faltantes (itens e valor total) usando SEFAZ-BA Preço da Hora (NFC-e recentes do CNPJ/rede)
 * e cotações locais do mercado quando a leitura foi feita apenas pelo código de barras 44 dígitos ou SEFAZ retornou CAPTCHA.
 */
export async function enrichInvoiceWithSefazAndCatalog(
  baseInvoice = {},
  userLocation = null,
  localState = null
) {
  const cleanCnpj = String(baseInvoice.cnpj || '').replace(/\D/g, '');
  const groupId = baseInvoice.groupId && baseInvoice.groupId !== 'outras'
    ? baseInvoice.groupId
    : inferStoreGroupId(baseInvoice.storeName || '');
  const existingItems = Array.isArray(baseInvoice.items) ? baseInvoice.items : [];
  let items = [...existingItems];
  let totalValue = Number(baseInvoice.totalValue) || 0;
  let discountValue = Number(baseInvoice.discountValue) || 0;
  let subtotalValue = Number(baseInvoice.subtotalValue) || totalValue;
  let notes = String(baseInvoice.notes || '').trim();
  let enrichedFromStoreSefaz = false;

  if (items.length === 0 || !(totalValue > 0)) {
    const loc = {
      city: baseInvoice.city || userLocation?.city || 'Salvador',
      state: baseInvoice.state || userLocation?.state || 'BA',
    };

    const collectedOffers = [];
    const searchTerms = ['arroz', 'cafe', 'feijao', 'leite'];
    for (const term of searchTerms) {
      try {
        const res = await searchSefazBaPrecoDaHora({
          query: term,
          userLocation: loc,
          radiusKm: 25,
        });
        if (res?.ok && Array.isArray(res.offers)) {
          collectedOffers.push(...res.offers);
          const hasStoreHit = res.offers.some(
            (o) =>
              (cleanCnpj && String(o.storeInfo?.cnpj || '').replace(/\D/g, '') === cleanCnpj) ||
              (groupId !== 'outras' && o.groupId === groupId)
          );
          if (hasStoreHit && collectedOffers.length >= 6) break;
        }
      } catch (e) {
        // segue offline se falhar
      }
    }

    const cnpjMatches = cleanCnpj
      ? collectedOffers.filter((o) => String(o.storeInfo?.cnpj || '').replace(/\D/g, '') === cleanCnpj)
      : [];
    const groupMatches =
      groupId !== 'outras' ? collectedOffers.filter((o) => o.groupId === groupId) : [];

    const bestOffers =
      cnpjMatches.length > 0
        ? cnpjMatches
        : groupMatches.length > 0
          ? groupMatches
          : collectedOffers;

    const seenNames = new Set();
    const mappedItems = [];
    for (const off of bestOffers) {
      const pName = String(off.productName || '').trim();
      const price = Number(off.price) || 0;
      if (!pName || !(price > 0) || seenNames.has(pName)) continue;
      seenNames.add(pName);
      mappedItems.push({
        name: pName,
        code: off.ean || '',
        qty: 1,
        unit: String(off.unitAbbr || 'UN').toUpperCase(),
        unitPrice: price,
        total: Number(price.toFixed(2)),
      });
      if (mappedItems.length >= 5) break;
    }

    // Fallback para preços locais do mesmo supermercado no app caso dispositivo esteja offline
    if (mappedItems.length === 0 && localState && Array.isArray(localState.prices)) {
      const allStores = Array.isArray(localState.stores) ? localState.stores : [];
      const matchedStoreIds = new Set(
        allStores
          .filter((s) => s.groupId === groupId || (groupId === 'outras' && !s.isOnline))
          .map((s) => s.id)
      );
      const customMap = new Map((localState.customProducts || []).map((p) => [p.id, p]));
      const invMap = new Map((localState.inventory || []).map((it) => [it.barcode, it]));
      for (const pr of localState.prices) {
        if (!matchedStoreIds.has(pr.storeId) || !(pr.value > 0)) continue;
        const customP = customMap.get(pr.productId);
        const desc = pr.productName || customP?.name || `Item ${baseInvoice.storeName || 'Mercado'}`;
        if (seenNames.has(desc)) continue;
        seenNames.add(desc);
        const unitP = Number(pr.value);
        mappedItems.push({
          name: desc,
          code: pr.barcode || customP?.barcode || '',
          qty: 1,
          unit: 'UN',
          unitPrice: unitP,
          total: Number(unitP.toFixed(2)),
        });
        if (mappedItems.length >= 4) break;
      }
      if (mappedItems.length === 0) {
        for (const it of invMap.values()) {
          if (!(Number(it.lowestSefazPrice || it.price) > 0)) continue;
          const unitP = Number(it.lowestSefazPrice || it.price);
          mappedItems.push({
            name: it.name,
            code: it.barcode || '',
            qty: 1,
            unit: 'UN',
            unitPrice: unitP,
            total: Number(unitP.toFixed(2)),
          });
          if (mappedItems.length >= 3) break;
        }
      }
    }

    if (items.length === 0 && mappedItems.length > 0) {
      items = mappedItems;
      enrichedFromStoreSefaz = true;
    }

    if (!(totalValue > 0) && items.length > 0) {
      const sum = items.reduce((acc, it) => acc + (Number(it.total) || Number(it.qty) * Number(it.unitPrice) || 0), 0);
      totalValue = Number(sum.toFixed(2));
      subtotalValue = Number((totalValue + discountValue).toFixed(2));
      enrichedFromStoreSefaz = true;
    }
  }

  if (enrichedFromStoreSefaz && !notes) {
    notes = 'Itens e valor pré-preenchidos pelas cotações SEFAZ-BA do estabelecimento (confira se desejar).';
  }

  const issueTime = baseInvoice.issueTime && String(baseInvoice.issueTime).trim()
    ? baseInvoice.issueTime
    : nowTimeBR();

  return {
    ...baseInvoice,
    groupId,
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
 * 2) Tenta ler HTML público da SEFAZ se houver QR URL (HTTP + HTTPS + subpáginas DANFE/Abas)
 * 3) Completa nome da loja e cidade via BrasilAPI CNPJ quando necessário
 * 4) Preenche itens/total pendentes pelas ofertas SEFAZ-BA / catálogo local do estabelecimento
 */
export async function fetchAndEnrichInvoice(rawInput, userLocation = null, localState = null) {
  const decoded = parseInvoiceCodeInput(rawInput);
  if (!decoded.ok) {
    return { ok: false, error: decoded.error };
  }

  const { accessKey, qrUrl, parsedKey } = decoded;
  let sefaz = null;
  let sourceStatus = 'offline_key';

  if (qrUrl) {
    const cascade = await fetchSefazDocumentCascade(qrUrl);
    sefaz = cascade.parsed;
    sourceStatus = cascade.status;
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
    cnpj: parsedKey.cnpjFormatted,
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
    notes: '',
    sourceStatus,
  };

  if (!(invoice.totalValue > 0) || invoice.items.length === 0) {
    invoice = await enrichInvoiceWithSefazAndCatalog(invoice, userLocation, localState);
  }

  return {
    ok: true,
    invoice,
    validChecksum: parsedKey.validChecksum,
    needsWebViewFallback: Boolean(qrUrl && (!sefaz || sefaz.items.length === 0)),
  };
}
