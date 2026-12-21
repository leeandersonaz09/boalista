/**
 * Motor criptográfico HMAC-MD5 do BoaLista (extraído via engenharia reversa de Product.hash / Laky.e)
 * Permite consultar diretamente os 26.547 produtos com código de barras do banco original do APK.
 */

export const BOALISTA_HMAC_KEY_HEX =
  '5344031441135243562c444614041245584344464557132516151715440a53124c504c252b29085344302f254441530951';

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return bytes;
}

function utf8ToBytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const utf8 = unescape(encodeURIComponent(str));
  const bytes = new Uint8Array(utf8.length);
  for (let i = 0; i < utf8.length; i++) {
    bytes[i] = utf8.charCodeAt(i);
  }
  return bytes;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;

    out += BASE64_CHARS[b0 >> 2];
    out += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += has1 ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += has2 ? BASE64_CHARS[b2 & 0x3f] : '=';
  }
  return out;
}

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
}

function rotl(x, n) {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

/**
 * Implementação MD5 pura operando sobre Uint8Array.
 * @param {Uint8Array} input
 * @returns {Uint8Array} digest de 16 bytes
 */
export function md5Bytes(input) {
  const origLen = input.length;
  const bitLen = origLen * 8;
  const paddedLen = (((origLen + 8) >>> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(input);
  buf[origLen] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const M = new Uint32Array(16);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      const temp = D;
      D = C;
      C = B;
      const sum = (A + (F >>> 0) + MD5_K[i] + M[g]) >>> 0;
      B = (B + rotl(sum, MD5_SHIFTS[i])) >>> 0;
      A = temp;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}

/**
 * Calcula HMAC-MD5 em Base64 usando uma chave binária e mensagem string.
 * @param {Uint8Array} keyBytes
 * @param {string} messageStr
 * @returns {string}
 */
export function hmacMd5Base64(keyBytes, messageStr) {
  const BLOCK_SIZE = 64;
  let key = keyBytes;
  if (key.length > BLOCK_SIZE) {
    key = md5Bytes(key);
  }

  const oKeyPad = new Uint8Array(BLOCK_SIZE);
  const iKeyPad = new Uint8Array(BLOCK_SIZE);
  for (let i = 0; i < BLOCK_SIZE; i++) {
    const k = i < key.length ? key[i] : 0;
    oKeyPad[i] = k ^ 0x5c;
    iKeyPad[i] = k ^ 0x36;
  }

  const msgBytes = utf8ToBytes(messageStr);
  const innerInput = new Uint8Array(BLOCK_SIZE + msgBytes.length);
  innerInput.set(iKeyPad, 0);
  innerInput.set(msgBytes, BLOCK_SIZE);
  const innerHash = md5Bytes(innerInput);

  const outerInput = new Uint8Array(BLOCK_SIZE + 16);
  outerInput.set(oKeyPad, 0);
  outerInput.set(innerHash, BLOCK_SIZE);
  const digest = md5Bytes(outerInput);

  return bytesToBase64(digest);
}

const KEY_BYTES = hexToBytes(BOALISTA_HMAC_KEY_HEX);

/**
 * Gera o hash HMAC-MD5 Base64 exato usado na coluna `product_hashed_barcode` do APK BoaLista.
 * @param {string} ean
 * @returns {string}
 */
export function hashBarcodeBoaLista(ean) {
  const clean = String(ean || '').trim();
  if (!clean) return '';
  return hmacMd5Base64(KEY_BYTES, clean);
}

/**
 * Normaliza código de barras removendo caracteres não numéricos.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeBarcode(raw) {
  return String(raw || '').replace(/[^0-9]/g, '');
}

/**
 * Valida código EAN-13, EAN-8, UPC-A ou GTIN-14 pelo dígito verificador.
 * @param {string} raw
 * @returns {{ valid: boolean, format: string, normalized: string }}
 */
export function validateEAN13(raw) {
  const code = normalizeBarcode(raw);
  if (![8, 12, 13, 14].includes(code.length)) {
    return { valid: false, format: 'DESCONHECIDO', normalized: code };
  }

  const digits = code.split('').map(Number);
  const checkDigit = digits[digits.length - 1];
  let sum = 0;
  // Módulo 10 padrão GS1 (da direita para a esquerda sem o dígito verificador, peso 3 e 1 alternados)
  for (let i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
    sum += digits[i] * (pos % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  const formatMap = { 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13', 14: 'GTIN-14' };
  return {
    valid: checkDigit === expected,
    format: formatMap[code.length] || 'EAN',
    normalized: code,
  };
}

// Tabelas de codificação EAN-13 para renderização visual fiel
const L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];
const G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];
const R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];
const FIRST_DIGIT_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

/**
 * Gera padrão de barras binário (string de '0' e '1') para exibir o código de barras visualmente.
 * @param {string} raw
 * @returns {{ bits: string, displayCode: string }}
 */
export function generateVisualBarcodePattern(raw) {
  let code = normalizeBarcode(raw);
  if (code.length === 12) code = '0' + code;
  if (code.length === 8) {
    let bits = '101';
    for (let i = 0; i < 4; i++) bits += L_CODES[Number(code[i])];
    bits += '01010';
    for (let i = 4; i < 8; i++) bits += R_CODES[Number(code[i])];
    bits += '101';
    return { bits, displayCode: code };
  }

  if (code.length !== 13) {
    const padded = (code + '0000000000000').slice(0, 13);
    code = padded;
  }

  const firstDigit = Number(code[0]);
  const parity = FIRST_DIGIT_PARITY[firstDigit] || 'LLLLLL';

  let bits = '101';
  for (let i = 1; i <= 6; i++) {
    const d = Number(code[i]);
    bits += parity[i - 1] === 'L' ? L_CODES[d] : G_CODES[d];
  }
  bits += '01010';
  for (let i = 7; i <= 12; i++) {
    const d = Number(code[i]);
    bits += R_CODES[d];
  }
  bits += '101';

  return { bits, displayCode: code };
}
