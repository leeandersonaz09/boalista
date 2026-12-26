import apkCatalog from '../data/apkCatalog.json';
import {
  STORE_GROUPS,
  SEED_STORES,
  KNOWN_BARCODES_BY_PRODUCT_ID,
  buildSeedPrices,
  buildSeedShopLists,
  buildSeedPurchases,
  buildSeedComments,
  buildSeedHistory,
  buildSeedCoupons,
} from '../data/seedData.js';
import { hashBarcodeBoaLista, normalizeBarcode } from '../utils/barcodeCrypto.js';
import {
  extractQuantityFromText,
  cleanBrandLabel,
  inferBrandFromProductName,
  cleanCategoryLabel,
} from '../utils/productNameUtils.js';
import { formatStoreFullAddress } from './locationService.js';

export function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatCurrencyBRL(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 'R$ --';
  return 'R$ ' + num.toFixed(2).replace('.', ',');
}

export function formatDistance(meters, isOnline) {
  if (isOnline || meters === null || meters === undefined) return 'Loja Online';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
}

export function formatRelativeTime(timestamp, now = Date.now()) {
  if (!timestamp) return 'sem data';
  const diffMs = Math.max(0, now - timestamp);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 2) return 'agora mesmo';
  if (mins < 60) return `${mins} min atrás`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hora' : 'horas'} atrás`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? 'dia' : 'dias'} atrás`;
  const months = Math.floor(days / 30);
  if (months >= 3) return '+ de 3 meses';
  return `${months} ${months === 1 ? 'mês' : 'meses'} atrás`;
}

// Índices em memória construídos uma única vez sobre os 28.231 produtos do APK
const categoryById = new Map();
const childCategoriesMap = new Map();
const topCategories = [];

for (const [id, parentId, name] of apkCatalog.categories) {
  const cat = { id, parentId, name };
  categoryById.set(id, cat);
  if (parentId === null || parentId === undefined) {
    topCategories.push(cat);
  } else {
    if (!childCategoriesMap.has(parentId)) childCategoriesMap.set(parentId, []);
    childCategoriesMap.get(parentId).push(cat);
  }
}

function getRootCategoryId(catId) {
  let curr = categoryById.get(catId);
  let guard = 0;
  while (curr && curr.parentId != null && guard < 10) {
    curr = categoryById.get(curr.parentId);
    guard++;
  }
  return curr ? curr.id : 75;
}

function getDescendantCategoryIds(catId) {
  const set = new Set([catId]);
  const queue = [catId];
  while (queue.length > 0) {
    const cur = queue.shift();
    const children = childCategoriesMap.get(cur) || [];
    for (const c of children) {
      if (!set.has(c.id)) {
        set.add(c.id);
        queue.push(c.id);
      }
    }
  }
  return set;
}

const descendantCache = new Map();
function getCategoryFilterSet(catId) {
  if (!descendantCache.has(catId)) {
    descendantCache.set(catId, getDescendantCategoryIds(catId));
  }
  return descendantCache.get(catId);
}

const measureUnitById = new Map();
for (const [id, abbr, name] of apkCatalog.measureUnits) {
  measureUnitById.set(id, { id, abbr, name });
}

const shoplistIcons = apkCatalog.shoplistIcons.map(([id, name, iconUrl]) => ({
  id,
  name,
  iconUrl,
}));

const productById = new Map();
const productByHashedBarcode = new Map();
const indexedProducts = new Array(apkCatalog.products.length);

for (let i = 0; i < apkCatalog.products.length; i++) {
  const row = apkCatalog.products[i];
  const id = row[0];
  const type = row[1];
  const hashedBarcode = row[2];
  const name = row[3];
  const unitId = row[4];
  const pricingQty = row[5];
  const categoryId = row[6];
  const rootCatId = getRootCategoryId(categoryId);

  const item = {
    id,
    type,
    hashedBarcode,
    name,
    normName: normalizeText(name),
    unitId,
    unitAbbr: measureUnitById.get(unitId)?.abbr || 'un',
    pricingQty,
    categoryId,
    topCategoryId: rootCatId,
    barcode: KNOWN_BARCODES_BY_PRODUCT_ID[id] || null,
    isCustom: false,
  };
  indexedProducts[i] = item;
  productById.set(id, item);
  if (hashedBarcode) {
    productByHashedBarcode.set(hashedBarcode, item);
  }
}

const reverseKnownBarcodeMap = new Map();
for (const [prodIdStr, ean] of Object.entries(KNOWN_BARCODES_BY_PRODUCT_ID)) {
  reverseKnownBarcodeMap.set(ean, Number(prodIdStr));
}

export function getCatalogMeta() {
  return {
    totalApkProducts: indexedProducts.length,
    totalApkCategories: apkCatalog.categories.length,
    topCategories,
    allCategories: Array.from(categoryById.values()),
    childCategoriesMap,
    shoplistIcons,
    measureUnits: Array.from(measureUnitById.values()),
  };
}

export function getCategoryById(id) {
  return categoryById.get(id) || { id: 75, parentId: null, name: 'Mercearia' };
}

export function getCategoryBreadcrumb(catId) {
  const parts = [];
  let curr = categoryById.get(catId);
  let guard = 0;
  while (curr && guard < 6) {
    parts.unshift(curr.name);
    curr = curr.parentId != null ? categoryById.get(curr.parentId) : null;
    guard++;
  }
  return parts.join(' › ') || 'Mercearia';
}

export function buildSeedInventory(now = Date.now()) {
  return [
    {
      id: 'inv_seed_1',
      barcode: '7894900011517',
      name: 'REFRIGERANTE COCA-COLA PET 2L',
      sourceName: 'REFRIGERANTE COCA-COLA PET 2L',
      brand: 'COCA-COLA',
      quantity: '2L',
      categories: 'Bebidas',
      imageUrl: 'https://api.precodahora.ba.gov.br/v1/images/7894900011517',
      price: 8.99,
      stockQty: 6,
      lowestSefazPrice: 8.49,
      bestSefazStore: 'Atakarejo - Iguatemi',
      bestSefazAddress: 'Av. Antônio Carlos Magalhães, 3240, Caminho das Árvores, Salvador - BA',
      bestSefazLatitude: -12.9794,
      bestSefazLongitude: -38.4631,
      notes: 'Item inicial de demonstração • Escaneie para atualizar pela SEFAZ-BA',
      createdAt: now - 3 * 3600 * 1000,
      updatedAt: now - 3 * 3600 * 1000,
    },
    {
      id: 'inv_seed_2',
      barcode: '7891000315507',
      name: 'CAFE EM PO PILAO TRADICIONAL 500G',
      sourceName: 'CAFE EM PO PILAO TRADICIONAL 500G',
      brand: 'PILAO',
      quantity: '500g',
      categories: 'Mercearia & Café',
      imageUrl: 'https://api.precodahora.ba.gov.br/v1/images/7891000315507',
      price: 19.9,
      stockQty: 3,
      lowestSefazPrice: 17.49,
      bestSefazStore: 'Total Atacado - Brotas / Vila Laura',
      bestSefazAddress: 'Av. Dom João VI, 1200, Brotas, Salvador - BA',
      bestSefazLatitude: -12.9893,
      bestSefazLongitude: -38.4925,
      notes: 'Pacote almofada / a vácuo 500g',
      createdAt: now - 6 * 3600 * 1000,
      updatedAt: now - 6 * 3600 * 1000,
    },
    {
      id: 'inv_seed_3',
      barcode: '7898080640017',
      name: 'LEITE UHT INTEGRAL ITALAC 1L',
      sourceName: 'LEITE UHT INTEGRAL ITALAC 1L',
      brand: 'ITALAC',
      quantity: '1L',
      categories: 'Laticínios',
      imageUrl: 'https://api.precodahora.ba.gov.br/v1/images/7898080640017',
      price: 4.89,
      stockQty: 12,
      lowestSefazPrice: 4.49,
      bestSefazStore: 'Assaí Atacadista - Paralela',
      bestSefazAddress: 'Av. Luís Viana Filho, 4120, Paralela, Salvador - BA',
      bestSefazLatitude: -12.9462,
      bestSefazLongitude: -38.4041,
      notes: 'Caixa fechada com 12 unidades',
      createdAt: now - 12 * 3600 * 1000,
      updatedAt: now - 12 * 3600 * 1000,
    },
    {
      id: 'inv_seed_4',
      barcode: '7891000100103',
      name: 'LEITE CONDENSADO MOCA LATA 395G',
      sourceName: 'LEITE CONDENSADO MOCA LATA 395G',
      brand: 'NESTLE',
      quantity: '395g',
      categories: 'Mercearia & Doces',
      imageUrl: 'https://api.precodahora.ba.gov.br/v1/images/7891000100103',
      price: 8.29,
      stockQty: 4,
      lowestSefazPrice: 7.99,
      bestSefazStore: 'Atacadão - Barros Reis',
      bestSefazAddress: 'Av. Heitor Dias, 2050, Barros Reis, Salvador - BA',
      bestSefazLatitude: -12.9522,
      bestSefazLongitude: -38.4789,
      notes: 'Lata abre fácil 395g',
      createdAt: now - 24 * 3600 * 1000,
      updatedAt: now - 24 * 3600 * 1000,
    },
  ];
}

export function createInitialAppState(now = Date.now()) {
  return {
    version: 3,
    stores: SEED_STORES.map((s) => ({ ...s })),
    prices: buildSeedPrices(now),
    shoplists: buildSeedShopLists(now),
    purchases: buildSeedPurchases(now),
    comments: buildSeedComments(now),
    history: buildSeedHistory(now),
    coupons: buildSeedCoupons(now),
    invoices: [],
    inventory: buildSeedInventory(now),
    customProducts: [],
    settings: {
      selectedCity: 'Todas',
      maxDistanceKm: 0, // 0 = sem limite de distância
      userName: 'Modo Offline Local',
      lastScrapeAt: null,
      userLocation: null,
    },
  };
}

export function resolveProduct(state, productId) {
  const fromApk = productById.get(productId);
  if (fromApk) {
    const override = fromApk.hashedBarcode
      ? (state.customProducts || []).find((p) => p.hashedBarcode === fromApk.hashedBarcode)
      : null;
    if (override) {
      return {
        ...fromApk,
        name: override.name,
        sourceName: override.sourceName || fromApk.name,
        normName: override.normName || normalizeText(override.name),
        brand: override.brand || fromApk.brand,
        imageUrl: override.imageUrl || fromApk.imageUrl,
        barcode: override.barcode || fromApk.barcode,
      };
    }
    return fromApk;
  }
  const fromCustom = (state.customProducts || []).find((p) => p.id === productId);
  return fromCustom || null;
}

/**
 * Localiza um produto pelo código de barras usando:
 * 1) Produtos customizados/raspados salvos offline pelo usuário
 * 2) Mapa de EANs conhecidos
 * 3) Hash HMAC-MD5 exato do BoaLista contra os 26.547 produtos reais do APK
 */
const customProductIndexCache = new WeakMap();

function getCustomProductBarcodeIndex(customProducts) {
  if (!Array.isArray(customProducts) || customProducts.length === 0) return null;
  let cached = customProductIndexCache.get(customProducts);
  if (cached && cached.length === customProducts.length) return cached;
  const byBarcode = new Map();
  const byHash = new Map();
  for (let i = 0; i < customProducts.length; i++) {
    const p = customProducts[i];
    if (!p) continue;
    if (p.barcode && !byBarcode.has(p.barcode)) byBarcode.set(p.barcode, p);
    if (p.hashedBarcode && !byHash.has(p.hashedBarcode)) byHash.set(p.hashedBarcode, p);
  }
  cached = { length: customProducts.length, byBarcode, byHash };
  customProductIndexCache.set(customProducts, cached);
  return cached;
}

export function findProductByBarcode(state, rawBarcode) {
  const normalized = normalizeBarcode(rawBarcode);
  if (!normalized) return { product: null, hashedBarcode: '', barcode: '' };

  const primaryHash = hashBarcodeBoaLista(normalized);

  // 1. Custom/scraped products (índice O(1) com cache WeakMap, sem recalcular HMAC-MD5 em loop!)
  const customIdx = getCustomProductBarcodeIndex(state?.customProducts);
  const custom = customIdx
    ? customIdx.byBarcode.get(normalized) || customIdx.byHash.get(primaryHash) || null
    : null;
  if (custom) {
    return {
      product: custom,
      hashedBarcode: custom.hashedBarcode || primaryHash,
      barcode: normalized,
      matchSource: 'local-custom',
    };
  }

  // 2. Hash HMAC-MD5 direto contra os 26.547 produtos reais do APK
  const candidates = [normalized];
  if (normalized.length === 12) candidates.push('0' + normalized);
  if (normalized.length === 13 && normalized.startsWith('0')) candidates.push(normalized.slice(1));

  for (let i = 0; i < candidates.length; i++) {
    const code = candidates[i];
    const h = i === 0 ? primaryHash : hashBarcodeBoaLista(code);
    const match = productByHashedBarcode.get(h);
    if (match) {
      return {
        product: { ...match, barcode: code },
        hashedBarcode: h,
        barcode: code,
        matchSource: 'apk-hmac-md5',
      };
    }
  }

  // 3. Fallback para os itens de demonstração
  const knownId = reverseKnownBarcodeMap.get(normalized);
  if (knownId && productById.has(knownId)) {
    return {
      product: { ...productById.get(knownId), barcode: normalized },
      hashedBarcode: primaryHash,
      barcode: normalized,
      matchSource: 'seed-ean',
    };
  }

  return {
    product: null,
    hashedBarcode: primaryHash,
    barcode: normalized,
    matchSource: null,
  };
}

export function getPriceStatsForProduct(state, productId) {
  const list = state.prices.filter((p) => p.productId === productId);
  if (list.length === 0) {
    return {
      count: 0,
      minPrice: null,
      maxPrice: null,
      avgPrice: null,
      hasDeal: false,
      bestStoreId: null,
      bestStoreAddress: '',
    };
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let hasDeal = false;
  let bestPriceObj = null;
  for (const p of list) {
    if (p.value < min) {
      min = p.value;
      bestPriceObj = p;
    }
    if (p.value > max) max = p.value;
    sum += p.value;
    if (p.source === 'deal' || (p.originalValue && p.originalValue > p.value)) {
      hasDeal = true;
    }
  }
  return {
    count: list.length,
    minPrice: min,
    maxPrice: max,
    avgPrice: sum / list.length,
    hasDeal,
    bestStoreId: bestPriceObj?.storeId ?? null,
    bestStoreAddress: bestPriceObj?.storeAddress || '',
  };
}

export function searchProducts(
  state,
  { query = '', categoryId = null, type = null, onlyWithPrices = false, limit = 60, offset = 0 } = {}
) {
  const normQ = normalizeText(query);
  const queryDigits = String(query || '').replace(/\D/g, '');
  const isBarcodeQuery = /^\d{8,14}$/.test(queryDigits) && String(query || '').trim().length <= 18;
  const tokens = normQ && !isBarcodeQuery ? normQ.split(/\s+/).filter(Boolean) : [];
  const catFilter = categoryId ? getCategoryFilterSet(categoryId) : null;

  const pricedSet = onlyWithPrices ? new Set(state.prices.map((p) => p.productId)) : null;

  const customList = (state.customProducts || []).map((p) => ({
    ...p,
    normName: normalizeText(p.name),
  }));
  const customHashedBarcodes = new Set(
    customList.map((p) => p.hashedBarcode).filter(Boolean)
  );

  const matches = [];
  const seenIds = new Set();

  // Se o usuário digitou/escaneou um EAN/UPC, prioriza correspondência exata por código de barras!
  if (isBarcodeQuery) {
    const exactMatch = findProductByBarcode(state, queryDigits);
    if (exactMatch?.product) {
      const p = exactMatch.product;
      const catOk = !catFilter || catFilter.has(p.categoryId) || catFilter.has(p.topCategoryId);
      const typeOk = type === null || type === undefined || p.type === type;
      const priceOk = !pricedSet || pricedSet.has(p.id);
      if (catOk && typeOk && priceOk) {
        matches.push(p);
        seenIds.add(p.id);
      }
    }
  }

  const scanSource = (source, isStaticApk = false) => {
    for (let i = 0; i < source.length; i++) {
      const p = source[i];
      if (seenIds.has(p.id)) continue;
      if (isStaticApk && p.hashedBarcode && customHashedBarcodes.has(p.hashedBarcode)) continue;
      if (type !== null && type !== undefined && p.type !== type) continue;
      if (pricedSet && !pricedSet.has(p.id)) continue;
      if (catFilter && !catFilter.has(p.categoryId) && !catFilter.has(p.topCategoryId)) continue;
      if (isBarcodeQuery) {
        const cleanBar = String(p.barcode || '').replace(/\D/g, '');
        if (!cleanBar || !cleanBar.includes(queryDigits)) continue;
      } else if (tokens.length > 0) {
        let ok = true;
        for (let t = 0; t < tokens.length; t++) {
          if (!p.normName.includes(tokens[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }
      matches.push(p);
    }
  };

  scanSource(customList, false);
  scanSource(indexedProducts, true);

  // Prioriza produtos que já possuem preços cadastrados quando há busca textual
  if (!isBarcodeQuery && (tokens.length > 0 || onlyWithPrices)) {
    const counts = new Map();
    for (const pr of state.prices) {
      counts.set(pr.productId, (counts.get(pr.productId) || 0) + 1);
    }
    matches.sort((a, b) => {
      const ca = counts.get(a.id) || 0;
      const cb = counts.get(b.id) || 0;
      if (cb !== ca) return cb - ca;
      if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
      return a.name.length - b.name.length;
    });
  }

  const total = matches.length;
  const slice = matches.slice(offset, offset + limit).map((p) => ({
    ...p,
    categoryName: getCategoryById(p.categoryId).name,
    topCategoryName: getCategoryById(p.topCategoryId).name,
    priceStats: getPriceStatsForProduct(state, p.id),
  }));

  return { total, items: slice };
}

export function enrichStore(store) {
  const group = STORE_GROUPS[store.groupId] || STORE_GROUPS.outras;
  return {
    ...store,
    group,
    fullName: `${store.groupName} - ${store.branchName}`,
    distanceLabel: formatDistance(store.distanceMeters, store.isOnline),
    formattedAddress: formatStoreFullAddress(store),
  };
}

export function getStores(state, { query = '', stateFilter = 'Todas', onlyFavorites = false } = {}) {
  const normQ = normalizeText(query);
  let list = state.stores.map(enrichStore);

  if (stateFilter && stateFilter !== 'Todas') {
    list = list.filter((s) => s.state === stateFilter || s.city === stateFilter);
  }
  if (onlyFavorites) {
    list = list.filter((s) => s.isFavorite);
  }
  if (normQ) {
    list = list.filter((s) =>
      normalizeText(`${s.groupName} ${s.branchName} ${s.neighborhood} ${s.city}`).includes(normQ)
    );
  }

  list.sort((a, b) => {
    if (a.isOnline && !b.isOnline) return 1;
    if (!a.isOnline && b.isOnline) return -1;
    return (a.distanceMeters ?? 999999) - (b.distanceMeters ?? 999999);
  });

  return list;
}

export function getProductDetails(state, productId, sortBy = 'price', now = Date.now()) {
  const product = resolveProduct(state, productId);
  if (!product) return null;

  const storeMap = new Map(state.stores.map((s) => [s.id, enrichStore(s)]));
  const rawPrices = state.prices.filter((p) => p.productId === productId);
  const minVal = rawPrices.length > 0 ? Math.min(...rawPrices.map((p) => p.value)) : null;

  const enrichedPrices = rawPrices
    .map((p) => {
      const store = storeMap.get(p.storeId);
      if (!store) return null;
      const diffPercent = minVal && minVal > 0 ? ((p.value - minVal) / minVal) * 100 : 0;
      const isLowest = minVal !== null && Math.abs(p.value - minVal) < 0.001;
      let colorTone = 'green';
      if (!isLowest) {
        colorTone = diffPercent <= 15 ? 'orange' : 'red';
      }
      return {
        ...p,
        store,
        storeAddress: p.storeAddress || store.formattedAddress || formatStoreFullAddress(store),
        imageUrl: p.imageUrl || product.imageUrl || null,
        productUrl: p.productUrl || null,
        promoTag: p.promoTag || null,
        validUntil: p.validUntil || null,
        brand: p.brand || product.brand || null,
        isLowest,
        diffPercent,
        colorTone,
        updatedLabel: formatRelativeTime(p.updatedAt, now),
        discountPercent:
          p.originalValue && p.originalValue > p.value
            ? Math.round(((p.originalValue - p.value) / p.originalValue) * 100)
            : 0,
      };
    })
    .filter(Boolean);

  if (sortBy === 'distance') {
    enrichedPrices.sort((a, b) => {
      const da = a.store.isOnline ? 9999999 : (a.store.distanceMeters ?? 9999999);
      const db = b.store.isOnline ? 9999999 : (b.store.distanceMeters ?? 9999999);
      if (da !== db) return da - db;
      return a.value - b.value;
    });
  } else if (sortBy === 'updated') {
    enrichedPrices.sort((a, b) => b.updatedAt - a.updatedAt);
  } else {
    enrichedPrices.sort((a, b) => a.value - b.value);
  }

  const comments = state.comments
    .filter((c) => c.productId === productId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((c) => ({ ...c, dateLabel: formatRelativeTime(c.createdAt, now) }));

  const avgRating =
    comments.length > 0
      ? comments.reduce((acc, c) => acc + (c.rating || 5), 0) / comments.length
      : null;

  return {
    product,
    barcode: product.barcode || KNOWN_BARCODES_BY_PRODUCT_ID[product.id] || null,
    category: getCategoryById(product.categoryId),
    topCategory: getCategoryById(product.topCategoryId),
    categoryBreadcrumb: getCategoryBreadcrumb(product.categoryId),
    prices: enrichedPrices,
    lowestPrice: minVal,
    comments,
    avgRating,
  };
}

export function getAvailableCities(state) {
  const set = new Set();
  for (const s of state.stores || []) {
    if (!s.isOnline && s.city) {
      set.add(`${s.city}${s.state ? ' - ' + s.state : ''}`);
    }
  }
  const uLoc = state.settings?.userLocation;
  if (uLoc?.city) {
    set.add(`${uLoc.city}${uLoc.state ? ' - ' + uLoc.state : ''}`);
  }
  return Array.from(set).sort();
}

export function getDeals(
  state,
  {
    city = 'Todas',
    stateFilter = null,
    includeOnline = true,
    storeGroupId = null,
    categoryId = null,
    query = '',
    onlyPromos = false,
  } = {},
  now = Date.now()
) {
  const storeMap = new Map(state.stores.map((s) => [s.id, enrichStore(s)]));
  const catFilter = categoryId ? getCategoryFilterSet(categoryId) : null;
  const normQ = normalizeText(query);
  const normCity = city && city !== 'Todas' ? normalizeText(city.split(' - ')[0]) : '';
  const normState = stateFilter ? normalizeText(stateFilter) : '';

  const items = [];
  for (const p of state.prices) {
    const store = storeMap.get(p.storeId);
    if (!store) continue;

    const sameCity = normCity && normalizeText(store.city) === normCity;
    const sameCityAsState = normCity && normalizeText(store.state) === normCity;
    const sameState = normState && normalizeText(store.state) === normState;

    if (normCity) {
      if (!sameCity && !sameCityAsState && !(includeOnline && store.isOnline)) {
        continue;
      }
    } else if (normState) {
      if (!sameState && !(includeOnline && store.isOnline)) {
        continue;
      }
    }

    if (storeGroupId && store.groupId !== storeGroupId) continue;

    const product = resolveProduct(state, p.productId);
    if (!product) continue;

    if (catFilter && !catFilter.has(product.categoryId) && !catFilter.has(product.topCategoryId)) {
      continue;
    }

    const isDeal = p.source === 'deal' || (p.originalValue && p.originalValue > p.value);
    if (onlyPromos && !isDeal) continue;

    if (normQ) {
      const hay = normalizeText(
        `${product.name} ${product.barcode || ''} ${store.groupName} ${store.branchName} ${store.city}`
      );
      const qDigits = normQ.replace(/\D/g, '');
      const exactBarProduct =
        qDigits.length >= 8 && qDigits.length <= 14 && product.hashedBarcode === hashBarcodeBoaLista(qDigits);
      const tokens = normQ.split(/\s+/).filter(Boolean);
      const allTokensMatch = tokens.every((t) => hay.includes(t));
      if (!exactBarProduct && !hay.includes(normQ) && !allTokensMatch) continue;
    }

    const discountPercent =
      p.originalValue && p.originalValue > p.value
        ? Math.round(((p.originalValue - p.value) / p.originalValue) * 100)
        : 0;

    items.push({
      ...p,
      product,
      store,
      storeAddress: p.storeAddress || store.formattedAddress || formatStoreFullAddress(store),
      imageUrl: p.imageUrl || product.imageUrl || null,
      productUrl: p.productUrl || null,
      promoTag: p.promoTag || null,
      validUntil: p.validUntil || null,
      brand: p.brand || product.brand || null,
      isLocalCity: Boolean(sameCity),
      categoryName: getCategoryById(product.topCategoryId).name,
      isDeal,
      discountPercent,
      savings: p.originalValue && p.originalValue > p.value ? p.originalValue - p.value : 0,
      updatedLabel: formatRelativeTime(p.updatedAt, now),
    });
  }

  items.sort((a, b) => {
    if (normCity && a.isLocalCity !== b.isLocalCity) return a.isLocalCity ? -1 : 1;
    if (b.discountPercent !== a.discountPercent) return b.discountPercent - a.discountPercent;
    if (a.isDeal !== b.isDeal) return a.isDeal ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  return items;
}

export function getCoupons(
  state,
  { stateFilter = null, city = null, query = '', storeGroupId = null } = {},
  now = Date.now()
) {
  const normQ = normalizeText(query);
  const normState = stateFilter ? normalizeText(stateFilter) : '';
  const normCity = city && city !== 'Todas' ? normalizeText(city.split(' - ')[0]) : '';

  const list = (state.coupons || [])
    .filter((c) => {
      if (storeGroupId && c.groupId !== storeGroupId) return false;
      if (normQ) {
        const hay = normalizeText(`${c.storeName} ${c.title} ${c.description || ''} ${c.code || ''} ${c.discountLabel || ''}`);
        if (!hay.includes(normQ)) return false;
      }
      if (normState && c.state) {
        if (normalizeText(c.state) !== normState) return false;
      }
      return true;
    })
    .map((c) => {
      const group = STORE_GROUPS[c.groupId] || STORE_GROUPS.outras;
      const sameCity = normCity && c.city && normalizeText(c.city) === normCity;
      const sameState = normState && c.state && normalizeText(c.state) === normState;
      return {
        ...c,
        group,
        isLocal: Boolean(sameCity || sameState),
        updatedLabel: formatRelativeTime(c.updatedAt || now, now),
      };
    });

  list.sort((a, b) => {
    if (a.sourceType !== b.sourceType) return a.sourceType === 'scraper' ? -1 : 1;
    if (a.code && !b.code) return -1;
    if (!a.code && b.code) return 1;
    if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  return list;
}

function extractInvoiceMonthKey(inv) {
  const m = String(inv?.issueDate || '').match(/^\d{2}\/(\d{2}\/\d{4})$/);
  if (m) return m[1];
  if (inv?.createdAt) {
    const d = new Date(inv.createdAt);
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  return '';
}

export function getInvoices(
  state,
  { query = '', monthFilter = 'all', categoryFilter = 'Todas' } = {}
) {
  const all = Array.isArray(state?.invoices) ? state.invoices : [];
  const monthsSet = new Set();
  for (const inv of all) {
    const mk = extractInvoiceMonthKey(inv);
    if (mk) monthsSet.add(mk);
  }
  const availableMonths = Array.from(monthsSet).sort((a, b) => {
    const [ma, ya] = a.split('/');
    const [mb, yb] = b.split('/');
    return Number(`${yb}${mb}`) - Number(`${ya}${ma}`);
  });

  const normQ = normalizeText(query);
  const normCat = categoryFilter && categoryFilter !== 'Todas' ? normalizeText(categoryFilter) : '';

  const list = all
    .filter((inv) => {
      if (monthFilter && monthFilter !== 'all') {
        if (extractInvoiceMonthKey(inv) !== monthFilter) return false;
      }
      if (normCat && normalizeText(inv.category || 'Outros') !== normCat) {
        return false;
      }
      if (normQ) {
        const itemsText = Array.isArray(inv.items)
          ? inv.items.map((it) => `${it.name || ''} ${it.code || ''}`).join(' ')
          : '';
        const hay = normalizeText(
          `${inv.storeName || ''} ${inv.cnpj || ''} ${inv.number || ''} ${inv.accessKey || ''} ${inv.city || ''} ${inv.paymentMethod || ''} ${inv.notes || ''} ${itemsText}`
        );
        if (!hay.includes(normQ)) return false;
      }
      return true;
    })
    .map((inv) => ({
      ...inv,
      monthKey: extractInvoiceMonthKey(inv),
      group: STORE_GROUPS[inv.groupId] || STORE_GROUPS.outras,
    }));

  list.sort((a, b) => (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0));

  let totalSpent = 0;
  let totalDiscount = 0;
  let totalItems = 0;
  for (const inv of list) {
    totalSpent += Number(inv.totalValue) || 0;
    totalDiscount += Number(inv.discountValue) || 0;
    totalItems += Number(inv.itemsCount) || (Array.isArray(inv.items) ? inv.items.length : 0);
  }

  return {
    list,
    count: list.length,
    totalSpent: Number(totalSpent.toFixed(2)),
    totalDiscount: Number(totalDiscount.toFixed(2)),
    totalItems,
    availableMonths,
  };
}

export function compareShopListAcrossStores(state, shopListId) {
  const list = state.shoplists.find((l) => l.id === shopListId);
  if (!list) return null;

  const stores = getStores(state);
  const priceLookup = new Map(); // `${productId}_${storeId}` -> price
  const minPriceByProduct = new Map();

  for (const p of state.prices) {
    const key = `${p.productId}_${p.storeId}`;
    const existing = priceLookup.get(key);
    if (!existing || p.value < existing.value) {
      priceLookup.set(key, p);
    }
    const curMin = minPriceByProduct.get(p.productId);
    if (!curMin || p.value < curMin.value) {
      minPriceByProduct.set(p.productId, p);
    }
  }

  // Ranking por supermercado único
  const storeRankings = [];
  for (const store of stores) {
    let quotedTotal = 0;
    let quotedItems = 0;
    let totalUnits = 0;
    const itemBreakdown = [];

    for (const item of list.items) {
      totalUnits += item.quantity;
      const p = item.productId ? priceLookup.get(`${item.productId}_${store.id}`) : null;
      if (p) {
        quotedItems++;
        quotedTotal += p.value * item.quantity;
        itemBreakdown.push({
          ...item,
          unitPrice: p.value,
          subtotal: p.value * item.quantity,
          quoted: true,
        });
      } else {
        itemBreakdown.push({
          ...item,
          unitPrice: null,
          subtotal: 0,
          quoted: false,
        });
      }
    }

    if (quotedItems > 0) {
      storeRankings.push({
        store,
        quotedTotal,
        quotedItems,
        totalItems: list.items.length,
        missingItems: list.items.length - quotedItems,
        coveragePercent: Math.round((quotedItems / Math.max(1, list.items.length)) * 100),
        itemBreakdown,
      });
    }
  }

  storeRankings.sort((a, b) => {
    if (b.quotedItems !== a.quotedItems) return b.quotedItems - a.quotedItems;
    return a.quotedTotal - b.quotedTotal;
  });

  // Cesta dividida (Economia Máxima: pega o menor preço de cada item em qualquer loja)
  let splitTotal = 0;
  let splitQuotedCount = 0;
  const byStoreMap = new Map();

  for (const item of list.items) {
    const best = item.productId ? minPriceByProduct.get(item.productId) : null;
    if (best) {
      splitQuotedCount++;
      const sub = best.value * item.quantity;
      splitTotal += sub;
      if (!byStoreMap.has(best.storeId)) {
        const store = stores.find((s) => s.id === best.storeId);
        byStoreMap.set(best.storeId, { store, subtotal: 0, items: [] });
      }
      byStoreMap.get(best.storeId).subtotal += sub;
      byStoreMap.get(best.storeId).items.push({
        ...item,
        unitPrice: best.value,
        subtotal: sub,
      });
    }
  }

  const mostExpensiveComplete =
    storeRankings.length > 0
      ? Math.max(...storeRankings.filter((r) => r.quotedItems >= splitQuotedCount * 0.7).map((r) => r.quotedTotal), splitTotal)
      : splitTotal;

  return {
    listName: list.name,
    totalItems: list.items.length,
    storeRankings,
    splitBasket: {
      total: splitTotal,
      quotedCount: splitQuotedCount,
      estimatedSavings: Math.max(0, mostExpensiveComplete - splitTotal),
      stores: Array.from(byStoreMap.values()).sort((a, b) => b.subtotal - a.subtotal),
    },
  };
}

export function getInventory(
  state,
  { query = '', category = 'Todas', sortBy = 'recent' } = {}
) {
  const all = Array.isArray(state?.inventory) ? state.inventory : [];
  const catSet = new Set(['Todas']);
  for (const it of all) {
    const c = String(it?.categories || '').trim();
    if (c) catSet.add(c.split('>')[0].split(',')[0].trim());
  }

  const normQ = normalizeText(query);
  const normCat = category && category !== 'Todas' ? normalizeText(category) : '';

  const items = all.filter((it) => {
    if (normCat) {
      const itemCat = normalizeText(String(it?.categories || '').split('>')[0].split(',')[0]);
      if (itemCat !== normCat && !normalizeText(it?.categories).includes(normCat)) {
        return false;
      }
    }
    if (normQ) {
      const hay = normalizeText(
        `${it?.name || ''} ${it?.brand || ''} ${it?.barcode || ''} ${it?.categories || ''} ${it?.quantity || ''} ${it?.bestSefazStore || ''}`
      );
      const tokens = normQ.split(/\s+/).filter(Boolean);
      if (!hay.includes(normQ) && !tokens.every((t) => hay.includes(t))) {
        return false;
      }
    }
    return true;
  });

  if (sortBy === 'price_asc') {
    items.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  } else if (sortBy === 'price_desc') {
    items.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
  } else if (sortBy === 'name') {
    items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  } else {
    items.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  }

  let totalUnits = 0;
  let totalValue = 0;
  let totalWithSefaz = 0;
  for (const it of items) {
    const q = Math.max(0, Number(it?.stockQty ?? 1));
    const p = Math.max(0, Number(it?.price ?? 0));
    totalUnits += q;
    totalValue += q * p;
    if (Number(it?.lowestSefazPrice) > 0) totalWithSefaz++;
  }

  return {
    items,
    totalItems: items.length,
    totalUnits,
    totalValue: Number(totalValue.toFixed(2)),
    totalWithSefaz,
    categoriesList: Array.from(catSet),
  };
}

/**
 * Insere ou atualiza um item no estoque de forma segura, impedindo substituição
 * automática quando o código de barras (EAN) já existe em outro cadastro.
 */
export function upsertInventoryItemSafely(inventory = [], itemInput = {}, now = Date.now()) {
  const list = Array.isArray(inventory) ? [...inventory] : [];
  const normBar = (v) => String(v || '').replace(/\D/g, '');
  const cleanBar = normBar(itemInput?.barcode || '');

  let existingIdx = -1;
  if (itemInput?.id) {
    existingIdx = list.findIndex((it) => it.id === itemInput.id);
    if (cleanBar) {
      const otherIdx = list.findIndex(
        (it) => it.id !== itemInput.id && normBar(it?.barcode) === cleanBar
      );
      if (otherIdx >= 0) {
        return {
          ok: false,
          duplicate: true,
          updated: false,
          existing: list[otherIdx],
          record: list[otherIdx],
          inventory: list,
        };
      }
    }
  } else if (cleanBar) {
    const dupIdx = list.findIndex((it) => normBar(it?.barcode) === cleanBar);
    if (dupIdx >= 0) {
      if (!itemInput?.allowDuplicateOverwrite) {
        return {
          ok: false,
          duplicate: true,
          updated: false,
          existing: list[dupIdx],
          record: list[dupIdx],
          inventory: list,
        };
      }
      existingIdx = dupIdx;
    }
  }

  const existing = existingIdx >= 0 ? list[existingIdx] : null;
  const priceNum = Number(itemInput?.price);
  const stockNum = Number(itemInput?.stockQty);
  const sefazPriceNum = Number(itemInput?.lowestSefazPrice);
  const finalName = String(itemInput?.name || existing?.name || 'Produto').trim();
  const explicitBrand = itemInput?.brand !== undefined ? String(itemInput.brand || '').trim() : undefined;
  const cleanedBrand =
    explicitBrand !== undefined
      ? (cleanBrandLabel(explicitBrand) || explicitBrand)
      : (cleanBrandLabel(existing?.brand || '') || String(existing?.brand || '').trim());
  const finalBrand = cleanedBrand || inferBrandFromProductName(finalName);

  const explicitQty = itemInput?.quantity !== undefined ? String(itemInput.quantity || '').trim() : undefined;
  const validInputQty = explicitQty !== undefined ? (extractQuantityFromText(explicitQty) || explicitQty) : undefined;
  const finalQty =
    validInputQty !== undefined
      ? (validInputQty || extractQuantityFromText(finalName))
      : (extractQuantityFromText(existing?.quantity || '') || String(existing?.quantity || '').trim() || extractQuantityFromText(finalName));

  const rawCat = String(itemInput?.categories ?? existing?.categories ?? 'Mercearia').trim();
  const cleanedCat = cleanCategoryLabel(rawCat) || rawCat || 'Mercearia';
  const nameEditedByUser = Boolean(
    itemInput?.nameEditedByUser !== undefined
      ? itemInput.nameEditedByUser
      : existing
        ? (itemInput?.name !== undefined && finalName !== existing.name ? true : existing.nameEditedByUser)
        : false
  );
  const sourceName = String(
    existing?.sourceName || itemInput?.sourceName || finalName
  ).trim();
  const nameSource = String(
    itemInput?.nameSource || existing?.nameSource || (nameEditedByUser ? 'user' : 'manual')
  );
  const needsNameReview = nameEditedByUser
    ? false
    : Boolean(itemInput?.needsNameReview ?? existing?.needsNameReview ?? false);

  const record = {
    id: existing?.id || itemInput?.id || `inv_${now}_${Math.floor(Math.random() * 1000)}`,
    barcode: cleanBar || (itemInput?.barcode === '' && existing ? '' : existing?.barcode || ''),
    name: finalName,
    sourceName,
    nameEditedByUser,
    nameSource,
    needsNameReview,
    brand: finalBrand,
    imageUrl: itemInput?.imageUrl !== undefined ? (itemInput.imageUrl || null) : (existing?.imageUrl || null),
    quantity: finalQty,
    categories: cleanedCat,
    price: Number.isFinite(priceNum) && priceNum >= 0 ? Number(priceNum.toFixed(2)) : (existing?.price ?? 0),
    stockQty: Number.isFinite(stockNum) && stockNum >= 0 ? Math.round(stockNum) : (existing?.stockQty ?? 1),
    lowestSefazPrice:
      Number.isFinite(sefazPriceNum) && sefazPriceNum > 0
        ? Number(sefazPriceNum.toFixed(2))
        : (existing?.lowestSefazPrice ?? null),
    bestSefazStore: itemInput?.bestSefazStore ?? existing?.bestSefazStore ?? null,
    bestSefazAddress: itemInput?.bestSefazAddress ?? existing?.bestSefazAddress ?? null,
    bestSefazLatitude: itemInput?.bestSefazLatitude ?? existing?.bestSefazLatitude ?? null,
    bestSefazLongitude: itemInput?.bestSefazLongitude ?? existing?.bestSefazLongitude ?? null,
    notes: String(itemInput?.notes ?? existing?.notes ?? '').trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.unshift(record);
  }

  return {
    ok: true,
    duplicate: false,
    updated: existingIdx >= 0,
    record,
    inventory: list,
  };
}

/**
 * Localiza um item no estoque cadastrado SEM código de barras cujo nome casa
 * com o produto recém-escaneado/digitado (para oferecer vínculo em vez de duplicar).
 */
export function findUnbarcodedInventoryMatch(inventory = [], candidateName = '') {
  const list = Array.isArray(inventory) ? inventory : [];
  const normCand = normalizeText(candidateName);
  if (!normCand || normCand.length < 3) return null;

  const stopWords = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'sem', 'para', 'por', 'tipo', 'sabor', 'un', 'ml', 'pet']);
  const candTokens = new Set(
    normCand.split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !stopWords.has(t))
  );

  for (const it of list) {
    const cleanBar = String(it?.barcode || '').replace(/\D/g, '');
    if (cleanBar) continue;
    const normItem = normalizeText(it?.name || '');
    if (!normItem || normItem.length < 3) continue;
    if (normItem === normCand || normCand.includes(normItem) || normItem.includes(normCand)) {
      return it;
    }
    const itemTokens = normItem
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !stopWords.has(t));
    if (itemTokens.length >= 2 && itemTokens.every((t) => candTokens.has(t))) {
      return it;
    }
  }
  return null;
}

/**
 * Mantém `customProducts` (fonte única de verdade por EAN) e `shoplists`
 * 100% sincronizados com o registro canônico do `inventory`.
 * Retorna `synced: false` quando nada mudou (garante idempotência na migração).
 */
export function syncCatalogAndListsWithInventoryItem(state, invRecord, previousBarcode = '') {
  const customProducts = Array.isArray(state?.customProducts) ? [...state.customProducts] : [];
  const shoplists = Array.isArray(state?.shoplists) ? [...state.shoplists] : [];
  const cleanBar = normalizeBarcode(invRecord?.barcode || '');
  const prevBar = normalizeBarcode(previousBarcode || '');

  if (!cleanBar || !invRecord?.name) {
    return { customProducts, shoplists, customProductId: null, synced: false };
  }

  const hashed = hashBarcodeBoaLista(cleanBar);
  const prevHashed = prevBar ? hashBarcodeBoaLista(prevBar) : '';
  const targetName = String(invRecord.name).trim();
  const targetSourceName = String(invRecord.sourceName || targetName).trim();
  const targetNormName = normalizeText(targetName);
  const targetBrand = invRecord.brand || null;
  const targetQty = invRecord.quantity || '';
  const targetImage = invRecord.imageUrl || null;
  const targetEdited = Boolean(invRecord.nameEditedByUser);

  let customIdx = customProducts.findIndex(
    (p) =>
      normalizeBarcode(p?.barcode || '') === cleanBar ||
      (hashed && p?.hashedBarcode === hashed)
  );
  if (customIdx < 0 && prevBar) {
    customIdx = customProducts.findIndex(
      (p) =>
        normalizeBarcode(p?.barcode || '') === prevBar ||
        (prevHashed && p?.hashedBarcode === prevHashed)
    );
  }

  let synced = false;
  let customProductId = null;

  if (customIdx >= 0) {
    const cur = customProducts[customIdx];
    customProductId = cur.id;
    const needsUpdate =
      cur.name !== targetName ||
      cur.normName !== targetNormName ||
      (cur.sourceName || '') !== targetSourceName ||
      normalizeBarcode(cur.barcode || '') !== cleanBar ||
      cur.hashedBarcode !== hashed ||
      (cur.brand || null) !== targetBrand ||
      (cur.quantity || '') !== targetQty ||
      (targetImage && cur.imageUrl !== targetImage) ||
      Boolean(cur.nameEditedByUser) !== targetEdited;

    if (needsUpdate) {
      customProducts[customIdx] = {
        ...cur,
        barcode: cleanBar,
        hashedBarcode: hashed,
        name: targetName,
        sourceName: cur.sourceName || targetSourceName,
        normName: targetNormName,
        brand: targetBrand,
        quantity: targetQty,
        imageUrl: targetImage || cur.imageUrl || null,
        nameEditedByUser: targetEdited,
      };
      synced = true;
    }
  } else {
    const apkStaticMatch = productByHashedBarcode.get(hashed) || null;
    let maxCustomId = 900000;
    for (let i = 0; i < customProducts.length; i++) {
      const idNum = Number(customProducts[i]?.id) || 0;
      if (idNum > maxCustomId) maxCustomId = idNum;
    }
    const nextProdId = maxCustomId + 1;
    const newProd = {
      id: nextProdId,
      type: apkStaticMatch?.type ?? 0,
      barcode: cleanBar,
      hashedBarcode: hashed,
      name: targetName,
      sourceName: targetSourceName,
      normName: targetNormName,
      unitId: apkStaticMatch?.unitId ?? 4,
      unitAbbr: apkStaticMatch?.unitAbbr || 'un',
      pricingQty: apkStaticMatch?.pricingQty ?? 1,
      categoryId: apkStaticMatch?.categoryId ?? 75,
      topCategoryId: apkStaticMatch?.topCategoryId ?? 75,
      imageUrl: targetImage,
      brand: targetBrand,
      quantity: targetQty,
      nameEditedByUser: targetEdited,
      isCustom: true,
    };
    customProducts.unshift(newProd);
    customProductId = nextProdId;
    synced = true;
  }

  // Propaga nome atualizado para listas de compras que referenciam este produto (custom ou apk)
  const apkMatchByHash = productByHashedBarcode.get(hashed) || null;
  const affectedProductIds = new Set([customProductId, apkMatchByHash?.id].filter(Boolean));
  const nextShoplists = shoplists.map((list) => {
    if (!Array.isArray(list?.items)) return list;
    let listChanged = false;
    const nextItems = list.items.map((it) => {
      if (it?.productId && affectedProductIds.has(it.productId) && it.name !== targetName) {
        listChanged = true;
        return { ...it, name: targetName };
      }
      return it;
    });
    if (listChanged) {
      synced = true;
      return { ...list, items: nextItems };
    }
    return list;
  });

  return {
    customProducts,
    shoplists: nextShoplists,
    customProductId,
    synced,
  };
}

export function removeInventoryItemsByIds(inventory = [], ids = []) {
  const list = Array.isArray(inventory) ? inventory : [];
  const idSet = new Set(
    Array.from(ids || [])
      .filter((id) => id !== null && id !== undefined && String(id).trim() !== '')
      .map((id) => String(id))
  );
  if (idSet.size === 0) {
    return {
      inventory: [...list],
      deletedCount: 0,
      remainingCount: list.length,
    };
  }
  const remaining = list.filter((it) => !idSet.has(String(it?.id)));
  const deletedCount = list.length - remaining.length;
  return {
    inventory: remaining,
    deletedCount,
    remainingCount: remaining.length,
  };
}

function parseFlexiblePriceValue(raw) {
  if (raw === undefined || raw === null || raw === '') return { provided: false, value: null };
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0
      ? { provided: true, value: Number(raw.toFixed(2)) }
      : { provided: false, value: null };
  }
  const clean = String(raw).replace(/[^\d.,]/g, '').trim();
  if (!clean) return { provided: false, value: null };
  const normalized =
    clean.includes(',') && clean.includes('.')
      ? clean.replace(/\./g, '').replace(',', '.')
      : clean.includes(',')
        ? clean.replace(',', '.')
        : clean;
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0
    ? { provided: true, value: Number(num.toFixed(2)) }
    : { provided: false, value: null };
}

function parseFlexibleStockQty(raw) {
  if (raw === undefined || raw === null || raw === '') return { provided: false, value: null };
  const num = Number(typeof raw === 'string' ? raw.replace(',', '.').trim() : raw);
  if (!Number.isFinite(num) || num < 0) return { provided: false, value: null };
  return { provided: true, value: Math.max(0, Math.round(num)) };
}

function parseOptionalTimestamp(val, fallback) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
  }
  return fallback;
}

/**
 * Faz o parse tolerante de JSON de estoque:
 * aceita `{ items: [...] }`, `{ inventory: [...] }` ou array direto `[...]`.
 */
export function parseInventoryJsonPayload(rawOrObj) {
  try {
    const parsed = typeof rawOrObj === 'string' ? JSON.parse(rawOrObj) : rawOrObj;
    let rawItems = null;
    let schema = null;
    let updatedAt = null;

    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && typeof parsed === 'object') {
      schema = typeof parsed.schema === 'string' ? parsed.schema : null;
      updatedAt = parsed.updatedAt || null;
      if (Array.isArray(parsed.items)) {
        rawItems = parsed.items;
      } else if (Array.isArray(parsed.inventory)) {
        rawItems = parsed.inventory;
      }
    }

    if (!rawItems) {
      return {
        ok: false,
        error: 'Formato JSON inválido: esperado objeto com "items", "inventory" ou uma lista de produtos.',
      };
    }

    const items = [];
    let invalidSkipped = 0;
    for (const it of rawItems) {
      if (!it || typeof it !== 'object') {
        invalidSkipped += 1;
        continue;
      }
      const rawName = String(
        it.name || it.description || it.descricao || it.produto || it.title || ''
      ).trim();
      const rawBar = normalizeBarcode(
        it.barcode || it.ean || it.gtin || it.codigo || it.codigoBarras || ''
      );
      if (!rawName && !rawBar) {
        invalidSkipped += 1;
        continue;
      }
      items.push(it);
    }

    return {
      ok: true,
      items,
      invalidSkipped,
      schema,
      updatedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Não foi possível ler o conteúdo JSON.',
    };
  }
}

/**
 * Compara o estoque atual com um JSON importado:
 * - Itens já existentes (mesmo EAN, mesmo ID sem conflito de EAN, ou mesmo nome normalizado)
 *   NÃO são duplicados: apenas têm valores (preço, quantidade, menor preço SEFAZ) e descrição
 *   (nome, marca, volume, categoria, observações, foto) atualizados.
 * - Itens novos são adicionados ao estoque.
 */
export function mergeImportedInventoryItems(existingInventory = [], rawJsonOrObj, now = Date.now()) {
  const parsed = parseInventoryJsonPayload(rawJsonOrObj);
  if (!parsed.ok) return parsed;

  const nextInventory = (Array.isArray(existingInventory) ? existingInventory : []).map((it) => ({
    ...it,
  }));

  const indexByBarcode = new Map();
  const indexById = new Map();
  const indexByNormName = new Map();

  const registerIndex = (idx) => {
    const rec = nextInventory[idx];
    if (!rec) return;
    const bar = normalizeBarcode(rec.barcode || '');
    if (bar) indexByBarcode.set(bar, idx);
    if (rec.id !== undefined && rec.id !== null && String(rec.id).trim()) {
      indexById.set(String(rec.id), idx);
    }
    const norm = normalizeText(rec.name || '');
    if (norm) indexByNormName.set(norm, idx);
  };

  for (let i = 0; i < nextInventory.length; i++) {
    registerIndex(i);
  }

  let added = 0;
  let updated = 0;
  let unchanged = 0;
  const updatedIndices = new Set();
  const addedIndices = new Set();

  parsed.items.forEach((raw, idx) => {
    const incomingBar = normalizeBarcode(
      raw.barcode || raw.ean || raw.gtin || raw.codigo || raw.codigoBarras || ''
    );
    const incomingId =
      raw.id !== undefined && raw.id !== null && String(raw.id).trim() ? String(raw.id).trim() : '';
    const incomingName = String(
      raw.name || raw.description || raw.descricao || raw.produto || raw.title || ''
    ).trim();
    const incomingBrand = String(raw.brand || raw.marca || '').trim();
    const incomingQtyText = String(
      raw.quantity || raw.volume || raw.peso || raw.embalagem || ''
    ).trim();
    const incomingCategory = String(raw.category || raw.categories || raw.categoria || '').trim();
    const incomingNotes = String(raw.notes || raw.observacoes || '').trim();
    const incomingImage = raw.imageUrl ? String(raw.imageUrl).trim() : '';
    const incomingBestStore = String(raw.bestSefazStore || '').trim();
    const incomingBestAddr = String(raw.bestSefazAddress || '').trim();

    const priceRes = parseFlexiblePriceValue(
      raw.price !== undefined
        ? raw.price
        : raw.preco !== undefined
          ? raw.preco
          : raw.valor !== undefined
            ? raw.valor
            : raw.valorUnitario !== undefined
              ? raw.valorUnitario
              : raw.unitPrice
    );
    const stockRes = parseFlexibleStockQty(
      raw.stockQty !== undefined
        ? raw.stockQty
        : raw.qtd !== undefined
          ? raw.qtd
          : raw.estoque !== undefined
            ? raw.estoque
            : raw.quantidade
    );
    const sefazPriceRes = parseFlexiblePriceValue(raw.lowestSefazPrice);
    const incomingNormName = normalizeText(incomingName);

    // 1) Tenta casar pelo código de barras (EAN)
    let matchIdx = -1;
    if (incomingBar && indexByBarcode.has(incomingBar)) {
      matchIdx = indexByBarcode.get(incomingBar);
    }

    // 2) Tenta casar pelo ID (desde que não haja conflito entre dois EANs diferentes)
    if (matchIdx < 0 && incomingId && indexById.has(incomingId)) {
      const candidateIdx = indexById.get(incomingId);
      const existingBar = normalizeBarcode(nextInventory[candidateIdx]?.barcode || '');
      if (!incomingBar || !existingBar || incomingBar === existingBar) {
        matchIdx = candidateIdx;
      }
    }

    // 3) Tenta casar pelo nome normalizado (quando sem EAN ou quando o existente ainda não tinha EAN)
    if (matchIdx < 0 && incomingNormName && indexByNormName.has(incomingNormName)) {
      const candidateIdx = indexByNormName.get(incomingNormName);
      const existingBar = normalizeBarcode(nextInventory[candidateIdx]?.barcode || '');
      if (!incomingBar || !existingBar || incomingBar === existingBar) {
        matchIdx = candidateIdx;
      }
    }

    if (matchIdx >= 0) {
      const existing = nextInventory[matchIdx];
      const merged = { ...existing };
      let changed = false;

      if (incomingBar && !normalizeBarcode(existing.barcode || '')) {
        merged.barcode = incomingBar;
        changed = true;
      }
      if (incomingName && incomingName !== String(existing.name || '').trim()) {
        merged.name = incomingName;
        merged.sourceName = existing.sourceName || existing.name || incomingName;
        merged.nameEditedByUser = true;
        merged.needsNameReview = false;
        changed = true;
      }
      if (incomingBrand && incomingBrand !== String(existing.brand || '').trim()) {
        merged.brand = incomingBrand;
        changed = true;
      }
      if (incomingQtyText && incomingQtyText !== String(existing.quantity || '').trim()) {
        merged.quantity = incomingQtyText;
        changed = true;
      }
      if (incomingCategory && incomingCategory !== String(existing.categories || '').trim()) {
        merged.categories = incomingCategory;
        changed = true;
      }
      if (incomingNotes && incomingNotes !== String(existing.notes || '').trim()) {
        merged.notes = incomingNotes;
        changed = true;
      }
      if (incomingImage && incomingImage !== String(existing.imageUrl || '').trim()) {
        merged.imageUrl = incomingImage;
        changed = true;
      }
      if (priceRes.provided && Number(existing.price ?? 0) !== priceRes.value) {
        merged.price = priceRes.value;
        changed = true;
      }
      if (stockRes.provided && Number(existing.stockQty ?? 1) !== stockRes.value) {
        merged.stockQty = stockRes.value;
        changed = true;
      }
      if (
        sefazPriceRes.provided &&
        sefazPriceRes.value > 0 &&
        Number(existing.lowestSefazPrice ?? 0) !== sefazPriceRes.value
      ) {
        merged.lowestSefazPrice = sefazPriceRes.value;
        changed = true;
      }
      if (incomingBestStore && incomingBestStore !== String(existing.bestSefazStore || '').trim()) {
        merged.bestSefazStore = incomingBestStore;
        changed = true;
      }
      if (incomingBestAddr && incomingBestAddr !== String(existing.bestSefazAddress || '').trim()) {
        merged.bestSefazAddress = incomingBestAddr;
        changed = true;
      }

      if (changed) {
        merged.updatedAt = now;
        nextInventory[matchIdx] = merged;
        registerIndex(matchIdx);
        if (!addedIndices.has(matchIdx) && !updatedIndices.has(matchIdx)) {
          updatedIndices.add(matchIdx);
          updated += 1;
        }
      } else if (!addedIndices.has(matchIdx) && !updatedIndices.has(matchIdx)) {
        unchanged += 1;
      }
      return;
    }

    // Novo item (não encontrado na lista atual)
    const finalName = incomingName || (incomingBar ? `Produto ${incomingBar}` : `Item ${idx + 1}`);
    const safeId =
      incomingId && !indexById.has(incomingId)
        ? incomingId
        : `inv_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
    const newRecord = {
      id: safeId,
      barcode: incomingBar,
      name: finalName,
      sourceName: raw.sourceName ? String(raw.sourceName).trim() : finalName,
      brand: incomingBrand,
      quantity: incomingQtyText,
      categories: incomingCategory || 'Mercearia',
      price: priceRes.provided ? priceRes.value : 0,
      stockQty: stockRes.provided ? stockRes.value : 1,
      lowestSefazPrice: sefazPriceRes.provided && sefazPriceRes.value > 0 ? sefazPriceRes.value : null,
      bestSefazStore: incomingBestStore,
      bestSefazAddress: incomingBestAddr,
      imageUrl: incomingImage || null,
      notes: incomingNotes,
      createdAt: parseOptionalTimestamp(raw.createdAt, now),
      updatedAt: parseOptionalTimestamp(raw.updatedAt, now),
    };
    const newIdx = nextInventory.length;
    nextInventory.push(newRecord);
    registerIndex(newIdx);
    addedIndices.add(newIdx);
    added += 1;
  });

  const changedRecords = [];
  for (const idx of new Set([...addedIndices, ...updatedIndices])) {
    if (nextInventory[idx]) changedRecords.push(nextInventory[idx]);
  }

  return {
    ok: true,
    inventory: nextInventory,
    added,
    updated,
    unchanged,
    invalidSkipped: parsed.invalidSkipped || 0,
    total: nextInventory.length,
    changedRecords,
  };
}
