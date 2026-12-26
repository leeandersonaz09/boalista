/**
 * Serviço de OCR on-device (offline) para leitura de fotos de DANFE (NF-e Modelo 55)
 * e cupons fiscais (NFC-e Modelo 65) usando Google ML Kit Text Recognition.
 *
 * O módulo nativo `@react-native-ml-kit/text-recognition` é carregado de forma lazy
 * para manter compatibilidade total com Web e testes unitários em Node.
 */

import { Platform } from 'react-native';
import {
  parseAccessKey44,
  validateAccessKeyMod11,
  formatCnpj,
  parseBrDecimal,
  normalizePaymentMethod,
} from './invoiceService';

const UNIT_TOKEN_RE =
  /^(?:UN|UND\d*|UNID|UM|U\.?N|PC|P[ÇC]|PCA|CX|CXA\d*|FD|PCT|DP|KG|G|GR|LT|L|ML|DZ|SC|FR|BD|PT|GL|TB|TR|CT|RL|MT|M|PAR|KIT)\.?$/i;

const UNIT_INLINE_SPLIT_RE =
  /\b(\d+(?:[.,]\d+)?)(UN|UND\d*|UNID|PC|P[ÇC]|CX|FD|PCT|DZ|SC|KIT)(?=\s*(?:[xX×*]|\d))/gi;

const UNIT_PREFIX_SPLIT_RE =
  /\b(UN|UND|UNID|PC|P[ÇC]|CX|FD|PCT|KG|LT)(\d+[.,]\d+)\b/gi;

const BOILERPLATE_LINE_RE =
  /(?:VALOR\s+TOTAL|SUB\s*TOTAL|TOTAL\s+A\s+PAGAR|TOTAL\s+DOS\s+PRODUTOS|DESCONTO|TROCO|ICMS|IPI|PIS\b|COFINS|FRETE|SEGURO|BASE\s+DE\s+C[AÁ]LC|TRIBUTOS|CHAVE\s+DE\s+ACESSO|PROTOCOLO|DESTINAT[AÁ]RIO|EMITENTE|TRANSPORTADOR|DADOS\s+ADICIONAIS|NATUREZA\s+DA\s+OPERA|CONSULTA\s+DE\s+AUTENTICIDADE|FORMA\s+DE\s+PAGAMENTO|PAGAMENTO|DINHEIRO|CART[AÃ]O|PIX\b|QTD\.?\s*TOTAL|RECEBEMOS\s+DE|DOCUMENTO\s+AUXILIAR|NOTA\s+FISCAL|INSCRI[CÇ][AÃ]O\s+ESTADUAL|CNPJ\b|CPF\b|NCM\/?SH|CFOP\b|CST\b|CSOSN|VL\.?\s*UNIT|V\.\s*TOTAL|DESCRI[CÇ][AÃ]O\s+DO\s+PROD|C[OÓ]D\.?\s*PROD|OUTRAS\s+DESP|RESERVADO\s+AO\s+FISCO|INFORMA[CÇ][OÕ]ES\s+COMPLEMENTARES|DATA\s+DA\s+EMISS|DATA\s+DO\s+RECEB|IDENTIFICA[CÇ][AÃ]O\s+E\s+ASSINATURA|DIGEST\s+VALUE|AUTORIZA[CÇ][AÃ]O\s+DE\s+USO)/i;

const STORE_SKIP_RE =
  /(?:DANFE|DOCUMENTO\s+AUXILIAR|NOTA\s+FISCAL|CHAVE\s+DE\s+ACESSO|CONSULTA\s+DE\s+AUTENTICIDADE|RECEBEMOS|IDENTIFICA[CÇ][AÃ]O|DESTINAT[AÁ]RIO|TRANSPORTADOR|DADOS\s+DO|C[AÁ]LCULO\s+DO|VALOR\s+TOTAL|SUBTOTAL|NATUREZA\s+DA|PROTOCOLO|ENTRADA|SA[IÍ]DA|S[EÉ]RIE|FOLHA|SECRETARIA\s+DA\s+FAZENDA|MINIST[EÉ]RIO\s+DA\s+FAZENDA)/i;

function normalizeSpaces(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function stripAccents(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Extrai caixas delimitadoras (frame) das linhas retornadas pelo ML Kit
 * e reconstrói linhas horizontais da esquerda para a direita.
 * Essencial para tabelas de DANFE A4 onde o ML Kit agrupa cada coluna em blocos verticais separados.
 */
export function reconstructOcrLinesFromBlocks(ocrResult) {
  if (typeof ocrResult === 'string') {
    return ocrResult
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }

  const blocks = Array.isArray(ocrResult?.blocks) ? ocrResult.blocks : [];
  const rawLines = [];

  for (const blk of blocks) {
    const lines = Array.isArray(blk?.lines) ? blk.lines : [];
    for (const ln of lines) {
      const txt = normalizeSpaces(ln?.text || '');
      if (!txt) continue;
      const fr = ln?.frame || blk?.frame;
      if (fr && Number.isFinite(Number(fr.top ?? fr.y)) && Number.isFinite(Number(fr.left ?? fr.x))) {
        const top = Number(fr.top ?? fr.y);
        const left = Number(fr.left ?? fr.x);
        const height = Math.max(8, Number(fr.height) || 14);
        const width = Math.max(8, Number(fr.width) || 40);
        rawLines.push({
          text: txt,
          top,
          left,
          height,
          width,
          cy: top + height / 2,
        });
      }
    }
  }

  if (rawLines.length === 0) {
    return String(ocrResult?.text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }

  rawLines.sort((a, b) => a.cy - b.cy || a.left - b.left);

  const rows = [];
  for (const ln of rawLines) {
    let bestRow = null;
    let bestDist = Infinity;
    for (const row of rows) {
      const tol = Math.max(row.avgH, ln.height) * 0.58;
      const dist = Math.abs(ln.cy - row.avgCy);
      if (dist <= tol && dist < bestDist) {
        bestDist = dist;
        bestRow = row;
      }
    }
    if (bestRow) {
      bestRow.items.push(ln);
      const n = bestRow.items.length;
      bestRow.avgCy = bestRow.items.reduce((acc, it) => acc + it.cy, 0) / n;
      bestRow.avgH = bestRow.items.reduce((acc, it) => acc + it.height, 0) / n;
    } else {
      rows.push({
        items: [ln],
        avgCy: ln.cy,
        avgH: ln.height,
      });
    }
  }

  rows.sort((a, b) => a.avgCy - b.avgCy);

  return rows
    .map((row) => {
      row.items.sort((a, b) => a.left - b.left);
      return row.items.map((it) => it.text).join('  ').trim();
    })
    .filter(Boolean);
}

function extractAccessKeyFromLines(lines, fullText) {
  const candidates = [];
  const collectFrom = (str) => {
    const compact = String(str || '').replace(/[\s.-]/g, '');
    const matches = compact.match(/\d{44}/g);
    if (matches) candidates.push(...matches);
  };
  for (const ln of lines) {
    if (/(?:\d{4}[\s.-]?){10}\d{4}/.test(ln) || ln.replace(/\D/g, '').length >= 44) {
      collectFrom(ln);
    }
  }
  collectFrom(fullText);

  const unique = Array.from(new Set(candidates));
  const valid = unique.find((k) => validateAccessKeyMod11(k));
  if (valid) return valid;
  return unique[0] || '';
}

function extractCnpjFromLines(lines, parsedKey) {
  for (const ln of lines) {
    if (/\*\*/.test(ln)) continue;
    const m = ln.match(/\b(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})\b/);
    if (m) {
      const digits = m[1].replace(/\D/g, '');
      if (digits.length === 14 && digits !== '00000000000000') {
        return formatCnpj(digits);
      }
    }
  }
  return parsedKey?.cnpjFormatted || '';
}

function extractStoreName(lines) {
  const full = lines.join('\n');
  const recebemos = full.match(
    /RECEBEMOS\s+DE\s+(.{4,75}?)\s+OS\s+PRODUTOS/i
  );
  if (recebemos && recebemos[1]) {
    const clean = normalizeSpaces(recebemos[1].replace(/[-–—,:;]+$/, ''));
    if (clean.length >= 3 && !STORE_SKIP_RE.test(clean)) return clean;
  }

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/RAZ[AÃ]O\s+SOCIAL|IDENTIFICA[CÇ][AÃ]O\s+DO\s+EMITENTE/i.test(ln)) {
      const inline = ln.match(/(?:RAZ[AÃ]O\s+SOCIAL|EMITENTE)\s*:?\s+([A-ZÀ-ÿ0-9][A-ZÀ-ÿ0-9\s.&/-]{3,65})$/i);
      if (inline && !STORE_SKIP_RE.test(inline[1]) && !/CNPJ|CPF|MUNIC/i.test(inline[1])) {
        return normalizeSpaces(inline[1]);
      }
      if (lines[i + 1]) {
        const next = normalizeSpaces(lines[i + 1]);
        if (next.length >= 4 && next.length <= 75 && !STORE_SKIP_RE.test(next) && /[A-Za-zÀ-ÿ]{3,}/.test(next)) {
          return next.split(/\s{2,}/)[0].trim();
        }
      }
    }
  }

  for (const ln of lines.slice(0, 18)) {
    if (STORE_SKIP_RE.test(ln) || BOILERPLATE_LINE_RE.test(ln)) continue;
    if (/(?:LTDA|S\/?A\b|EIRELI|COMERCIAL|SUPERMERCADO|ATACAD|DISTRIBUIDOR|MERCADO|FARMACIA|DROGARIA|POSTO)/i.test(ln)) {
      const part = ln.split(/\s{2,}/).find((p) => /[A-Za-zÀ-ÿ]{4,}/.test(p) && !STORE_SKIP_RE.test(p));
      if (part) return normalizeSpaces(part).slice(0, 70);
    }
  }

  return '';
}

function extractDateTime(lines) {
  let issueDate = '';
  let issueTime = '';

  const findOnLine = (ln) => {
    const dm = ln.match(/\b(\d{2}\/\d{2}\/20\d{2})\b/);
    if (!dm) return null;
    const tm = ln.match(/\b(\d{2}:\d{2}(?::\d{2})?)\b/);
    return { date: dm[1], time: tm ? tm[1] : '' };
  };

  for (const ln of lines) {
    if (/EMISS[AÃ]O|DATA/i.test(ln)) {
      const hit = findOnLine(ln);
      if (hit) {
        issueDate = hit.date;
        issueTime = hit.time;
        break;
      }
    }
  }

  if (!issueDate) {
    for (const ln of lines) {
      const hit = findOnLine(ln);
      if (hit) {
        issueDate = hit.date;
        issueTime = hit.time;
        break;
      }
    }
  }

  return { issueDate, issueTime };
}

function extractMoneyFromString(str) {
  const matches = String(str || '').match(/(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2,4}|\b\d+[.,]\d{2,4}\b/gi);
  if (!matches || matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const val = parseBrDecimal(last);
  return val !== null && val >= 0 ? Number(val.toFixed(2)) : null;
}

function extractLabeledAmount(lines, labelRegex) {
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!labelRegex.test(ln)) continue;
    const afterLabel = ln.replace(labelRegex, ' ');
    const sameLine = extractMoneyFromString(afterLabel);
    if (sameLine !== null && sameLine > 0) return sameLine;
    if (lines[i + 1]) {
      const nextVal = extractMoneyFromString(lines[i + 1]);
      if (nextVal !== null && nextVal > 0) return nextVal;
    }
  }
  return null;
}

function extractPayment(fullText) {
  const norm = stripAccents(fullText).toLowerCase();
  if (/\bpix\b/.test(norm)) return normalizePaymentMethod('pix');
  if (/cartao\s*(?:de\s*)?cred|credito\b/.test(norm)) return normalizePaymentMethod('credito');
  if (/cartao\s*(?:de\s*)?deb|debito\b/.test(norm)) return normalizePaymentMethod('debito');
  if (/vale\s*aliment|alimentacao|refeicao/.test(norm)) return normalizePaymentMethod('vale alimentacao');
  if (/\bdinheiro\b/.test(norm)) return normalizePaymentMethod('dinheiro');
  return 'Pix';
}

function splitRowIntoTokens(line) {
  const prepped = String(line || '')
    .replace(/(\d)\s*,\s*(\d{2,4})\b/g, '$1,$2')
    .replace(UNIT_INLINE_SPLIT_RE, '$1 $2')
    .replace(UNIT_PREFIX_SPLIT_RE, '$1 $2')
    .replace(/(\d)([xX×*])(\d)/g, '$1 $2 $3');
  return prepped
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isNumericToken(tok) {
  return /^(?:R\$)?\d[\d.,]*$/i.test(String(tok || '').trim());
}

/**
 * Converte token numérico de OCR considerando que o ML Kit frequentemente lê
 * vírgula decimal como ponto em quantidades de 3 casas (ex.: "1.000" -> 1,000 e não 1000).
 */
function parseOcrTokenNumber(tok) {
  const s = String(tok || '').replace(/^R\$/i, '').trim();
  if (!s) return null;
  if (/^\d{1,3}\.\d{3}$/.test(s)) {
    const asDecimal = Number(s);
    const asInt = Number(s.replace(/\./g, ''));
    return {
      primary: asDecimal,
      alt: asInt,
      raw: s,
    };
  }
  const v = parseBrDecimal(s);
  if (v === null) return null;
  return { primary: v, alt: null, raw: s };
}

function normalizeUnitToken(tok) {
  const clean = String(tok || '').replace(/\.+$/g, '').toUpperCase();
  if (clean === 'UM' || clean === 'U.N') return 'UN';
  return clean || 'UN';
}

function stripLeadingIndexAndCode(descRaw) {
  let code = '';
  let name = normalizeSpaces(descRaw);

  // Remove índice inicial da linha (ex.: "001 ", "12 ")
  const idxMatch = name.match(/^(\d{1,3})\s+(.+)$/);
  if (idxMatch && /[A-Za-zÀ-ÿ]/.test(idxMatch[2])) {
    name = idxMatch[2].trim();
  }

  // Extrai código do produto inicial (EAN 8-14 dígitos ou alfanumérico tipo AR025071 / P00012)
  const codeMatch = name.match(/^([A-Z]{0,4}\d{4,14}|[A-Z0-9-]{4,14})\s+(.+)$/i);
  if (codeMatch) {
    const candCode = codeMatch[1];
    const rest = codeMatch[2].trim();
    const looksLikeCode = /\d/.test(candCode) && /[A-Za-zÀ-ÿ]{2,}/.test(rest) && !/^\d+(?:ML|G|KG|L|LT)$/i.test(candCode);
    if (looksLikeCode) {
      code = candCode;
      name = rest;
    }
  }

  return { code, name: normalizeSpaces(name) };
}

function pickQtyUnitTotal(numsAfterUnit) {
  const entries = (Array.isArray(numsAfterUnit) ? numsAfterUnit : [])
    .map((n) => (typeof n === 'number' ? { primary: n, alt: null } : n))
    .filter((e) => e && Number.isFinite(e.primary) && e.primary > 0);
  if (entries.length >= 3) {
    // Prioriza o primeiro trio (qty, unitPrice, total) cuja multiplicação bate (testando decimal vs milhar)
    for (let i = 0; i <= entries.length - 3; i++) {
      const qCands = entries[i].alt ? [entries[i].primary, entries[i].alt] : [entries[i].primary];
      const uCands = entries[i + 1].alt ? [entries[i + 1].primary, entries[i + 1].alt] : [entries[i + 1].primary];
      const tCands = entries[i + 2].alt ? [entries[i + 2].primary, entries[i + 2].alt] : [entries[i + 2].primary];
      for (const q of qCands) {
        for (const u of uCands) {
          for (const t of tCands) {
            const tol = Math.max(0.06, t * 0.035);
            if (Math.abs(q * u - t) <= tol) {
              return { qty: q, unitPrice: Number(u.toFixed(2)), total: Number(t.toFixed(2)), mathMatched: true };
            }
          }
        }
      }
    }
    const q = entries[0].primary;
    const u = entries[1].primary;
    const t = entries[2].primary;
    return { qty: q, unitPrice: Number(u.toFixed(2)), total: Number(t.toFixed(2)), mathMatched: false };
  }
  if (entries.length === 2) {
    const a = entries[0].primary;
    const b = entries[1].primary;
    if (Math.abs(a - b) < 0.01) {
      return { qty: 1, unitPrice: Number(a.toFixed(2)), total: Number(b.toFixed(2)), mathMatched: true };
    }
    if (a < 200 && b >= a) {
      return { qty: a, unitPrice: Number((b / a).toFixed(2)), total: Number(b.toFixed(2)), mathMatched: false };
    }
    return { qty: 1, unitPrice: Number(a.toFixed(2)), total: Number(b.toFixed(2)), mathMatched: false };
  }
  if (entries.length === 1) {
    return {
      qty: 1,
      unitPrice: Number(entries[0].primary.toFixed(2)),
      total: Number(entries[0].primary.toFixed(2)),
      mathMatched: false,
    };
  }
  return null;
}

function extractNumbersFromTokens(tokens) {
  const nums = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.toUpperCase() === 'R$' && tokens[i + 1] && isNumericToken(tokens[i + 1])) {
      const parsed = parseOcrTokenNumber(tokens[i + 1]);
      if (parsed) nums.push(parsed);
      i++;
      continue;
    }
    if (isNumericToken(tok)) {
      const parsed = parseOcrTokenNumber(tok);
      if (parsed) nums.push(parsed);
    }
  }
  return nums;
}

function stripTrailingFiscalTokens(beforeTokens) {
  const out = [...beforeTokens];
  while (out.length > 1) {
    const tail = out[out.length - 1];
    if (
      /^\d{8}$/.test(tail) ||
      /^[1-7]\d{3}$/.test(tail) ||
      /^\d{3,4}$/.test(tail) ||
      /^(?:NCM|CFOP|CST|CSOSN)$/i.test(tail)
    ) {
      out.pop();
    } else {
      break;
    }
  }
  return out;
}

function parseDanfeTableRow(line) {
  if (!line || BOILERPLATE_LINE_RE.test(line)) return null;
  const tokens = splitRowIntoTokens(line);
  if (tokens.length < 4) return null;

  // 1) Procura o token de unidade mais à direita que tenha números válidos depois dele
  let unitIdx = -1;
  for (let i = tokens.length - 2; i >= 1; i--) {
    if (UNIT_TOKEN_RE.test(tokens[i])) {
      const afterNums = tokens.slice(i + 1).filter((t) => isNumericToken(t));
      if (afterNums.length >= 1) {
        unitIdx = i;
        break;
      }
    }
  }

  if (unitIdx >= 1) {
    const unit = normalizeUnitToken(tokens[unitIdx]);
    const numsAfter = extractNumbersFromTokens(tokens.slice(unitIdx + 1));
    const math = pickQtyUnitTotal(numsAfter);
    if (math && math.total > 0) {
      const beforeTokens = stripTrailingFiscalTokens(tokens.slice(0, unitIdx));
      const rawDesc = beforeTokens.join(' ');
      if (/[A-Za-zÀ-ÿ]{3,}/.test(rawDesc)) {
        const { code, name } = stripLeadingIndexAndCode(rawDesc);
        if (name.length >= 3 && !BOILERPLATE_LINE_RE.test(name)) {
          return {
            code,
            name,
            unit,
            qty: math.qty,
            unitPrice: math.unitPrice,
            total: math.total,
          };
        }
      }
    }
  }

  // 2) Fallback DANFE A4 quando o OCR engoliu ou distorceu a coluna UN (ex.: "LN", "1N"):
  //    localiza um trio numérico no final da linha cuja multiplicação qty * unitPrice ≈ total bate!
  let tailStart = tokens.length;
  const tailNumIndices = [];
  for (let i = tokens.length - 1; i >= 1; i--) {
    const tok = tokens[i];
    if (isNumericToken(tok) || tok.toUpperCase() === 'R$') {
      tailStart = i;
      if (isNumericToken(tok)) tailNumIndices.unshift(i);
    } else if (tailNumIndices.length >= 3) {
      break;
    } else if (/^[A-Za-z0-9.]{1,3}$/.test(tok) && tailNumIndices.length >= 2) {
      // Possível token de unidade distorcido pelo OCR entre colunas fiscais e números
      tailStart = i;
      break;
    } else {
      break;
    }
  }

  if (tailNumIndices.length >= 3 && tailStart >= 1) {
    const nums = extractNumbersFromTokens(tokens.slice(tailStart));
    const math = pickQtyUnitTotal(nums);
    if (math && math.mathMatched && math.total > 0 && math.qty <= 9999 && math.total <= 100000) {
      const beforeTokens = stripTrailingFiscalTokens(tokens.slice(0, tailStart));
      const rawDesc = beforeTokens.join(' ');
      if (/[A-Za-zÀ-ÿ]{3,}/.test(rawDesc)) {
        const { code, name } = stripLeadingIndexAndCode(rawDesc);
        if (name.length >= 3 && !BOILERPLATE_LINE_RE.test(name)) {
          return {
            code,
            name,
            unit: 'UN',
            qty: math.qty,
            unitPrice: math.unitPrice,
            total: math.total,
          };
        }
      }
    }
  }

  return null;
}

function parseThermalTwoLineQty(line) {
  const src = String(line || '').replace(/(\d)\s*,\s*(\d{2,4})\b/g, '$1,$2').trim();
  if (!src) return null;

  // Formato 1: "2 UN x 8,49  16,98" ou "2,000 x 8,49 = 16,98"
  const m = src.match(
    /(\d[\d.,]*)\s*(UN|UND\d*|UNID|UM|PC|P[ÇC]|CX|CXA\d*|FD|PCT|DP|KG|G|GR|LT|L|ML|DZ|SC|FR|BD|PT|GL|KIT)?\.?\s*[xX×*]\s*(?:R\$\s*)?(\d[\d.,]*)(?:\s*[=:\s]\s*(?:R\$\s*)?(\d[\d.,]*))?/i
  );
  if (m) {
    const qParsed = parseOcrTokenNumber(m[1]);
    const uParsed = parseOcrTokenNumber(m[3]);
    const tParsed = m[4] ? parseOcrTokenNumber(m[4]) : null;
    const qty = qParsed?.primary || null;
    const unit = normalizeUnitToken(m[2] || 'UN');
    const unitPrice = uParsed?.primary || null;
    const totalParsed = tParsed?.primary || null;
    if (qty && qty > 0 && unitPrice && unitPrice > 0) {
      const total =
        totalParsed && totalParsed > 0
          ? Number(totalParsed.toFixed(2))
          : Number((qty * unitPrice).toFixed(2));
      return { qty, unit, unitPrice: Number(unitPrice.toFixed(2)), total };
    }
  }

  // Formato 2 (NFC-e rotulado): "Qtde.: 2 UN Vl. Unit.: 8,49 Vl. Total: 16,98"
  const labeled = src.match(
    /(?:QTD[E.]*|QUANT\.?)\s*:?\s*(\d[\d.,]*)\s*(?:UN|UND\d*|UNID|PC|CX|KG|G|LT|L|ML|PCT|FD)?\.?.*?(?:VL\.?\s*UNIT\.?|V\.?\s*UNIT\.?|UNIT\.?)\s*:?\s*(?:R\$\s*)?(\d[\d.,]*)(?:.*?(?:VL\.?\s*TOTAL|V\.?\s*TOTAL|TOTAL)\s*:?\s*(?:R\$\s*)?(\d[\d.,]*))?/i
  );
  if (labeled) {
    const qty = parseOcrTokenNumber(labeled[1])?.primary;
    const unitPrice = parseOcrTokenNumber(labeled[2])?.primary;
    const totalParsed = labeled[3] ? parseOcrTokenNumber(labeled[3])?.primary : null;
    if (qty && qty > 0 && unitPrice && unitPrice > 0) {
      const unitMatch = src.match(/\b(UN|UND\d*|UNID|PC|P[ÇC]|CX|FD|PCT|KG|G|LT|L|ML)\b/i);
      const total =
        totalParsed && totalParsed > 0
          ? Number(totalParsed.toFixed(2))
          : Number((qty * unitPrice).toFixed(2));
      return {
        qty,
        unit: normalizeUnitToken(unitMatch ? unitMatch[1] : 'UN'),
        unitPrice: Number(unitPrice.toFixed(2)),
        total,
      };
    }
  }

  // Formato 3 (linha somente numérica/fiscal sob a descrição, sem "x"):
  // ex.: "22021000 060 5405 UN 2,0000 8,4900 16,98" ou "2,000 UN 8,49 16,98" ou "2,00 8,49 16,98"
  const tokens = splitRowIntoTokens(src);
  const wordTokens = tokens.filter(
    (t) => /[A-Za-zÀ-ÿ]{3,}/.test(t) && !UNIT_TOKEN_RE.test(t) && !/^(?:R\$|NCM|CFOP|CST|CSOSN)$/i.test(t)
  );
  if (wordTokens.length === 0 && tokens.length >= 2) {
    let unit = 'UN';
    let afterUnit = tokens;
    const uIdx = tokens.findIndex((t) => UNIT_TOKEN_RE.test(t));
    if (uIdx >= 0) {
      unit = normalizeUnitToken(tokens[uIdx]);
      // Pode ser "2,000 UN 8,49 16,98" (qtd antes de UN) ou "UN 2,000 8,49 16,98" (qtd depois de UN)
      const afterNums = extractNumbersFromTokens(tokens.slice(uIdx + 1));
      const beforeNums = extractNumbersFromTokens(stripTrailingFiscalTokens(tokens.slice(0, uIdx)));
      if (afterNums.length >= 3) {
        const math = pickQtyUnitTotal(afterNums);
        if (math && math.total > 0) return { qty: math.qty, unit, unitPrice: math.unitPrice, total: math.total };
      } else if (beforeNums.length >= 1 && afterNums.length >= 1) {
        const combined = [beforeNums[beforeNums.length - 1], ...afterNums];
        const math = pickQtyUnitTotal(combined);
        if (math && math.total > 0) return { qty: math.qty, unit, unitPrice: math.unitPrice, total: math.total };
      }
      afterUnit = tokens.slice(uIdx + 1);
    }
    const nums = extractNumbersFromTokens(afterUnit);
    if (nums.length >= 3) {
      const math = pickQtyUnitTotal(nums);
      if (math && math.mathMatched && math.total > 0) {
        return { qty: math.qty, unit, unitPrice: math.unitPrice, total: math.total };
      }
    }
  }

  return null;
}

function parseSingleLineWithMultiplier(line) {
  if (!line || BOILERPLATE_LINE_RE.test(line)) return null;
  const src = String(line).replace(/(\d)\s*,\s*(\d{2,4})\b/g, '$1,$2');
  const m = src.match(
    /^(.{4,75}?)\s+(\d[\d.,]*)\s*(UN|UND\d*|UNID|UM|PC|P[ÇC]|CX|FD|PCT|KG|G|GR|LT|L|ML|DZ|SC|FR|BD|PT|GL|KIT)?\.?\s*[xX×*]\s*(?:R\$\s*)?(\d[\d.,]*)(?:\s*[=:\s]\s*(?:R\$\s*)?(\d[\d.,]*))?\s*$/i
  );
  if (!m) return null;
  const rawDesc = normalizeSpaces(m[1]);
  if (!/[A-Za-zÀ-ÿ]{3,}/.test(rawDesc) || BOILERPLATE_LINE_RE.test(rawDesc)) return null;
  const { code, name } = stripLeadingIndexAndCode(rawDesc);
  if (name.length < 3) return null;
  const qty = parseOcrTokenNumber(m[2])?.primary;
  const unitPrice = parseOcrTokenNumber(m[4])?.primary;
  const totalParsed = m[5] ? parseOcrTokenNumber(m[5])?.primary : null;
  if (!qty || qty <= 0 || !unitPrice || unitPrice <= 0) return null;
  const total =
    totalParsed && totalParsed > 0
      ? Number(totalParsed.toFixed(2))
      : Number((qty * unitPrice).toFixed(2));
  return {
    code,
    name,
    unit: normalizeUnitToken(m[3] || 'UN'),
    qty,
    unitPrice: Number(unitPrice.toFixed(2)),
    total,
  };
}

function parseFallbackSingleLine(line) {
  if (!line || BOILERPLATE_LINE_RE.test(line)) return null;
  const m = line.match(
    /^([A-Z0-9-]{0,14}\s+)?(.{4,55}?)\s+(?:R\$\s*)?(\d+[.,]\d{2})\s*$/i
  );
  if (!m) return null;
  const left = normalizeSpaces(`${m[1] || ''}${m[2] || ''}`);
  if (!/[A-Za-zÀ-ÿ]{3,}/.test(left) || BOILERPLATE_LINE_RE.test(left)) return null;
  if (/(?:^\d{2}\/\d{2}\/\d{4}|^CEP\b|^ENDERE|^AVENIDA|^RUA\b|^TEL\b|^FONE\b|^BAIRRO\b)/i.test(left)) return null;
  const total = parseBrDecimal(m[3]);
  if (!total || total <= 0 || total > 50000) return null;
  const { code, name } = stripLeadingIndexAndCode(left);
  if (name.length < 3 || /^\d+$/.test(name)) return null;
  return {
    code,
    name,
    unit: 'UN',
    qty: 1,
    unitPrice: Number(total.toFixed(2)),
    total: Number(total.toFixed(2)),
  };
}

/**
 * Faz o parse completo de um resultado ML Kit (`{ text, blocks }`) ou string de texto OCR
 * de uma DANFE (NF-e 55) ou cupom fiscal (NFC-e 65).
 */
export function parseInvoiceOcrResult(ocrInput) {
  const lines = reconstructOcrLinesFromBlocks(ocrInput);
  const rawText = typeof ocrInput === 'string' ? ocrInput : String(ocrInput?.text || lines.join('\n'));

  const accessKey = extractAccessKeyFromLines(lines, rawText);
  const parsedKey = accessKey.length === 44 ? parseAccessKey44(accessKey) : null;
  const cnpj = extractCnpjFromLines(lines, parsedKey);
  const storeName = extractStoreName(lines);
  const { issueDate, issueTime } = extractDateTime(lines);
  const paymentMethod = extractPayment(rawText);

  const numMatch = rawText.match(/\bN[º°o.]?\s*0*(\d{1,9})\b/i);
  const serMatch = rawText.match(/\bS[EÉ]RIE\s*:?\s*(\d{1,4})\b/i);
  const model = parsedKey?.modelLabel || (/NFC-?e|CONSUMIDOR/i.test(rawText) ? 'NFC-e' : 'NF-e');
  const number = parsedKey?.number || (numMatch ? numMatch[1] : '');
  const series = parsedKey?.series || (serMatch ? serMatch[1] : '1');

  const labeledDiscount = extractLabeledAmount(lines, /VALOR\s+DO\s+DESCONTO|DESCONTOS?\s*R?\$?:?/i) || 0;
  const labeledTotal = extractLabeledAmount(
    lines,
    /(?:VALOR\s+TOTAL\s+DA\s+(?:NOTA|NFE|NF-?E)|VALOR\s+A\s+PAGAR|TOTAL\s+A\s+PAGAR|VALOR\s+LIQUIDO|TOTAL\s+R\$)/i
  );

  // 1) Tenta tabela DANFE A4 e cupons térmicos 2 linhas
  const items = [];
  const usedLineIdx = new Set();

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const next = lines[i + 1] || '';

    // 1A) Cupom térmico / DANFE 2 linhas: linha i tem descrição, linha i+1 tem quantidades/preços
    const nextIsSummary =
      /(?:VALOR\s+TOTAL\s+DA\s+(?:NOTA|NFE|NF-?E)|TOTAL\s+A\s+PAGAR|SUB\s*TOTAL|QTD\.?\s*TOTAL|DESCONTO|TROCO|FORMA\s+DE\s+PAGAMENTO)/i.test(
        next
      );
    if (
      !BOILERPLATE_LINE_RE.test(ln) &&
      /[A-Za-zÀ-ÿ]{3,}/.test(ln) &&
      next &&
      !nextIsSummary
    ) {
      const twoLineQty = parseThermalTwoLineQty(next);
      if (twoLineQty) {
        const { code, name } = stripLeadingIndexAndCode(ln);
        if (name.length >= 3 && !BOILERPLATE_LINE_RE.test(name)) {
          items.push({
            code,
            name,
            qty: twoLineQty.qty,
            unit: twoLineQty.unit,
            unitPrice: twoLineQty.unitPrice,
            total: twoLineQty.total,
          });
          usedLineIdx.add(i);
          usedLineIdx.add(i + 1);
          i++;
          continue;
        }
      }
    }

    // 1B) Linha única com multiplicador explícito ("COCA COLA 2L 2 UN x 8,49 16,98")
    const multSingle = parseSingleLineWithMultiplier(ln);
    if (multSingle) {
      items.push(multSingle);
      usedLineIdx.add(i);
      continue;
    }

    // 1C) DANFE A4 linha única com unidade + números (ou trio matemático validado)
    const tableItem = parseDanfeTableRow(ln);
    if (tableItem) {
      items.push(tableItem);
      usedLineIdx.add(i);
      continue;
    }

    // 1D) Descrição quebrada em 2 linhas no DANFE A4 (linha i = descrição, linha i+1 = resto + colunas da tabela)
    if (
      !BOILERPLATE_LINE_RE.test(ln) &&
      /[A-Za-zÀ-ÿ]{3,}/.test(ln) &&
      next &&
      !BOILERPLATE_LINE_RE.test(next)
    ) {
      const combined = parseDanfeTableRow(`${ln} ${next}`);
      if (combined) {
        items.push(combined);
        usedLineIdx.add(i);
        usedLineIdx.add(i + 1);
        i++;
        continue;
      }
    }
  }

  // 2) Fallback: linhas simples "<descricao> <valor>" caso nenhum item de tabela tenha sido detectado
  if (items.length === 0) {
    for (let i = 0; i < lines.length; i++) {
      if (usedLineIdx.has(i)) continue;
      const fb = parseFallbackSingleLine(lines[i]);
      if (fb) items.push(fb);
    }
  }

  const itemsSum = items.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
  const totalValue =
    labeledTotal !== null && labeledTotal > 0
      ? Number(labeledTotal.toFixed(2))
      : itemsSum > 0
        ? Number(itemsSum.toFixed(2))
        : 0;
  const subtotalValue =
    totalValue > 0 ? Number((totalValue + labeledDiscount).toFixed(2)) : Number(itemsSum.toFixed(2));

  return {
    ok: Boolean(items.length > 0 || totalValue > 0 || storeName || accessKey),
    storeName,
    cnpj,
    accessKey,
    model,
    number,
    series,
    city: '',
    state: parsedKey?.state || '',
    issueDate,
    issueTime,
    totalValue,
    subtotalValue,
    discountValue: Number(labeledDiscount.toFixed(2)),
    paymentMethod,
    items,
    itemsCount: items.length,
    reconstructedLines: lines,
    rawText,
  };
}

/**
 * Combina itens lidos em múltiplas fotos de uma mesma nota grande (DANFE A4)
 * evitando duplicidades exatas entre a sobreposição das fotos.
 */
export function mergeOcrItems(existingItems = [], newItems = []) {
  const result = [];
  const seen = new Set();

  const buildSig = (it) => {
    const code = String(it?.code || '').trim().toUpperCase();
    const name = stripAccents(it?.name || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const qty = Number(it?.qty || 1).toFixed(3);
    const total = Number(it?.total || 0).toFixed(2);
    return `${code}|${name}|${qty}|${total}`;
  };

  for (const list of [existingItems, newItems]) {
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (!it || !String(it.name || '').trim()) continue;
      const sig = buildSig(it);
      if (seen.has(sig)) continue;
      seen.add(sig);
      result.push({
        name: String(it.name).trim(),
        code: String(it.code || '').trim(),
        qty: Number(it.qty) || 1,
        unit: String(it.unit || 'UN').trim().toUpperCase(),
        unitPrice: Number(it.unitPrice) || 0,
        total: Number(it.total) || 0,
      });
    }
  }

  return result;
}

/**
 * Executa Google ML Kit Text Recognition offline na imagem fornecida (Android/iOS).
 */
export async function recognizeInvoiceImageUri(imageUri) {
  if (!imageUri) {
    return { ok: false, error: 'Nenhuma foto selecionada para leitura.' };
  }
  if (Platform.OS === 'web') {
    return {
      ok: false,
      error: 'O reconhecimento automático de foto (OCR offline) funciona no app Android/iOS.',
    };
  }

  let TextRecognition;
  try {
    const mod = require('@react-native-ml-kit/text-recognition');
    TextRecognition = mod?.default || mod;
  } catch (e) {
    return {
      ok: false,
      error: 'Módulo de OCR nativo indisponível nesta compilação do app.',
    };
  }

  if (!TextRecognition || typeof TextRecognition.recognize !== 'function') {
    return {
      ok: false,
      error: 'Reconhecedor de texto não inicializado no dispositivo.',
    };
  }

  try {
    const result = await TextRecognition.recognize(String(imageUri), 'Latin');
    const parsed = parseInvoiceOcrResult(result);
    return {
      ok: parsed.ok,
      parsed,
      rawText: parsed.rawText,
      linesCount: parsed.reconstructedLines.length,
      error: parsed.ok
        ? null
        : 'Não foi possível identificar itens ou valor legíveis nessa foto. Tente uma foto mais nítida e bem iluminada.',
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Falha ao processar a foto com o OCR do aparelho.',
    };
  }
}
