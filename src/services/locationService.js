/**
 * Serviço de localização real do usuário (GPS + CEP BrasilAPI + descoberta de supermercados locais OpenStreetMap).
 */

const STATE_NAME_TO_UF = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function cityToSlug(city) {
  const raw = String(city || '').split(' - ')[0];
  return stripAccents(raw)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeBrazilianState(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (raw.length === 2) return raw.toUpperCase();
  const norm = stripAccents(raw);
  return STATE_NAME_TO_UF[norm] || raw.slice(0, 2).toUpperCase();
}

/**
 * Calcula distância geodésica em metros usando a fórmula de Haversine.
 */
export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return null;
  }
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Classifica o nome de um supermercado na bandeira correta de STORE_GROUPS.
 */
export function inferStoreGroupId(name) {
  const n = stripAccents(name);
  if (!n) return 'outras';
  if (n.includes('assai')) return 'assai';
  if (n.includes('atakarejo')) return 'atakarejo';
  if (n.includes('total atacado') || n.includes('atacado total')) return 'total_atacado';
  if (n.includes('atacadao')) return 'atacadao';
  if (n.includes('redemix') || n.includes('rede mix')) return 'redemix';
  if (n.includes('novo mix') || n.includes('novomix')) return 'novo_mix';
  if (n.includes('perini')) return 'perini';
  if (n.includes('bompreco') || n.includes('bom preco')) return 'bompreco';
  if (n.includes('gbarbosa') || n.includes('g barbosa')) return 'gbarbosa';
  if (n.includes('mercantil')) return 'mercantil';
  if (n.includes('hiperideal') || n.includes('hiper ideal')) return 'hiperideal';
  if (n.includes('mateus')) return 'mix_mateus';
  if (n.includes("sam's") || n.includes('sams club')) return 'sams_club';
  if (n.includes('carrefour')) return 'carrefour';
  if (n.includes('pao de acucar')) return 'pao_de_acucar';
  if (n.includes('extra')) return 'extra';
  if (n.includes('dia ') || n === 'dia' || n.includes('supermercado dia')) return 'dia';
  if (n.includes('savegnago')) return 'savegnago';
  if (n.includes('covabra')) return 'covabra';
  if (n.includes('pague menos')) return 'pague_menos';
  if (n.includes('oba hortifruti')) return 'oba';
  if (n.includes('mambo')) return 'mambo';
  if (n.includes('prezunic')) return 'prezunic';
  if (n.includes('super nosso')) return 'super_nosso';
  if (n.includes('bretas')) return 'bretas';
  if (n.includes('bistek')) return 'bistek';
  if (n.includes('angeloni')) return 'angeloni';
  if (n.includes('giassi')) return 'giassi';
  if (n.includes('fort atacadista') || n.includes('supermercado fort')) return 'fort';
  if (n.includes('guanabara')) return 'guanabara';
  if (n.includes('supermercados bh') || n.includes(' bh ')) return 'bh';
  if (n.includes('rede economia')) return 'rede_economia';
  if (n.includes('princesa')) return 'princesa';
  if (n.includes('amazon')) return 'amazon';
  if (n.includes('magazine luiza') || n.includes('magalu')) return 'magalu';
  if (n.includes('casas bahia')) return 'casas_bahia';
  if (n.includes('americanas')) return 'americanas';
  if (n.includes('mercado livre') || n.includes('mercadolivre')) return 'mercadolivre';
  if (n.includes('muffato')) return 'super_muffato';
  if (n.includes('festval')) return 'festval';
  if (n.includes('buscape') || n.includes('zoom')) return 'buscape_zoom';
  return 'outras';
}

async function fetchJsonTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'BoaListaApp/2.2.0',
      },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consulta CEP brasileiro via BrasilAPI v2 (com coordenadas GPS) ou fallback ViaCEP.
 */
export async function lookupLocationByCEP(rawCep) {
  const cep = String(rawCep || '').replace(/\D/g, '');
  if (cep.length !== 8) {
    return { ok: false, error: 'Informe um CEP válido com 8 dígitos.' };
  }

  try {
    const data = await fetchJsonTimeout(`https://brasilapi.com.br/api/cep/v2/${cep}`, 7500);
    let lat = parseFloat(data?.location?.coordinates?.latitude);
    let lon = parseFloat(data?.location?.coordinates?.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      try {
        const nom = await fetchJsonTimeout(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
            `${data.city}, ${data.state}, Brazil`
          )}&format=json&limit=1`,
          6000
        );
        if (Array.isArray(nom) && nom[0]) {
          lat = parseFloat(nom[0].lat);
          lon = parseFloat(nom[0].lon);
        }
      } catch (e) {}
    }

    return {
      ok: true,
      location: {
        city: data.city,
        state: normalizeBrazilianState(data.state),
        neighborhood: data.neighborhood || '',
        postalCode: cep,
        latitude: Number.isFinite(lat) ? lat : null,
        longitude: Number.isFinite(lon) ? lon : null,
        source: 'cep',
        updatedAt: Date.now(),
      },
    };
  } catch (err) {
    try {
      const via = await fetchJsonTimeout(`https://viacep.com.br/ws/${cep}/json/`, 6500);
      if (via && !via.erro) {
        return {
          ok: true,
          location: {
            city: via.localidade,
            state: normalizeBrazilianState(via.uf),
            neighborhood: via.bairro || '',
            postalCode: cep,
            latitude: null,
            longitude: null,
            source: 'cep',
            updatedAt: Date.now(),
          },
        };
      }
    } catch (e2) {}
    return { ok: false, error: 'CEP não encontrado ou dispositivo sem internet.' };
  }
}

/**
 * Detecta a localização real do celular via GPS (expo-location) + geocodificação reversa.
 */
export async function detectUserLocationGPS() {
  let Location;
  try {
    Location = require('expo-location');
  } catch (e) {
    return { ok: false, error: 'Módulo de localização indisponível.' };
  }

  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return { ok: false, error: 'Permissão de localização negada. Use a busca por CEP.' };
    }

    let pos = await Location.getLastKnownPositionAsync({});
    if (!pos) {
      pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
    }

    const lat = pos?.coords?.latitude;
    const lon = pos?.coords?.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { ok: false, error: 'Não foi possível ler as coordenadas GPS.' };
    }

    let city = '';
    let state = '';
    let postalCode = '';
    let neighborhood = '';

    try {
      const rev = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lon });
      if (Array.isArray(rev) && rev[0]) {
        const g = rev[0];
        city = g.city || g.subregion || '';
        state = normalizeBrazilianState(g.region);
        postalCode = String(g.postalCode || '').replace(/\D/g, '');
        neighborhood = g.district || g.street || '';
      }
    } catch (e) {}

    // Fallback Nominatim se o reverse geocode nativo não retornar cidade/CEP
    if (!city || !state) {
      try {
        const nomRev = await fetchJsonTimeout(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&addressdetails=1`,
          7000
        );
        const addr = nomRev?.address || {};
        city = city || addr.city || addr.town || addr.municipality || addr.village || '';
        state = state || normalizeBrazilianState(addr.state || addr['ISO3166-2-lvl4']?.split('-')?.[1]);
        postalCode = postalCode || String(addr.postcode || '').replace(/\D/g, '');
        neighborhood = neighborhood || addr.suburb || addr.neighbourhood || '';
      } catch (e) {}
    }

    if (!city) {
      return { ok: false, error: 'GPS lido, mas sem internet para identificar o nome da cidade. Informe seu CEP.' };
    }

    return {
      ok: true,
      location: {
        city,
        state,
        neighborhood,
        postalCode,
        latitude: lat,
        longitude: lon,
        source: 'gps',
        updatedAt: Date.now(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Falha ao obter GPS. Informe seu CEP manualmente.',
    };
  }
}

/**
 * Descobre supermercados e atacarejos reais na cidade do usuário via OpenStreetMap Nominatim.
 */
export async function discoverNearbySupermarkets(userLocation) {
  const city = String(userLocation?.city || '').trim();
  const state = normalizeBrazilianState(userLocation?.state || '');
  const uLat = userLocation?.latitude;
  const uLon = userLocation?.longitude;

  if (!city) {
    return { ok: false, stores: [], error: 'Defina primeiro sua cidade via GPS ou CEP.' };
  }

  const queries = [
    `supermercado ${city} ${state} Brazil`,
    `atacadista ${city} ${state} Brazil`,
    `Assai Atakarejo Atacadao Total Atacado ${city} ${state} Brazil`,
  ];

  const foundMap = new Map();

  for (const q of queries) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
        q
      )}&format=json&limit=12&addressdetails=1`;
      const arr = await fetchJsonTimeout(url, 7500);
      if (!Array.isArray(arr)) continue;

      for (const item of arr) {
        const rawName = String(item.name || item.display_name?.split(',')?.[0] || '').trim();
        if (!rawName || rawName.length < 3) continue;

        const addr = item.address || {};
        const itemCity = addr.city || addr.town || addr.municipality || city;
        const itemState = normalizeBrazilianState(addr.state) || state;
        const lat = parseFloat(item.lat);
        const lon = parseFloat(item.lon);
        const dist =
          Number.isFinite(uLat) && Number.isFinite(uLon) && Number.isFinite(lat) && Number.isFinite(lon)
            ? haversineMeters(uLat, uLon, lat, lon)
            : null;

        const groupId = inferStoreGroupId(rawName);
        const key = `${stripAccents(rawName)}_${stripAccents(itemCity)}`;
        if (!foundMap.has(key)) {
          const branch =
            addr.suburb ||
            addr.neighbourhood ||
            addr.road ||
            itemCity;
          foundMap.set(key, {
            groupId,
            customGroupName: rawName,
            branchName: String(branch).slice(0, 42),
            street: [addr.road, addr.house_number].filter(Boolean).join(', '),
            neighborhood: addr.suburb || addr.neighbourhood || '',
            city: itemCity,
            state: itemState,
            latitude: Number.isFinite(lat) ? lat : null,
            longitude: Number.isFinite(lon) ? lon : null,
            distanceMeters: dist,
            isOnline: false,
          });
        }
      }
    } catch (e) {
      // ignora erro isolado de uma consulta
    }
  }

  const stores = Array.from(foundMap.values()).sort(
    (a, b) => (a.distanceMeters ?? 9999999) - (b.distanceMeters ?? 9999999)
  );

  return {
    ok: stores.length > 0,
    stores,
    error: stores.length === 0 ? 'Nenhum mercado retornado pelo OpenStreetMap agora.' : null,
  };
}

const GENERIC_ADDRESS_PLACEHOLDERS = new Set([
  'nota fiscal sefaz-ba',
  'cotacao online regionalizada',
  'nao informado',
  'loja online',
]);

function isGenericPlaceholderAddress(raw) {
  const norm = stripAccents(raw);
  return !norm || GENERIC_ADDRESS_PLACEHOLDERS.has(norm);
}

/**
 * Monta um endereço legível e completo de um mercado a partir de objetos
 * store, price, oferta SEFAZ-BA ou item do estoque.
 */
export function formatStoreFullAddress(target = {}) {
  if (!target) return '';
  const storeObj = target.store && typeof target.store === 'object' ? target.store : target;
  const infoObj = target.storeInfo && typeof target.storeInfo === 'object' ? target.storeInfo : {};

  const direct = String(
    target.address ||
      target.storeAddress ||
      target.bestSefazAddress ||
      storeObj.formattedAddress ||
      storeObj.address ||
      infoObj.address ||
      ''
  ).trim();
  if (direct && !isGenericPlaceholderAddress(direct)) {
    return direct;
  }

  const street = String(storeObj.street || infoObj.street || target.street || '').trim();
  const neighborhood = String(
    storeObj.neighborhood || infoObj.neighborhood || target.neighborhood || ''
  ).trim();
  const city = String(storeObj.city || infoObj.city || target.city || '').trim();
  const state = String(storeObj.state || infoObj.uf || target.state || '').trim();
  const branchName = String(
    storeObj.branchName || target.branchName || target.bestSefazStore || target.storeName || ''
  ).trim();
  const groupName = String(
    storeObj.groupName || target.groupName || infoObj.rawName || target.storeName || ''
  ).trim();

  if (storeObj.isOnline || target.isOnline) {
    return `${groupName || branchName || 'Loja Online'} (Compra Online)`;
  }

  const parts = [];
  const pushUnique = (val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    const norm = stripAccents(clean);
    if (parts.some((p) => stripAccents(p) === norm || stripAccents(p).includes(norm))) return;
    parts.push(clean);
  };

  if (street && !isGenericPlaceholderAddress(street)) {
    pushUnique(street);
  } else if (branchName && !isGenericPlaceholderAddress(branchName)) {
    pushUnique(branchName);
  }
  if (neighborhood && !isGenericPlaceholderAddress(neighborhood)) {
    pushUnique(neighborhood);
  }
  if (city && state && state !== 'BR') {
    pushUnique(`${city} - ${state}`);
  } else if (city) {
    pushUnique(city);
  }

  if (parts.length > 0) return parts.join(', ');
  return [groupName, branchName].filter(Boolean).join(' - ') || 'Endereço não informado';
}

function buildNavigationQueryText(target = {}) {
  const storeObj = target.store && typeof target.store === 'object' ? target.store : target;
  const storeName = String(
    target.storeName ||
      storeObj.groupName ||
      target.bestSefazStore ||
      target.storeInfo?.rawName ||
      ''
  ).trim();
  const branchName = String(storeObj.branchName || target.branchName || '').trim();
  const addr = formatStoreFullAddress(target);

  const label =
    storeName && branchName && !stripAccents(branchName).includes(stripAccents(storeName))
      ? `${storeName} ${branchName}`
      : storeName || branchName;

  if (addr && label && !stripAccents(addr).includes(stripAccents(label))) {
    return `${label}, ${addr}`;
  }
  return addr || label || 'Supermercado';
}

function extractValidCoords(target = {}) {
  const storeObj = target.store && typeof target.store === 'object' ? target.store : target;
  const lat = Number(
    target.latitude ?? target.bestSefazLatitude ?? storeObj.latitude ?? target.storeInfo?.latitude
  );
  const lng = Number(
    target.longitude ?? target.bestSefazLongitude ?? storeObj.longitude ?? target.storeInfo?.longitude
  );
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) > 0.1 &&
    Math.abs(lng) > 0.1
  ) {
    return { lat, lng };
  }
  return null;
}

/**
 * Monta URL de busca/rota no Google Maps para o mercado/endereço.
 */
export function buildGoogleMapsUrl(target = {}) {
  const query = buildNavigationQueryText(target);
  const coords = extractValidCoords(target);
  const addr = formatStoreFullAddress(target);
  // Se só temos coordenadas exatas sem endereço textual completo, prioriza coords
  const param =
    coords && (!addr || isGenericPlaceholderAddress(addr))
      ? `${coords.lat},${coords.lng}`
      : query;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(param)}`;
}

/**
 * Monta URL de rota no Waze para o mercado/endereço.
 */
export function buildWazeUrl(target = {}, { nativeScheme = false } = {}) {
  const query = buildNavigationQueryText(target);
  const coords = extractValidCoords(target);
  const base = nativeScheme ? 'waze://?' : 'https://waze.com/ul?';
  const llPart =
    coords && (!formatStoreFullAddress(target) || target.hasExactCoords)
      ? `ll=${coords.lat},${coords.lng}&`
      : '';
  return `${base}${llPart}q=${encodeURIComponent(query)}&navigate=yes`;
}

/**
 * Abre o endereço/mercado diretamente no Google Maps.
 */
export async function openStoreInGoogleMaps(target = {}) {
  const url = buildGoogleMapsUrl(target);
  try {
    const rn = require('react-native');
    const Linking = rn?.Linking;
    if (!Linking?.openURL) return { ok: false, url, error: 'Linking indisponível' };
    await Linking.openURL(url);
    return { ok: true, url };
  } catch (e) {
    return { ok: false, url, error: e?.message || 'Não foi possível abrir o Google Maps.' };
  }
}

/**
 * Abre o endereço/mercado diretamente no Waze (tenta scheme nativo waze:// e faz fallback para App Link waze.com/ul).
 */
export async function openStoreInWaze(target = {}) {
  const nativeUrl = buildWazeUrl(target, { nativeScheme: true });
  const webUrl = buildWazeUrl(target, { nativeScheme: false });
  try {
    const rn = require('react-native');
    const Linking = rn?.Linking;
    if (!Linking?.openURL) return { ok: false, url: webUrl, error: 'Linking indisponível' };
    try {
      await Linking.openURL(nativeUrl);
      return { ok: true, url: nativeUrl };
    } catch {
      await Linking.openURL(webUrl);
      return { ok: true, url: webUrl };
    }
  } catch (e) {
    return { ok: false, url: webUrl, error: e?.message || 'Não foi possível abrir o Waze.' };
  }
}
