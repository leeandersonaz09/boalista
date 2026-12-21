/**
 * Utilitários puros (sem dependências circulares) para higienização, extração
 * de marca/volume/categoria, avaliação de qualidade e seleção do melhor nome
 * de produto entre múltiplas fontes (SEFAZ-BA, catálogo local, OpenFoodFacts etc.).
 */

export function normalizeProductSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function compactAlphaNum(str) {
  return normalizeProductSearchText(str).replace(/[^a-z0-9]/g, '');
}

const KNOWN_BRANDS = [
  'CANELINHA DA ROCHA',
  'SAO JOAO DA BARRA',
  'SANGUE DO VALE',
  'BARAO DO NORTE',
  'LEAO DO NORTE',
  'WHITE HORSE',
  'BLACK WHITE',
  'BLACK FIRE',
  'OLD EIGHT',
  'OLD PARR',
  'RED LABEL',
  'DOM BOSCO',
  'DEL VALLE',
  'COCA-COLA',
  'TIO JOAO',
  'RED BULL',
  'PIRACANJUBA',
  'PERESTROIKA',
  'LIEBFRAUMILCH',
  'CORTEZANO',
  'CATAFESTA',
  'CHANDELLE',
  'HELLMANNS',
  'ANTARCTICA',
  'PIRAKIDS',
  'TODDYNHO',
  'BAUDUCCO',
  'PARMALAT',
  'GATORADE',
  'HEINEKEN',
  'ITAIPAVA',
  'PERDIGAO',
  'CAMPARI',
  'ABSOLUT',
  'NATASHA',
  'GINTUDO',
  'NINNOFF',
  'CERESER',
  'PERGOLA',
  'REGIONE',
  'TAMPICO',
  'MELITTA',
  'MONSTER',
  'DREHER',
  'CANCAO',
  'RANDON',
  'MARATA',
  'NESCAU',
  'ITAMBE',
  'BETANIA',
  'PRONTU',
  'GOLITO',
  'ENERUP',
  'ITALAC',
  'NESTLE',
  'GAROTO',
  'BRAHMA',
  'AMSTEL',
  'SPRITE',
  'DOMUS',
  'SLOVA',
  'AMARE',
  'VALLE',
  'PILAO',
  'SADIA',
  'SEARA',
  'HEINZ',
  'LACTA',
  'PEPSI',
  'FANTA',
  'CAMIL',
  'GALLO',
  'QUALY',
  'VIGOR',
  'TIROL',
  'SKYY',
  'PITU',
  'YULO',
  'KAPO',
  'DOVE',
  'NEVE',
  'SKOL',
  'LIZA',
  'SOYA',
  'OMO',
  'YPE',
  '3G',
];

const SORTED_BRANDS = [...KNOWN_BRANDS].sort((a, b) => b.length - a.length);

const CATEGORY_MAP_PT = [
  { match: /^(boissons|beverages|drinks|soft drinks|grape nectars|fruit juices|juices|nectars|sucos)$/i, pt: 'Bebidas' },
  { match: /(vodka|whisky|whiskey|wine|vinho|spirits|alcoholic|bebidas alcoolicas|liqueur|gin|rum|conhaque|cachaca)/i, pt: 'Bebidas Alcoólicas' },
  { match: /(uht milk|leites com chocolate|bebidas lacteas|dairy|milk)/i, pt: 'Laticínios & Bebidas Lácteas' },
  { match: /(nao alcoolicas|non[- ]alcoholic)/i, pt: 'Bebidas Não Alcoólicas' },
  { match: /(acucares|sugars|sweets)/i, pt: 'Mercearia' },
  { match: /(outros alimentos|general|groceries)/i, pt: 'Mercearia' },
];

const PDV_ABBREV_PREFIX_RE = /^(BEB|BEB\s+C|BEB\s+ALC|BEB\s+LAC|BEB\s+MISTA|BEB\s+ENE|COQ|EB\.)\s+/i;
const TRUNCATED_END_RE = /(\s(?:S|C|D|E|F|L|M|N|P|R|T|V|1|2|75|200|250|900|UMB|LIM|MOR|SVE|MOSCA|MARAC|MARACU|FRUVE|CATAF|CITR|TRAD|PESSEG))$/i;

/**
 * Extrai e normaliza volume/peso com unidade explícita (ML, L, G, KG, CL).
 * Rejeita números soltos sem unidade (ex.: "60", "200") para evitar poluição.
 * Ex.: "1X900ML" -> "900ML", "900 ml" -> "900ML", "1 l" -> "1L".
 */
export function extractQuantityFromText(text) {
  const src = String(text || '').toUpperCase().replace(/\u00A0/g, ' ').trim();
  if (!src) return '';

  // Remove padrões enganosos de rendimento (ex.: "5LITROS" em refresco em pó 500G) apenas ao procurar volume principal
  const multMatch = src.match(/\b\d+\s*[X×]\s*(\d+(?:[.,]\d+)?)\s*(ML|CL|L|KG|G)\b/i);
  if (multMatch) {
    const val = multMatch[1].replace('.', ',');
    const unit = multMatch[2].toUpperCase();
    return `${val}${unit}`;
  }

  // Se houver G/KG junto de "LITROS" (ex.: "500G ABACAXI 5LITROS"), prioriza o peso real do pacote (G/KG)
  const weightMatch = src.match(/(?:^|[\s\-(])(\d+(?:[.,]\d+)?)\s*(KG|G)\b/i);
  const mlMatch = src.match(/(?:^|[\s\-(])(\d+(?:[.,]\d+)?)\s*(ML|CL)\b/i);
  const literMatch = src.match(/(?:^|[\s\-(])(\d+(?:[.,]\d+)?)\s*(L|LT|LTS|LITRO|LITROS)\b/i);

  if (weightMatch && literMatch && Number(literMatch[1].replace(',', '.')) >= 2 && /REFRESCO|PO\b|SACHE/i.test(src)) {
    return `${weightMatch[1].replace('.', ',')}${weightMatch[2].toUpperCase()}`;
  }
  if (mlMatch) {
    return `${mlMatch[1].replace('.', ',')}${mlMatch[2].toUpperCase()}`;
  }
  if (literMatch) {
    return `${literMatch[1].replace('.', ',')}L`;
  }
  if (weightMatch) {
    return `${weightMatch[1].replace('.', ',')}${weightMatch[2].toUpperCase()}`;
  }

  return '';
}

/**
 * Higieniza string de marca vinda de APIs externas (ex.: OpenFoodFacts):
 * "ABSOLUT, THE ABSOLUT COMPANY AKTIEBOLAG" -> "ABSOLUT".
 */
export function cleanBrandLabel(rawBrand) {
  let s = String(rawBrand || '').trim();
  if (!s) return '';

  // Se vier lista separada por vírgula com razão social, mantém apenas a primeira marca
  if (s.includes(',')) {
    s = s.split(',')[0].trim();
  }

  // Remove sufixos societários comuns
  s = s
    .replace(/\b(S\.?\s*A\.?|S\/A|LTDA\.?|AKTIEBOLAG|INC\.?|CORP\.?|LLC|LTD\.?|CO\.?|IND\.?\s*E\s*COM\.?|IND\.?|COM\.?)\b/gi, ' ')
    .replace(/&+$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s || s.length < 2) return '';
  // Evita razão social muito longa que não seja marca real
  if (s.length > 34) return '';

  return s.toUpperCase();
}

/**
 * Infere marca conhecida a partir do nome do produto (insensível a acento).
 */
export function inferBrandFromProductName(name) {
  const norm = ` ${normalizeProductSearchText(name)} `;
  if (norm.trim().length < 2) return '';

  for (const brand of SORTED_BRANDS) {
    const bNorm = normalizeProductSearchText(brand);
    const escaped = bNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    if (re.test(norm)) {
      return brand;
    }
  }
  return '';
}

/**
 * Traduz/limpa categorias estrangeiras ou listas multi-tag vindas do OpenFoodFacts.
 */
export function cleanCategoryLabel(rawCat) {
  const raw = String(rawCat || '').trim();
  if (!raw) return '';

  const parts = raw
    .split(/[,>]/)
    .map((p) => p.replace(/^(en|fr|es|pt):/i, '').trim())
    .filter(Boolean);

  for (const part of parts) {
    for (const rule of CATEGORY_MAP_PT) {
      if (rule.match.test(part)) {
        return rule.pt;
      }
    }
  }

  // Descarta tags ainda claramente estrangeiras se houver só isso
  const first = parts[0] || '';
  if (/^(en:|fr:|es:|boissons|beverages|grape nectars|uht milk)/i.test(first)) {
    return 'Bebidas';
  }
  return first.slice(0, 40) || '';
}

/**
 * Avalia a qualidade legível de uma descrição de produto vinda de NFC-e / catálogo / API.
 * Penaliza abreviações típicas de PDV e cortes no final da string.
 */
export function assessProductNameQuality(rawName) {
  const name = String(rawName || '').replace(/\s+/g, ' ').trim();
  const reasons = [];
  if (!name) return { score: -100, isSuspicious: true, reasons: ['empty'] };

  let score = 0;
  const upper = name.toUpperCase();
  const len = name.length;

  // Faixa saudável de leitura humana
  if (len >= 18 && len <= 56) score += 20;
  else if (len >= 12 && len < 18) score += 8;
  else if (len < 12) {
    score -= 22;
    reasons.push('too_short');
  } else if (len > 62) {
    score -= 10;
    reasons.push('too_long');
  }

  // Recompensa volume/peso explícito
  const qty = extractQuantityFromText(name);
  if (qty) {
    score += 18;
  } else {
    score -= 14;
    reasons.push('missing_unit');
  }

  // Penaliza abreviações/prefixos de cupom fiscal
  if (PDV_ABBREV_PREFIX_RE.test(upper)) {
    score -= 18;
    reasons.push('pdv_prefix');
  }
  if (/\b(RESFRECO|CATAF|FRUVE|MARACU|MARAC|MOSCA|SVE|EMB\.C\/)\b/i.test(upper)) {
    score -= 16;
    reasons.push('pdv_abbrev');
  }
  if (/\sUN$/i.test(upper)) {
    score -= 4;
  }
  if (/\s-\s*$/.test(upper)) {
    score -= 5;
  }
  if (TRUNCATED_END_RE.test(upper) && !qty) {
    score -= 28;
    reasons.push('truncated_ending');
  } else if (TRUNCATED_END_RE.test(upper)) {
    score -= 16;
    reasons.push('truncated_ending');
  }

  // Penaliza duplicação de volume (ex.: "200ML 200 ML", "1L 1 L")
  const qtyMatches = upper.match(/\b\d+(?:[.,]\d+)?\s*(?:ML|L|G|KG)\b/g) || [];
  if (qtyMatches.length >= 2) {
    score -= 12;
    reasons.push('duplicate_measure');
  }

  const wordCount = name.split(/\s+/).filter(Boolean).length;
  if (wordCount >= 3 && wordCount <= 8) score += 8;

  const isSuspicious =
    reasons.includes('too_short') ||
    reasons.includes('truncated_ending') ||
    reasons.includes('pdv_prefix') ||
    reasons.includes('pdv_abbrev') ||
    reasons.includes('missing_unit') ||
    score < 12;

  return { score, isSuspicious, reasons };
}

/**
 * Seleciona a melhor descrição dentre todas as fontes candidatas disponíveis.
 * Nunca deixa `/sugestao/` truncado vencer uma descrição mais completa de `/produtos/` ou catálogo local.
 */
export function selectBestProductName(candidates = []) {
  const SOURCE_BONUS = {
    cosmos: 14,
    catalog_local: 10,
    sefaz_produtos: 8,
    openfoodfacts: 6,
    openbeautyfacts: 6,
    barcodemonster: 4,
    upcitemdb: 4,
    sefaz_sugestao: -10,
  };

  let best = null;
  for (const cand of candidates) {
    const cleanName = String(cand?.name || '').replace(/\s+/g, ' ').trim();
    if (!cleanName) continue;
    const quality = assessProductNameQuality(cleanName);
    const bonus =
      typeof cand.priorityBonus === 'number'
        ? cand.priorityBonus
        : (SOURCE_BONUS[cand.source] ?? 0);
    const totalScore = quality.score + bonus;

    if (!best || totalScore > best.totalScore) {
      best = {
        bestName: cleanName,
        rawSourceName: cleanName,
        nameSource: cand.source || 'unknown',
        quality,
        totalScore,
      };
    }
  }

  if (!best) {
    return {
      bestName: '',
      rawSourceName: '',
      nameSource: 'none',
      quality: { score: -100, isSuspicious: true, reasons: ['empty'] },
      totalScore: -100,
    };
  }
  return best;
}

/**
 * Formata nome de produto em PT-BR evitando duplicar marca (insensível a acento/espaço)
 * ou volume (ex.: "1L" vs "1 L", "200ML" vs "200G") e descartando ruído/razão social.
 */
export function formatSmartProductName(rawName, brand = '', quantity = '') {
  let finalName = String(rawName || '')
    .toUpperCase()
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!finalName) return '';

  // Remove ruídos comuns em inglês vindos de catálogos globais e traço pendurado no fim
  finalName = finalName
    .replace(/\b(PRODUCT|OF|BRAND|PACK|WEIGHT)\b/g, ' ')
    .replace(/\s+-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const cleanedBrand = cleanBrandLabel(brand);
  if (cleanedBrand) {
    const nameCompact = compactAlphaNum(finalName);
    const brandCompact = compactAlphaNum(cleanedBrand);
    const brandTokens = normalizeProductSearchText(cleanedBrand)
      .split(/\s+/)
      .filter((t) => t.length >= 4);
    const hasBrandCompact = brandCompact.length >= 3 && nameCompact.includes(brandCompact);
    const hasAnyDistinctToken = brandTokens.some((t) => nameCompact.includes(t));
    if (!hasBrandCompact && !hasAnyDistinctToken) {
      finalName = `${cleanedBrand} ${finalName}`;
    }
  }

  const normalizedExistingQty = extractQuantityFromText(finalName);
  const normalizedInputQty = extractQuantityFromText(quantity);
  if (!normalizedExistingQty && normalizedInputQty) {
    finalName = `${finalName} ${normalizedInputQty}`;
  }

  return finalName.replace(/\s+/g, ' ').trim();
}
