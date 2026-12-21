/**
 * Migração idempotente (v2 -> v3) do Estoque e Catálogo Customizado BoaLista.
 *
 * - Corrige nomes truncados/abreviados dos 78 produtos conferidos (inclusive por foto de etiqueta).
 * - Preserva o nome antigo em `sourceName` (imutável, para auditoria).
 * - Recalcula `normName` em `customProducts` a partir de `name`.
 * - Corrige preço zero (EAN 7897200101957 -> R$ 16,99) e barcode vazio ("Whisky Old Eight" -> 7896010006322).
 * - Extrai/limpa `brand`, `quantity` e `categories` sem tocar em lojas, preços SEFAZ, cupons ou notas.
 */

import {
  normalizeText,
  syncCatalogAndListsWithInventoryItem,
} from './catalogEngine';
import {
  extractQuantityFromText,
  cleanBrandLabel,
  inferBrandFromProductName,
  cleanCategoryLabel,
} from '../utils/productNameUtils';

export const VERIFIED_INVENTORY_CORRECTIONS = [
  { ean: '5000267014074', legacyName: 'RED LABEL WHISKY 750ML', correctedName: 'WHISKY RED LABEL 750ML', correctedPrice: 94.99 },
  { ean: '7896010006322', legacyName: 'Whisky Old Eight', correctedName: 'WHISKY OLD EIGHT 900ML', correctedPrice: 49.99 },
  { ean: '7897736409046', legacyName: 'WHISKY BLACK FIRE 1L', correctedName: 'WHISKY BLACK FIRE 1L', correctedPrice: 21.99 },
  { ean: '5000281004020', legacyName: 'WHISKY OLD PARR 1L', correctedName: 'WHISKY OLD PARR 1L', correctedPrice: 236.69 },
  { ean: '50196081', legacyName: 'JAMES BUCHANAN&CO. WHISKY BLACK WHITE 1L', correctedName: 'WHISKY BLACK WHITE 1L', correctedPrice: 79.99 },
  { ean: '5000265001335', legacyName: 'WHISKY WHITE HORSE 1L', correctedName: 'WHISKY WHITE HORSE 1L', correctedPrice: 99.99 },
  { ean: '7896072911138', legacyName: 'VERMOUTH BCO CORTEZANO 900ML', correctedName: 'VERMUTE BRANCO CORTEZANO 900ML', correctedPrice: 20.99 },
  { ean: '7896010006315', legacyName: 'BEB ALC CAMPARI MILANO 1860 998ML', correctedName: 'BEBIDA ALCOOLICA CAMPARI 998ML', correctedPrice: 71.99 },
  { ean: '7896022610005', legacyName: 'CONHAQUE ALCATRAO S', correctedName: 'CONHAQUE ALCATRAO SAO JOAO DA BARRA 900ML', correctedPrice: 28.99 },
  { ean: '7896002111911', legacyName: 'CONHAQUE DOMUS 900ML', correctedName: 'CONHAQUE DOMUS 900ML', correctedPrice: 18.99 },
  { ean: '7896010006360', legacyName: 'CONHAQUE DREHER 900ML', correctedName: 'CONHAQUE DREHER 900ML', correctedPrice: 24.99 },
  { ean: '7896010004007', legacyName: 'VODKA SKYY 980 ML', correctedName: 'VODKA SKYY 980ML', correctedPrice: 39.99 },
  { ean: '7312040017034', legacyName: 'ABSOLUT, THE ABSOLUT COMPANY AKTIEBOLAG BEB VODKA ABSOLUT 1L 1 L', correctedName: 'VODKA ABSOLUT 1L', correctedPrice: 69.99 },
  { ean: '7891125160457', legacyName: 'VODKA NATASHA 900ML', correctedName: 'VODKA NATASHA 900ML', correctedPrice: 20.99 },
  { ean: '7891125160471', legacyName: 'BEB VODKA NAT MARACU 900', correctedName: 'VODKA NATASHA MARACUJA 900ML', correctedPrice: 19.99 },
  { ean: '7891125160495', legacyName: 'BEB VODKA NAT FRUVE 900', correctedName: 'VODKA NATASHA FRUTAS VERMELHAS 900ML', correctedPrice: 19.99 },
  { ean: '7896685200865', legacyName: 'GIN GINTUDO 1L', correctedName: 'GIN GINTUDO 1L', correctedPrice: 23.79 },
  { ean: '7897736407271', legacyName: 'VODKA NINNOFF LIMAO 900ML', correctedName: 'VODKA NINNOFF LIMAO 900ML', correctedPrice: 10.00 },
  { ean: '7898012860537', legacyName: 'VODKA SLOVA 970ML', correctedName: 'VODKA SLOVA 970ML', correctedPrice: 15.49 },
  { ean: '7896607100174', legacyName: 'AGUARDENTE DE CANA ADOÇADA PITÚ GARRAFA 965ML', correctedName: 'AGUARDENTE CANA ADOCADA PITU 965ML', correctedPrice: 13.99 },
  { ean: '7896486100012', legacyName: 'JURUBEBA LEAO DO NORTE 600ML', correctedName: 'JURUBEBA LEAO DO NORTE 600ML', correctedPrice: 16.99 },
  { ean: '7896072911145', legacyName: 'SIDRA CERESER 660 ML', correctedName: 'SIDRA CERESER 660ML', correctedPrice: 17.99 },
  { ean: '7898638064951', legacyName: 'ESPUMANTE AMARE BRANCO MOSCATEL 750ML', correctedName: 'ESPUMANTE AMARE BRANCO MOSCATEL 750ML', correctedPrice: 37.99 },
  { ean: '7898638064975', legacyName: 'ESPUMANTE ROSE AMARE 750ML VD MOSCA', correctedName: 'ESPUMANTE AMARE ROSE MOSCATEL 750ML', correctedPrice: 37.99 },
  { ean: '7897200101940', legacyName: 'VINHO CATAF pessego 750ML UN', correctedName: 'COOLER CATAFESTA PESSEGO 750ML', correctedPrice: 16.99 },
  { ean: '7897200101957', legacyName: 'COOLER CATAF 750ML UN', correctedName: 'COOLER CATAFESTA MORANGO 750ML', correctedPrice: 16.99 },
  { ean: '7896010001655', legacyName: 'VINHO LIEBFRAULMILCH BRANCO MEIO SECO VD 750ML', correctedName: 'VINHO LIEBFRAUMILCH BRANCO MEIO SECO 750ML', correctedPrice: 24.99 },
  { ean: '7898954581064', legacyName: 'VINHO VALLE', correctedName: 'VINHO VALLE TINTO SUAVE 750ML', correctedPrice: 18.99 },
  { ean: '7898638061707', legacyName: 'VINHO TTO AMARE SUAVE 750ML', correctedName: 'VINHO TINTO AMARE SUAVE 750ML', correctedPrice: 16.99 },
  { ean: '7896780902466', legacyName: 'VINHO CANCAO TINTO SUAVE 1L', correctedName: 'VINHO CANCAO TINTO SUAVE 1L', correctedPrice: 22.49 },
  { ean: '7896855901417', legacyName: 'VINHO PERGOLA TINTO SUAVE 750ML', correctedName: 'VINHO PERGOLA TINTO SUAVE 750ML', correctedPrice: 25.99 },
  { ean: '7896072902921', legacyName: 'VINHO SUAVE DOM BOSCO 75', correctedName: 'VINHO SUAVE DOM BOSCO 750ML', correctedPrice: 15.99 },
  { ean: '7896741687227', legacyName: 'VINHO TINTO SUAVE RANDON 750ML', correctedName: 'VINHO TINTO SUAVE RANDON 750ML', correctedPrice: 16.99 },
  { ean: '7898936021038', legacyName: 'VINHO TINTO BARAO NORTE 1L BORDO SVE', correctedName: 'VINHO TINTO BARAO DO NORTE 1L BORDO SUAVE', correctedPrice: 23.99 },
  { ean: '7896741693341', legacyName: 'COQ SANGUE DO VALE 880ML PET', correctedName: 'COQUETEL SANGUE DO VALE 880ML PET', correctedPrice: 6.99 },
  { ean: '631430603846', legacyName: 'COQUETEL REGIONE 610ML', correctedName: 'COQUETEL REGIONE 610ML', correctedPrice: 5.99 },
  { ean: '7896685201077', legacyName: 'CACHACA CANELINHA DA ROCHA 275ML', correctedName: 'CACHACA CANELINHA DA ROCHA 275ML', correctedPrice: 4.99 },
  { ean: '7897736409749', legacyName: 'BEB ICE PERESTROIKA 1L LIM', correctedName: 'BEBIDA ICE PERESTROIKA LIMAO 1L', correctedPrice: 8.99 },
  { ean: '7894900593709', legacyName: 'SUCO DEL VALLE KAPO 200ML UVA', correctedName: 'SUCO DEL VALLE KAPO UVA 200ML', correctedPrice: 2.79 },
  { ean: '7894900650044', legacyName: 'DEL VALLE KAPO CAJU 200ML', correctedName: 'SUCO DEL VALLE KAPO CAJU 200ML', correctedPrice: 2.79 },
  { ean: '7894900573701', legacyName: 'DEL VALLE KAPO MARACUJA 200ML', correctedName: 'SUCO DEL VALLE KAPO MARACUJA 200ML', correctedPrice: 2.79 },
  { ean: '7894900583700', legacyName: 'SUCO MORANGO DEL VALLE KAPO CAIXA 200ML', correctedName: 'SUCO DEL VALLE KAPO MORANGO 200ML', correctedPrice: 2.79 },
  { ean: '7894900563702', legacyName: 'SUCO DEL VALLE KAPO LARANJA 200ML', correctedName: 'SUCO DEL VALLE KAPO LARANJA 200ML', correctedPrice: 2.79 },
  { ean: '7898378180027', legacyName: 'MARATA SUCO DE UVA 1L', correctedName: 'SUCO MARATA UVA 1L', correctedPrice: 6.59 },
  { ean: '7898378180041', legacyName: 'MARATÁ NECTAR MISTO MARATA SABOR GOIABA TP 1L', correctedName: 'SUCO MARATA GOIABA 1L', correctedPrice: 6.59 },
  { ean: '7898378180072', legacyName: 'SUCO NECTAR MARATA MARACUJA 1L', correctedName: 'SUCO MARATA MARACUJA 1L', correctedPrice: 6.59 },
  { ean: '7898378180034', legacyName: 'SUCO MANGA MARATA 1L', correctedName: 'SUCO MARATA MANGA 1L', correctedPrice: 6.59 },
  { ean: '7898378180812', legacyName: 'MARATA SUCO DE UMBU 1L', correctedName: 'SUCO MARATA UMBU 1L', correctedPrice: 6.59 },
  { ean: '7898378180751', legacyName: 'MARATA SUCO DE ACEROLA 1L', correctedName: 'SUCO MARATA ACEROLA 1L', correctedPrice: 6.59 },
  { ean: '7898378180768', legacyName: 'SUCO MARATA TP 1L ABACAXI', correctedName: 'SUCO MARATA ABACAXI 1L', correctedPrice: 6.59 },
  { ean: '7898378180065', legacyName: 'SUCO MARATA NECTAR PESSEGO TP 1L', correctedName: 'SUCO MARATA PESSEGO 1L', correctedPrice: 6.59 },
  { ean: '7898378180447', legacyName: 'SUCO MARATA NECTAR MARAC 200ML', correctedName: 'SUCO MARATA NECTAR MARACUJA 200ML', correctedPrice: 2.00 },
  { ean: '7898378180157', legacyName: 'MARATÁ SUCO MARATA MANGA 200ML', correctedName: 'SUCO MARATA MANGA 200ML', correctedPrice: 2.00 },
  { ean: '7898378180164', legacyName: 'SUCO MARATA GOIABA 200ML', correctedName: 'SUCO MARATA GOIABA 200ML', correctedPrice: 2.00 },
  { ean: '7898378180140', legacyName: 'MARATÁ SUCO MARATA 200ML NATURAL UVA', correctedName: 'SUCO MARATA UVA 200ML', correctedPrice: 2.00 },
  { ean: '7891000359822', legacyName: 'NESCAU FATOR CRESCER 180ML 60', correctedName: 'BEBIDA LACTEA NESCAU 180ML', correctedPrice: 2.50 },
  { ean: '7894321722016', legacyName: 'ACHOCOLATADO TODDYNHO 200ML 200 ML', correctedName: 'ACHOCOLATADO TODDYNHO 200ML', correctedPrice: 2.50 },
  { ean: '7896051111863', legacyName: 'BEB LAC ITAMBE KIDS 200ML MOR', correctedName: 'BEBIDA LACTEA ITAMBE KIDS MORANGO 200ML', correctedPrice: 2.25 },
  { ean: '7898215151807', legacyName: 'PIRACANJUBA PIRA KIDS BEBIDA LACTEA PIRAKIDS CHOCOLATE 200ML', correctedName: 'BEBIDA LACTEA PIRAKIDS CHOCOLATE 200ML', correctedPrice: 1.69 },
  { ean: '7898403780499', legacyName: 'ACHOCOLATADO LIQUIDO BETÂNIA 200 ML 200G', correctedName: 'ACHOCOLATADO BETANIA 200ML', correctedPrice: 1.99 },
  { ean: '7898755200522', legacyName: 'CHANDELLE BEB LAC CHAN DELLE 200', correctedName: 'BEBIDA LACTEA CHANDELLE 200ML', correctedPrice: 2.75 },
  { ean: '7898219121011', legacyName: 'RESFRECO PRONTU MARACUJA 500G', correctedName: 'REFRESCO EM PO PRONTU MARACUJA 500G', correctedPrice: 6.79 },
  { ean: '7898219121059', legacyName: 'REFRESCO LARANJA PRONTU 500G', correctedName: 'REFRESCO EM PO PRONTU LARANJA 500G', correctedPrice: 6.79 },
  { ean: '7898219120991', legacyName: 'REFRESCO PRONTU 500G ABACAXI 5LITROS', correctedName: 'REFRESCO EM PO PRONTU ABACAXI 500G', correctedPrice: 6.79 },
  { ean: '7898219121035', legacyName: 'REFRESCO PRONTU UVA 500G', correctedName: 'REFRESCO EM PO PRONTU UVA 500G', correctedPrice: 6.79 },
  { ean: '7898949352815', legacyName: 'BEB C SUCO DE FRUT YULO FRUT CITRICAS 1', correctedName: 'SUCO YULO VITA FRUTAS CITRICAS 1L', correctedPrice: 6.99 },
  { ean: '7898949352709', legacyName: 'SUCO YULO VITA', correctedName: 'SUCO YULO VITA FRUTAS CITRICAS 400ML', correctedPrice: 3.00 },
  { ean: '7898949352969', legacyName: 'SUCO YULO 200ML CITRICO', correctedName: 'SUCO YULO VITA FRUTAS CITRICAS 200ML', correctedPrice: 2.00 },
  { ean: '095188878794', legacyName: 'BEB MISTA TAMPICO 250ML UVA', correctedName: 'BEBIDA MISTA TAMPICO UVA 250ML', correctedPrice: 2.25 },
  { ean: '7897724040107', legacyName: 'BEB MISTA GOLITO UVA 250ML', correctedName: 'BEBIDA MISTA GOLITO UVA 250ML', correctedPrice: 1.50 },
  { ean: '7897724020505', legacyName: 'BEB MISTA GOLITOS F CITRICAS 250ML', correctedName: 'BEBIDA MISTA GOLITO FRUTAS CITRICAS 250ML', correctedPrice: 1.50 },
  { ean: '095188872501', legacyName: 'BEB MISTA TAMPICO F.CITR 250ML', correctedName: 'BEBIDA MISTA TAMPICO FRUTAS CITRICAS 250ML', correctedPrice: 2.25 },
  { ean: '7898936021113', legacyName: 'ENERGETICO DRINK 3G 600ML', correctedName: 'ENERGETICO 3G 600ML', correctedPrice: 4.49 },
  { ean: '7898936021151', legacyName: 'ENERGETICO DRINK 3G MELANCIA 280ML', correctedName: 'ENERGETICO 3G MELANCIA 280ML', correctedPrice: 3.50 },
  { ean: '7898936021076', legacyName: 'ENERGY DRINK 3G TRAD 280ML', correctedName: 'ENERGETICO 3G TRADICIONAL 280ML', correctedPrice: 3.50 },
  { ean: '7898936021144', legacyName: 'ENERGETICO DRINK 3G 280ML MACA VERDE', correctedName: 'ENERGETICO 3G MACA VERDE 280ML', correctedPrice: 3.50 },
  { ean: '7898936021205', legacyName: 'ENERGY DRINK 3G LIM E CO 2', correctedName: 'ENERGETICO 3G LIMAO COCO 280ML', correctedPrice: 3.50 },
  { ean: '7898949352785', legacyName: 'BEB ENE ENERUP PET 250', correctedName: 'ENERGETICO ENERUP PET 250ML', correctedPrice: 4.50 },
];

const CORRECTION_BY_EAN = new Map();
const CORRECTION_BY_NORM_NAME = new Map();
for (const entry of VERIFIED_INVENTORY_CORRECTIONS) {
  const ean = String(entry.ean || '').replace(/\D/g, '');
  CORRECTION_BY_EAN.set(ean, entry);
  CORRECTION_BY_NORM_NAME.set(normalizeText(entry.legacyName), entry);
  CORRECTION_BY_NORM_NAME.set(normalizeText(entry.correctedName), entry);
}

/**
 * Executa a migração idempotente no estado completo do app.
 * Não modifica `stores`, `prices`, `coupons`, `invoices`, `purchases`, `comments`, `history` ou `settings`.
 */
export function migrateAppStateInventory(state, now = Date.now()) {
  const srcInventory = Array.isArray(state?.inventory) ? state.inventory : [];
  let customProducts = Array.isArray(state?.customProducts) ? [...state.customProducts] : [];
  let shoplists = Array.isArray(state?.shoplists) ? [...state.shoplists] : [];

  const changes = [];
  let namesCorrected = 0;
  let pricesFixed = 0;
  let barcodesFilled = 0;
  let brandsFilled = 0;
  let quantitiesFilled = 0;
  let customProductsSynced = 0;

  const nextInventory = srcInventory.map((item) => {
    const prevBarcode = String(item?.barcode || '').replace(/\D/g, '');
    const prevName = String(item?.name || '').trim();
    const prevPrice = Number(item?.price) || 0;
    const prevBrand = String(item?.brand || '').trim();
    const prevQty = String(item?.quantity || '').trim();
    const prevCat = String(item?.categories || '').trim();

    let match = prevBarcode ? CORRECTION_BY_EAN.get(prevBarcode) || null : null;
    if (!match && !prevBarcode && prevName) {
      match = CORRECTION_BY_NORM_NAME.get(normalizeText(prevName)) || null;
    }

    const fieldsChanged = [];
    const nextItem = { ...item };

    // 1. Garante sourceName imutável preservando o texto original da fonte
    if (!nextItem.sourceName && prevName) {
      nextItem.sourceName = prevName;
      fieldsChanged.push('sourceName');
    }

    // 2. Aplica correção conferida da tabela dos 78 produtos
    if (match) {
      if (!prevBarcode && match.ean) {
        nextItem.barcode = match.ean;
        barcodesFilled += 1;
        fieldsChanged.push('barcode');
      }
      if (prevName !== match.correctedName) {
        nextItem.name = match.correctedName;
        namesCorrected += 1;
        fieldsChanged.push('name');
      }
      if (Math.abs(prevPrice - match.correctedPrice) > 0.001) {
        nextItem.price = Number(match.correctedPrice.toFixed(2));
        pricesFixed += 1;
        fieldsChanged.push('price');
      }
      if (nextItem.nameEditedByUser !== true) {
        nextItem.nameEditedByUser = true;
        fieldsChanged.push('nameEditedByUser');
      }
      if (nextItem.nameSource !== 'migration_verified') {
        nextItem.nameSource = 'migration_verified';
        fieldsChanged.push('nameSource');
      }
      if (nextItem.needsNameReview !== false) {
        nextItem.needsNameReview = false;
        fieldsChanged.push('needsNameReview');
      }
    }

    // 3. Higieniza/preenche marca, volume e categoria a partir do nome corrigido
    const effectiveName = String(nextItem.name || prevName);
    const cleanedExistingBrand = cleanBrandLabel(prevBrand);
    const inferredBrand = inferBrandFromProductName(effectiveName);
    const targetBrand =
      match
        ? (inferredBrand || cleanedExistingBrand)
        : (cleanedExistingBrand || inferredBrand);
    if (targetBrand && targetBrand !== prevBrand) {
      nextItem.brand = targetBrand;
      if (!prevBrand) brandsFilled += 1;
      fieldsChanged.push('brand');
    }

    const extractedQty = extractQuantityFromText(effectiveName);
    const existingValidQty = extractQuantityFromText(prevQty);
    const targetQty = match
      ? (extractedQty || existingValidQty)
      : (existingValidQty || extractedQty);
    if (targetQty && targetQty !== prevQty) {
      nextItem.quantity = targetQty;
      if (!prevQty) quantitiesFilled += 1;
      fieldsChanged.push('quantity');
    }

    const cleanedCat = cleanCategoryLabel(prevCat);
    if (cleanedCat && cleanedCat !== prevCat && (prevCat.includes('en:') || /boissons|grape nectars|uht milk/i.test(prevCat))) {
      nextItem.categories = cleanedCat;
      fieldsChanged.push('categories');
    }

    if (fieldsChanged.length > 0) {
      nextItem.updatedAt = now;
      changes.push({
        ean: nextItem.barcode || prevBarcode || '',
        beforeName: prevName,
        afterName: nextItem.name,
        beforePrice: prevPrice,
        afterPrice: Number(nextItem.price) || 0,
        beforeBarcode: prevBarcode,
        afterBarcode: nextItem.barcode || '',
        fieldsChanged,
      });
    }

    // 4. Sincroniza inventory -> customProducts (fonte única por EAN) -> shoplists
    if (nextItem.barcode) {
      const syncRes = syncCatalogAndListsWithInventoryItem(
        { ...state, customProducts, shoplists },
        nextItem,
        prevBarcode
      );
      if (syncRes.synced) {
        customProducts = syncRes.customProducts;
        shoplists = syncRes.shoplists;
        customProductsSynced += 1;
      }
    }

    return nextItem;
  });

  // 5. Recalcula normName em todos os customProducts restantes (evita normName velho/truncado)
  const normalizedCustomProducts = customProducts.map((cp) => {
    const expectedNorm = normalizeText(cp.name);
    if (cp.normName !== expectedNorm || (!cp.sourceName && cp.name)) {
      customProductsSynced += 1;
      return {
        ...cp,
        sourceName: cp.sourceName || cp.name,
        normName: expectedNorm,
      };
    }
    return cp;
  });

  const nextState = {
    ...state,
    version: Math.max(Number(state?.version) || 2, 3),
    inventory: nextInventory,
    customProducts: normalizedCustomProducts,
    shoplists,
  };

  const report = {
    totalInventory: nextInventory.length,
    totalChanged: changes.length,
    namesCorrected,
    pricesFixed,
    barcodesFilled,
    brandsFilled,
    quantitiesFilled,
    customProductsSynced,
    changes,
  };

  return { state: nextState, report };
}
