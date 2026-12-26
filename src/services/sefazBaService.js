/**
 * Integração direta com a API do Preço da Hora Bahia (SEFAZ-BA - Notas Fiscais NFC-e / NF-e),
 * Orquestrador Multi-Fontes por Código de Barras (SEFAZ-BA + Cosmos Bluesoft + OpenFoodFacts +
 * OpenBeautyFacts + BarcodeMonster + UPCItemDB), Cache Local com TTL e Motor de Menor Preço.
 *
 * 100% local / client-side no aparelho (React Native / Expo) sem servidor externo.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeText } from './catalogEngine';
import { inferStoreGroupId } from './locationService';
import {
  extractQuantityFromText,
  cleanBrandLabel,
  inferBrandFromProductName,
  cleanCategoryLabel,
  assessProductNameQuality,
  selectBestProductName,
  formatSmartProductName as formatSmartProductNameBase,
} from '../utils/productNameUtils';

const PRECODAHORA_BASE_URL = 'https://precodahora.ba.gov.br';
const CACHE_STORAGE_KEY = 'BOALISTA_TTL_CACHE_V1';
const SEFAZ_TIMEOUT_MS = 4000;
const BARCODE_TIMEOUT_MS = 3200;

export const METADATA_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
export const PRICES_TTL_MS = 4 * 60 * 60 * 1000; // 4 horas

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

export const BAHIA_MUNICIPIOS_COORDS = {
  salvador: { latitude: -12.9714, longitude: -38.5014, codmun: 2927408, city: 'Salvador' },
  'lauro de freitas': { latitude: -12.8944, longitude: -38.3222, codmun: 2919207, city: 'Lauro de Freitas' },
  camacari: { latitude: -12.6975, longitude: -38.3242, codmun: 2905701, city: 'Camaçari' },
  'feira de santana': { latitude: -12.2733, longitude: -38.9556, codmun: 2910800, city: 'Feira de Santana' },
  'vitoria da conquista': { latitude: -14.8619, longitude: -40.8444, codmun: 2933307, city: 'Vitória da Conquista' },
  itabuna: { latitude: -14.7876, longitude: -39.2781, codmun: 2914802, city: 'Itabuna' },
  ilheus: { latitude: -14.7935, longitude: -39.0464, codmun: 2913606, city: 'Ilhéus' },
  juazeiro: { latitude: -9.4162, longitude: -40.5033, codmun: 2918407, city: 'Juazeiro' },
  'simoes filho': { latitude: -12.7866, longitude: -38.4039, codmun: 2930709, city: 'Simões Filho' },
  candeias: { latitude: -12.6733, longitude: -38.5516, codmun: 2906501, city: 'Candeias' },
  alagoinhas: { latitude: -12.1356, longitude: -38.4192, codmun: 2900702, city: 'Alagoinhas' },
  jequie: { latitude: -13.8578, longitude: -40.0836, codmun: 2918001, city: 'Jequié' },
  barreiras: { latitude: -12.1528, longitude: -44.99, codmun: 2903201, city: 'Barreiras' },
  'teixeira de freitas': { latitude: -17.535, longitude: -39.7419, codmun: 2931350, city: 'Teixeira de Freitas' },
  'porto seguro': { latitude: -16.4497, longitude: -39.0647, codmun: 2925303, city: 'Porto Seguro' },
  'paulo afonso': { latitude: -9.4061, longitude: -38.2147, codmun: 2924009, city: 'Paulo Afonso' },
  'santo antonio de jesus': { latitude: -12.9689, longitude: -39.2614, codmun: 2928703, city: 'Santo Antônio de Jesus' },
  eunapolis: { latitude: -16.3775, longitude: -39.5803, codmun: 2910727, city: 'Eunápolis' },
  valenca: { latitude: -13.3703, longitude: -39.0731, codmun: 2932903, city: 'Valença' },
  jacobina: { latitude: -11.1806, longitude: -40.5183, codmun: 2917508, city: 'Jacobina' },
  irece: { latitude: -11.3042, longitude: -41.8558, codmun: 2914604, city: 'Irecê' },
  'senhor do bonfim': { latitude: -10.4614, longitude: -40.1894, codmun: 2930105, city: 'Senhor do Bonfim' },
  guanambi: { latitude: -14.2233, longitude: -42.7814, codmun: 2911709, city: 'Guanambi' },
  itapetinga: { latitude: -15.2489, longitude: -40.2478, codmun: 2916401, city: 'Itapetinga' },
  brumado: { latitude: -14.2036, longitude: -41.6653, codmun: 2904605, city: 'Brumado' },
};

/**
 * Resolve latitude/longitude (e código IBGE quando disponível) a partir da localização do usuário
 * ou tabela local de municípios baianos (fallback Salvador - BA).
 */
export function resolveBahiaCoordinates(userLocation = null) {
  if (
    userLocation &&
    Number.isFinite(Number(userLocation.latitude)) &&
    Number.isFinite(Number(userLocation.longitude))
  ) {
    const cityKey = normalizeText(userLocation.city || '');
    const cityMatch = BAHIA_MUNICIPIOS_COORDS[cityKey];
    return {
      latitude: Number(userLocation.latitude),
      longitude: Number(userLocation.longitude),
      codmun: cityMatch?.codmun || '',
      city: userLocation.city || cityMatch?.city || 'Salvador',
      state: String(userLocation.state || 'BA').toUpperCase(),
    };
  }

  const normCity = normalizeText(String(userLocation?.city || '').split(' - ')[0]);
  if (normCity && BAHIA_MUNICIPIOS_COORDS[normCity]) {
    return { ...BAHIA_MUNICIPIOS_COORDS[normCity], state: 'BA' };
  }
  for (const [k, coords] of Object.entries(BAHIA_MUNICIPIOS_COORDS)) {
    if (normCity && (normCity.includes(k) || k.includes(normCity))) {
      return { ...coords, state: 'BA' };
    }
  }
  return { ...BAHIA_MUNICIPIOS_COORDS.salvador, state: 'BA' };
}

/**
 * Monta chave padronizada para o cache local com TTL.
 */
export function buildSearchCacheKey({ eanOrQuery = '', latitude = -12.9714, longitude = -38.5014, radiusKm = 15 } = {}) {
  const token = normalizeText(eanOrQuery).replace(/[^a-z0-9]+/g, '_') || 'all';
  const lat = Number(latitude || -12.9714).toFixed(2);
  const lng = Number(longitude || -38.5014).toFixed(2);
  return `CACHE_SEARCH_${token}_${lat}_${lng}_${radiusKm}`;
}

/**
 * Gerenciador de Cache Local com TTL (em memória + persistido via AsyncStorage).
 */
const memCache = new Map();
let cacheHydrated = false;
let cacheFlushTimer = null;

async function hydrateCacheFromStorage() {
  if (cacheHydrated) return;
  cacheHydrated = true;
  try {
    const raw = await AsyncStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const now = Date.now();
    if (parsed && typeof parsed === 'object') {
      for (const [k, entry] of Object.entries(parsed)) {
        if (entry && entry.expiresAt && entry.expiresAt > now) {
          memCache.set(k, entry);
        }
      }
    }
  } catch (e) {
    // segue com cache em memória
  }
}

async function flushCacheToStorage() {
  try {
    const now = Date.now();
    const obj = {};
    let count = 0;
    for (const [k, entry] of memCache.entries()) {
      if (entry && entry.expiresAt > now) {
        obj[k] = entry;
        count++;
        if (count >= 120) break;
      }
    }
    await AsyncStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch (e) {
    // falha silenciosa
  }
}

function scheduleCacheFlush() {
  if (cacheFlushTimer) clearTimeout(cacheFlushTimer);
  cacheFlushTimer = setTimeout(() => {
    cacheFlushTimer = null;
    flushCacheToStorage();
  }, 400);
}

export const LocalCacheManager = {
  async get(key, now = Date.now()) {
    await hydrateCacheFromStorage();
    const entry = memCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      memCache.delete(key);
      return null;
    }
    return entry.data;
  },

  async set(key, data, ttlMs = PRICES_TTL_MS, now = Date.now()) {
    await hydrateCacheFromStorage();
    memCache.set(key, {
      data,
      createdAt: now,
      expiresAt: now + ttlMs,
    });
    // Persiste em background sem bloquear a resposta do scanner
    scheduleCacheFlush();
  },

  async prune(now = Date.now()) {
    await hydrateCacheFromStorage();
    let removed = 0;
    for (const [k, entry] of memCache.entries()) {
      if (!entry || entry.expiresAt <= now) {
        memCache.delete(k);
        removed++;
      }
    }
    if (removed > 0) await flushCacheToStorage();
    return removed;
  },

  async clearAll() {
    memCache.clear();
    cacheHydrated = true;
    try {
      await AsyncStorage.setItem(CACHE_STORAGE_KEY, '{}');
    } catch (e) {}
  },
};

function titleCaseClean(str) {
  return String(str || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (['de', 'da', 'do', 'dos', 'das', 'e'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/**
 * Normaliza razão social ruidosa de nota fiscal para um nome legível de mercado e filial/bairro.
 */
export function normalizeSefazStoreName(est = {}) {
  const rawName = String(est?.nomeEstabelecimento || 'Mercado Local BA').trim();
  const groupId = inferStoreGroupId(rawName);
  const bairro = String(est?.bairro || '').trim();
  const city = titleCaseClean(est?.municipio || 'Salvador') || 'Salvador';
  const street = String(est?.endLogradouro || '').trim();

  const knownDisplay = {
    atakarejo: 'Atakarejo',
    total_atacado: 'Total Atacado',
    assai: 'Assaí Atacadista',
    atacadao: 'Atacadão',
    gbarbosa: 'GBarbosa',
    mercantil: 'Mercantil Atacado',
    hiperideal: 'Hiperideal',
    redemix: 'RedeMix',
    novo_mix: 'Novo Mix',
    perini: 'Perini',
    mix_mateus: 'Mix Mateus',
    sams_club: "Sam's Club",
    carrefour: 'Carrefour',
    pao_de_acucar: 'Pão de Açúcar',
    extra: 'Extra Mercado',
    bompreco: 'Bompreço',
  };

  let cleanBase = knownDisplay[groupId] || '';
  if (!cleanBase) {
    cleanBase = rawName
      .replace(/^\d{2}\.?\d{3}\.?\d{3}\/?\d{0,4}-?\d{0,2}\s*/g, '') // remove prefixo CNPJ tipo MEI
      .replace(/\b(DISTRIBUIDOR DE ALIMENTOS E BEBIDAS|DIST\.? DE ALIM\.? E BEB\.?|COMERCIO VAREJISTA|COM\.? VAREJ\.?|SUPERMERCADOS?|ATACADISTA|ATACAREJO|ALIMENTOS|EIRELI|LTDA\.?|S\.?\/?A\.?)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    cleanBase = titleCaseClean(cleanBase) || titleCaseClean(rawName) || 'Mercado Local';
  }

  const cleanBairro = titleCaseClean(bairro);
  const cleanStreet = titleCaseClean(street);
  const branchName = cleanBairro
    ? cleanStreet
      ? `${cleanBase} • ${cleanBairro} (${cleanStreet})`
      : `${cleanBase} • ${cleanBairro}`
    : `${cleanBase} (${city})`;

  const address = [street, est?.endNumero, bairro, city, est?.uf || 'BA']
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .join(', ');

  return {
    rawName,
    cleanBase,
    groupId,
    branchName,
    neighborhood: cleanBairro,
    city,
    state: String(est?.uf || 'BA').toUpperCase(),
    cnpj: String(est?.cnpj || '').trim(),
    address,
    latitude: Number.isFinite(Number(est?.latitude)) ? Number(est.latitude) : null,
    longitude: Number.isFinite(Number(est?.longitude)) ? Number(est.longitude) : null,
  };
}

/**
 * Extrai token CSRF do HTML do Preço da Hora (`<input id="validate" data-id="...">`).
 */
export function extractCsrfTokenFromHtml(html) {
  const src = String(html || '');
  const m1 = src.match(/id=["']validate["'][^>]*data-id=["']([^"']+)["']/i);
  if (m1?.[1]) return m1[1];
  const m2 = src.match(/data-id=["']([^"']+)["'][^>]*id=["']validate["']/i);
  if (m2?.[1]) return m2[1];
  return '';
}

function normalizeSefazImageUrl(rawUrl, ean) {
  const s = String(rawUrl || '').trim();
  if (s && !s.includes('/default')) {
    return s.replace(/^http:\/\//i, 'https://');
  }
  if (ean && /^\d{8,14}$/.test(String(ean))) {
    return `https://api.precodahora.ba.gov.br/v1/images/${ean}`;
  }
  return null;
}

/**
 * Faz o parse puro da resposta JSON do endpoint POST `/produtos/` do Preço da Hora SEFAZ-BA.
 */
export function parseSefazBaProductsJson(json, fallbackCity = 'Salvador') {
  const list = Array.isArray(json?.resultado) ? json.resultado : [];
  const offers = [];

  for (const row of list) {
    const prod = row?.produto || {};
    const est = row?.estabelecimento || {};
    const rawPrice = Number(prod.precoUnitario ?? prod.precoLiquido ?? prod.precoBruto);
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;

    const bruto = Number(prod.precoBruto);
    const originalValue = Number.isFinite(bruto) && bruto > rawPrice ? Number(bruto.toFixed(2)) : null;

    const rawGtin = String(prod.gtin || prod.codProduto || '').replace(/\D/g, '');
    const ean = /^\d{8,14}$/.test(rawGtin) ? rawGtin : null;
    const productName = String(prod.descricao || '').trim();
    if (!productName) continue;

    const distKmRaw = Number(est.distancia);
    const distanceKm = Number.isFinite(distKmRaw) && distKmRaw >= 0 ? Number(distKmRaw.toFixed(2)) : null;
    const distanceMeters = distanceKm !== null ? Math.round(distanceKm * 1000) : null;
    const storeInfo = normalizeSefazStoreName({ ...est, municipio: est.municipio || fallbackCity });

    offers.push({
      productName,
      price: Number(rawPrice.toFixed(2)),
      originalValue,
      ean,
      barcode: ean,
      imageUrl: normalizeSefazImageUrl(prod.foto, ean),
      unitAbbr: String(prod.unidade || 'UN').trim().toLowerCase(),
      saleDate: prod.data || null,
      intervalLabel: prod.intervalo || 'Nota fiscal recente',
      timeSpanSec: Number(prod.timeSpan) || null,
      ncmGroup: prod.ncmGrupo || '',
      tipoNFe: prod.tipoNFe || 65,
      promoTag: prod.desconto ? 'Desconto NFC-e SEFAZ-BA' : 'Nota Fiscal SEFAZ-BA',
      source: 'sefaz_ba',
      storeInfo,
      storeName: storeInfo.cleanBase,
      branchName: storeInfo.branchName,
      groupId: storeInfo.groupId,
      city: storeInfo.city,
      state: storeInfo.state,
      distanceKm,
      distanceMeters,
    });
  }

  offers.sort((a, b) => {
    if (a.price !== b.price) return a.price - b.price;
    return (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
  });

  return offers;
}

/**
 * Ranqueia ofertas pelo menor preço e calcula economia potencial máxima.
 */
export function aggregateLowestPrices(offers = []) {
  const valid = (Array.isArray(offers) ? offers : [])
    .filter((o) => Number.isFinite(Number(o?.price)) && Number(o.price) > 0)
    .map((o) => ({ ...o, price: Number(Number(o.price).toFixed(2)) }));

  if (valid.length === 0) {
    return {
      ranked: [],
      count: 0,
      minPrice: null,
      maxPrice: null,
      avgPrice: null,
      bestStoreName: null,
      maxSavings: 0,
      maxSavingsPct: 0,
    };
  }

  valid.sort((a, b) => {
    if (a.price !== b.price) return a.price - b.price;
    return (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
  });

  const ranked = valid.map((item, idx) => ({
    ...item,
    isBestValue: idx === 0,
    isLowest: idx === 0,
  }));

  const minPrice = ranked[0].price;
  const maxPrice = ranked[ranked.length - 1].price;
  const sum = ranked.reduce((acc, it) => acc + it.price, 0);
  const avgPrice = Number((sum / ranked.length).toFixed(2));
  const maxSavings = Number(Math.max(0, maxPrice - minPrice).toFixed(2));
  const maxSavingsPct = maxPrice > minPrice ? Math.round((maxSavings / maxPrice) * 100) : 0;
  const bestStoreName = ranked[0].branchName || ranked[0].storeName || ranked[0].storeInfo?.cleanBase || 'Mercado';

  return {
    ranked,
    count: ranked.length,
    minPrice,
    maxPrice,
    avgPrice,
    bestStoreName,
    maxSavings,
    maxSavingsPct,
  };
}

function encodeFormBody(obj) {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = SEFAZ_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSefazBaCsrfSession(timeoutMs = SEFAZ_TIMEOUT_MS) {
  const resp = await fetchWithTimeout(
    `${PRECODAHORA_BASE_URL}/produtos/`,
    {
      method: 'GET',
      credentials: 'include',
      headers: {
        'User-Agent': MOBILE_UA,
        Accept: 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'pt-BR,pt;q=0.9',
      },
    },
    timeoutMs
  );
  const html = await resp.text();
  const csrfToken = extractCsrfTokenFromHtml(html);

  let setCookies = [];
  if (typeof resp.headers?.getSetCookie === 'function') {
    setCookies = resp.headers.getSetCookie();
  } else {
    const rawCookie = resp.headers?.get?.('set-cookie');
    if (rawCookie) setCookies = rawCookie.split(/,(?=[^;]+=[^;]+)/);
  }
  const cookieHeader = setCookies
    .map((c) => String(c || '').split(';')[0].trim())
    .filter(Boolean)
    .join('; ');

  if (!csrfToken) {
    throw new Error('CSRF token do Preço da Hora SEFAZ-BA não encontrado');
  }

  return { csrfToken, cookieHeader };
}

async function postSefazBaEndpoint(path, formObj, session, timeoutMs = SEFAZ_TIMEOUT_MS) {
  const headers = {
    'User-Agent': MOBILE_UA,
    Accept: '*/*',
    'Accept-Language': 'pt-BR,pt;q=0.9',
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    Origin: PRECODAHORA_BASE_URL,
    Referer: `${PRECODAHORA_BASE_URL}/produtos/`,
    'X-CSRFToken': session.csrfToken,
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (session.cookieHeader) {
    headers.Cookie = session.cookieHeader;
  }

  const resp = await fetchWithTimeout(
    `${PRECODAHORA_BASE_URL}${path}`,
    {
      method: 'POST',
      credentials: 'include',
      headers,
      body: encodeFormBody(formObj),
    },
    timeoutMs
  );
  if (!resp.ok) {
    throw new Error(`SEFAZ-BA HTTP ${resp.status}`);
  }
  return await resp.json();
}

/**
 * Consulta a base oficial SEFAZ-BA Preço da Hora (NFC-e / NF-e emitidas nas últimas 72h)
 * por código de barras GTIN/EAN OU termo textual, com cache local TTL e fallback elegante.
 */
export async function searchSefazBaPrecoDaHora({
  query = '',
  ean = '',
  userLocation = null,
  radiusKm = 15,
  hours = 72,
  useCache = true,
  timeoutMs = SEFAZ_TIMEOUT_MS,
} = {}) {
  const coords = resolveBahiaCoordinates(userLocation);
  const rawQuery = String(query || '').trim();
  const digits = String(ean || rawQuery).replace(/\D/g, '');
  const cleanEan = /^\d{8,14}$/.test(digits) ? digits : '';
  const searchTerm = cleanEan ? '' : rawQuery;

  if (!cleanEan && !searchTerm) {
    return { ok: false, offers: [], summary: aggregateLowestPrices([]), suggestions: [], fromCache: false };
  }

  const cacheKey = buildSearchCacheKey({
    eanOrQuery: cleanEan || searchTerm,
    latitude: coords.latitude,
    longitude: coords.longitude,
    radiusKm,
  });

  if (useCache) {
    const cached = await LocalCacheManager.get(cacheKey);
    if (cached && Array.isArray(cached.offers) && cached.offers.length > 0) {
      return { ...cached, fromCache: true };
    }
  }

  try {
    const session = await fetchSefazBaCsrfSession(timeoutMs);

    const baseProdutoParams = {
      termo: searchTerm,
      gtin: cleanEan,
      cnpj: '',
      horas: hours,
      anp: '',
      codmun: coords.codmun || '',
      latitude: coords.latitude,
      longitude: coords.longitude,
      raio: radiusKm,
      precomax: 0,
      precomin: 0,
      pagina: 1,
      ordenar: 'preco.asc',
      categorias: '',
      processo: 'carregar',
      totalCategorias: '',
      totalRegistros: 0,
      totalPaginas: 0,
      pageview: 'lista',
    };

    const sugItem = cleanEan || rawQuery;
    const [sugRes, prodRes] = await Promise.allSettled([
      postSefazBaEndpoint('/sugestao/', { item: sugItem }, session, timeoutMs),
      postSefazBaEndpoint('/produtos/', baseProdutoParams, session, timeoutMs),
    ]);

    const suggestions =
      sugRes.status === 'fulfilled' && Array.isArray(sugRes.value?.resultado)
        ? sugRes.value.resultado.map((s) => ({
            gtin: s?.gtin ? String(s.gtin) : '',
            descricao: String(s?.descricao || '').trim(),
            foto: normalizeSefazImageUrl(s?.foto, s?.gtin),
          }))
        : [];

    let collected =
      prodRes.status === 'fulfilled' && prodRes.value?.codigo === 80
        ? parseSefazBaProductsJson(prodRes.value, coords.city)
        : [];

    // Se buscou por GTIN e não vieram notas com GTIN explícito, tenta buscar pela descrição oficial da sugestão
    if (collected.length < 3 && suggestions.length > 0) {
      const topSug = suggestions[0];
      const fallbackParams = cleanEan && topSug.descricao
        ? { ...baseProdutoParams, gtin: '', termo: topSug.descricao.split(/\s+/).slice(0, 3).join(' ') }
        : !cleanEan && topSug.gtin
          ? { ...baseProdutoParams, termo: '', gtin: topSug.gtin }
          : null;

      if (fallbackParams) {
        try {
          const extraJson = await postSefazBaEndpoint('/produtos/', fallbackParams, session, timeoutMs);
          if (extraJson?.codigo === 80) {
            const extraOffers = parseSefazBaProductsJson(extraJson, coords.city);
            const seen = new Set(collected.map((o) => `${o.branchName}_${o.price}_${o.saleDate}`));
            for (const o of extraOffers) {
              const k = `${o.branchName}_${o.price}_${o.saleDate}`;
              if (!seen.has(k)) {
                seen.add(k);
                collected.push(o);
              }
            }
          }
        } catch (e) {}
      }
    }

    const summary = aggregateLowestPrices(collected);
    const result = {
      ok: summary.ranked.length > 0,
      offers: summary.ranked,
      summary,
      suggestions,
      coords,
      fromCache: false,
    };

    if (result.ok) {
      await LocalCacheManager.set(cacheKey, result, PRICES_TTL_MS);
    }
    return result;
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'SEFAZ-BA indisponível',
      offers: [],
      summary: aggregateLowestPrices([]),
      suggestions: [],
      fromCache: false,
    };
  }
}

/**
 * Re-exporta utilitários puros de higienização/seleção de nome de produto.
 */
export {
  extractQuantityFromText,
  cleanBrandLabel,
  inferBrandFromProductName,
  cleanCategoryLabel,
  assessProductNameQuality,
  selectBestProductName,
};

export function formatSmartProductName(rawName, brand = '', quantity = '') {
  return formatSmartProductNameBase(rawName, brand, quantity);
}

/**
 * Parser puro do HTML do Cosmos Bluesoft (`https://cosmos.bluesoft.com.br/produtos/${barcode}`).
 * Portado do BarCode-Inventario (`services/cosmosScraper.ts`).
 */
export function parseCosmosProductHtml(html, barcode = '') {
  const src = String(html || '');
  if (!src || src.length < 100) return null;

  const h1Match = src.match(/<h1[^>]*class=["'][^"']*page-header[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i);
  let name = h1Match ? h1Match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : null;

  if (!name) {
    const titleMatch = src.match(/<title>([\s\S]*?)-\s*Cosmos<\/title>/i);
    name = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : null;
  }

  if (!name || name.toLowerCase() === 'produtos' || name.toLowerCase().includes('não encontrado')) {
    return null;
  }

  const imgMatch =
    src.match(/<img[^>]*class=["'][^"']*product-image[^"']*["'][^>]*src=["']([^"']+)["']/i) ||
    src.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
  const imageUrl = imgMatch?.[1]?.startsWith('http') ? imgMatch[1] : null;

  const brandMatch = src.match(/Marca[\s\S]{0,120}?<a[^>]*>([^<]+)<\/a>/i);
  const brand = brandMatch ? brandMatch[1].replace(/\s+/g, ' ').trim() : '';

  const catMatch = src.match(/NCM[\s\S]{0,160}?<a[^>]*>([^<]+)<\/a>/i);
  const categories = catMatch ? catMatch[1].replace(/\s+/g, ' ').trim() : '';

  return {
    barcode: String(barcode || ''),
    name,
    brand,
    categories,
    imageUrl,
    source: 'cosmos',
  };
}

async function fetchCosmosProduct(barcode) {
  const clean = String(barcode || '').replace(/\D/g, '');
  if (!clean) return null;
  const resp = await fetchWithTimeout(
    `https://cosmos.bluesoft.com.br/produtos/${clean}`,
    {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8',
      },
    },
    BARCODE_TIMEOUT_MS
  );
  if (!resp.ok) return null;
  const html = await resp.text();
  return parseCosmosProductHtml(html, clean);
}

async function fetchOpenFactsProduct(barcode, domain = 'world.openfoodfacts.org') {
  const resp = await fetchWithTimeout(
    `https://${domain}/api/v2/product/${barcode}.json`,
    { headers: { Accept: 'application/json', 'User-Agent': MOBILE_UA } },
    BARCODE_TIMEOUT_MS
  );
  if (!resp.ok) return null;
  const json = await resp.json();
  if (json?.status !== 1 || !json?.product) return null;
  const p = json.product;
  const name = p.product_name_pt || p.product_name || p.generic_name || '';
  if (!name.trim()) return null;
  return {
    barcode,
    name: name.trim(),
    brand: p.brands || '',
    imageUrl: p.image_front_small_url || p.image_url || null,
    quantity: p.quantity || '',
    categories: p.categories || '',
    source: domain.includes('beauty') ? 'openbeautyfacts' : 'openfoodfacts',
  };
}

async function fetchBarcodeMonsterProduct(barcode) {
  const resp = await fetchWithTimeout(
    `https://barcodemonster.com/api/v1/products/${barcode}`,
    { headers: { Accept: 'application/json', 'User-Agent': MOBILE_UA } },
    BARCODE_TIMEOUT_MS
  );
  if (!resp.ok) return null;
  const json = await resp.json();
  if (!json?.name) return null;
  return {
    barcode,
    name: String(json.name).trim(),
    brand: json.company || json.brand || '',
    imageUrl: json.image_url || null,
    quantity: '',
    categories: '',
    source: 'barcodemonster',
  };
}

async function fetchUpcItemDbProduct(barcode) {
  const resp = await fetchWithTimeout(
    `https://api.upcitemdb.com/prod/trial/lookup?upc=${barcode}`,
    { headers: { Accept: 'application/json', 'User-Agent': MOBILE_UA } },
    BARCODE_TIMEOUT_MS
  );
  if (!resp.ok) return null;
  const json = await resp.json();
  const item = json?.items?.[0];
  if (!item?.title) return null;
  return {
    barcode,
    name: String(item.title).trim(),
    brand: item.brand || '',
    imageUrl: item.images?.[0] || null,
    quantity: '',
    categories: item.category || '',
    source: 'upcitemdb',
  };
}

/**
 * Orquestrador paralelo de busca por código de barras (SEFAZ-BA + Cosmos + Catálogo Local +
 * OpenFoodFacts + OpenBeautyFacts + BarcodeMonster + UPCItemDB), selecionando a descrição
 * mais completa/legível em PT-BR e preservando `sourceName` original imutável.
 */
export async function lookupBarcodeMultiSource(
  rawBarcode,
  userLocation = null,
  { useCache = true, localCatalogName = '' } = {}
) {
  const barcode = String(rawBarcode || '').replace(/\D/g, '');
  if (!/^\d{8,14}$/.test(barcode)) {
    return { ok: false, error: 'Código de barras inválido' };
  }

  const metaCacheKey = `CACHE_META_EAN_V2_${barcode}`;
  const cachedMeta = useCache ? await LocalCacheManager.get(metaCacheKey) : null;

  // Dispara SEFAZ-BA e fontes rápidas BR (Cosmos + OpenFoodFacts) EM PARALELO desde t=0
  // (antes esperava SEFAZ terminar para só então chamar 5 APIs lentas em série!)
  const sefazPromise = searchSefazBaPrecoDaHora({ ean: barcode, userLocation, useCache });
  const fastMetaPromise = cachedMeta
    ? Promise.resolve([null, null])
    : Promise.allSettled([
        fetchCosmosProduct(barcode),
        fetchOpenFactsProduct(barcode, 'world.openfoodfacts.org'),
      ]);

  const [sefazRes, fastMetaSettled] = await Promise.all([sefazPromise, fastMetaPromise]);

  let meta = cachedMeta;
  const sourcesUsed = [];

  if (sefazRes?.ok || sefazRes?.suggestions?.length > 0) {
    sourcesUsed.push('SEFAZ-BA Preço da Hora');
  }

  if (!meta) {
    const [cosmosRes, offRes] = fastMetaSettled || [];

    const nameCandidates = [];
    let bestBrand = '';
    let bestImage = '';
    let bestQty = '';
    let bestCat = '';

    // 1. Cosmos Bluesoft (base brasileira mais completa quando acessível)
    if (cosmosRes?.status === 'fulfilled' && cosmosRes.value?.name) {
      nameCandidates.push({ name: cosmosRes.value.name, source: 'cosmos' });
      bestBrand = cleanBrandLabel(cosmosRes.value.brand);
      bestImage = cosmosRes.value.imageUrl || '';
      bestCat = cleanCategoryLabel(cosmosRes.value.categories);
      sourcesUsed.push('Cosmos Bluesoft');
    }

    // 2. Catálogo local embutido (28.231 itens curados do app)
    if (localCatalogName && String(localCatalogName).trim()) {
      nameCandidates.push({ name: String(localCatalogName).trim(), source: 'catalog_local' });
      sourcesUsed.push('Catálogo Local');
    }

    // 3. TODAS as ofertas de SEFAZ-BA /produtos/ (geralmente muito mais completas que /sugestao/)
    if (Array.isArray(sefazRes?.offers)) {
      const seenDesc = new Set();
      for (const off of sefazRes.offers) {
        const desc = String(off?.productName || '').trim();
        if (!desc) continue;
        const key = normalizeText(desc);
        if (seenDesc.has(key)) continue;
        seenDesc.add(key);
        nameCandidates.push({ name: desc, source: 'sefaz_produtos' });
        if (!bestImage && off.imageUrl) bestImage = off.imageUrl;
        if (!bestCat && off.ncmGroup) bestCat = cleanCategoryLabel(off.ncmGroup);
      }
    }

    // 4. Sugestões de SEFAZ-BA /sugestao/ (com penalidade por costumarem vir truncadas em PDV)
    if (Array.isArray(sefazRes?.suggestions)) {
      for (const sug of sefazRes.suggestions) {
        const desc = String(sug?.descricao || '').trim();
        if (!desc) continue;
        nameCandidates.push({ name: desc, source: 'sefaz_sugestao' });
        if (!bestImage && sug.foto) bestImage = sug.foto;
      }
    }

    // 5. OpenFoodFacts (já consultado em paralelo)
    if (offRes?.status === 'fulfilled' && offRes.value?.name) {
      const p = offRes.value;
      sourcesUsed.push('OpenFoodFacts');
      nameCandidates.push({ name: p.name, source: 'openfoodfacts' });
      if (!bestBrand && p.brand) bestBrand = cleanBrandLabel(p.brand);
      if (!bestImage && p.imageUrl) bestImage = p.imageUrl;
      if (!bestQty && p.quantity) bestQty = extractQuantityFromText(p.quantity);
      if (!bestCat && p.categories) bestCat = cleanCategoryLabel(p.categories);
    }

    // 6. Fontes internacionais lentas (OpenBeautyFacts / BarcodeMonster / UPCItemDB):
    //    SÓ consulta se nenhuma das fontes brasileiras/rápidas retornou um nome!
    if (nameCandidates.length === 0) {
      const [obfRes, monsterRes, upcRes] = await Promise.allSettled([
        fetchOpenFactsProduct(barcode, 'world.openbeautyfacts.org'),
        fetchBarcodeMonsterProduct(barcode),
        fetchUpcItemDbProduct(barcode),
      ]);
      const slowFallbacks = [
        { label: 'OpenBeautyFacts', source: 'openbeautyfacts', res: obfRes },
        { label: 'BarcodeMonster', source: 'barcodemonster', res: monsterRes },
        { label: 'UPCItemDB', source: 'upcitemdb', res: upcRes },
      ];
      for (const f of slowFallbacks) {
        if (f.res.status === 'fulfilled' && f.res.value?.name) {
          const p = f.res.value;
          sourcesUsed.push(f.label);
          nameCandidates.push({ name: p.name, source: f.source });
          if (!bestBrand && p.brand) bestBrand = cleanBrandLabel(p.brand);
          if (!bestImage && p.imageUrl) bestImage = p.imageUrl;
          if (!bestQty && p.quantity) bestQty = extractQuantityFromText(p.quantity);
          if (!bestCat && p.categories) bestCat = cleanCategoryLabel(p.categories);
        }
      }
    }

    const picked = selectBestProductName(nameCandidates);
    if (picked.bestName) {
      const formattedName = formatSmartProductName(picked.bestName, bestBrand, bestQty);
      const finalQty = extractQuantityFromText(bestQty) || extractQuantityFromText(formattedName);
      const finalBrand = cleanBrandLabel(bestBrand) || inferBrandFromProductName(formattedName);
      const finalQuality = assessProductNameQuality(formattedName);

      meta = {
        barcode,
        name: formattedName,
        sourceName: picked.rawSourceName,
        nameSource: picked.nameSource,
        needsNameReview: finalQuality.isSuspicious,
        brand: finalBrand,
        quantity: finalQty,
        categories: cleanCategoryLabel(bestCat) || '',
        imageUrl: bestImage || null,
        sourcesUsed,
      };
      await LocalCacheManager.set(metaCacheKey, meta, METADATA_TTL_MS);
    }
  } else {
    sourcesUsed.push(...(meta.sourcesUsed || ['Cache Local']));
  }

  const lowestOffer = sefazRes?.offers?.[0] || null;
  if (!meta && !lowestOffer) {
    return { ok: false, error: 'Produto não encontrado nas bases online ou SEFAZ-BA.' };
  }

  const resolvedName = meta?.name || lowestOffer?.productName || `Produto EAN ${barcode}`;
  const resolvedSourceName = meta?.sourceName || lowestOffer?.productName || resolvedName;
  const resolvedBrand =
    cleanBrandLabel(meta?.brand) || inferBrandFromProductName(resolvedName);
  const resolvedQty =
    extractQuantityFromText(meta?.quantity) || extractQuantityFromText(resolvedName);
  const resolvedCat =
    cleanCategoryLabel(meta?.categories) ||
    cleanCategoryLabel(lowestOffer?.ncmGroup) ||
    'Supermercado';

  return {
    ok: true,
    barcode,
    name: resolvedName,
    sourceName: resolvedSourceName,
    nameSource: meta?.nameSource || (lowestOffer ? 'sefaz_produtos' : 'unknown'),
    needsNameReview: Boolean(meta?.needsNameReview ?? assessProductNameQuality(resolvedName).isSuspicious),
    brand: resolvedBrand,
    quantity: resolvedQty,
    categories: resolvedCat,
    imageUrl: meta?.imageUrl || lowestOffer?.imageUrl || null,
    price: lowestOffer?.price || 0,
    lowestSefazPrice: lowestOffer?.price || null,
    bestSefazStore: lowestOffer?.branchName || lowestOffer?.storeName || null,
    bestSefazAddress: lowestOffer?.storeInfo?.address || null,
    bestSefazLatitude: lowestOffer?.storeInfo?.latitude ?? null,
    bestSefazLongitude: lowestOffer?.storeInfo?.longitude ?? null,
    sefazOffers: sefazRes?.offers || [],
    sefazSummary: sefazRes?.summary || null,
    sourcesUsed: Array.from(new Set(sourcesUsed)),
  };
}
