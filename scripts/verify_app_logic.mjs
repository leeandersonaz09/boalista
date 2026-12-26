import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { transformSync } from '@babel/core';

const require = createRequire(import.meta.url);

// Loader CJS em memória via Babel para testar os módulos reais de src/ no Node
const cache = new Map();
function loadSrcModule(relPath) {
  const absPath = path.resolve(relPath);
  if (cache.has(absPath)) return cache.get(absPath).exports;
  if (absPath.endsWith('.json')) {
    const data = JSON.parse(fs.readFileSync(absPath, 'utf8'));
    cache.set(absPath, { exports: data });
    return data;
  }
  const code = fs.readFileSync(absPath, 'utf8');
  const compiled = transformSync(code, {
    filename: absPath,
    presets: ['babel-preset-expo'],
    plugins: [['@babel/plugin-transform-modules-commonjs']],
  }).code;
  const mod = { exports: {} };
  cache.set(absPath, mod);
  const localRequire = (spec) => {
    if (spec === 'react-native') {
      return { Platform: { OS: 'node' } };
    }
    if (spec === 'expo-file-system') {
      return {
        cacheDirectory: '/tmp/',
        EncodingType: { Base64: 'base64', UTF8: 'utf8' },
        writeAsStringAsync: async () => {},
        getInfoAsync: async () => ({ exists: true, size: 1024 }),
      };
    }
    if (spec === 'expo-sharing') {
      return { isAvailableAsync: async () => false, shareAsync: async () => {} };
    }
    if (spec === '@react-native-async-storage/async-storage') {
      const mem = new Map();
      return {
        default: {
          getItem: async (k) => mem.get(k) || null,
          setItem: async (k, v) => mem.set(k, v),
        },
      };
    }
    if (spec.startsWith('.')) {
      let resolved = path.resolve(path.dirname(absPath), spec);
      if (!fs.existsSync(resolved) && fs.existsSync(resolved + '.js')) {
        resolved += '.js';
      }
      return loadSrcModule(resolved);
    }
    return require(spec);
  };
  const fn = new Function('require', 'module', 'exports', compiled);
  fn(localRequire, mod, mod.exports);
  return mod.exports;
}

const {
  hashBarcodeBoaLista,
  validateEAN13,
  generateVisualBarcodePattern,
} = loadSrcModule('src/utils/barcodeCrypto.js');

const {
  createInitialAppState,
  getCatalogMeta,
  findProductByBarcode,
  searchProducts,
  getProductDetails,
  compareShopListAcrossStores,
  getDeals,
  getCoupons,
  getInvoices,
  getInventory,
  upsertInventoryItemSafely,
  findUnbarcodedInventoryMatch,
  syncCatalogAndListsWithInventoryItem,
  removeInventoryItemsByIds,
  parseInventoryJsonPayload,
  mergeImportedInventoryItems,
  enrichStore,
  getAvailableCities,
} = loadSrcModule('src/services/catalogEngine.js');

const {
  VERIFIED_INVENTORY_CORRECTIONS,
  migrateAppStateInventory,
} = loadSrcModule('src/services/inventoryMigrationService.js');

const {
  validateAccessKeyMod11,
  parseBrDecimal,
  parseInvoiceCodeInput,
  parseSefazNfceHtml,
  buildSefazLookupUrl,
  enrichInvoiceWithSefazAndCatalog,
} = loadSrcModule('src/services/invoiceService.js');

const {
  generateDanfePdfBase64: generateDanfePdfFromService,
  encodeCode128C,
} = loadSrcModule('src/services/danfePdfService.js');

const {
  reconstructOcrLinesFromBlocks,
  parseInvoiceOcrResult,
  mergeOcrItems,
} = loadSrcModule('src/services/invoiceOcrService.js');

const {
  generateDanfePdfBase64,
  generateInvoicesExcelBase64,
  generateInvoicesCsv,
  generateInvoicesHtmlReport,
  buildInventoryWorkbook,
  generateInventoryExcelBase64,
  generateInventoryCsv,
  generateInventoryHtmlReport,
  generateShopListExcelBase64,
  generateShopListCsv,
  generateShopListHtmlReport,
} = loadSrcModule('src/services/excelExportService.js');

const {
  resolveBahiaCoordinates,
  normalizeSefazStoreName,
  extractCsrfTokenFromHtml,
  parseSefazBaProductsJson,
  aggregateLowestPrices,
  buildSearchCacheKey,
  LocalCacheManager,
  parseCosmosProductHtml,
  formatSmartProductName,
  selectBestProductName,
  extractQuantityFromText,
  cleanBrandLabel,
  cleanCategoryLabel,
} = loadSrcModule('src/services/sefazBaService.js');

const {
  haversineMeters,
  normalizeBrazilianState,
  inferStoreGroupId,
  cityToSlug,
  formatStoreFullAddress,
  buildGoogleMapsUrl,
  buildWazeUrl,
} = loadSrcModule('src/services/locationService.js');

const {
  RETAIL_PROVIDERS,
  FLYER_RETAILERS,
  CUPONOMIA_SOURCES,
  getProvidersForLocation,
  getFlyersForLocation,
  parseRetailHtmlOrJson,
  parseVtexCatalogItems,
  parseTiendeoFlyerHtml,
  parseCuponomiaHtml,
  parseGpaSearchJson,
  parseMosaicoComparatorHtml,
  parseOpenPricesJson,
  buildGoogleShoppingUrl,
} = loadSrcModule('src/services/scraperService.js');

const meta = getCatalogMeta();
assert.equal(meta.totalApkProducts, 28231, 'Deve conter 28.231 produtos do APK');
assert.equal(meta.totalApkCategories, 116, 'Deve conter 116 categorias do APK');

const state = createInitialAppState();

// Teste 1: Validação de HMAC-MD5 exatamente igual ao APK
assert.equal(hashBarcodeBoaLista('7894900011517'), 'nvh8NH4q8P/VcAsTdv03vQ==');
const barcodeChecks = [
  ['7894900011517', 4661, 'Coca-Cola 2L'],
  ['7891000053508', 230, 'Nescau'],
  ['7891000100103', 1141, 'Moça'],
  ['7891149010509', 7, 'Brahma'],
  ['7898080640017', 89380, 'ITALAC'],
  ['7891910000197', 477, 'União'],
  ['7891000315507', 679, 'Nescafé'],
  ['7894900010015', 86, 'Coca-Cola Lata'],
];

for (const [ean, expectedId, expectedSub] of barcodeChecks) {
  const eanValidation = validateEAN13(ean);
  assert.equal(eanValidation.valid, true, `EAN ${ean} deve ter dígito verificador válido`);
  const found = findProductByBarcode(state, ean);
  assert.ok(found.product, `EAN ${ean} deve localizar produto no APK`);
  assert.equal(found.product.id, expectedId);
  assert.equal(found.matchSource, 'apk-hmac-md5');
  assert.ok(found.product.name.includes(expectedSub));
}

// Teste 2: Padrão visual EAN-13
const pattern = generateVisualBarcodePattern('7894900011517');
assert.equal(pattern.bits.length, 95);

// Teste 3: Busca textual multi-termo e filtro por categoria nos 28.231 produtos
const searchArroz = searchProducts(state, { query: 'arroz tio joao 5', limit: 10 });
assert.ok(searchArroz.total >= 1);
assert.ok(searchArroz.items.some((p) => p.id === 639));

const searchBebidas = searchProducts(state, { categoryId: 9, limit: 20 });
assert.ok(searchBebidas.total > 100);

// Teste 4: Detalhes do produto e comparação de lista
const cocaDetails = getProductDetails(state, 4661, 'price');
assert.ok(cocaDetails.prices.length >= 8);
assert.equal(cocaDetails.prices[0].isLowest, true);

const comp = compareShopListAcrossStores(state, 1);
assert.ok(comp.storeRankings.length >= 4);
assert.ok(comp.splitBasket.total > 0);

// Teste 5: Geolocalização, Haversine e Classificação de Redes
assert.equal(normalizeBrazilianState('Bahia'), 'BA');
assert.equal(normalizeBrazilianState('São Paulo'), 'SP');
assert.equal(inferStoreGroupId('Assaí Atacadista Paralela'), 'assai');
assert.equal(inferStoreGroupId('Atakarejo Iguatemi'), 'atakarejo');
assert.equal(inferStoreGroupId('Total Atacado Brotas'), 'total_atacado');

const distSalvador = haversineMeters(-12.9794, -38.4631, -12.9893, -38.4925);
assert.ok(distSalvador > 3000 && distSalvador < 4000, 'Distância em Salvador deve ser ~3.3km');

const cities = getAvailableCities(state);
assert.ok(cities.includes('Salvador - BA'));
assert.ok(cities.includes('Juazeiro - BA'));

// Teste 6: Seleção de provedores VTEX e encartes por estado (sem Mercado Livre 403)
assert.ok(RETAIL_PROVIDERS.length >= 17, 'Deve possuir >= 17 provedores varejistas');
assert.ok(FLYER_RETAILERS.length >= 12, 'Deve possuir >= 12 redes de encartes');
assert.ok(CUPONOMIA_SOURCES.length >= 5, 'Deve possuir fontes Cuponomia');

assert.equal(cityToSlug('São Paulo'), 'sao-paulo');
assert.equal(cityToSlug('Lauro de Freitas - BA'), 'lauro-de-freitas');
assert.equal(inferStoreGroupId('RedeMix Pituba'), 'redemix');
assert.equal(inferStoreGroupId('Novo Mix Itapuã'), 'novo_mix');
assert.equal(inferStoreGroupId('Perini Graça'), 'perini');
assert.equal(inferStoreGroupId('Total Atacado Águas Claras'), 'total_atacado');
assert.equal(inferStoreGroupId('Atakarejo Calçada'), 'atakarejo');

const baProviders = getProvidersForLocation('BA', 6).map((p) => p.id);
assert.ok(baProviders.includes('gbarbosa'));
assert.ok(baProviders.includes('mercantil'));
assert.ok(baProviders.includes('hiperideal'));
assert.ok(baProviders.includes('atacadao'));

const spProviders = getProvidersForLocation('SP', 6).map((p) => p.id);
assert.ok(spProviders.includes('savegnago'));
assert.ok(spProviders.includes('covabra'));

const scProviders = getProvidersForLocation('SC', 6).map((p) => p.id);
assert.ok(scProviders.includes('bistek'));
assert.ok(scProviders.includes('angeloni'));

const baFlyers = getFlyersForLocation('BA').map((f) => f.id);
assert.ok(baFlyers.slice(0, 4).includes('total_atacado'));
assert.ok(baFlyers.slice(0, 4).includes('atakarejo'));
assert.ok(baFlyers.slice(0, 4).includes('assai'));

// Teste 7: Ofertas e cupons filtrados para Salvador - BA
const dealsSalvador = getDeals(state, { city: 'Salvador - BA' });
assert.ok(dealsSalvador.some((d) => d.store.city === 'Salvador'));
assert.ok(dealsSalvador.some((d) => d.store.groupId === 'total_atacado'));

const couponsSalvador = getCoupons(state, { stateFilter: 'BA', city: 'Salvador' });
assert.ok(couponsSalvador.length >= 6);
assert.ok(couponsSalvador.some((c) => c.groupId === 'total_atacado'));
assert.ok(couponsSalvador.some((c) => c.groupId === 'atakarejo'));

// Teste 8: Parser HTML/JSON-LD e VTEX JSON (com fotos, marca e promoTag)
const sampleHtml = `
  <html><head>
    <script type="application/ld+json">
      {"@type":"Product","name":"Café Pilão 500g","brand":"Pilão","image":"https://img.exemplo/p.jpg","offers":{"price":"16.90","highPrice":"21.50"}}
    </script>
  </head></html>
`;
const parsedHtml = parseRetailHtmlOrJson(sampleHtml, 'https://exemplo.com.br');
assert.equal(parsedHtml[0].price, 16.9);
assert.equal(parsedHtml[0].originalValue, 21.5);
assert.equal(parsedHtml[0].imageUrl, 'https://img.exemplo/p.jpg');

const parsedVtex = parseVtexCatalogItems([
  {
    productName: 'Refrigerante Coca-Cola 2L',
    brand: 'Coca-Cola',
    linkText: 'coca-cola-2l',
    items: [
      {
        ean: '7894900011517',
        images: [{ imageUrl: 'https://cdn.vtex.com/coca.jpg' }],
        sellers: [
          {
            commertialOffer: {
              Price: 8.99,
              ListPrice: 11.99,
              Teasers: [{ Name: 'Leve 3 Pague 2' }],
            },
          },
        ],
      },
    ],
  },
]);
assert.equal(parsedVtex.length, 1);
assert.equal(parsedVtex[0].barcode, '7894900011517');
assert.equal(parsedVtex[0].price, 8.99);
assert.equal(parsedVtex[0].originalPrice, 11.99);
assert.equal(parsedVtex[0].imageUrl, 'https://cdn.vtex.com/coca.jpg');
assert.equal(parsedVtex[0].brand, 'Coca-Cola');
assert.equal(parsedVtex[0].promoTag, 'Leve 3 Pague 2');

// Teste 9: Parser Tiendeo __NEXT_DATA__ (Total Atacado / Atakarejo / Assaí)
const sampleTiendeoHtml = `
  <html><body>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: {
          apiResources: {
            flyerGibsData: {
              flyerGibs: [
                {
                  id: 1,
                  title: 'Leite em Pó Molico 280g',
                  retailerName: 'Total Atacado',
                  publication_url: '/salvador/catalogos/123',
                  image: 'https://cdn.tiendeo.com/molico.webp',
                  discount: 18,
                  flyer: { end_date: '2026-11-25' },
                  settings: {
                    price: 'R$ 19.90',
                    price_extended: { digits: '19.90' },
                    starting_price: { digits: '24.20' },
                    brand: 'Molico',
                  },
                },
                {
                  id: 2,
                  title: 'Arroz Parboilizado 5kg',
                  retailerName: 'Atakarejo',
                  image: 'https://cdn.tiendeo.com/arroz.webp',
                  flyer: { end_date: '2026-11-22' },
                  settings: { price_extended: { digits: '23.49' } },
                },
              ],
            },
          },
        },
      },
    })}</script>
  </body></html>
`;
const parsedTiendeo = parseTiendeoFlyerHtml(sampleTiendeoHtml, 'Salvador', 'BA');
assert.equal(parsedTiendeo.offers.length, 2);
assert.equal(parsedTiendeo.offers[0].groupId, 'total_atacado');
assert.equal(parsedTiendeo.offers[0].price, 19.9);
assert.equal(parsedTiendeo.offers[0].originalValue, 24.2);
assert.equal(parsedTiendeo.offers[0].promoTag, '-18% Encarte');
assert.equal(parsedTiendeo.offers[0].validUntil, '2026-11-25');
assert.equal(parsedTiendeo.offers[1].groupId, 'atakarejo');

// Teste 10: Parser Cuponomia HTML
const sampleCuponomia = `
  <div class="item">
    <h3 class="js-itemTitle">Cupom Carrefour concede 15% OFF no mercado online</h3>
    <span data-code="MERCADO15">MERCADO15</span>
  </div>
`;
const parsedCoupons = parseCuponomiaHtml(sampleCuponomia, 'Carrefour', 'carrefour', 'https://www.cuponomia.com.br/desconto/carrefour');
assert.equal(parsedCoupons.length, 1);
assert.equal(parsedCoupons[0].discountLabel, '15% OFF');
assert.equal(parsedCoupons[0].code, 'MERCADO15');
assert.equal(parsedCoupons[0].groupId, 'carrefour');

// Teste 11: Novos parsers v2.4.0 (GPA Linx, Buscapé/Zoom, Open Prices BR, Google Shopping URL & Novas Lojas)
assert.ok(RETAIL_PROVIDERS.length >= 19, 'Deve possuir >= 19 provedores varejistas');
assert.equal(inferStoreGroupId('Amazon Brasil'), 'amazon');
assert.equal(inferStoreGroupId('Magazine Luiza'), 'magalu');
assert.equal(inferStoreGroupId('Casas Bahia'), 'casas_bahia');
assert.equal(inferStoreGroupId('Super Muffato'), 'super_muffato');
assert.equal(inferStoreGroupId('Festval'), 'festval');

const parsedGpa = parseGpaSearchJson({
  products: [
    {
      name: 'Arroz Agulhinha CAMIL 5kg',
      price: 32.99,
      priceFrom: 38.9,
      brand: 'CAMIL',
      productImages: ['/img/uploads/arroz.jpg'],
      urlDetails: 'https://www.paodeacucar.com/produto/123',
      ean: '7896006711111',
    },
  ],
});
assert.equal(parsedGpa.length, 1);
assert.equal(parsedGpa[0].price, 32.99);
assert.equal(parsedGpa[0].originalValue, 38.9);
assert.equal(parsedGpa[0].imageUrl, 'https://static.paodeacucar.com/img/uploads/arroz.jpg');
assert.equal(parsedGpa[0].brand, 'CAMIL');
assert.equal(parsedGpa[0].productUrl, 'https://www.paodeacucar.com/produto/123');

const sampleMosaicoHtml = `
  <html><body>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        initialReduxState: {
          hits: {
            hits: [
              {
                name: 'Café em Pó Pilão 500g',
                price: 39.61,
                url: '/lead?oid=1554140859',
                image: 'https://image.zst.com.br/cafe.jpg',
                bestOffer: { merchantName: 'Magazine Luiza' },
                cashback: { cashbackValue: 0.4 },
              },
              {
                name: 'Arroz Branco Tio João 5kg',
                price: 29.9,
                loweringPercentage: 15,
                url: '/arroz-tio-joao',
                bestOffer: { merchantName: 'Amazon' },
              },
            ],
          },
        },
      },
    })}</script>
  </body></html>
`;
const parsedBuscape = parseMosaicoComparatorHtml(sampleMosaicoHtml, 'buscape');
assert.equal(parsedBuscape.length, 2);
assert.equal(parsedBuscape[0].groupId, 'magalu');
assert.equal(parsedBuscape[0].promoTag, 'Cashback R$ 0,40');
assert.equal(parsedBuscape[0].productUrl, 'https://www.buscape.com.br/lead?oid=1554140859');
assert.equal(parsedBuscape[1].groupId, 'amazon');
assert.equal(parsedBuscape[1].promoTag, '-15% Queda');

const parsedOpenPrices = parseOpenPricesJson({
  items: [
    {
      price: 4.79,
      price_without_discount: 5.49,
      price_is_discounted: true,
      currency: 'BRL',
      date: '2026-10-01',
      product_code: '7898080640017',
      product: { product_name: 'Leite Italac Integral 1L', code: '7898080640017' },
      location: { osm_name: 'Assaí Atacadista Paralela', osm_address_city: 'Salvador' },
    },
  ],
});
assert.equal(parsedOpenPrices.length, 1);
assert.equal(parsedOpenPrices[0].groupId, 'assai');
assert.equal(parsedOpenPrices[0].city, 'Salvador');
assert.equal(parsedOpenPrices[0].price, 4.79);

const gShopUrl = buildGoogleShoppingUrl('Café Pilão 500g', 'Salvador - BA');
assert.ok(gShopUrl.startsWith('https://www.google.com.br/search?tbm=shop&'));
assert.ok(gShopUrl.includes('Salvador'));

// Teste 12: Notas Fiscais (Módulo 11, QR Code NFC-e/SAT, Barras, SEFAZ HTML + CAPTCHA e Exportação Excel .xlsx / CSV)
function withValidDv(prefix43) {
  let s = 0;
  let w = 2;
  for (let i = 42; i >= 0; i--) {
    s += Number(prefix43[i]) * w;
    w = w === 9 ? 2 : w + 1;
  }
  const r = s % 11;
  const dv = r < 2 ? 0 : 11 - r;
  return prefix43 + String(dv);
}
const keyBaValid = withValidDv('2926110605722300017165001000012345100000001');
assert.equal(validateAccessKeyMod11(keyBaValid), true, 'Chave NFC-e BA válida deve passar Módulo 11');
const tamperedDigit = String((Number(keyBaValid[43]) + 1) % 10);
assert.equal(validateAccessKeyMod11(keyBaValid.slice(0, 43) + tamperedDigit), false, 'Chave adulterada deve falhar Módulo 11');

const qrV2 = parseInvoiceCodeInput(`https://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p=${keyBaValid}|2|1|1|ABCDEF123456`);
assert.equal(qrV2.ok, true);
assert.equal(qrV2.format, 'nfce_qr_v2');
assert.equal(qrV2.parsedKey.state, 'BA');
assert.equal(qrV2.parsedKey.modelLabel, 'NFC-e');
assert.equal(qrV2.parsedKey.number, '12345');
assert.equal(qrV2.totalValue, null);

const qrV2Cont = parseInvoiceCodeInput(`https://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p=${keyBaValid}|2|1|20|149.90|74734d|1|HASH`);
assert.equal(qrV2Cont.ok, true);
assert.equal(qrV2Cont.totalValue, 149.9);
assert.equal(qrV2Cont.issueDate, '20/11/2026');

const satKey = withValidDv('3526110605722300017159000123456000000998812');
const satQr = parseInvoiceCodeInput(`${satKey}|20261120183045|89.50|12345678900|SIGBASE64`);
assert.equal(satQr.ok, true);
assert.equal(satQr.format, 'sat_cfe_qr');
assert.equal(satQr.parsedKey.state, 'SP');
assert.equal(satQr.parsedKey.modelLabel, 'CF-e SAT');
assert.equal(satQr.issueDate, '20/11/2026');
assert.equal(satQr.issueTime, '18:30:45');
assert.equal(satQr.totalValue, 89.5);

const barOnly = parseInvoiceCodeInput(`${keyBaValid.slice(0, 4)} ${keyBaValid.slice(4)}`);
assert.equal(barOnly.ok, true);
assert.equal(barOnly.format, 'barcode_44');
assert.equal(barOnly.accessKey, keyBaValid);

const sefazSampleHtml = `
  <html><body>
    <div id="u20" class="txtTopo">ASSAI ATACADISTA PARALELA</div>
    <div class="text">CNPJ: 06.057.223/0001-71</div>
    <div id="infos">Emissão: 20/11/2026 18:15:22</div>
    <table id="tabResult">
      <tr id="Item + 1">
        <td><span class="txtTit">ARROZ TIO JOAO 5KG</span><span class="RCod">(Código: 7896006711111)</span><span class="Rqtd">Qtde.: 2</span><span class="RUN">UN: UN</span><span class="RvlUnit">Vl. Unit.: 27,90</span></td>
        <td><span class="valor">55,80</span></td>
      </tr>
      <tr id="Item + 2">
        <td><span class="txtTit">CAFE PILAO 500G</span><span class="RCod">(Código: 7891000315507)</span><span class="Rqtd">Qtde.: 1</span><span class="RUN">UN: UN</span><span class="RvlUnit">Vl. Unit.: 17,90</span></td>
        <td><span class="valor">17,90</span></td>
      </tr>
    </table>
    <div id="totalNota">
      <div>Qtd. total de itens:<span class="totalNumb">2</span></div>
      <div>Descontos R$:<span class="totalNumb">3,70</span></div>
      <div>Valor a pagar R$:<span class="totalNumb txtMax">70,00</span></div>
      <div>Forma de pagamento<label class="tx">Pix</label></div>
    </div>
  </body></html>
`;
const parsedSefaz = parseSefazNfceHtml(sefazSampleHtml);
assert.equal(parsedSefaz.ok, true);
assert.equal(parsedSefaz.storeName, 'ASSAI ATACADISTA PARALELA');
assert.equal(parsedSefaz.totalValue, 70);
assert.equal(parsedSefaz.discountValue, 3.7);
assert.equal(parsedSefaz.paymentMethod, 'Pix');
assert.equal(parsedSefaz.items.length, 2);
assert.equal(parsedSefaz.items[0].qty, 2);
assert.equal(parsedSefaz.items[0].unitPrice, 27.9);
assert.equal(parsedSefaz.items[0].total, 55.8);
assert.equal(parsedSefaz.items[1].qty, 1);
assert.equal(parsedSefaz.items[1].unitPrice, 17.9);

const captchaHtml = '<html><body><div class="g-recaptcha"></div>Validar Captcha</body></html>';
const blockedSefaz = parseSefazNfceHtml(captchaHtml);
assert.equal(blockedSefaz.ok, false);
assert.equal(blockedSefaz.blocked, true);

const sampleInvoices = [
  {
    id: 'nf_1',
    accessKey: keyBaValid,
    model: 'NFC-e',
    number: '12345',
    series: '1',
    storeName: 'Assaí Atacadista Paralela',
    cnpj: '06.057.223/0001-71',
    groupId: 'assai',
    city: 'Salvador',
    state: 'BA',
    issueDate: '20/11/2026',
    issueTime: '18:15:22',
    totalValue: 70.0,
    subtotalValue: 73.7,
    discountValue: 3.7,
    paymentMethod: 'Pix',
    category: 'Atacarejo',
    itemsCount: 2,
    items: parsedSefaz.items,
    sourceStatus: 'sefaz_ok',
    createdAt: Date.now(),
  },
  {
    id: 'nf_2',
    accessKey: satKey,
    model: 'CF-e SAT',
    number: '123456',
    series: '0',
    storeName: 'Total Atacado Brotas',
    cnpj: '11.222.333/0001-44',
    groupId: 'total_atacado',
    city: 'Salvador',
    state: 'BA',
    issueDate: '19/11/2026',
    issueTime: '10:05:00',
    totalValue: 130.0,
    subtotalValue: 130.0,
    discountValue: 0,
    paymentMethod: 'Cartão Crédito',
    category: 'Atacarejo',
    itemsCount: 4,
    items: [],
    sourceStatus: 'offline_key',
    createdAt: Date.now() - 1000,
  },
];

const invSummary = getInvoices({ ...state, invoices: sampleInvoices }, { monthFilter: '11/2026' });
assert.equal(invSummary.count, 2);
assert.equal(invSummary.totalSpent, 200);
assert.equal(invSummary.totalDiscount, 3.7);
assert.equal(invSummary.totalItems, 6);
assert.ok(invSummary.availableMonths.includes('11/2026'));

const XLSX = require('xlsx');
const excelOut = generateInvoicesExcelBase64(sampleInvoices, 'boalista_teste');
assert.ok(excelOut.filename.endsWith('.xlsx'));
const wbRead = XLSX.read(excelOut.base64, { type: 'base64' });
assert.deepEqual(wbRead.SheetNames, ['Notas Fiscais', 'Itens das Notas', 'Resumo por Loja']);
const sheet1Json = XLSX.utils.sheet_to_json(wbRead.Sheets['Notas Fiscais'], { header: 1 });
assert.equal(sheet1Json[1][3], 'Assaí Atacadista Paralela');
assert.equal(sheet1Json[3][0], 'TOTAL');
assert.equal(sheet1Json[3][13], 200);
const sheet2Json = XLSX.utils.sheet_to_json(wbRead.Sheets['Itens das Notas'], { header: 1 });
assert.equal(sheet2Json.length, 5); // header + 2 items (nf_1) + 1 resumo (nf_2) + TOTAL row
assert.equal(sheet2Json[sheet2Json.length - 1][0], 'TOTAL');
assert.equal(wbRead.Sheets['Notas Fiscais'].Q2.t, 's', 'Chave de acesso no .xlsx deve ser salva como texto sem notação científica');

const invReportHtml = generateInvoicesHtmlReport(sampleInvoices);
assert.ok(invReportHtml.includes('Assaí Atacadista Paralela') && invReportHtml.includes('Relatório de Notas Fiscais'));

const csvOut = generateInvoicesCsv(sampleInvoices);
assert.ok(csvOut.startsWith('\uFEFF'));
assert.ok(csvOut.includes('Assaí Atacadista Paralela'));
assert.ok(csvOut.includes('200,00') || csvOut.includes('70,00'));

// Teste 13: SEFAZ-BA Preço da Hora, Cosmos Bluesoft, Cache TTL, Price Aggregator, Estoque & Busca por EAN
const salvadorCoords = resolveBahiaCoordinates({ city: 'Salvador - BA' });
assert.equal(salvadorCoords.codmun, 2927408);
assert.ok(salvadorCoords.latitude < -12 && salvadorCoords.longitude < -38);
const feiraCoords = resolveBahiaCoordinates({ city: 'Feira de Santana' });
assert.equal(feiraCoords.codmun, 2910800);

const csrfExtracted = extractCsrfTokenFromHtml('<input id="validate" type="hidden" data-id="TOKEN_ABC_123" />');
assert.equal(csrfExtracted, 'TOKEN_ABC_123');
const csrfExtractedAlt = extractCsrfTokenFromHtml('<div data-id="TOKEN_XYZ_999" id="validate"></div>');
assert.equal(csrfExtractedAlt, 'TOKEN_XYZ_999');

const sefazSampleResponse = {
  codigo: 80,
  totalRegistros: 3,
  resultado: [
    {
      produto: {
        precoUnitario: 12.39,
        precoBruto: 12.39,
        gtin: 7891000100103,
        descricao: 'LEITE CONDENSADO MOCA LATA 395G',
        unidade: 'UN',
        intervalo: 'há 3 horas',
        foto: 'http://images.precodahora.ba.gov.br/default',
      },
      estabelecimento: {
        nomeEstabelecimento: 'ATAKAREJO DISTRIBUIDOR DE ALIMENTOS E BEBIDAS S.A',
        endLogradouro: 'AVENIDA TANCREDO NEVES',
        bairro: 'PERNAMBUES',
        municipio: 'SALVADOR',
        uf: 'BA',
        distancia: 4.73,
      },
    },
    {
      produto: {
        precoUnitario: 7.99,
        precoBruto: 9.49,
        gtin: 7891000100103,
        descricao: 'LEITE CONDENSADO MOCA LATA 395G',
        unidade: 'UN',
        desconto: 1.5,
        intervalo: 'há 1 hora',
        foto: 'https://api.precodahora.ba.gov.br/v1/images/7891000100103',
      },
      estabelecimento: {
        nomeEstabelecimento: 'MERCADINHO COLIBRIS LTDA',
        endLogradouro: 'RUA SILVEIRA MARTINS',
        bairro: 'CABULA',
        municipio: 'SALVADOR',
        uf: 'BA',
        distancia: 1.82,
      },
    },
  ],
};

const parsedSefazOffers = parseSefazBaProductsJson(sefazSampleResponse, 'Salvador');
assert.equal(parsedSefazOffers.length, 2);
assert.equal(parsedSefazOffers[0].price, 7.99, 'SEFAZ-BA deve ordenar pelo menor preço');
assert.equal(parsedSefazOffers[0].originalValue, 9.49);
assert.equal(parsedSefazOffers[0].ean, '7891000100103');
assert.equal(parsedSefazOffers[0].source, 'sefaz_ba');
assert.equal(parsedSefazOffers[1].groupId, 'atakarejo');
assert.equal(parsedSefazOffers[0].imageUrl, 'https://api.precodahora.ba.gov.br/v1/images/7891000100103');

const agg = aggregateLowestPrices(parsedSefazOffers);
assert.equal(agg.minPrice, 7.99);
assert.equal(agg.maxPrice, 12.39);
assert.equal(agg.ranked[0].isBestValue, true);
assert.equal(agg.maxSavings, 4.4);
assert.equal(agg.maxSavingsPct, 36);

const cacheKey = buildSearchCacheKey({ eanOrQuery: '7891000100103', latitude: -12.9714, longitude: -38.5014, radiusKm: 15 });
assert.ok(cacheKey.startsWith('CACHE_SEARCH_7891000100103'));
await LocalCacheManager.set(cacheKey, { ok: true, value: 7.99 }, 5000, 100000);
const cacheHit = await LocalCacheManager.get(cacheKey, 102000);
assert.equal(cacheHit?.value, 7.99);
const cacheExpired = await LocalCacheManager.get(cacheKey, 106000);
assert.equal(cacheExpired, null, 'Cache TTL expirado deve retornar null');

const cosmosHtmlSample = `
  <html>
    <head><title>Café Melitta Tradicional 500g - Cosmos</title></head>
    <body>
      <h1 class="page-header">Café Melitta Tradicional 500g</h1>
      <img class="product-image" src="https://cdn-cosmos.bluesoft.com.br/products/7891021001946" />
    </body>
  </html>
`;
const parsedCosmos = parseCosmosProductHtml(cosmosHtmlSample, '7891021001946');
assert.equal(parsedCosmos.name, 'Café Melitta Tradicional 500g');
assert.equal(parsedCosmos.imageUrl, 'https://cdn-cosmos.bluesoft.com.br/products/7891021001946');
assert.equal(formatSmartProductName('Café Product of 500g', 'Melitta', '500g'), 'MELITTA CAFÉ 500G');

// Busca por código de barras direto na searchProducts
const barSearch = searchProducts(state, { query: '7894900011517', limit: 10 });
assert.ok(barSearch.total >= 1 && barSearch.items[0].id === 4661, 'searchProducts deve localizar produto por código EAN');

// Dashboard e exportação de Estoque (Excel 2 abas, CSV UTF-8 BOM, HTML A4)
const invState = getInventory(state);
assert.ok(invState.totalItems >= 4);
assert.ok(invState.totalUnits > 4);
assert.ok(invState.totalValue > 50);

const invExcel = generateInventoryExcelBase64(invState.items, 'estoque_teste');
assert.ok(invExcel.filename.endsWith('.xlsx'));
const wbInvRead = XLSX.read(invExcel.base64, { type: 'base64' });
assert.deepEqual(wbInvRead.SheetNames, ['Estoque Produtos', 'Resumo por Categoria']);
const invSheet1 = XLSX.utils.sheet_to_json(wbInvRead.Sheets['Estoque Produtos'], { header: 1 });
assert.equal(invSheet1[invSheet1.length - 1][0], 'TOTAL');

const invCsv = generateInventoryCsv(invState.items);
assert.ok(invCsv.startsWith('\uFEFF'));
assert.ok(invCsv.includes('7894900011517'));

const invHtml = generateInventoryHtmlReport(invState.items);
assert.ok(invHtml.includes('Estoque &amp; Catálogo EAN') || invHtml.includes('Estoque & Catálogo EAN'));

// Teste 14 (v2.6.1): Endereço completo + links Waze / Google Maps nos produtos e estoque
assert.ok(
  invState.items.every((it) => Boolean(it.bestSefazAddress) && it.bestSefazAddress.includes('Salvador')),
  'Todos os itens semente do estoque devem possuir endereço completo bestSefazAddress'
);
const enrichedSalvadorStore = enrichStore(state.stores.find((s) => s.city === 'Salvador'));
assert.ok(
  enrichedSalvadorStore.formattedAddress && enrichedSalvadorStore.formattedAddress.includes('Salvador - BA'),
  'enrichStore deve preencher formattedAddress completo'
);
const sampleAddrFromOffer = formatStoreFullAddress(parsedSefazOffers[0]);
assert.ok(
  sampleAddrFromOffer.toUpperCase().includes('SILVEIRA MARTINS') &&
    sampleAddrFromOffer.toUpperCase().includes('CABULA') &&
    sampleAddrFromOffer.toUpperCase().includes('SALVADOR'),
  'formatStoreFullAddress deve ler endereço completo da oferta SEFAZ-BA'
);
const sampleMapsUrl = buildGoogleMapsUrl({
  storeName: 'Atakarejo Iguatemi',
  address: 'Av. Antônio Carlos Magalhães, 3240, Caminho das Árvores, Salvador - BA',
});
assert.ok(
  sampleMapsUrl.startsWith('https://www.google.com/maps/search/?api=1&query='),
  'buildGoogleMapsUrl deve gerar URL oficial do Google Maps'
);
const sampleWazeUrl = buildWazeUrl({
  storeName: 'Atakarejo Iguatemi',
  address: 'Av. Antônio Carlos Magalhães, 3240, Caminho das Árvores, Salvador - BA',
});
assert.ok(
  sampleWazeUrl.startsWith('https://waze.com/ul?') && sampleWazeUrl.includes('navigate=yes'),
  'buildWazeUrl deve gerar deep link oficial do Waze com navigate=yes'
);
const sampleDealsWithAddr = getDeals(state, { city: 'Salvador' });
assert.ok(
  sampleDealsWithAddr.length > 0 && sampleDealsWithAddr[0].storeAddress.includes('Salvador'),
  'getDeals deve expor storeAddress para cada produto clicável'
);
const sampleDetailsWithAddr = getProductDetails(state, sampleDealsWithAddr[0].productId);
assert.ok(
  sampleDetailsWithAddr.prices.length > 0 && Boolean(sampleDetailsWithAddr.prices[0].storeAddress),
  'getProductDetails deve expor storeAddress em cada cotação'
);

// Teste 15 (v2.6.2): SEFAZ Abas HTML multi-layout + autopreenchimento de nota 44 dígitos (Atacadão Salvador)
const abasSampleHtml = `
  <html><body>
    <table><tr><td><label>Nome / Razão Social</label><span class="linha">ATACADAO S.A.</span></td></tr></table>
    <table class="toggle"><tr>
      <td class="fixo-prod-serv-descricao"><span class="multiline">LEITE CONDENSADO MOCA 395G</span></td>
      <td class="fixo-prod-serv-qtd"><span class="linha">2,0000</span></td>
      <td class="fixo-prod-serv-uc"><span class="linha">UN</span></td>
      <td class="fixo-prod-serv-vb"><span class="linha">15,98</span></td>
    </tr></table>
    <div id="Totais"><label>Valor Total da Nota Fiscal</label><span class="linha">15,98</span></div>
  </body></html>
`;
const parsedAbas = parseSefazNfceHtml(abasSampleHtml);
assert.equal(parsedAbas.ok, true);
assert.equal(parsedAbas.storeName, 'ATACADAO S.A.');
assert.equal(parsedAbas.items.length, 1);
assert.equal(parsedAbas.totalValue, 15.98);

const barAtacadao = parseInvoiceCodeInput('29261193209765055795655180000866661048579171');
assert.equal(barAtacadao.ok, true);
assert.equal(barAtacadao.parsedKey.modelLabel, 'NFC-e');
assert.equal(barAtacadao.parsedKey.number, '86666');
const offlineEnrichedInv = await enrichInvoiceWithSefazAndCatalog(
  {
    accessKey: barAtacadao.accessKey,
    cnpj: barAtacadao.parsedKey.cnpjFormatted,
    storeName: 'ATACADAO',
    city: 'SALVADOR',
    state: 'BA',
    totalValue: 0,
    items: [],
  },
  { city: 'Salvador', state: 'BA' },
  state
);
assert.equal(offlineEnrichedInv.items.length, 0, 'Nota 44 dígitos sem itens da SEFAZ NÃO deve inventar itens fictícios');
assert.equal(offlineEnrichedInv.totalValue, 0, 'Nota 44 dígitos sem total real NÃO deve inventar valor total');
assert.equal(offlineEnrichedInv.groupId, 'atacadao');
assert.equal(offlineEnrichedInv.category, 'Atacarejo');

// Teste 16 (v2.6.3): Exportação sem truncamento (auto-fit .xlsx, CSV sem ="" com aspas, HTML A4 tfoot, Lista de Compras e timestamp único)
const longProdName = 'Azeite de Oliva Extra Virgem Importado Prensado a Frio Garrafa Escura 500ml Especial';
const longAddressWithCommas = 'Av. Antônio Carlos Magalhães, 3240, Sala 105, Caminho das Árvores, Salvador - BA, 41820-000';
assert.ok(longProdName.length > 55 && longAddressWithCommas.length > 60);

const longInventoryItems = [
  {
    barcode: '7891234567895',
    name: longProdName,
    brand: 'Gallo',
    quantity: '500ml',
    categories: 'Mercearia > Azeites',
    stockQty: 2,
    price: 39.9,
    lowestSefazPrice: 34.5,
    bestSefazStore: 'Atakarejo Iguatemi',
    bestSefazAddress: longAddressWithCommas,
    updatedAt: Date.now(),
    notes: 'Lote especial, sem glúten',
  },
  {
    barcode: '7894900011517',
    name: 'Refrigerante Coca-Cola Original 2L',
    brand: 'Coca-Cola',
    quantity: '2L',
    categories: 'Bebidas',
    stockQty: 3,
    price: 8.5,
    lowestSefazPrice: 7.99,
    bestSefazStore: 'Total Atacado Brotas',
    bestSefazAddress: 'Av. Dom João VI, 1000, Brotas, Salvador - BA',
    updatedAt: Date.now(),
    notes: '',
  },
];

const builtLongInvWb = buildInventoryWorkbook(longInventoryItems);
const invWsCols = builtLongInvWb.workbook.Sheets['Estoque Produtos']['!cols'];
assert.ok(invWsCols[1].wch > 50, `Coluna Produto deve auto-ajustar (>50), recebido: ${invWsCols[1].wch}`);
assert.ok(invWsCols[10].wch > 50, `Coluna Endereço deve auto-ajustar (>50), recebido: ${invWsCols[10].wch}`);
assert.ok(builtLongInvWb.workbook.Sheets['Estoque Produtos']['!rows'].length >= 4);

const longInvCsv = generateInventoryCsv(longInventoryItems);
assert.ok(!longInvCsv.includes('=""'), 'CSV não deve conter hack ="" que quebra em Google Sheets/mobile');
assert.ok(longInvCsv.includes(`"${longAddressWithCommas}"`), 'CSV deve colocar aspas em campos com vírgula');
assert.ok(longInvCsv.includes(longProdName) && longInvCsv.includes('TOTAL'));

const longInvHtml = generateInventoryHtmlReport(longInventoryItems);
assert.ok(longInvHtml.includes('name="viewport"') && longInvHtml.includes('break-inside: avoid') && longInvHtml.includes('<tfoot>') && longInvHtml.includes('TOTAL'));
assert.ok(invReportHtml.includes('name="viewport"') && invReportHtml.includes('break-inside: avoid') && invReportHtml.includes('<tfoot>') && invReportHtml.includes('TOTAL'));

const timestampPattern = /_\d{4}-\d{2}-\d{2}_\d{6}\.(xlsx|csv|html|json)$/;
assert.ok(timestampPattern.test(excelOut.filename), `Nome do .xlsx de notas deve ter timestamp único: ${excelOut.filename}`);
assert.ok(timestampPattern.test(invExcel.filename), `Nome do .xlsx de estoque deve ter timestamp único: ${invExcel.filename}`);

const sampleShopList = {
  id: 99,
  name: 'Compras do Mês',
  items: [
    {
      name: longProdName,
      categoryName: 'Mercearia',
      quantity: 2,
      minPrice: 34.5,
      bestStore: { groupName: 'Atakarejo Iguatemi' },
      bestStoreAddress: longAddressWithCommas,
    },
    {
      name: 'Café Pilão Tradicional 500g',
      categoryName: 'Mercearia',
      quantity: 1,
      minPrice: 17.9,
      bestStore: { groupName: 'Total Atacado' },
      bestStoreAddress: 'Brotas, Salvador - BA',
    },
  ],
};
const shopListExcel = generateShopListExcelBase64(sampleShopList, 'lista_teste');
assert.ok(timestampPattern.test(shopListExcel.filename), `Nome do .xlsx da lista deve ter timestamp único: ${shopListExcel.filename}`);
const wbShopRead = XLSX.read(shopListExcel.base64, { type: 'base64' });
const shopSheetJson = XLSX.utils.sheet_to_json(wbShopRead.Sheets[wbShopRead.SheetNames[0]], { header: 1 });
assert.equal(shopSheetJson.length, 4); // header + 2 items + TOTAL
assert.equal(shopSheetJson[3][0], 'TOTAL');
assert.equal(shopSheetJson[3][4], 86.9);

const shopListCsv = generateShopListCsv(sampleShopList);
assert.ok(shopListCsv.startsWith('\uFEFF') && !shopListCsv.includes('=""') && shopListCsv.includes(longProdName) && shopListCsv.includes('86,90') && shopListCsv.includes('TOTAL'));

const shopListHtml = generateShopListHtmlReport(sampleShopList);
assert.ok(shopListHtml.includes('name="viewport"') && shopListHtml.includes('break-inside: avoid') && shopListHtml.includes('<tfoot>') && shopListHtml.includes('86,90'));

// Teste 17 (v2.6.4): Proteção contra substituição automática de produto já cadastrado no estoque
const existingInventory = [
  {
    id: 'inv_a',
    barcode: '7894900011517',
    name: 'Coca-Cola 2L (Editado pelo Usuário)',
    brand: 'Coca-Cola',
    quantity: '2L',
    categories: 'Bebidas',
    price: 7.49,
    stockQty: 6,
    lowestSefazPrice: 7.99,
    bestSefazStore: 'Total Atacado',
    bestSefazAddress: 'Av. Dom João VI, Salvador - BA',
    notes: 'Promoção comprada ontem',
    createdAt: 1000,
    updatedAt: 2000,
  },
  {
    id: 'inv_b',
    barcode: '7891000315507',
    name: 'Café Pilão 500g',
    brand: 'Pilão',
    quantity: '500g',
    categories: 'Mercearia',
    price: 17.9,
    stockQty: 2,
    lowestSefazPrice: null,
    bestSefazStore: null,
    bestSefazAddress: null,
    notes: 'Corredor 3',
    createdAt: 1500,
    updatedAt: 1500,
  },
];

// 17a: Re-escanear / adicionar sem id com EAN existente NÃO sobrescreve
const dupAdd = upsertInventoryItemSafely(
  existingInventory,
  {
    barcode: '7894900011517',
    name: 'REFRIGERANTE COCA-COLA ORIGINAL PET 2L',
    price: 11.99,
    stockQty: 1,
    notes: '',
  },
  9999
);
assert.equal(dupAdd.ok, false);
assert.equal(dupAdd.duplicate, true);
assert.equal(dupAdd.updated, false);
assert.equal(dupAdd.existing.id, 'inv_a');
assert.equal(dupAdd.inventory[0].name, 'Coca-Cola 2L (Editado pelo Usuário)');
assert.equal(dupAdd.inventory[0].price, 7.49);
assert.equal(dupAdd.inventory[0].stockQty, 6);
assert.equal(dupAdd.inventory[0].notes, 'Promoção comprada ontem');

// 17b: Alterar código de barras do item A para o código já usado pelo item B também bloqueia
const dupRenameBar = upsertInventoryItemSafely(
  existingInventory,
  {
    id: 'inv_a',
    barcode: '7891000315507',
    name: 'Coca-Cola 2L',
    price: 7.49,
    stockQty: 6,
  },
  9999
);
assert.equal(dupRenameBar.ok, false);
assert.equal(dupRenameBar.duplicate, true);
assert.equal(dupRenameBar.existing.id, 'inv_b');
assert.equal(dupRenameBar.inventory[0].barcode, '7894900011517');
assert.equal(dupRenameBar.inventory[1].barcode, '7891000315507');

// 17c: Edição explícita passando o próprio id atualiza corretamente preservando metadados
const explicitEdit = upsertInventoryItemSafely(
  existingInventory,
  {
    id: 'inv_a',
    barcode: '7894900011517',
    name: 'Coca-Cola 2L (Atualizado)',
    price: 7.29,
    stockQty: 8,
  },
  5000
);
assert.equal(explicitEdit.ok, true);
assert.equal(explicitEdit.duplicate, false);
assert.equal(explicitEdit.updated, true);
assert.equal(explicitEdit.record.name, 'Coca-Cola 2L (Atualizado)');
assert.equal(explicitEdit.record.price, 7.29);
assert.equal(explicitEdit.record.stockQty, 8);
assert.equal(explicitEdit.record.notes, 'Promoção comprada ontem');
assert.equal(explicitEdit.record.bestSefazAddress, 'Av. Dom João VI, Salvador - BA');
assert.equal(explicitEdit.record.createdAt, 1000);
assert.equal(explicitEdit.inventory[1].id, 'inv_b');

// Teste 18 (v2.6.5): Todos os 6 testes de aceitação (truncamento, sourceName, sync, migração 78 itens, idempotência, zero regressão)
assert.equal(VERIFIED_INVENTORY_CORRECTIONS.length, 78, 'Tabela de correção deve conter exatamente os 78 produtos conferidos');

// Monta estado v2 realista espelhando os 78 itens do CSV do usuário + divergências em customProducts
const legacyInventory78 = VERIFIED_INVENTORY_CORRECTIONS.map((row, idx) => {
  const isOldEight = row.ean === '7896010006322';
  const isZeroPrice = row.ean === '7897200101957';
  const isAbsolut = row.ean === '7312040017034';
  const isJames = row.ean === '50196081';
  const isNescau = row.ean === '7891000359822';
  const isBetania = row.ean === '7898403780499';
  return {
    id: `inv_legacy_${idx + 1}`,
    barcode: isOldEight ? '' : row.ean,
    name: row.legacyName,
    brand: isAbsolut ? 'ABSOLUT, THE ABSOLUT COMPANY AKTIEBOLAG' : isJames ? 'JAMES BUCHANAN&CO.' : '',
    quantity: isAbsolut ? '1 l' : isNescau ? '60' : isBetania ? '200g' : '',
    categories: isJames ? 'Boissons' : row.ean === '7898378180027' ? 'Grape nectars' : 'Supermercado',
    price: isZeroPrice ? 0 : row.correctedPrice,
    stockQty: 1,
    lowestSefazPrice: null,
    bestSefazStore: null,
    bestSefazAddress: null,
    notes: '',
    createdAt: 1000 + idx,
    updatedAt: 1000 + idx,
  };
});

// Simula divergências reais em customProducts (incluindo normName antigo truncado)
const legacyCustomProducts = [
  {
    id: 900001,
    type: 0,
    barcode: '7898378180812',
    hashedBarcode: hashBarcodeBoaLista('7898378180812'),
    name: 'SUCO TROPICAL DE UMB',
    normName: 'suco tropical de umb',
    unitId: 4,
    unitAbbr: 'un',
    pricingQty: 1,
    categoryId: 75,
    topCategoryId: 75,
    isCustom: true,
  },
  {
    id: 900002,
    type: 0,
    barcode: '7897200101940',
    hashedBarcode: hashBarcodeBoaLista('7897200101940'),
    name: 'VINHO CATAF 750ML UN',
    normName: 'vinho cataf 750ml un',
    unitId: 4,
    unitAbbr: 'un',
    pricingQty: 1,
    categoryId: 75,
    topCategoryId: 75,
    isCustom: true,
  },
];

const legacyV2State = {
  ...state,
  version: 2,
  inventory: legacyInventory78,
  customProducts: legacyCustomProducts,
  shoplists: [
    {
      id: 1,
      name: 'Lista Teste',
      items: [{ id: 1, productId: 900002, name: 'VINHO CATAF 750ML UN', quantity: 1 }],
    },
  ],
};

const migRun1 = migrateAppStateInventory(legacyV2State, 1700000000000);
const migratedState = migRun1.state;
const migReport1 = migRun1.report;

// Aceitação 1: Reexportação CSV com todos os 78 nomes corrigidos, zero truncados, preço 16,99 e Whisky Old Eight com EAN
const migratedCsv = generateInventoryCsv(migratedState.inventory);
assert.ok(migratedCsv.includes('TOTAL;78 produtos'));
assert.ok(!migratedCsv.includes('CONHAQUE ALCATRAO S;'));
assert.ok(!migratedCsv.includes('BEB VODKA NAT MARACU 900'));
assert.ok(!migratedCsv.includes('VINHO CATAF pessego 750ML UN'));
assert.ok(!migratedCsv.includes('ABSOLUT, THE ABSOLUT COMPANY AKTIEBOLAG BEB VODKA ABSOLUT 1L 1 L'));
for (const row of VERIFIED_INVENTORY_CORRECTIONS) {
  assert.ok(
    migratedCsv.includes(`${row.ean};${row.correctedName};`),
    `CSV migrado deve conter EAN ${row.ean} com nome "${row.correctedName}"`
  );
}
const catafMorango = migratedState.inventory.find((i) => i.barcode === '7897200101957');
assert.equal(catafMorango.price, 16.99);
assert.equal(catafMorango.sourceName, 'COOLER CATAF 750ML UN');
const oldEight = migratedState.inventory.find((i) => i.barcode === '7896010006322');
assert.ok(oldEight && oldEight.name === 'WHISKY OLD EIGHT 900ML' && oldEight.sourceName === 'Whisky Old Eight');

// Aceitação 2: Seleção inteligente da origem + formatSmartProductName sem poluição + sourceName imutável + edição protegida
const bestPick = selectBestProductName([
  { name: 'CONHAQUE ALCATRAO S', source: 'sefaz_sugestao' },
  { name: 'CONHAQUE SAO JOAO DA BARRA 900ML', source: 'sefaz_produtos' },
]);
assert.equal(bestPick.bestName, 'CONHAQUE SAO JOAO DA BARRA 900ML');
assert.equal(bestPick.nameSource, 'sefaz_produtos');

assert.equal(formatSmartProductName('MARATA SUCO GOIABA 1L', 'MARATÁ', '1 l'), 'MARATA SUCO GOIABA 1L');
assert.equal(formatSmartProductName('ACHOCOLATADO TODDYNHO 200ML', 'TODDYNHO', '200 ml'), 'ACHOCOLATADO TODDYNHO 200ML');
assert.equal(formatSmartProductName('NESCAU FATOR CRESCER 180ML', 'NESCAU', '60'), 'NESCAU FATOR CRESCER 180ML');
assert.equal(formatSmartProductName('ACHOCOLATADO BETANIA 200 ML', 'BETÂNIA', '200g'), 'ACHOCOLATADO BETANIA 200 ML');
assert.equal(cleanBrandLabel('ABSOLUT, THE ABSOLUT COMPANY AKTIEBOLAG'), 'ABSOLUT');
assert.equal(extractQuantityFromText('60'), '');
assert.equal(extractQuantityFromText('CONHAQUE 1X900ML'), '900ML');
assert.equal(cleanCategoryLabel('en:UHT milk fortified with vitamins'), 'Laticínios & Bebidas Lácteas');
assert.equal(cleanCategoryLabel('Boissons'), 'Bebidas');

const afterScanSave = upsertInventoryItemSafely(
  [],
  {
    barcode: '7896022610005',
    name: 'CONHAQUE ALCATRAO SAO JOAO DA BARRA 900ML',
    sourceName: 'CONHAQUE ALCATRAO S',
    nameEditedByUser: true,
    price: 28.99,
    stockQty: 1,
  },
  1000
);
assert.equal(afterScanSave.record.sourceName, 'CONHAQUE ALCATRAO S');
const afterPriceOnlyEdit = upsertInventoryItemSafely(
  afterScanSave.inventory,
  {
    id: afterScanSave.record.id,
    lowestSefazPrice: 25.5,
    bestSefazStore: 'Atakarejo',
  },
  2000
);
assert.equal(afterPriceOnlyEdit.record.name, 'CONHAQUE ALCATRAO SAO JOAO DA BARRA 900ML');
assert.equal(afterPriceOnlyEdit.record.sourceName, 'CONHAQUE ALCATRAO S');

// Aceitação 3: Busca por "maracujá", "natasha" e "catafesta" + zero divergência inventory × customProducts
const sMaracuja = searchProducts(migratedState, { query: 'maracujá', limit: 20 });
const sNatasha = searchProducts(migratedState, { query: 'natasha', limit: 20 });
const sCatafesta = searchProducts(migratedState, { query: 'catafesta', limit: 20 });
assert.ok(sMaracuja.items.some((p) => p.barcode === '7891125160471'), 'Busca por maracujá deve achar Vodka Natasha Maracujá');
assert.ok(sMaracuja.items.some((p) => p.barcode === '7898378180447'), 'Busca por maracujá deve achar Suco Maratá Néctar Maracujá');
assert.ok(sNatasha.items.length >= 3, 'Busca por natasha deve achar as 3 vodkas Natasha');
assert.ok(sCatafesta.items.some((p) => p.barcode === '7897200101940') && sCatafesta.items.some((p) => p.barcode === '7897200101957'), 'Busca por catafesta deve achar os 2 coolers Catafesta');

for (const invItem of migratedState.inventory) {
  const cp = migratedState.customProducts.find((c) => c.barcode === invItem.barcode);
  assert.ok(cp, `EAN ${invItem.barcode} deve existir em customProducts`);
  assert.equal(cp.name, invItem.name, `Divergência inventory × customProducts no EAN ${invItem.barcode}`);
}
assert.equal(migratedState.shoplists[0].items[0].name, 'COOLER CATAFESTA PESSEGO 750ML');

// Aceitação 4: Match de item sem barcode para vínculo ao escanear depois
const unbarMatch = findUnbarcodedInventoryMatch(legacyInventory78, 'WHISKY OLD EIGHT 900ML');
assert.ok(unbarMatch && unbarMatch.name === 'Whisky Old Eight' && unbarMatch.barcode === '');
assert.ok(legacyInventory78.find((i) => i.barcode === '7897200101957').price === 0);

// Aceitação 5: Idempotência estrita — rodar migração uma 2ª vez gera ZERO mudanças
const migRun2 = migrateAppStateInventory(migratedState, 1700000009999);
assert.equal(migRun2.report.totalChanged, 0, 'Segunda migração deve alterar 0 itens');
assert.equal(migRun2.report.namesCorrected, 0);
assert.equal(migRun2.report.pricesFixed, 0);
assert.equal(migRun2.report.barcodesFilled, 0);
assert.equal(migRun2.report.customProductsSynced, 0);

// Aceitação 6: Zero regressão em lojas, preços SEFAZ, cupons, notas e contagem de 78 itens
assert.deepEqual(migratedState.stores, legacyV2State.stores);
assert.deepEqual(migratedState.prices, legacyV2State.prices);
assert.deepEqual(migratedState.coupons, legacyV2State.coupons);
assert.deepEqual(migratedState.invoices, legacyV2State.invoices);
assert.equal(migratedState.inventory.length, 78);

console.log('MIGRATION REPORT (78 ITEMS):', {
  totalInventory: migReport1.totalInventory,
  totalChanged: migReport1.totalChanged,
  namesCorrected: migReport1.namesCorrected,
  pricesFixed: migReport1.pricesFixed,
  barcodesFilled: migReport1.barcodesFilled,
  brandsFilled: migReport1.brandsFilled,
  quantitiesFilled: migReport1.quantitiesFilled,
  customProductsSynced: migReport1.customProductsSynced,
  secondRunChanged: migRun2.report.totalChanged,
});

// Teste 19: Regressão SEFAZ-BA XSLT real (nfce.xsl, Emitente/ProdutosServicos/Totais.xsl, DANFE Desktop, erro QR, CAPTCHA e URLs)
assert.equal(parseBrDecimal('<strong>Qtde.:</strong> 2'), 2);
assert.equal(parseBrDecimal('<strong>Qtde.:</strong> 1,500'), 1.5);
assert.equal(parseBrDecimal('<strong>Vl. Unit.:</strong>&nbsp;9'), 9);
assert.equal(parseBrDecimal('R$ 1.249,90'), 1249.9);
assert.equal(parseBrDecimal('149.90'), 149.9);

const realNfceXslHtml = `
  <div id="u20" class="txtTopo">ATACADAO S.A.</div>
  <div class="text">CNPJ: 93.209.765/0557-95</div>
  <table id="tabResult">
    <tr id="Item + 1">
      <td valign="top"><span class="txtTit">ARROZ TIO JOAO 1KG</span><span class="RCod">(C&oacute;digo: 7891234567890)</span><br/>
        <span class="Rqtd"><strong>Qtde.:</strong> 2</span>
        <span class="RUN"><strong>UN: </strong>UN</span>
        <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;7,50</span></td>
      <td align="right" valign="top" class="txtTit noWrap">Vl. Total<br />
        <span class="valor">15,00</span>
      </td>
    </tr>
    <tr id="Item + 2">
      <td valign="top"><span class="txtTit">REFRIGERANTE COCA COLA 2L</span><span class="RCod">(Código: 7894900011517)</span><br/>
        <span class="Rqtd"><strong>Qtde.:</strong> 1</span>
        <span class="RUN"><strong>UN: </strong>UN</span>
        <span class="RvlUnit"><strong>Vl. Unit.:</strong>&nbsp;9</span></td>
      <td align="right" valign="top" class="txtTit noWrap">Vl. Total<br />
        <span class="valor">9,00</span>
      </td>
    </tr>
  </table>
  <div id="totalNota" class="txtRight">
    <div id="linhaTotal"><label>Qtd. total de itens:</label><span class="totalNumb">2</span></div>
    <div id="linhaTotal" class="linhaShade"><label>Valor a pagar R$:</label><span class="totalNumb txtMax">24,00</span></div>
  </div>
  <li><strong> Emissão: </strong> 21/11/2026 18:30:00 - Via Consumidor</li>
`;
const parsedRealNfceXsl = parseSefazNfceHtml(realNfceXslHtml);
assert.equal(parsedRealNfceXsl.ok, true);
assert.equal(parsedRealNfceXsl.storeName, 'ATACADAO S.A.');
assert.equal(parsedRealNfceXsl.cnpj, '93209765055795');
assert.equal(parsedRealNfceXsl.issueDate, '21/11/2026');
assert.equal(parsedRealNfceXsl.issueTime, '18:30:00');
assert.equal(parsedRealNfceXsl.totalValue, 24);
assert.equal(parsedRealNfceXsl.items.length, 2);
assert.equal(parsedRealNfceXsl.items[0].qty, 2);
assert.equal(parsedRealNfceXsl.items[0].unitPrice, 7.5);
assert.equal(parsedRealNfceXsl.items[0].total, 15);
assert.equal(parsedRealNfceXsl.items[0].code, '7891234567890');
assert.equal(parsedRealNfceXsl.items[1].qty, 1);
assert.equal(parsedRealNfceXsl.items[1].unitPrice, 9);
assert.equal(parsedRealNfceXsl.items[1].total, 9);

const realAbasXslHtml = `
  <div id="Emitente">
    <td><label>Nome / Razão Social</label><span class="multiline">ATACADAO S.A.</span></td>
    <td><label>CNPJ</label><span class="linha">93.209.765/0557-95</span></td>
  </div>
  <table class="toggle">
    <tr class="highlighted">
      <td class="fixo-prod-serv-numero"><label>Número</label><span class="linha">1</span></td>
      <td class="fixo-prod-serv-descricao"><label>Descrição</label><span class="multiline">ARROZ TIO JOAO 1KG</span></td>
      <td class="fixo-prod-serv-qtd"><label>Qtd.</label><span class="linha">2,0000</span></td>
      <td class="fixo-prod-serv-uc"><label>Unidade Comercial</label><span class="linha">UN</span></td>
      <td class="fixo-prod-serv-vb"><label>Valor (R$)</label><span class="linha">15,00</span></td>
    </tr>
  </table>
  <table class="toggable" id="table-1">
    <tr>
      <td><label>Código do Produto</label><span class="linha">7891234567890</span></td>
      <td><label>Código EAN Comercial</label><span class="linha">SEM GTIN</span></td>
      <td><label>Valor unitário de comercialização</label><span class="linha">7,50</span></td>
    </tr>
  </table>
  <div id="Totais">
    <td><label>Valor Total da NFe</label><span class="linha">24,00</span></td>
  </div>
`;
const parsedRealAbas = parseSefazNfceHtml(realAbasXslHtml);
assert.equal(parsedRealAbas.ok, true);
assert.equal(parsedRealAbas.storeName, 'ATACADAO S.A.');
assert.equal(parsedRealAbas.items.length, 1);
assert.equal(parsedRealAbas.items[0].code, '7891234567890');
assert.equal(parsedRealAbas.items[0].qty, 2);
assert.equal(parsedRealAbas.items[0].unitPrice, 7.5);
assert.equal(parsedRealAbas.totalValue, 24);

const realDesktopDanfeHtml = `
  <table>
    <tr><td class="NFCCabecalho_Titulo">ATACADAO S.A.</td></tr>
    <tr><td>CNPJ: 93.209.765/0557-95</td></tr>
    <tr>
      <td class="NFCDetalhe_Item_Center">Código</td>
      <td class="NFCDetalhe_Item_Left">Descrição</td>
      <td class="NFCDetalhe_Item_Right">Qtde.</td>
      <td class="NFCDetalhe_Item_Center">UN</td>
      <td class="NFCDetalhe_Item_Right">Vl. Unit.</td>
      <td class="NFCDetalhe_Item_Right">Vl. Total</td>
    </tr>
    <tr>
      <td class="NFCDetalhe_Item_Center">123456</td>
      <td class="NFCDetalhe_Item_Left">LEITE INTEGRAL ITALAC 1L</td>
      <td class="NFCDetalhe_Item_Right">3</td>
      <td class="NFCDetalhe_Item_Center">UN</td>
      <td class="NFCDetalhe_Item_Right">R$ 4,99</td>
      <td class="NFCDetalhe_Item_Right">R$ 14,97</td>
    </tr>
  </table>
  <table><tr><td>Valor a pagar R$</td><td>R$ 14,97</td></tr></table>
`;
const parsedDesktop = parseSefazNfceHtml(realDesktopDanfeHtml);
assert.equal(parsedDesktop.ok, true);
assert.equal(parsedDesktop.storeName, 'ATACADAO S.A.');
assert.equal(parsedDesktop.items.length, 1);
assert.equal(parsedDesktop.items[0].code, '123456');
assert.equal(parsedDesktop.items[0].name, 'LEITE INTEGRAL ITALAC 1L');
assert.equal(parsedDesktop.items[0].qty, 3);
assert.equal(parsedDesktop.items[0].unitPrice, 4.99);
assert.equal(parsedDesktop.items[0].total, 14.97);
assert.equal(parsedDesktop.totalValue, 14.97);

const qrErrHtml = '<html><body><span id="lblInformacao" class="validacao">[QRCode v2.00]: 100 - Hash QR Code inválido.</span></body></html>';
const parsedQrErr = parseSefazNfceHtml(qrErrHtml);
assert.equal(parsedQrErr.ok, false);
assert.equal(parsedQrErr.blocked, false);
assert.ok(String(parsedQrErr.sefazError || '').includes('Hash QR Code'));

const baCaptchaHtml = '<html><body><input name="txt_cod_antirobo" id="txt_cod_antirobo" /><img id="img_captcha" src="../AntiRobo/NFCEC_anti_robo.aspx" /></body></html>';
const parsedBaCaptcha = parseSefazNfceHtml(baCaptchaHtml);
assert.equal(parsedBaCaptcha.ok, false);
assert.equal(parsedBaCaptcha.blocked, true);

assert.equal(
  buildSefazLookupUrl('', 'https://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p=ABC|2|1|1|HASH', 'BA'),
  'http://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p=ABC|2|1|1|HASH'
);
assert.equal(
  buildSefazLookupUrl(barAtacadao.accessKey, '', 'BA'),
  'http://nfe.sefaz.ba.gov.br/servicos/nfce/Modulos/Geral/NFCEC_consulta_chave_acesso.aspx'
);
const nfe55Key = withValidDv('2926119320976505579555001000086666104857917');
assert.ok(
  buildSefazLookupUrl(nfe55Key, '', 'BA').includes('nfe.sefaz.ba.gov.br/servicos/nfenc/Modulos/Geral/NFENC_consulta_chave_acesso.aspx'),
  'NF-e modelo 55 da Bahia deve apontar para SEFAZ-BA nfenc'
);
const nfe55SpKey = withValidDv('3526119320976505579555001000086666104857917');
assert.ok(
  buildSefazLookupUrl(nfe55SpKey, '', 'SP').includes('nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx'),
  'NF-e modelo 55 de outros estados deve apontar para Portal Nacional'
);

// Teste 20: DANFE NF-e/NFC-e PDF vetorial puro JS (Code128C, xref byte-accurate, 8 itens e multipágina)
assert.equal(generateDanfePdfBase64, generateDanfePdfFromService, 'excelExportService deve re-exportar generateDanfePdfBase64');

const wmsKey = '29261193209765055795655180000866661048579171';
const bcBits = encodeCode128C(wmsKey);
assert.ok(bcBits.length > 200, 'Code128C da chave 44 dígitos deve gerar barras');
assert.ok(bcBits.startsWith('11010011100'), 'Code128C deve iniciar com START_C (11010011100)');
assert.ok(bcBits.endsWith('1100011101011'), 'Code128C deve terminar com STOP (1100011101011)');
assert.ok(/^[01]+$/.test(bcBits), 'Code128C deve conter apenas 0 e 1');

function decodeBase64ToLatin1(b64) {
  return Buffer.from(b64, 'base64').toString('latin1');
}

function assertValidPdfXref(pdfText) {
  assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'PDF deve iniciar com %PDF-1.4');
  assert.ok(pdfText.endsWith('%%EOF\n'), 'PDF deve terminar com %%EOF');
  const startXrefMatch = pdfText.match(/startxref\n(\d+)\n%%EOF\n$/);
  assert.ok(startXrefMatch, 'PDF deve conter startxref válido');
  const xrefPos = Number(startXrefMatch[1]);
  assert.equal(pdfText.slice(xrefPos, xrefPos + 5), 'xref\n', 'startxref deve apontar exatamente para xref\\n');
  const xrefSection = pdfText.slice(xrefPos).match(/^xref\n0 (\d+)\n([\s\S]*?)trailer\n/);
  assert.ok(xrefSection, 'Tabela xref deve ser válida');
  const count = Number(xrefSection[1]);
  const entries = xrefSection[2].replace(/\n$/, '').split('\n');
  assert.equal(entries.length, count, 'Contagem de entradas xref deve bater com Size');
  assert.equal(entries[0], '0000000000 65535 f ');
  for (let i = 1; i < count; i++) {
    const m = entries[i].match(/^(\d{10}) 00000 n $/);
    assert.ok(m, `Entrada xref ${i} deve ter formato exato de 20 bytes`);
    const offset = Number(m[1]);
    assert.ok(
      pdfText.slice(offset, offset + `${i} 0 obj\n`.length) === `${i} 0 obj\n`,
      `Offset xref ${i} (${offset}) deve apontar exatamente para "${i} 0 obj\\n"`
    );
  }
}

const wmsInvoice = {
  id: 'nf_wms_86666',
  accessKey: wmsKey,
  model: 'NFC-e',
  number: '86666',
  series: '518',
  storeName: 'WMS SUPERMERCADOS DO BRASIL LTDA',
  cnpj: '93.209.765/0557-95',
  city: 'SALVADOR',
  state: 'BA',
  category: 'Atacarejo',
  issueDate: '21/11/2026',
  issueTime: '09:10:31',
  paymentMethod: 'Cartão Crédito',
  totalValue: 544.54,
  subtotalValue: 555.34,
  discountValue: 10.8,
  itemsCount: 8,
  sourceStatus: 'sefaz_ok',
  qrUrl: `http://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx?p=${wmsKey}|2|1|1|HASH`,
  items: [
    { code: 'AR025071', name: 'AGUA M.INDAIA C/GAS', unit: 'UND9', qty: 36, unitPrice: 1.69, total: 60.84 },
    { code: 'AR065152', name: 'CREME FERRERO NUTELL', unit: 'CXA1', qty: 1, unitPrice: 109.0, total: 109.0 },
    { code: 'AR081970', name: 'SUCO YULO', unit: 'UND9', qty: 24, unitPrice: 1.29, total: 30.96 },
    { code: 'AR081969', name: 'SUCO YULO F.CITRICAS', unit: 'UND9', qty: 36, unitPrice: 1.45, total: 52.2 },
    { code: 'AR035532', name: 'SUCO MARATA NECTAR', unit: 'CXA1', qty: 1, unitPrice: 56.28, total: 56.28 },
    { code: 'AR055097', name: 'SUCO MARATA NECTAR', unit: 'CXA1', qty: 1, unitPrice: 56.28, total: 56.28 },
    { code: 'AR045789', name: 'PAO INTEGRAL LIMIAR', unit: 'CXA1', qty: 10, unitPrice: 6.99, total: 69.9 },
    { code: 'AR063326', name: 'BOMBOM LACTA', unit: 'UND9', qty: 12, unitPrice: 9.99, total: 119.88 },
  ],
};

const danfeSingle = generateDanfePdfBase64([wmsInvoice], 'danfe_wms_86666');
assert.ok(danfeSingle.filename.endsWith('.pdf'));
assert.equal(danfeSingle.pageCount, 1);
assert.equal(danfeSingle.totalRows, 1);
assert.equal(danfeSingle.totalValue, 544.54);
const singlePdfText = decodeBase64ToLatin1(danfeSingle.base64);
assertValidPdfXref(singlePdfText);
assert.ok(singlePdfText.includes('DANFE'));
assert.ok(singlePdfText.includes('WMS SUPERMERCADOS'));
assert.ok(singlePdfText.includes('000.086.666'));
assert.ok(singlePdfText.includes('544,54'));
assert.ok(singlePdfText.includes('AGUA M.INDAIA'));
assert.ok(singlePdfText.includes(' re f'), 'PDF deve conter barras vetoriais Code128C (re f)');

const items35 = Array.from({ length: 35 }, (_, idx) => ({
  code: `P${String(idx + 1).padStart(5, '0')}`,
  name: `PRODUTO DE TESTE MULTIPAGINA NUMERO ${idx + 1} COM DESCRICAO LONGA`,
  unit: 'UN',
  qty: 1,
  unitPrice: 10.0,
  total: 10.0,
}));
const multiInvoice1 = { ...wmsInvoice, id: 'nf_multi_1', number: '90001', items: items35, itemsCount: 35, totalValue: 350.0, subtotalValue: 350.0, discountValue: 0 };
const multiInvoice2 = { ...wmsInvoice, id: 'nf_multi_2', number: '90002', storeName: 'ATACADAO S.A.', items: [], itemsCount: 0, totalValue: 120.5, subtotalValue: 120.5, discountValue: 0 };
const danfeMulti = generateDanfePdfBase64([multiInvoice1, multiInvoice2], 'danfe_lote');
assert.ok(danfeMulti.pageCount >= 3, `Esperado >= 3 páginas (obteve ${danfeMulti.pageCount})`);
assert.equal(danfeMulti.totalRows, 2);
const multiPdfText = decodeBase64ToLatin1(danfeMulti.base64);
assertValidPdfXref(multiPdfText);
assert.ok(multiPdfText.includes('FOLHA 1 / 2'));
assert.ok(multiPdfText.includes('FOLHA 2 / 2'));
assert.ok(multiPdfText.includes('ATACADAO S.A.'));

// Teste 21: OCR offline de Foto da Nota (ML Kit bounding boxes DANFE A4, cupom 2 linhas, merge multi-foto e NF-e Resumida A...)
const mockKeyBaNfe55 = withValidDv('2926120546872400014955004000723661143824637');
const mockDanfeBlocks = {
  text: '',
  blocks: [
    // Cabeçalho fora de ordem
    { lines: [{ text: 'COMERCIAL DE ALIMENTOS GILMAR', frame: { top: 20, left: 20, width: 250, height: 18 } }] },
    { lines: [{ text: 'CNPJ: 05.468.724/0001-49', frame: { top: 44, left: 20, width: 160, height: 14 } }] },
    { lines: [{ text: 'CHAVE DE ACESSO', frame: { top: 70, left: 20, width: 120, height: 12 } }] },
    { lines: [{ text: mockKeyBaNfe55.replace(/(\d{4})(?=\d)/g, '$1 '), frame: { top: 86, left: 20, width: 320, height: 14 } }] },
    { lines: [{ text: 'DATA DA EMISSAO: 19/12/2026 07:39:57', frame: { top: 112, left: 20, width: 240, height: 14 } }] },
    // Coluna VALOR TOTAL DA NOTA (valor na linha logo abaixo!)
    { lines: [{ text: 'VALOR TOTAL DA NOTA', frame: { top: 140, left: 400, width: 140, height: 12 } }] },
    { lines: [{ text: '2.463,86', frame: { top: 158, left: 430, width: 90, height: 16 } }] },
    // Tabela DANFE onde CADA COLUNA veio em um bloco vertical separado do ML Kit!
    {
      lines: [
        { text: 'AR025071 AGUA M INDAIA C/GAS 500ML', frame: { top: 210, left: 20, width: 200, height: 14 } },
        { text: 'AR065152 CREME FERRERO NUTELLA', frame: { top: 232, left: 20, width: 200, height: 14 } },
        { text: 'AR081970 SUCO YULO CITRICAS', frame: { top: 254, left: 20, width: 200, height: 14 } },
        { text: 'AR045789 PAO INTEGRAL LIMIAR', frame: { top: 276, left: 20, width: 200, height: 14 } },
        { text: 'AR063326 QUEIJO MUSSARELA', frame: { top: 298, left: 20, width: 200, height: 14 } },
      ],
    },
    {
      lines: [
        { text: '22011000 040 5102 UND9', frame: { top: 211, left: 240, width: 110, height: 14 } },
        { text: '18069000 000 5102 CX', frame: { top: 233, left: 240, width: 110, height: 14 } },
        { text: '20099000 000 5102 FD', frame: { top: 255, left: 240, width: 110, height: 14 } },
        { text: '19059090 000 5102 CX', frame: { top: 277, left: 240, width: 110, height: 14 } },
        { text: '04061010 000 5102 KG', frame: { top: 299, left: 240, width: 110, height: 14 } },
      ],
    },
    {
      lines: [
        { text: '36,0000', frame: { top: 210, left: 370, width: 50, height: 14 } },
        { text: '1,0000', frame: { top: 232, left: 370, width: 50, height: 14 } },
        { text: '2,0000', frame: { top: 254, left: 370, width: 50, height: 14 } },
        { text: '10,0000', frame: { top: 276, left: 370, width: 50, height: 14 } },
        { text: '4,0000', frame: { top: 298, left: 370, width: 50, height: 14 } },
      ],
    },
    {
      lines: [
        { text: '1,6900', frame: { top: 210, left: 435, width: 48, height: 14 } },
        { text: '109,0000', frame: { top: 232, left: 435, width: 48, height: 14 } },
        { text: '40,3500', frame: { top: 254, left: 435, width: 48, height: 14 } },
        { text: '6,9900', frame: { top: 276, left: 435, width: 48, height: 14 } },
        { text: '88,9000', frame: { top: 298, left: 435, width: 48, height: 14 } },
      ],
    },
    {
      lines: [
        { text: '60,84', frame: { top: 210, left: 500, width: 45, height: 14 } },
        { text: '109,00', frame: { top: 232, left: 500, width: 45, height: 14 } },
        { text: '80,70', frame: { top: 254, left: 500, width: 45, height: 14 } },
        { text: '69,90', frame: { top: 276, left: 500, width: 45, height: 14 } },
        { text: '355,60', frame: { top: 298, left: 500, width: 45, height: 14 } },
      ],
    },
  ],
};

const reconLines = reconstructOcrLinesFromBlocks(mockDanfeBlocks);
assert.ok(reconLines.some((l) => l.includes('AR025071') && l.includes('UND9') && l.includes('60,84')), 'Bounding-box deve reconstruir linha horizontal completa');
const parsedOcrDanfe = parseInvoiceOcrResult(mockDanfeBlocks);
assert.equal(parsedOcrDanfe.ok, true);
assert.equal(parsedOcrDanfe.storeName, 'COMERCIAL DE ALIMENTOS GILMAR');
assert.equal(parsedOcrDanfe.cnpj, '05.468.724/0001-49');
assert.equal(parsedOcrDanfe.accessKey, mockKeyBaNfe55);
assert.equal(parsedOcrDanfe.issueDate, '19/12/2026');
assert.equal(parsedOcrDanfe.issueTime, '07:39:57');
assert.equal(parsedOcrDanfe.totalValue, 2463.86);
assert.equal(parsedOcrDanfe.items.length, 5, `Esperado 5 itens OCR DANFE, obteve ${parsedOcrDanfe.items.length}`);
assert.equal(parsedOcrDanfe.items[0].code, 'AR025071');
assert.equal(parsedOcrDanfe.items[0].name, 'AGUA M INDAIA C/GAS 500ML');
assert.equal(parsedOcrDanfe.items[0].qty, 36);
assert.equal(parsedOcrDanfe.items[0].unitPrice, 1.69);
assert.equal(parsedOcrDanfe.items[0].total, 60.84);
assert.equal(parsedOcrDanfe.items[4].unit, 'KG');
assert.equal(parsedOcrDanfe.items[4].total, 355.6);

// 21B: Cupom térmico NFC-e 2 linhas
const thermalReceiptText = `
  ATAKAREJO IGUATEMI
  CNPJ: 73.849.952/0001-58
  001 7894900011517 REFRIGERANTE COCA COLA 2L
  2 UN x 8,49  16,98
  002 7891000315507 CAFE PILAO TRADICIONAL 500G
  1 UN x 25,97  25,97
  VALOR A PAGAR R$ 42,95
  Pix
`;
const parsedThermal = parseInvoiceOcrResult(thermalReceiptText);
assert.equal(parsedThermal.ok, true);
assert.equal(parsedThermal.items.length, 2);
assert.equal(parsedThermal.items[0].qty, 2);
assert.equal(parsedThermal.items[0].unitPrice, 8.49);
assert.equal(parsedThermal.items[0].total, 16.98);
assert.equal(parsedThermal.items[1].total, 25.97);
assert.equal(parsedThermal.totalValue, 42.95);
assert.equal(parsedThermal.paymentMethod, 'Pix');

// 21C: Deduplicação multi-foto
const mergedMulti = mergeOcrItems(
  parsedOcrDanfe.items.slice(0, 3),
  [parsedOcrDanfe.items[2], parsedOcrDanfe.items[3], parsedOcrDanfe.items[4]]
);
assert.equal(mergedMulti.length, 5, 'mergeOcrItems deve remover duplicata exata da sobreposição entre fotos');

// 21D: Detecção de NF-e 55 Resumida mascarada (A..., B...) no Portal Nacional
const maskedNfe55Html = `
  <html><body>
    <div>Emitente</div>
    <table><tr><td><label>Nome / Razão Social</label><span class="linha">COMERCIAL DE ALIMENTOS GILMAR</span></td><td><label>CNPJ</label><span class="linha">05.468.724/0001-49</span></td></tr></table>
    <table>
      <thead><tr><th></th><th>Descrição</th><th>Quantidade</th><th>Unid. Com.</th><th>Valor Unit.</th><th>Valor Prod.</th></tr></thead>
      <tbody>
        <tr><td>1</td><td>A...</td><td>1,0000</td><td>CX</td><td>88,600</td><td>88,600</td></tr>
        <tr><td>2</td><td>B...</td><td>2,0000</td><td>FD</td><td>40,350</td><td>80,700</td></tr>
        <tr><td>3</td><td>W...</td><td>1,0000</td><td>DP</td><td>55,000</td><td>55,000</td></tr>
        <tr><td colspan="5">Valor total</td><td>2.463,860</td></tr>
      </tbody>
    </table>
  </body></html>
`;
const parsedMasked = parseSefazNfceHtml(maskedNfe55Html);
assert.equal(parsedMasked.ok, true);
assert.equal(parsedMasked.maskedItems, true);
assert.equal(parsedMasked.storeName, 'COMERCIAL DE ALIMENTOS GILMAR');
assert.equal(parsedMasked.totalValue, 2463.86);
assert.equal(parsedMasked.itemsCount, 3);
assert.equal(parsedMasked.items.length, 0, 'Itens mascarados A.../B... não devem ser salvos como nomes de produto');

// -----------------------------------------------------------------------------
// Teste 22: Exportação JSON avulsa do Estoque (boalista.inventory.v1)
// -----------------------------------------------------------------------------
const {
  INVENTORY_JSON_SCHEMA,
  buildInventoryJsonPayload,
  serializeInventoryJson,
} = loadSrcModule('src/services/excelExportService.js');

const sampleInvForJson = [
  {
    id: 'inv_1',
    barcode: '7894900011517',
    name: 'Refrigerante Coca-Cola 2L',
    brand: 'Coca-Cola',
    quantity: '2L',
    categories: 'Bebidas',
    price: 8.499,
    stockQty: 3,
    lowestSefazPrice: 7.99,
    bestSefazStore: 'Total Atacado',
    bestSefazAddress: 'Av. ACM, Salvador - BA',
    imageUrl: 'https://example.com/coca.png',
    notes: 'Corredor 2',
    createdAt: 1734860000000,
    updatedAt: 1734860100000,
  },
  {
    id: 'inv_2',
    barcode: '7891000315507',
    name: 'Café Pilão 500g',
    brand: 'Pilão',
    quantity: '500g',
    categories: 'Mercearia',
    price: 19.9,
    stockQty: 2,
    lowestSefazPrice: 0,
    createdAt: 1734860000000,
    updatedAt: 1734860200000,
  },
  {
    id: 'inv_3',
    barcode: '7896006711111',
    name: 'Arroz Tio João 5kg',
    categories: 'Mercearia',
    price: 27.5,
    stockQty: 1,
  },
  {
    id: 'inv_4',
    barcode: '',
    name: 'Açúcar Cristal 1kg',
    categories: 'Mercearia',
    price: 4.5,
    stockQty: 4,
  },
];
const jsonPayload = buildInventoryJsonPayload(sampleInvForJson, { updatedAtMs: 1734860500000 });
assert.equal(jsonPayload.schema, INVENTORY_JSON_SCHEMA);
assert.equal(jsonPayload.app, 'BoaLista');
assert.equal(jsonPayload.summary.totalProducts, 4);
assert.equal(jsonPayload.summary.totalUnits, 10);
// 8.50*3 (25.50) + 19.90*2 (39.80) + 27.50*1 (27.50) + 4.50*4 (18.00) = 110.80
assert.equal(jsonPayload.summary.totalValue, 110.8);
assert.equal(jsonPayload.items[0].price, 8.5);
assert.equal(jsonPayload.items[0].totalValue, 25.5);
assert.equal(jsonPayload.items[0].category, 'Bebidas');
assert.equal(jsonPayload.items[1].lowestSefazPrice, null);
assert.equal(jsonPayload.items[3].imageUrl, null);
const serializedJson = serializeInventoryJson(sampleInvForJson, { updatedAtMs: 1734860500000 });
assert.equal(JSON.parse(serializedJson).summary.totalProducts, 4);

// -----------------------------------------------------------------------------
// Teste 23: Exclusão em lote no estoque (itens selecionados e selecionar todos)
// -----------------------------------------------------------------------------
const bulkPartial = removeInventoryItemsByIds(sampleInvForJson, ['inv_2', 'inv_4']);
assert.equal(bulkPartial.deletedCount, 2);
assert.equal(bulkPartial.remainingCount, 2);
assert.deepEqual(
  bulkPartial.inventory.map((i) => i.id),
  ['inv_1', 'inv_3']
);
const bulkAll = removeInventoryItemsByIds(
  sampleInvForJson,
  sampleInvForJson.map((i) => i.id)
);
assert.equal(bulkAll.deletedCount, 4);
assert.equal(bulkAll.remainingCount, 0);
assert.equal(bulkAll.inventory.length, 0);
const bulkEmpty = removeInventoryItemsByIds(sampleInvForJson, []);
assert.equal(bulkEmpty.deletedCount, 0);
assert.equal(bulkEmpty.remainingCount, 4);

// -----------------------------------------------------------------------------
// Teste 24: Importação inteligente de estoque em JSON (atualiza sem duplicar)
// -----------------------------------------------------------------------------
const existingForImport = [
  {
    id: 'inv_1',
    barcode: '7894900011517',
    name: 'COCA COLA 2L',
    sourceName: 'COCA COLA 2L',
    brand: 'Coca-Cola',
    quantity: '2L',
    categories: 'Bebidas',
    price: 8.5,
    stockQty: 3,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: 'inv_2',
    barcode: '',
    name: 'Açúcar Cristal 1kg',
    sourceName: 'Açúcar Cristal 1kg',
    brand: '',
    quantity: '1kg',
    categories: 'Mercearia',
    price: 4.5,
    stockQty: 2,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
  {
    id: 'inv_3',
    barcode: '7891000315507',
    name: 'Café Pilão 500g',
    sourceName: 'Café Pilão 500g',
    brand: 'Pilão',
    quantity: '500g',
    categories: 'Mercearia',
    price: 19.9,
    stockQty: 1,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
];

const incomingJsonPayload = JSON.stringify({
  schema: 'boalista.inventory.v1',
  items: [
    // Mesmo EAN do inv_1: deve atualizar descrição e valores sem duplicar
    {
      barcode: '7894900011517',
      name: 'Refrigerante Coca-Cola Original 2L',
      price: '9,49',
      stockQty: 6,
      notes: 'Promoção atacado',
    },
    // Duplicata dentro do próprio JSON do mesmo EAN: deve apenas atualizar inv_1 de novo
    {
      barcode: '7894900011517',
      name: 'Refrigerante Coca-Cola Original 2L',
      price: 9.79,
      stockQty: 7,
    },
    // Mesmo nome normalizado do inv_2 (que estava sem EAN): atualiza preço e vincula EAN sem duplicar
    {
      barcode: '7896006700011',
      name: 'Acucar Cristal 1kg',
      brand: 'União',
      price: 'R$ 5,20',
      stockQty: 4,
    },
    // Mesmo item inv_3 sem nenhuma alteração: conta como unchanged e não duplica
    {
      barcode: '7891000315507',
      name: 'Café Pilão 500g',
      brand: 'Pilão',
      quantity: '500g',
      category: 'Mercearia',
      price: 19.9,
      stockQty: 1,
    },
    // Item genuinamente novo: deve ser adicionado
    {
      barcode: '7896006711111',
      name: 'Arroz Tio João 5kg',
      brand: 'Tio João',
      quantity: '5kg',
      category: 'Mercearia',
      price: 28.9,
      stockQty: 2,
    },
  ],
});

const smartMerge = mergeImportedInventoryItems(existingForImport, incomingJsonPayload, 1750000000000);
assert.equal(smartMerge.ok, true);
assert.equal(smartMerge.added, 1, 'Apenas 1 item realmente novo deve ser adicionado');
assert.equal(smartMerge.updated, 2, 'inv_1 e inv_2 devem ser atualizados');
assert.equal(smartMerge.unchanged, 1, 'inv_3 não mudou e deve contar como unchanged');
assert.equal(smartMerge.total, 4, 'Não pode haver itens repetidos (3 existentes + 1 novo = 4)');

const mergedCoca = smartMerge.inventory.find((i) => i.id === 'inv_1');
assert.equal(mergedCoca.name, 'Refrigerante Coca-Cola Original 2L');
assert.equal(mergedCoca.sourceName, 'COCA COLA 2L', 'sourceName original preservado');
assert.equal(mergedCoca.price, 9.79);
assert.equal(mergedCoca.stockQty, 7);
assert.equal(mergedCoca.notes, 'Promoção atacado');

const mergedSugar = smartMerge.inventory.find((i) => i.id === 'inv_2');
assert.equal(mergedSugar.barcode, '7896006700011');
assert.equal(mergedSugar.brand, 'União');
assert.equal(mergedSugar.price, 5.2);
assert.equal(mergedSugar.stockQty, 4);

const parsedPlainArr = parseInventoryJsonPayload([{ descricao: 'Sabão em Pó 1kg', ean: '7891150000001', preco: '14,90' }]);
assert.equal(parsedPlainArr.ok, true);
assert.equal(parsedPlainArr.items.length, 1);

const parsedInvalid = parseInventoryJsonPayload('{json_quebrado');
assert.equal(parsedInvalid.ok, false);

// -----------------------------------------------------------------------------
// Teste 25: OCR de Notas Fiscais — layouts reais difíceis (2 linhas sem x, ponto em 1.000, UN., sem UN)
// -----------------------------------------------------------------------------
const trickyOcrText = [
  'ATAKAREJO DISTRIBUIDOR DE ALIMENTOS LTDA',
  'CNPJ: 73.849.952/0001-58',
  'DATA DA EMISSAO: 22/12/2026 14:30',
  // Caso A: DANFE 2 linhas onde descrição está acima e colunas fiscais + unidade + valores abaixo (sem "x")
  '001 7894900011517 REFRIGERANTE COCA COLA PET 2L',
  '22021000 060 5405 UN. 2.000 8,49 16,98',
  // Caso B: Cupom NFC-e rotulado (Qtde. / Vl. Unit. / Vl. Total)
  '002 CAFE PILAO TORRADO 500G',
  'Qtde.: 1.000 UN Vl. Unit.: 19,90 Vl. Total: 19,90',
  // Caso C: Linha única com multiplicador explícito "x" e unidade colada
  '003 LEITE INTEGRAL ITALAC 1L 3UN x 5,49 16,47',
  // Caso D: Linha DANFE onde o OCR distorceu/omitiu a coluna UN, mas a matemática qty*unit=total bate
  '004 ARROZ TIO JOAO 5KG 10063021 000 5102 2,00 25,00 50,00',
  'VALOR TOTAL DA NOTA R$ 103,35',
].join('\n');

const trickyParsed = parseInvoiceOcrResult(trickyOcrText);
assert.equal(trickyParsed.ok, true);
assert.equal(trickyParsed.items.length, 4, 'Deve extrair todos os 4 itens de layouts OCR difíceis');
assert.equal(trickyParsed.items[0].qty, 2, '1.000/2.000 com ponto de OCR deve ser interpretado como 2 e não 2000');
assert.equal(trickyParsed.items[0].total, 16.98);
assert.equal(trickyParsed.items[1].qty, 1);
assert.equal(trickyParsed.items[1].total, 19.9);
assert.equal(trickyParsed.items[2].qty, 3);
assert.equal(trickyParsed.items[2].total, 16.47);
assert.equal(trickyParsed.items[3].qty, 2);
assert.equal(trickyParsed.items[3].total, 50);
assert.equal(trickyParsed.totalValue, 103.35);

console.log('ALL VERIFICATION CHECKS PASSED:', {
  apkProducts: meta.totalApkProducts,
  apkCategories: meta.totalApkCategories,
  vtexProviders: RETAIL_PROVIDERS.length,
  flyerRetailers: FLYER_RETAILERS.length,
  baProviders,
  salvadorDealsCount: dealsSalvador.length,
  couponsCount: couponsSalvador.length,
  invoiceExcelSheets: wbRead.SheetNames,
  inventoryExcelSheets: wbInvRead.SheetNames,
  sefazBaLowestSample: agg.minPrice,
});
