/**
 * Robô de raspagem site-a-site (SEFAZ-BA Preço da Hora prioritário, Cosmos, VTEX Catalog,
 * Atacadão Intelligent Search, GPA, Buscapé/Zoom, Open Prices BR, Tiendeo e Cuponomia).
 * Funciona direto no app Android/iOS nativo sem restrições de CORS e salva incrementalmente no SQLite offline.
 */

import databaseService from './databaseService';
import { inferStoreGroupId, discoverNearbySupermarkets, cityToSlug } from './locationService';
import { normalizeText } from './catalogEngine';
import {
  searchSefazBaPrecoDaHora,
  lookupBarcodeMultiSource,
  parseSefazBaProductsJson,
  parseCosmosProductHtml,
  aggregateLowestPrices,
} from './sefazBaService';

export {
  searchSefazBaPrecoDaHora,
  lookupBarcodeMultiSource,
  parseSefazBaProductsJson,
  parseCosmosProductHtml,
  aggregateLowestPrices,
};

const DEFAULT_TIMEOUT_MS = 7500;
const SALVADOR_DEFAULT_CEP = '40020000';

export const RETAIL_PROVIDERS = [
  {
    id: 'gbarbosa',
    name: 'GBarbosa',
    baseUrl: 'https://www.gbarbosa.com.br',
    type: 'vtex',
    state: 'BA',
    states: ['BA', 'SE', 'AL', 'PE', 'CE'],
    city: 'Salvador',
    priority: 1,
  },
  {
    id: 'mercantil',
    name: 'Mercantil Atacado',
    baseUrl: 'https://www.mercantilatacado.com.br',
    type: 'vtex',
    state: 'BA',
    states: ['BA', 'SE'],
    city: 'Salvador',
    priority: 2,
  },
  {
    id: 'hiperideal',
    name: 'Hiperideal',
    baseUrl: 'https://www.hiperideal.com.br',
    type: 'vtex',
    state: 'BA',
    states: ['BA'],
    city: 'Salvador',
    priority: 3,
  },
  {
    id: 'atacadao',
    name: 'Atacadão',
    baseUrl: 'https://www.atacadao.com.br',
    type: 'vtex_io',
    state: 'BR',
    states: ['ALL'],
    city: 'Online / Nacional',
    priority: 4,
  },
  {
    id: 'sams_club',
    name: "Sam's Club",
    baseUrl: 'https://www.samsclub.com.br',
    type: 'vtex',
    state: 'BR',
    states: ['ALL'],
    city: 'Online / Nacional',
    priority: 5,
  },
  {
    id: 'pao_de_acucar',
    name: 'Pão de Açúcar',
    baseUrl: 'https://www.paodeacucar.com',
    type: 'gpa',
    state: 'SP',
    states: ['SP', 'RJ', 'BA', 'PE', 'CE', 'DF', 'GO'],
    city: 'Online / Nacional',
    priority: 6,
  },
  {
    id: 'extra',
    name: 'Extra Mercado',
    baseUrl: 'https://www.clubeextra.com.br',
    type: 'gpa',
    state: 'SP',
    states: ['SP', 'RJ', 'MG', 'BA'],
    city: 'Online / Nacional',
    priority: 7,
  },
  {
    id: 'savegnago',
    name: 'Savegnago',
    baseUrl: 'https://www.savegnago.com.br',
    type: 'vtex',
    state: 'SP',
    states: ['SP'],
    city: 'Ribeirão Preto',
    priority: 8,
  },
  {
    id: 'covabra',
    name: 'Covabra',
    baseUrl: 'https://www.covabra.com.br',
    type: 'vtex',
    state: 'SP',
    states: ['SP'],
    city: 'Campinas',
    priority: 9,
  },
  {
    id: 'pague_menos',
    name: 'Supermercados Pague Menos',
    baseUrl: 'https://www.superpaguemenos.com.br',
    type: 'vtex',
    state: 'SP',
    states: ['SP'],
    city: 'Americana',
    priority: 10,
  },
  {
    id: 'oba',
    name: 'Oba Hortifruti',
    baseUrl: 'https://www.obahortifruti.com.br',
    type: 'vtex',
    state: 'SP',
    states: ['SP', 'MG', 'DF', 'GO'],
    city: 'Online',
    priority: 11,
  },
  {
    id: 'mambo',
    name: 'Mambo',
    baseUrl: 'https://www.mambo.com.br',
    type: 'vtex',
    state: 'SP',
    states: ['SP'],
    city: 'São Paulo',
    priority: 12,
  },
  {
    id: 'prezunic',
    name: 'Prezunic',
    baseUrl: 'https://www.prezunic.com.br',
    type: 'vtex',
    state: 'RJ',
    states: ['RJ'],
    city: 'Rio de Janeiro',
    priority: 13,
  },
  {
    id: 'super_nosso',
    name: 'Super Nosso',
    baseUrl: 'https://www.supernosso.com',
    type: 'vtex',
    state: 'MG',
    states: ['MG'],
    city: 'Belo Horizonte',
    priority: 14,
  },
  {
    id: 'bistek',
    name: 'Bistek',
    baseUrl: 'https://www.bistek.com.br',
    type: 'vtex',
    state: 'SC',
    states: ['SC', 'RS'],
    city: 'Florianópolis',
    priority: 15,
  },
  {
    id: 'angeloni',
    name: 'Angeloni',
    baseUrl: 'https://www.angeloni.com.br',
    type: 'vtex',
    state: 'SC',
    states: ['SC', 'PR'],
    city: 'Joinville',
    priority: 16,
  },
  {
    id: 'giassi',
    name: 'Giassi',
    baseUrl: 'https://www.giassi.com.br',
    type: 'vtex',
    state: 'SC',
    states: ['SC'],
    city: 'Criciúma',
    priority: 17,
  },
  {
    id: 'super_muffato',
    name: 'Super Muffato',
    baseUrl: 'https://www.supermuffato.com.br',
    type: 'vtex',
    state: 'PR',
    states: ['PR', 'SP'],
    city: 'Curitiba',
    priority: 18,
  },
  {
    id: 'festval',
    name: 'Festval',
    baseUrl: 'https://www.festval.com',
    type: 'vtex',
    state: 'PR',
    states: ['PR'],
    city: 'Curitiba',
    priority: 19,
  },
];

export const FLYER_RETAILERS = [
  { id: 'total_atacado', name: 'Total Atacado', region: 'Salvador / BA', url: 'https://www.totalatacado.com.br/' },
  { id: 'atakarejo', name: 'Atakarejo', region: 'Salvador / BA', url: 'https://atakarejo.com.br/ofertas' },
  { id: 'assai', name: 'Assaí Atacadista', region: 'Salvador & Brasil', url: 'https://www.assai.com.br/ofertas' },
  { id: 'atacadao', name: 'Atacadão', region: 'Salvador & Brasil', url: 'https://www.atacadao.com.br/folhetos' },
  { id: 'gbarbosa', name: 'GBarbosa', region: 'BA / SE / AL / PE', url: 'https://www.gbarbosa.com.br' },
  { id: 'mercantil', name: 'Mercantil Atacado', region: 'Salvador / BA / SE', url: 'https://www.mercantilatacado.com.br' },
  { id: 'hiperideal', name: 'Hiperideal', region: 'Salvador / BA', url: 'https://www.hiperideal.com.br' },
  { id: 'redemix', name: 'RedeMix', region: 'Salvador / RMS', url: 'https://www.redemix.com.br/ofertas' },
  { id: 'novo_mix', name: 'Novo Mix Atacado', region: 'Salvador / Lauro / Camaçari', url: 'https://www.tiendeo.com.br/salvador/supermercados' },
  { id: 'perini', name: 'Perini', region: 'Salvador / BA', url: 'https://www.perini.com.br' },
  { id: 'mix_mateus', name: 'Mix Mateus', region: 'Norte / Nordeste', url: 'https://www.grupomateus.com.br/encartes/' },
  { id: 'sams_club', name: "Sam's Club", region: 'Brasil', url: 'https://www.samsclub.com.br' },
];

export const CUPONOMIA_SOURCES = [
  { slug: 'carrefour', groupId: 'carrefour', storeName: 'Carrefour', url: 'https://www.cuponomia.com.br/desconto/carrefour' },
  { slug: 'sams-club', groupId: 'sams_club', storeName: "Sam's Club", url: 'https://www.cuponomia.com.br/desconto/sams-club' },
  { slug: 'pao-de-acucar', groupId: 'pao_de_acucar', storeName: 'Pão de Açúcar', url: 'https://www.cuponomia.com.br/desconto/pao-de-acucar' },
  { slug: 'extra', groupId: 'extra', storeName: 'Extra Mercado', url: 'https://www.cuponomia.com.br/desconto/extra' },
  { slug: 'mercado-livre', groupId: 'mercadolivre', storeName: 'Mercado Livre', url: 'https://www.cuponomia.com.br/desconto/mercado-livre' },
];

function decodeHtmlText(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePriceNumber(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  const s = String(val || '').replace(/[^\d.,]/g, '').trim();
  if (!s) return null;
  const normalized = s.includes(',') && s.includes('.')
    ? s.replace(/\./g, '').replace(',', '.')
    : s.includes(',')
      ? s.replace(',', '.')
      : s;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function buildPromoTag(price, listPrice, rawHighlight) {
  if (rawHighlight && String(rawHighlight).trim()) {
    return String(rawHighlight).trim().slice(0, 42);
  }
  if (listPrice && price && listPrice > price) {
    const pct = Math.round(((listPrice - price) / listPrice) * 100);
    if (pct >= 3) return `-${pct}% OFF`;
  }
  return null;
}

/**
 * Parser genérico para respostas VTEX (Catalog Classic JSON array e Intelligent Search `products[]`).
 */
export function parseVtexCatalogItems(arr) {
  if (!Array.isArray(arr)) return [];
  const results = [];
  for (const p of arr) {
    const firstItem = p?.items?.[0];
    const offer = firstItem?.sellers?.[0]?.commertialOffer;
    const price = Number(offer?.Price);
    if (!Number.isFinite(price) || price <= 0) continue;

    const listPrice = Number(offer?.ListPrice);
    const teaserName = offer?.Teasers?.[0]?.Name || offer?.Teasers?.[0]?.name || null;
    const highlightObj = offer?.DiscountHighLight?.[0];
    const highlightName = highlightObj ? (highlightObj['<Name>k__BackingField'] || highlightObj.Name || null) : null;

    const ean = firstItem?.ean || p.productReference || null;
    const validEan = ean && /^\d{8,14}$/.test(String(ean)) ? String(ean) : null;
    const imageUrl = firstItem?.images?.[0]?.imageUrl || null;
    const brand = p.brand || null;
    const originalValue = Number.isFinite(listPrice) && listPrice > price ? listPrice : null;

    results.push({
      productName: decodeHtmlText(p.productName || p.productTitle || 'Oferta Online'),
      price,
      originalValue,
      originalPrice: originalValue,
      ean: validEan,
      barcode: validEan,
      imageUrl,
      brand,
      promoTag: buildPromoTag(price, originalValue, teaserName || highlightName),
      productUrl: p.link || (p.linkText ? `/${p.linkText}/p` : null),
    });
  }
  return results;
}

/**
 * Parser legado + inteligente para respostas JSON/HTML de varejistas brasileiros.
 */
export function parseRetailHtmlOrJson(rawText) {
  if (!rawText) return [];
  const trimmed = String(rawText).trim();

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed);
      if (Array.isArray(json)) {
        return parseVtexCatalogItems(json);
      }
      if (Array.isArray(json.products)) {
        const vtexIo = parseVtexCatalogItems(json.products);
        if (vtexIo.length > 0) return vtexIo;
        return json.products
          .map((p) => {
            const val = Number(p.salePrice ?? p.price);
            if (!Number.isFinite(val) || val <= 0) return null;
            const oldVal = Number(p.oldPrice ?? p.listPrice);
            const originalValue = Number.isFinite(oldVal) && oldVal > val ? oldVal : null;
            return {
              productName: decodeHtmlText(p.name),
              price: val,
              originalValue,
              ean: p.ean ? String(p.ean) : null,
              imageUrl: p.thumb || p.image || null,
              brand: p.brand || null,
              promoTag: buildPromoTag(val, originalValue, p.discountTag || null),
              productUrl: p.url || null,
            };
          })
          .filter(Boolean);
      }
      if (Array.isArray(json.results)) {
        return json.results
          .map((item) => {
            const val = Number(item.price);
            if (!Number.isFinite(val) || val <= 0) return null;
            const oldVal = Number(item.original_price);
            const originalValue = Number.isFinite(oldVal) && oldVal > val ? oldVal : null;
            return {
              productName: decodeHtmlText(item.title),
              price: val,
              originalValue,
              ean: null,
              imageUrl: item.thumbnail || null,
              brand: null,
              promoTag: buildPromoTag(val, originalValue, null),
              productUrl: item.permalink || null,
            };
          })
          .filter(Boolean);
      }
    } catch (e) {
      // continua para regex HTML
    }
  }

  const offers = [];
  const jsonLdMatches = trimmed.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const tag of jsonLdMatches) {
    const inner = tag.replace(/<script[^>]*>|<\/script>/gi, '').trim();
    try {
      const data = JSON.parse(inner);
      const list = Array.isArray(data) ? data : [data];
      for (const obj of list) {
        if (obj['@type'] === 'Product' && obj.offers) {
          const off = Array.isArray(obj.offers) ? obj.offers[0] : obj.offers;
          const p = parsePriceNumber(off?.price);
          if (p) {
            const hi = parsePriceNumber(off?.highPrice);
            const originalValue = hi && hi > p ? hi : null;
            const gtin = obj.gtin13 || obj.gtin || null;
            offers.push({
              productName: decodeHtmlText(obj.name || 'Produto'),
              price: p,
              originalValue,
              originalPrice: originalValue,
              ean: gtin,
              barcode: gtin,
              imageUrl: Array.isArray(obj.image) ? obj.image[0] : obj.image || null,
              brand: obj.brand?.name || (typeof obj.brand === 'string' ? obj.brand : null),
              promoTag: buildPromoTag(p, originalValue, null),
              productUrl: off?.url || null,
            });
          }
        }
      }
    } catch (e) {
      // ignora JSON-LD inválido
    }
  }

  if (offers.length === 0) {
    const priceRegex = /R\$\s*(\d{1,4}[,.]\d{2})/g;
    let m;
    while ((m = priceRegex.exec(trimmed)) !== null && offers.length < 10) {
      const val = parseFloat(m[1].replace('.', '').replace(',', '.'));
      if (Number.isFinite(val) && val > 0.5 && val < 2000) {
        offers.push({
          productName: 'Oferta Localizada Web',
          price: val,
          originalValue: null,
          ean: null,
          imageUrl: null,
          brand: null,
          promoTag: null,
          productUrl: null,
        });
      }
    }
  }

  return offers;
}

/**
 * Parser puro do HTML __NEXT_DATA__ da plataforma Tiendeo / ShopFully para encartes de supermercados e atacados regionais.
 */
export function parseTiendeoFlyerHtml(html, cityFallback = 'Salvador', stateFallback = 'BA') {
  const offers = [];
  const coupons = [];
  if (!html) return { offers, coupons };

  const match = String(html).match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) return { offers, coupons };

  let nextData;
  try {
    nextData = JSON.parse(match[1]);
  } catch (e) {
    return { offers, coupons };
  }

  const apiRes = nextData?.props?.pageProps?.apiResources || {};
  const flyerGibs = apiRes?.flyerGibsData?.flyerGibs || [];
  const flyersList =
    apiRes?.flyersData?.flyers ||
    apiRes?.retailerFlyersData?.flyers ||
    apiRes?.relatedFlyersData?.flyers ||
    [];

  for (const gib of flyerGibs) {
    const price = parsePriceNumber(gib?.settings?.price_extended?.digits || gib?.settings?.price);
    const title = decodeHtmlText(gib?.title || gib?.name);
    if (!title || !price) continue;

    const startPrice = parsePriceNumber(gib?.settings?.starting_price?.digits);
    const originalValue = startPrice && startPrice > price ? startPrice : null;
    const retailerName = decodeHtmlText(gib?.retailerName || gib?.retailer?.name || '');
    const groupId = inferStoreGroupId(retailerName);
    const validUntil = gib?.flyer?.end_date || null;
    const rawPubUrl = gib?.publication_url || '';
    const productUrl = rawPubUrl
      ? (rawPubUrl.startsWith('http') ? rawPubUrl : `https://www.tiendeo.com.br${rawPubUrl}`)
      : null;

    const rawDiscount = Number(gib?.discount);
    const calcDiscount = originalValue ? Math.round(((originalValue - price) / originalValue) * 100) : 0;
    const pct = rawDiscount > 0 ? Math.round(rawDiscount) : calcDiscount;
    const promoTag = pct > 0
      ? `-${pct}% Encarte`
      : validUntil
        ? `Folheto até ${validUntil}`
        : 'Folheto Regional';

    offers.push({
      productName: title,
      price,
      originalValue,
      ean: null,
      imageUrl: gib?.image || gib?.settings?.image_url || null,
      brand: decodeHtmlText(gib?.settings?.brand || '') || null,
      promoTag,
      validUntil,
      productUrl,
      retailerName: retailerName || 'Supermercado Regional',
      groupId,
      city: cityFallback,
      state: stateFallback,
      sourceName: `Encarte Tiendeo (${retailerName || cityFallback})`,
    });
  }

  for (const fl of flyersList) {
    const fTitle = decodeHtmlText(fl?.title || fl?.name);
    const retailerName = decodeHtmlText(fl?.retailer_name || fl?.retailerName || fl?.retailer?.name || '');
    if (!fTitle && !retailerName) continue;
    const groupId = inferStoreGroupId(retailerName || fTitle);
    const validUntil = fl?.end_date || fl?.valid_to || null;
    const rawUrl = fl?.publication_url || fl?.url || '';
    const url = rawUrl ? (rawUrl.startsWith('http') ? rawUrl : `https://www.tiendeo.com.br${rawUrl}`) : 'https://www.tiendeo.com.br';

    coupons.push({
      groupId,
      storeName: retailerName || fTitle,
      title: `Encarte ${retailerName || ''}: ${fTitle}`.trim(),
      description: validUntil ? `Válido até ${validUntil} nas lojas da sua região.` : 'Ofertas de folheto ativo na sua região.',
      discountLabel: 'Folheto Ativo',
      code: null,
      url,
      validUntil,
      sourceName: 'Tiendeo Encartes',
      sourceType: 'scraper',
      city: cityFallback,
      state: stateFallback,
    });
  }

  return { offers, coupons };
}

/**
 * Parser puro de HTML do Cuponomia para extração de cupons ativos por rede de supermercado.
 */
export function parseCuponomiaHtml(html, storeName, groupId, url) {
  if (!html) return [];
  const text = String(html);
  const results = [];
  const seen = new Set();

  const titleRegex = /<h3[^>]*class="[^"]*js-itemTitle[^"]*"[^>]*>([\s\S]*?)<\/h3>/gi;
  let m;
  while ((m = titleRegex.exec(text)) !== null && results.length < 15) {
    const cleanTitle = decodeHtmlText(m[1]);
    if (!cleanTitle || cleanTitle.length < 5) continue;
    const normKey = normalizeText(cleanTitle);
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    const pctMatch = cleanTitle.match(/(\d{1,2}\s*%\s*OFF|até\s*\d{1,2}%)/i);
    const brlMatch = cleanTitle.match(/(R\$\s*\d+(?:[.,]\d{2})?)/i);
    const discountLabel = pctMatch
      ? pctMatch[1].toUpperCase()
      : brlMatch
        ? `${brlMatch[1]} OFF`
        : /frete\s*gr[aá]tis/i.test(cleanTitle)
          ? 'Frete Grátis'
          : 'Cupom Verificado';

    const snippet = text.slice(Math.max(0, m.index - 200), Math.min(text.length, m.index + 650));
    const codeMatch = snippet.match(/(?:data-code|data-coupon-code)=["']([A-Z0-9_-]{3,20})["']/i) ||
      cleanTitle.match(/cupom\s+([A-Z0-9]{4,16})/i);

    results.push({
      groupId: groupId || 'outras',
      storeName: storeName || 'Supermercado',
      title: cleanTitle,
      description: `Cupom capturado em ${storeName} via Cuponomia. Toque para ativar na loja.`,
      discountLabel,
      code: codeMatch ? codeMatch[1].toUpperCase() : null,
      url,
      validUntil: null,
      sourceName: 'Cuponomia BR',
      sourceType: 'scraper',
      city: null,
      state: null,
    });
  }

  return results;
}

/**
 * Parser para respostas POST da API Linx/GPA (Pão de Açúcar e Clube Extra).
 */
export function parseGpaSearchJson(json, cdnBase = 'https://static.paodeacucar.com') {
  const prods = Array.isArray(json?.products) ? json.products : [];
  const results = [];
  for (const p of prods) {
    const price = Number(p?.currentPrice ?? p?.salePrice ?? p?.price);
    if (!Number.isFinite(price) || price <= 0) continue;

    const oldVal = Number(p?.priceFrom ?? p?.oldPrice ?? p?.listPrice);
    const originalValue = Number.isFinite(oldVal) && oldVal > price ? oldVal : null;

    const rawImg = p?.productImages?.[0] || p?.thumb || p?.image || null;
    const imageUrl = rawImg
      ? (String(rawImg).startsWith('http') ? rawImg : `${cdnBase}${String(rawImg).startsWith('/') ? '' : '/'}${rawImg}`)
      : null;

    const rawEan = p?.ean ? String(p.ean).trim() : null;
    const validEan = rawEan && /^\d{8,14}$/.test(rawEan) ? rawEan : null;
    const promoName = p?.promotion?.name || p?.discountTag || null;

    results.push({
      productName: decodeHtmlText(p.name || 'Produto GPA'),
      price,
      originalValue,
      originalPrice: originalValue,
      ean: validEan,
      barcode: validEan,
      imageUrl,
      brand: p.brand ? decodeHtmlText(p.brand) : null,
      promoTag: buildPromoTag(price, originalValue, promoName),
      productUrl: p.urlDetails || p.url || null,
    });
  }
  return results;
}

/**
 * Parser para comparadores brasileiros Buscapé e Zoom (__NEXT_DATA__ initialReduxState.hits.hits).
 */
export function parseMosaicoComparatorHtml(html, platform = 'buscape') {
  if (!html) return [];
  const match = String(html).match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) return [];

  let nextData;
  try {
    nextData = JSON.parse(match[1]);
  } catch (e) {
    return [];
  }

  const hits = nextData?.props?.initialReduxState?.hits?.hits;
  if (!Array.isArray(hits)) return [];

  const isZoom = String(platform).toLowerCase() === 'zoom';
  const baseHost = isZoom ? 'https://www.zoom.com.br' : 'https://www.buscape.com.br';
  const sourceLabel = isZoom ? 'Zoom Comparador' : 'Buscapé Comparador';
  const results = [];

  for (const hit of hits) {
    const price = parsePriceNumber(hit?.price);
    const name = decodeHtmlText(hit?.name || hit?.shortName || '');
    if (!name || !price) continue;

    const instTotal = parsePriceNumber(hit?.installments?.total_value);
    const lowering = Number(hit?.loweringPercentage) || 0;
    const originalValue =
      instTotal && instTotal > price
        ? instTotal
        : lowering >= 3 && lowering < 95
          ? Number((price / (1 - lowering / 100)).toFixed(2))
          : null;

    const merchantName = decodeHtmlText(
      hit?.bestOffer?.merchantName || hit?.merchantName || (isZoom ? 'Zoom' : 'Buscapé')
    );
    const inferredGroup = inferStoreGroupId(merchantName);
    const groupId = inferredGroup === 'outras' ? 'buscape_zoom' : inferredGroup;

    const cashbackVal = Number(hit?.cashback?.cashbackValue) || 0;
    let promoTag = null;
    if (lowering >= 3) {
      promoTag = `-${Math.round(lowering)}% Queda`;
    } else if (cashbackVal > 0) {
      promoTag = `Cashback R$ ${cashbackVal.toFixed(2).replace('.', ',')}`;
    } else {
      promoTag = buildPromoTag(price, originalValue, null);
    }

    const rawUrl = hit?.url || '';
    const productUrl = rawUrl
      ? (String(rawUrl).startsWith('http') ? rawUrl : `${baseHost}${String(rawUrl).startsWith('/') ? '' : '/'}${rawUrl}`)
      : baseHost;

    results.push({
      productName: name,
      price,
      originalValue,
      originalPrice: originalValue,
      ean: null,
      barcode: null,
      imageUrl: hit?.image || null,
      brand: null,
      promoTag,
      productUrl,
      merchantName,
      groupId,
      sourceName: sourceLabel,
    });
  }

  return results;
}

/**
 * Parser da base comunitária aberta Open Prices (Open Food Facts) para cotações em BRL por EAN.
 */
export function parseOpenPricesJson(json) {
  const items = Array.isArray(json?.items) ? json.items : [];
  const results = [];
  for (const it of items) {
    if (String(it?.currency || '').toUpperCase() !== 'BRL') continue;
    const price = Number(it?.price);
    if (!Number.isFinite(price) || price <= 0) continue;

    const orig = Number(it?.price_without_discount);
    const originalValue = Number.isFinite(orig) && orig > price ? orig : null;
    const storeName = decodeHtmlText(
      it?.location?.osm_name || it?.location?.osm_brand || 'Open Prices BR'
    );
    const city = it?.location?.osm_address_city || null;
    const ean = it?.product_code || it?.product?.code || null;
    const validEan = ean && /^\d{8,14}$/.test(String(ean)) ? String(ean) : null;
    const productName = decodeHtmlText(it?.product?.product_name || it?.product_name || '');

    results.push({
      productName,
      price,
      originalValue,
      originalPrice: originalValue,
      ean: validEan,
      barcode: validEan,
      imageUrl: it?.product?.image_url || null,
      storeName,
      city,
      date: it?.date || null,
      groupId: inferStoreGroupId(storeName),
      promoTag: it?.price_is_discounted ? 'Oferta Colaborativa' : buildPromoTag(price, originalValue, null),
    });
  }
  return results;
}

/**
 * Monta URL direta do Google Shopping Brasil para abertura com 1 toque pelo usuário.
 */
export function buildGoogleShoppingUrl(query, city = '') {
  const base = String(query || '').trim() || 'supermercado ofertas';
  const cleanCity = String(city || '').split(' - ')[0].trim();
  const fullTerm =
    cleanCity && cleanCity.length <= 24 && !normalizeText(base).includes(normalizeText(cleanCity))
      ? `${base} ${cleanCity}`
      : base;
  return `https://www.google.com.br/search?tbm=shop&q=${encodeURIComponent(fullTerm)}&hl=pt-BR&gl=br`;
}

async function fetchTextTimeout(url, accept = 'application/json, text/plain, */*', timeoutMs = DEFAULT_TIMEOUT_MS, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: options.method || 'GET',
      body: options.body || undefined,
      signal: controller.signal,
      headers: {
        Accept: accept,
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
        ...(options.headers || {}),
      },
    });
    const text = await resp.text();
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeCepForLocation(userLocation) {
  const rawCep = String(userLocation?.postalCode || userLocation?.cep || '').replace(/\D/g, '');
  if (rawCep.length === 8) return rawCep;
  const normCity = normalizeText(userLocation?.city || '');
  const normState = String(userLocation?.state || '').toUpperCase();
  if (normCity.includes('salvador') || normCity.includes('lauro de freitas') || normState === 'BA') {
    return SALVADOR_DEFAULT_CEP;
  }
  return '01001000';
}

async function fetchAtacadaoSalvadorOrCep(provider, query, mode, userLocation) {
  const cep = normalizeCepForLocation(userLocation);
  let regionParam = '';
  try {
    const regRaw = await fetchTextTimeout(
      `${provider.baseUrl}/api/checkout/pub/regions?country=BRA&postalCode=${cep}`,
      'application/json',
      5500
    );
    const regArr = JSON.parse(regRaw);
    const regId = regArr?.[0]?.id;
    if (regId) regionParam = `&regionId=${encodeURIComponent(regId)}`;
  } catch (e) {
    // segue sem regionId se a API regional demorar
  }

  const searchUrl =
    mode === 'promotions'
      ? `${provider.baseUrl}/api/io/_v/api/intelligent-search/product_search/?sort=discount:desc&count=12${regionParam}`
      : `${provider.baseUrl}/api/io/_v/api/intelligent-search/product_search/?query=${encodeURIComponent(query)}&count=12${regionParam}`;

  const raw = await fetchTextTimeout(searchUrl, 'application/json');
  const parsed = JSON.parse(raw);
  return parseVtexCatalogItems(parsed?.products || []);
}

async function fetchProviderOffers(provider, query, mode, userLocation) {
  if (provider.type === 'vtex_io') {
    return await fetchAtacadaoSalvadorOrCep(provider, query, mode, userLocation);
  }

  if (provider.type === 'gpa') {
    const isExtra = provider.id === 'extra';
    const banner = isExtra ? 'ex' : 'pa';
    const storeId = isExtra ? 483 : 461;
    const cdnBase = isExtra ? 'https://static.clubeextra.com.br' : 'https://static.paodeacucar.com';
    const payload = JSON.stringify({
      terms: mode === 'promotions' ? 'arroz' : query,
      page: 1,
      sortBy: mode === 'promotions' ? 'discount' : 'relevance',
      resultsPerPage: 10,
      allowRedirect: true,
      storeId,
      department: 'ecom',
      customerPlus: true,
      partner: 'linx',
    });
    const raw = await fetchTextTimeout(
      `https://api.vendas.gpa.digital/${banner}/search/search`,
      'application/json',
      DEFAULT_TIMEOUT_MS,
      {
        method: 'POST',
        body: payload,
        headers: { 'Content-Type': 'application/json' },
      }
    );
    return parseGpaSearchJson(JSON.parse(raw), cdnBase);
  }

  const url =
    mode === 'promotions'
      ? `${provider.baseUrl}/api/catalog_system/pub/products/search/?O=OrderByBestDiscountDESC&_from=0&_to=11`
      : `${provider.baseUrl}/api/catalog_system/pub/products/search/${encodeURIComponent(query)}?_from=0&_to=11`;

  const raw = await fetchTextTimeout(url, 'application/json');
  return parseRetailHtmlOrJson(raw);
}

/**
 * Ordena os sites varejistas priorizando o estado/cidade do usuário (ex.: BA -> GBarbosa, Mercantil, Hiperideal, Atacadão, Sam's).
 */
export function getPrioritizedProviders(userLocation = null) {
  const userState = String(userLocation?.state || 'BA').toUpperCase();
  const list = RETAIL_PROVIDERS.map((p) => {
    const exactState = p.state === userState || (Array.isArray(p.states) && p.states.includes(userState));
    const nationWide = p.state === 'BR' || (Array.isArray(p.states) && p.states.includes('ALL'));
    const regionalWeight = exactState ? 0 : nationWide ? 1 : 2;
    return { ...p, regionalWeight };
  });

  list.sort((a, b) => {
    if (a.regionalWeight !== b.regionalWeight) return a.regionalWeight - b.regionalWeight;
    return a.priority - b.priority;
  });
  return list;
}

export function getPrioritizedFlyerRetailers(userLocation = null) {
  const userState = String(userLocation?.state || 'BA').toUpperCase();
  if (userState === 'BA' || !userLocation?.state) return FLYER_RETAILERS;
  return [...FLYER_RETAILERS].sort((a, b) => {
    const aLocal = a.region.includes(userState) || a.region.includes('Brasil');
    const bLocal = b.region.includes(userState) || b.region.includes('Brasil');
    if (aLocal !== bLocal) return aLocal ? -1 : 1;
    return 0;
  });
}

export function getProvidersForLocation(stateUF, limit = 8) {
  return getPrioritizedProviders(stateUF ? { state: stateUF } : null).slice(0, limit);
}

export function getFlyersForLocation(stateUF) {
  return getPrioritizedFlyerRetailers(stateUF ? { state: stateUF } : null).map((fl) => ({
    ...fl,
    groupId: fl.id,
    subtitle: fl.region,
  }));
}

export async function lookupBarcodeOnline(barcode, userLocation = null) {
  const clean = String(barcode || '').replace(/\D/g, '');
  if (!clean) return { ok: false, error: 'Código inválido' };

  try {
    const multi = await lookupBarcodeMultiSource(clean, userLocation || databaseService.getUserLocation());
    if (multi?.ok) {
      return multi;
    }
  } catch (e) {}

  try {
    const raw = await fetchTextTimeout(
      `https://world.openfoodfacts.org/api/v0/product/${clean}.json`,
      'application/json',
      6500
    );
    const json = JSON.parse(raw);
    if (json?.status === 1 && json?.product) {
      const p = json.product;
      const name = p.product_name_pt || p.product_name || p.generic_name || '';
      if (name.trim()) {
        return {
          ok: true,
          barcode: clean,
          name: decodeHtmlText(name),
          brand: p.brands || null,
          quantity: p.quantity || '',
          categories: p.categories || '',
          imageUrl: p.image_front_small_url || p.image_url || null,
          price: 0,
          lowestSefazPrice: null,
          bestSefazStore: null,
          sefazOffers: [],
          sourcesUsed: ['OpenFoodFacts'],
        };
      }
    }
  } catch (e) {}
  return { ok: false, error: 'EAN não encontrado nas bases online ou SEFAZ-BA' };
}

export async function scrapeCustomRetailUrl(url, productId = null, storeId = 1) {
  const targetUrl = String(url || '').trim();
  if (!targetUrl.startsWith('http')) {
    return { ok: false, error: 'URL inválida. Comece com https://' };
  }
  try {
    const raw = await fetchTextTimeout(targetUrl, 'application/json, text/html, */*', 8000);
    const parsed = parseRetailHtmlOrJson(raw);
    if (parsed.length === 0) {
      return { ok: false, error: 'Nenhum preço detectado nesta página (tente página de produto VTEX ou com R$).' };
    }
    const first = parsed[0];
    const saved = await databaseService.applyScrapedPrices([
      {
        productId,
        productName: first.productName || 'Produto Raspado via URL',
        barcode: first.ean,
        storeId,
        groupId: inferStoreGroupId(targetUrl),
        value: first.price,
        originalValue: first.originalValue,
        source: first.originalValue ? 'deal' : 'store',
        description: `URL Direta (${targetUrl.replace(/^https?:\/\//, '').split('/')[0]})`,
        imageUrl: first.imageUrl,
        brand: first.brand,
        promoTag: first.promoTag,
        productUrl: targetUrl,
      },
    ]);
    return {
      ok: saved > 0,
      savedCount: saved,
      extracted: {
        title: first.productName,
        price: first.price,
        parser: first.imageUrl || first.originalValue ? 'VTEX / JSON-LD' : 'HTML R$',
      },
    };
  } catch (err) {
    return { ok: false, error: `Falha ao abrir URL: ${err?.message || 'Timeout'}` };
  }
}

export async function syncLocalRetailCatalogOffline() {
  const stats = databaseService.getStorageStats();
  return {
    ok: true,
    savedCount: stats.pricesCount,
  };
}

function extractSearchKeyword(query) {
  const cleaned = normalizeText(query)
    .replace(/\b\d+(?:[.,]\d+)?\s*(kg|g|ml|l|un|unidades?|litro|litros|pacote|lata)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stopWords = new Set(['com', 'para', 'tipo', 'tradicional', 'original', 'longa', 'vida', 'torrado', 'moido']);
  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t));
  if (tokens.length === 0) return String(query || 'arroz').trim();
  if (tokens.length <= 2) return tokens.join(' ');
  // Se o primeiro termo for genérico (ex: refrigerante, cerveja, arroz), pega os próximos 1-2 significativos
  const genericPrefix = new Set(['refrigerante', 'cerveja', 'sabao', 'papel', 'leite', 'cafe', 'achocolatado', 'biscoito']);
  if (genericPrefix.has(tokens[0]) && tokens.length >= 2) {
    return tokens.slice(0, 2).join(' ');
  }
  return tokens.slice(0, 2).join(' ');
}

function buildProductMatchFilter(query, productId) {
  if (!query || !productId) return null;
  const words = normalizeText(query)
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['com', 'para', 'tipo', 'pacote', 'lata', 'garrafa'].includes(w));
  if (words.length === 0) return null;
  return { primaryWord: words[0], words };
}

function itemMatchesProduct(parsed, filter, targetEan) {
  if (targetEan && parsed.ean && parsed.ean === targetEan) return true;
  if (!filter) return true;
  const hay = normalizeText(parsed.productName || '');
  return hay.includes(filter.primaryWord) || filter.words.filter((w) => hay.includes(w)).length >= 2;
}

/**
 * Executa raspagem transparente SITE-A-SITE, entrando em supermercados VTEX, encartes Tiendeo (Total Atacado,
 * Atakarejo, Assaí, RedeMix, Novo Mix, etc.) e páginas de cupons Cuponomia, salvando cada resultado no SQLite imediatamente.
 */
export async function scrapeSiteBySite({
  query = '',
  productId = null,
  ean = null,
  userLocation = null,
  mode = 'product', // 'product' | 'promotions'
  onProgress = null,
} = {}) {
  const loc = userLocation || databaseService.getUserLocation() || {
    city: 'Salvador',
    state: 'BA',
    postalCode: SALVADOR_DEFAULT_CEP,
    source: 'default_salvador',
  };

  const cityName = loc.city || 'Salvador';
  const stateUF = (loc.state || 'BA').toUpperCase();
  const citySlug = cityToSlug(cityName) || 'salvador';
  const cleanQuery = (query || '').trim() || 'arroz';
  const queryDigits = cleanQuery.replace(/\D/g, '');
  const detectedEan =
    String(ean || '').replace(/\D/g, '') ||
    (/^\d{8,14}$/.test(queryDigits) && cleanQuery.length <= 16 ? queryDigits : '');
  const shortKeyword = extractSearchKeyword(cleanQuery);
  const kwParts = shortKeyword.split(/\s+/).filter(Boolean);
  const tiendeoTerm =
    kwParts.length >= 2 && ['refrigerante', 'cerveja', 'achocolatado', 'biscoito'].includes(kwParts[0])
      ? kwParts[1]
      : kwParts[0] || shortKeyword;
  const querySlug = cityToSlug(tiendeoTerm) || 'arroz';

  const providers = getPrioritizedProviders(loc).filter((p) => p.regionalWeight <= 1);
  const vtexSubset = mode === 'promotions' ? providers.slice(0, 8) : providers.slice(0, 7);

  const tasks = [];

  // PRIORIDADE #1: SEFAZ-BA Preço da Hora (Notas Fiscais NFC-e/NF-e atualizadas da Bahia)
  if (mode === 'promotions') {
    tasks.push({
      id: `sefaz_ba_cesta_${citySlug}`,
      name: `SEFAZ-BA Preço da Hora — Notas Fiscais (${cityName})`,
      kind: 'sefaz_ba_batch',
      terms: ['cafe', 'arroz', 'leite', 'feijao', 'oleo', 'acucar'],
    });
  } else {
    tasks.push({
      id: `sefaz_ba_${detectedEan || querySlug}`,
      name: `SEFAZ-BA Preço da Hora (${detectedEan ? `EAN ${detectedEan}` : shortKeyword})`,
      kind: 'sefaz_ba',
      query: cleanQuery,
      ean: detectedEan || null,
    });
  }

  if (mode === 'promotions') {
    tasks.push({
      id: `tiendeo_${citySlug}_assai_direct`,
      name: `Encartes Assaí ${cityName} (Tiendeo)`,
      kind: 'tiendeo',
      url: `https://www.tiendeo.com.br/${citySlug}/assai-atacadista`,
    });
    tasks.push({
      id: `tiendeo_${citySlug}_arroz`,
      name: `Encartes ${cityName} (Total Atacado / Atakarejo / Assaí)`,
      kind: 'tiendeo',
      url: `https://www.tiendeo.com.br/${citySlug}/ofertas/arroz`,
    });
    tasks.push({
      id: `tiendeo_${citySlug}_leite`,
      name: `Encartes ${cityName} — Leite & Laticínios`,
      kind: 'tiendeo',
      url: `https://www.tiendeo.com.br/${citySlug}/ofertas/leite`,
    });
    tasks.push({
      id: `tiendeo_${citySlug}_cafe`,
      name: `Encartes ${cityName} — Café & Mercearia`,
      kind: 'tiendeo',
      url: `https://www.tiendeo.com.br/${citySlug}/ofertas/cafe`,
    });
    tasks.push({
      id: `tiendeo_${citySlug}_cerveja`,
      name: `Encartes ${cityName} — Bebidas & Limpeza`,
      kind: 'tiendeo',
      url: `https://www.tiendeo.com.br/${citySlug}/ofertas/cerveja`,
    });
  } else {
    tasks.push({
      id: `tiendeo_${citySlug}_${querySlug}`,
      name: `Encartes ${cityName} (Total Atacado / Atakarejo / Assaí)`,
      kind: 'tiendeo',
      url: `https://www.tiendeo.com.br/${citySlug}/ofertas/${encodeURIComponent(querySlug)}`,
    });
  }

  for (const p of vtexSubset) {
    tasks.push({
      id: `vtex_${p.id}`,
      name: `${p.name} (${p.city === 'Online / Nacional' && cityName ? cityName : p.city})`,
      kind: 'vtex',
      provider: p,
    });
  }

  if (mode === 'promotions') {
    tasks.push({
      id: 'mosaico_buscape_promo',
      name: 'Buscapé Comparador (Café & Cesta)',
      kind: 'mosaico',
      platform: 'buscape',
      url: 'https://www.buscape.com.br/search?q=cafe+pilao+500g',
    });
    tasks.push({
      id: 'mosaico_zoom_promo',
      name: 'Zoom Comparador (Arroz & Óleo)',
      kind: 'mosaico',
      platform: 'zoom',
      url: 'https://www.zoom.com.br/search?q=arroz+5kg',
    });
    for (const c of CUPONOMIA_SOURCES.slice(0, 4)) {
      tasks.push({
        id: `cupom_${c.slug}`,
        name: `Cupons ${c.storeName} (Cuponomia)`,
        kind: 'cuponomia',
        source: c,
      });
    }
  } else {
    tasks.push({
      id: 'mosaico_buscape',
      name: `Buscapé Comparador (${shortKeyword})`,
      kind: 'mosaico',
      platform: 'buscape',
      url: `https://www.buscape.com.br/search?q=${encodeURIComponent(cleanQuery)}`,
    });
    tasks.push({
      id: 'mosaico_zoom',
      name: `Zoom Comparador (${shortKeyword})`,
      kind: 'mosaico',
      platform: 'zoom',
      url: `https://www.zoom.com.br/search?q=${encodeURIComponent(cleanQuery)}`,
    });
    if (/^\d{8,14}$/.test(detectedEan)) {
      tasks.push({
        id: `openprices_${detectedEan}`,
        name: `Open Prices BR (EAN ${detectedEan})`,
        kind: 'openprices',
        ean: detectedEan,
        url: `https://prices.openfoodfacts.org/api/v1/prices?product_code=${encodeURIComponent(detectedEan)}&currency=BRL&size=10`,
      });
    }
  }

  let dynamicQuery = cleanQuery;
  let dynamicKeyword = shortKeyword;
  let sefazBestSummary = null;

  const siteStatusList = tasks.map((t) => ({
    id: t.id,
    name: t.name,
    kind: t.kind,
    status: 'pending',
    foundCount: 0,
    savedCount: 0,
    sampleText: '',
    errorMsg: null,
  }));

  let totalOffersSaved = 0;
  let totalCouponsSaved = 0;
  let corsBlockedCount = 0;
  let storesDiscovered = 0;
  const providersUsed = [];
  const productFilter = mode === 'product' ? buildProductMatchFilter(cleanQuery, productId) : null;

  const emitProgress = (currentIndex, currentSiteName, phase = 'scraping') => {
    if (typeof onProgress === 'function') {
      onProgress({
        phase,
        currentSite: currentSiteName,
        currentIndex,
        totalSites: tasks.length,
        totalOffersSaved,
        totalCouponsSaved,
        siteStatusList: siteStatusList.map((s) => ({ ...s })),
      });
    }
  };

  if (mode === 'promotions' && cityName) {
    try {
      emitProgress(0, `Buscando supermercados físicos perto de ${cityName}...`, 'geo');
      const disc = await discoverNearbySupermarkets(loc);
      if (disc?.ok && Array.isArray(disc.stores) && disc.stores.length > 0) {
        storesDiscovered = await databaseService.upsertDiscoveredStores(disc.stores);
      }
    } catch (e) {
      // continua mesmo se OSM estiver indisponível
    }
  }

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const row = siteStatusList[i];
    row.status = 'running';
    emitProgress(i + 1, `Entrando em ${task.name}...`, 'scraping');

    try {
      if (task.kind === 'sefaz_ba') {
        const sefazRes = await searchSefazBaPrecoDaHora({
          query: task.query,
          ean: task.ean,
          userLocation: loc,
        });

        let resolvedDesc =
          sefazRes.suggestions?.[0]?.descricao || sefazRes.offers?.[0]?.productName || '';
        if (detectedEan && !resolvedDesc) {
          const metaInfo = await lookupBarcodeMultiSource(detectedEan, loc);
          if (metaInfo?.ok && metaInfo.name) resolvedDesc = metaInfo.name;
        }
        if (detectedEan && resolvedDesc && cleanQuery.replace(/\D/g, '') === detectedEan) {
          dynamicQuery = resolvedDesc;
          dynamicKeyword = extractSearchKeyword(resolvedDesc) || resolvedDesc.split(/\s+/).slice(0, 2).join(' ');
        }

        if (sefazRes.summary?.count > 0) {
          sefazBestSummary = sefazRes.summary;
        }

        const entries = (sefazRes.offers || []).slice(0, 14).map((off) => {
          const isTarget =
            productId &&
            (Boolean(detectedEan && off.ean && off.ean === detectedEan) ||
              itemMatchesProduct(off, productFilter, detectedEan));
          return {
            productId: isTarget ? productId : null,
            productName: off.productName,
            barcode: off.ean || detectedEan || null,
            groupId: off.groupId,
            rawStoreName: off.storeInfo?.rawName || off.storeName,
            branchName: off.branchName,
            city: off.city || cityName,
            state: off.state || 'BA',
            isOnline: false,
            distanceMeters: off.distanceMeters,
            storeLatitude: off.storeInfo?.latitude ?? null,
            storeLongitude: off.storeInfo?.longitude ?? null,
            neighborhood: off.storeInfo?.neighborhood || '',
            storeAddress: off.storeInfo?.address || '',
            value: off.price,
            originalValue: off.originalValue,
            source: 'sefaz_ba',
            description: `SEFAZ-BA NFC-e • ${off.intervalLabel}${
              off.distanceKm !== null ? ` • ${off.distanceKm.toFixed(1).replace('.', ',')} km` : ''
            }`,
            imageUrl: off.imageUrl,
            brand: null,
            promoTag: off.promoTag,
            validUntil: null,
            productUrl: 'https://precodahora.ba.gov.br/',
          };
        });

        let savedO = 0;
        if (entries.length > 0) {
          savedO = await databaseService.applyScrapedPrices(entries);
          totalOffersSaved += savedO;
          providersUsed.push('SEFAZ-BA Preço da Hora');
        }
        row.status = savedO > 0 ? 'done' : 'empty';
        row.foundCount = sefazRes.offers?.length || 0;
        row.savedCount = savedO;
        row.sampleText = entries[0]
          ? `${entries[0].branchName.slice(0, 26)} — R$ ${entries[0].value.toFixed(2).replace('.', ',')} (menor SEFAZ)`
          : 'Nenhuma NFC-e recente nesta região';
      } else if (task.kind === 'sefaz_ba_batch') {
        let batchFound = 0;
        let batchSaved = 0;
        const sampleParts = [];
        for (const term of task.terms || ['cafe', 'arroz', 'leite']) {
          try {
            const sr = await searchSefazBaPrecoDaHora({ query: term, userLocation: loc });
            if (sr.offers?.length > 0) {
              batchFound += sr.offers.length;
              const batchEntries = sr.offers.slice(0, 4).map((off) => ({
                productId: null,
                productName: off.productName,
                barcode: off.ean || null,
                groupId: off.groupId,
                rawStoreName: off.storeInfo?.rawName || off.storeName,
                branchName: off.branchName,
                city: off.city || cityName,
                state: off.state || 'BA',
                isOnline: false,
                distanceMeters: off.distanceMeters,
                storeLatitude: off.storeInfo?.latitude ?? null,
                storeLongitude: off.storeInfo?.longitude ?? null,
                neighborhood: off.storeInfo?.neighborhood || '',
                storeAddress: off.storeInfo?.address || '',
                value: off.price,
                originalValue: off.originalValue,
                source: 'sefaz_ba',
                description: `SEFAZ-BA NFC-e • ${off.intervalLabel}`,
                imageUrl: off.imageUrl,
                brand: null,
                promoTag: off.promoTag,
                validUntil: null,
                productUrl: 'https://precodahora.ba.gov.br/',
              }));
              const sCount = await databaseService.applyScrapedPrices(batchEntries);
              batchSaved += sCount;
              totalOffersSaved += sCount;
              if (batchEntries[0] && sampleParts.length < 1) {
                sampleParts.push(
                  `${batchEntries[0].productName.slice(0, 22)} R$ ${batchEntries[0].value.toFixed(2).replace('.', ',')}`
                );
              }
            }
          } catch (e) {}
        }
        if (batchSaved > 0) providersUsed.push('SEFAZ-BA Preço da Hora');
        row.status = batchSaved > 0 ? 'done' : 'empty';
        row.foundCount = batchFound;
        row.savedCount = batchSaved;
        row.sampleText = sampleParts[0] || 'Sem notas recentes da cesta nesta região';
      } else if (task.kind === 'tiendeo') {
        const tendeoUrl =
          detectedEan && dynamicKeyword && task.url.includes(`/ofertas/${encodeURIComponent(querySlug)}`)
            ? `https://www.tiendeo.com.br/${citySlug}/ofertas/${encodeURIComponent(cityToSlug(dynamicKeyword.split(/\s+/)[0]) || querySlug)}`
            : task.url;
        const html = await fetchTextTimeout(tendeoUrl, 'text/html,application/xhtml+xml');
        const { offers, coupons } = parseTiendeoFlyerHtml(html, cityName, stateUF);

        const entries = offers.slice(0, 14).map((off) => {
          const isTarget = productId && itemMatchesProduct(off, productFilter, ean);
          return {
            productId: isTarget ? productId : null,
            productName: off.productName,
            barcode: null,
            groupId: off.groupId,
            branchName: `${cityName} (${off.retailerName})`,
            city: cityName,
            state: stateUF,
            isOnline: false,
            value: Number(off.price.toFixed(2)),
            originalValue: off.originalValue ? Number(off.originalValue.toFixed(2)) : null,
            source: 'deal',
            description: `${off.sourceName}${off.validUntil ? ` • Até ${off.validUntil}` : ''}`,
            imageUrl: off.imageUrl,
            brand: off.brand,
            promoTag: off.promoTag,
            validUntil: off.validUntil,
            productUrl: off.productUrl,
          };
        });

        let savedO = 0;
        let savedC = 0;
        if (entries.length > 0) {
          savedO = await databaseService.applyScrapedPrices(entries);
          totalOffersSaved += savedO;
        }
        if (coupons.length > 0) {
          savedC = await databaseService.upsertScrapedCoupons(coupons.slice(0, 6));
          totalCouponsSaved += savedC;
        }

        row.status = savedO + savedC > 0 ? 'done' : 'empty';
        row.foundCount = offers.length + coupons.length;
        row.savedCount = savedO + savedC;
        row.sampleText = entries[0]
          ? `${entries[0].productName} — R$ ${entries[0].value.toFixed(2).replace('.', ',')}`
          : coupons[0]?.title || 'Nenhuma oferta neste encarte';
        if (savedO + savedC > 0) providersUsed.push(task.name);
      } else if (task.kind === 'vtex') {
        const p = task.provider;
        const vtexQuery = dynamicKeyword || shortKeyword || dynamicQuery || cleanQuery;
        const parsed = await fetchProviderOffers(p, vtexQuery, mode, loc);
        const sliced = parsed.slice(0, mode === 'promotions' ? 8 : 6);

        const entries = sliced.map((item) => {
          const isTarget = productId && itemMatchesProduct(item, productFilter, ean);
          const absUrl = item.productUrl
            ? (item.productUrl.startsWith('http') ? item.productUrl : `${p.baseUrl}${item.productUrl.startsWith('/') ? '' : '/'}${item.productUrl}`)
            : p.baseUrl;

          return {
            productId: isTarget ? productId : null,
            productName: item.productName,
            barcode: item.ean,
            groupId: p.id,
            branchName: `${cityName} (${p.name})`,
            city: cityName,
            state: stateUF,
            isOnline: p.state === 'BR' && p.id !== 'atacadao',
            value: Number(item.price.toFixed(2)),
            originalValue: item.originalValue ? Number(item.originalValue.toFixed(2)) : null,
            source: item.originalValue ? 'deal' : 'store',
            description: `${p.name} (${cityName} - ${stateUF})`,
            imageUrl: item.imageUrl,
            brand: item.brand,
            promoTag: item.promoTag,
            validUntil: null,
            productUrl: absUrl,
          };
        });

        let savedO = 0;
        if (entries.length > 0) {
          savedO = await databaseService.applyScrapedPrices(entries);
          totalOffersSaved += savedO;
          providersUsed.push(p.name);
        }

        row.status = savedO > 0 ? 'done' : 'empty';
        row.foundCount = parsed.length;
        row.savedCount = savedO;
        row.sampleText = entries[0]
          ? `${entries[0].productName.slice(0, 32)} — R$ ${entries[0].value.toFixed(2).replace('.', ',')}`
          : 'Sem estoque para este termo';
      } else if (task.kind === 'cuponomia') {
        const src = task.source;
        const html = await fetchTextTimeout(src.url, 'text/html,application/xhtml+xml');
        const foundCoupons = parseCuponomiaHtml(html, src.storeName, src.groupId, src.url);
        let savedC = 0;
        if (foundCoupons.length > 0) {
          savedC = await databaseService.upsertScrapedCoupons(foundCoupons.slice(0, 8));
          totalCouponsSaved += savedC;
          providersUsed.push(`Cuponomia (${src.storeName})`);
        }
        row.status = savedC > 0 ? 'done' : 'empty';
        row.foundCount = foundCoupons.length;
        row.savedCount = savedC;
        row.sampleText = foundCoupons[0]?.title?.slice(0, 48) || 'Nenhum cupom ativo no momento';
      } else if (task.kind === 'mosaico') {
        const mosaicoUrl =
          detectedEan && dynamicQuery !== cleanQuery && mode === 'product'
            ? `https://www.${task.platform}.com.br/search?q=${encodeURIComponent(dynamicQuery)}`
            : task.url;
        const html = await fetchTextTimeout(mosaicoUrl, 'text/html,application/xhtml+xml');
        const items = parseMosaicoComparatorHtml(html, task.platform);
        const sliced = items.slice(0, mode === 'promotions' ? 8 : 6);
        const entries = sliced.map((item) => {
          const isTarget = productId && itemMatchesProduct(item, productFilter, ean);
          return {
            productId: isTarget ? productId : null,
            productName: item.productName,
            barcode: null,
            groupId: item.groupId,
            branchName: `Loja Online (${item.merchantName})`,
            city: 'Online (Brasil)',
            state: 'BR',
            isOnline: true,
            value: Number(item.price.toFixed(2)),
            originalValue: item.originalValue ? Number(item.originalValue.toFixed(2)) : null,
            source: item.promoTag ? 'deal' : 'store',
            description: `${item.sourceName} • ${item.merchantName}`,
            imageUrl: item.imageUrl,
            brand: null,
            promoTag: item.promoTag,
            validUntil: null,
            productUrl: item.productUrl,
          };
        });

        let savedO = 0;
        if (entries.length > 0) {
          savedO = await databaseService.applyScrapedPrices(entries);
          totalOffersSaved += savedO;
          providersUsed.push(task.name);
        }
        row.status = savedO > 0 ? 'done' : 'empty';
        row.foundCount = items.length;
        row.savedCount = savedO;
        row.sampleText = entries[0]
          ? `${entries[0].productName.slice(0, 28)} — R$ ${entries[0].value.toFixed(2).replace('.', ',')}`
          : 'Sem ofertas neste comparador';
      } else if (task.kind === 'openprices') {
        const rawJson = await fetchTextTimeout(task.url, 'application/json');
        const items = parseOpenPricesJson(JSON.parse(rawJson));
        const entries = items.slice(0, 8).map((item) => ({
          productId: productId || null,
          productName: item.productName || dynamicQuery || cleanQuery,
          barcode: item.ean || task.ean,
          groupId: item.groupId,
          branchName: item.storeName,
          city: item.city || cityName,
          state: stateUF,
          isOnline: false,
          value: Number(item.price.toFixed(2)),
          originalValue: item.originalValue ? Number(item.originalValue.toFixed(2)) : null,
          source: 'user',
          description: `Open Prices BR${item.date ? ` • ${item.date}` : ''}`,
          imageUrl: item.imageUrl,
          brand: null,
          promoTag: item.promoTag,
          validUntil: null,
          productUrl: 'https://prices.openfoodfacts.org',
        }));

        let savedO = 0;
        if (entries.length > 0) {
          savedO = await databaseService.applyScrapedPrices(entries);
          totalOffersSaved += savedO;
          providersUsed.push('Open Prices BR');
        }
        row.status = savedO > 0 ? 'done' : 'empty';
        row.foundCount = items.length;
        row.savedCount = savedO;
        row.sampleText = entries[0]
          ? `${entries[0].branchName} — R$ ${entries[0].value.toFixed(2).replace('.', ',')}`
          : 'Sem registros em BRL para este EAN';
      }
    } catch (err) {
      const msg = String(err?.message || 'Timeout');
      if (msg.includes('Failed to fetch') || msg.includes('CORS')) {
        corsBlockedCount++;
      }
      row.status = 'error';
      row.errorMsg = msg;
      row.sampleText = `Falha (${msg.slice(0, 34)})`;
    }

    emitProgress(i + 1, task.name, 'saving');
  }

  emitProgress(tasks.length, 'Raspagem concluída e salva no SQLite!', 'complete');

  const logs = siteStatusList
    .filter((s) => s.status !== 'pending')
    .map((s) => `${s.name}: ${s.savedCount > 0 ? `${s.savedCount} salvas` : s.sampleText}`);

  return {
    ok: totalOffersSaved + totalCouponsSaved > 0,
    savedCount: totalOffersSaved,
    totalSaved: totalOffersSaved,
    totalCouponsSaved,
    logs,
    siteResults: siteStatusList,
    providersUsed: Array.from(new Set(providersUsed)),
    corsBlockedCount,
    storesDiscovered,
    resolvedQuery: dynamicQuery,
    sefazSummary: sefazBestSummary,
    locationLabel: `${cityName} - ${stateUF}`,
  };
}

/**
 * Wrapper para pesquisa de um produto específico em todos os sites + encartes regionais.
 * Aceita objeto { productId, query, ean, userLocation, onProgress } ou argumentos posicionais legados.
 */
export async function scrapeRetailPricesForProduct(arg1, eanArg = null, productIdArg = null, userLocArg = null, onProgressArg = null) {
  if (arg1 && typeof arg1 === 'object') {
    return await scrapeSiteBySite({
      query: arg1.query,
      productId: arg1.productId || null,
      ean: arg1.ean || null,
      userLocation: arg1.userLocation || null,
      mode: 'product',
      onProgress: arg1.onProgress || null,
    });
  }
  return await scrapeSiteBySite({
    query: arg1,
    ean: eanArg,
    productId: productIdArg,
    userLocation: userLocArg,
    mode: 'product',
    onProgress: onProgressArg,
  });
}

/**
 * Wrapper para caçar as maiores promoções, encartes (Total Atacado / Atakarejo / Assaí) e cupons do dia.
 */
export async function scrapeRegionalDealsBatch(arg = {}) {
  const isLoc = arg && ('city' in arg || 'state' in arg || 'postalCode' in arg || 'latitude' in arg);
  const userLocation = isLoc ? arg : arg?.userLocation || null;
  const onProgress = isLoc ? null : arg?.onProgress || null;
  return await scrapeSiteBySite({
    query: 'arroz',
    userLocation,
    mode: 'promotions',
    onProgress,
  });
}
