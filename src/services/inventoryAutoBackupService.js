/**
 * Espelhamento automático (apenas do estoque) em um arquivo JSON público (`boalista_estoque.json`)
 * salvo em uma pasta do celular escolhida pelo usuário via Android Storage Access Framework (SAF).
 *
 * Mantém a configuração em uma chave dedicada do AsyncStorage (fora de `appState.settings`)
 * para evitar loops recursivos em `persistState()` e não vazar URIs específicas do aparelho
 * em backups completos exportados pelo usuário.
 */

import { Platform } from 'react-native';

export const INVENTORY_AUTOBACKUP_CONFIG_KEY = 'BOALISTA_INVENTORY_AUTOBACKUP_V1';
export const INVENTORY_JSON_SCHEMA = 'boalista.inventory.v1';
export const DEFAULT_INVENTORY_JSON_BASENAME = 'boalista_estoque';
export const DEFAULT_INVENTORY_JSON_FILENAME = 'boalista_estoque.json';

function getFileSystemModule() {
  try {
    return require('expo-file-system');
  } catch (e) {
    return null;
  }
}

function getAsyncStorage() {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    return mod?.default || mod || null;
  } catch (e) {
    return null;
  }
}

function createDefaultConfig() {
  return {
    enabled: false,
    directoryUri: null,
    folderLabel: '',
    fileName: DEFAULT_INVENTORY_JSON_FILENAME,
    fileUri: null,
    lastSyncedAt: null,
    lastItemCount: null,
    lastBytes: null,
    lastError: null,
    syncing: false,
  };
}

let cachedConfig = createDefaultConfig();
let configLoaded = false;
let loadPromise = null;

const listeners = new Set();

let debounceTimer = null;
let pendingInventorySnapshot = null;
let writeQueue = Promise.resolve();

function notifyListeners() {
  const snapshot = { ...cachedConfig };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (e) {}
  });
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function roundOptionalMoney(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Number(n.toFixed(2));
}

function toSafeIso(ts) {
  const n = Number(ts);
  if (Number.isFinite(n) && n > 0) {
    try {
      return new Date(n).toISOString();
    } catch (e) {}
  }
  if (typeof ts === 'string' && ts.trim()) return ts.trim();
  return null;
}

function safeDecode(value) {
  try {
    return decodeURIComponent(String(value || ''));
  } catch (e) {
    return String(value || '');
  }
}

function getTrailingFileNameFromUri(uri) {
  const decoded = safeDecode(uri).replace(/[?#].*$/, '');
  if (!decoded) return '';
  const afterSlash = decoded.includes('/') ? decoded.split('/').pop() : decoded;
  const afterColon = afterSlash.includes(':') ? afterSlash.split(':').pop() : afterSlash;
  return String(afterColon || '').trim();
}

function isPermissionError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('permission') ||
    msg.includes('permiss') ||
    msg.includes('not writable') ||
    msg.includes("isn't writable") ||
    msg.includes('not readable') ||
    msg.includes("isn't readable") ||
    msg.includes('securityexception') ||
    msg.includes('revoked') ||
    msg.includes('enoent')
  );
}

/**
 * Converte uma URI SAF (`content://...tree/primary%3ADocuments%2FBoaLista`)
 * em um rótulo legível para exibir na interface do app.
 */
export function extractFriendlySafFolderLabel(directoryUri) {
  if (!directoryUri) return '';
  const decoded = safeDecode(directoryUri);
  const treeIdx = decoded.lastIndexOf('/tree/');
  const rawTree = treeIdx >= 0 ? decoded.slice(treeIdx + 6) : decoded;
  const cleanTree = rawTree.split('?')[0].replace(/\/+$/, '');
  const colonIdx = cleanTree.indexOf(':');
  if (colonIdx > 0) {
    const volume = cleanTree.slice(0, colonIdx);
    const relPath = cleanTree.slice(colonIdx + 1).replace(/^\/+/, '');
    if (volume.toLowerCase() === 'primary') {
      return relPath || 'Armazenamento Interno';
    }
    return relPath ? `Cartão SD/${relPath}` : 'Cartão SD';
  }
  const tail = cleanTree.split('/').filter(Boolean).pop();
  return tail || 'Pasta do celular';
}

/**
 * Normaliza um item do estoque para o contrato público `boalista.inventory.v1`.
 */
export function normalizeInventoryItemForJson(item = {}) {
  const price = roundMoney(item.price);
  const rawQty = Number(item.stockQty ?? 1);
  const stockQty = Number.isFinite(rawQty) ? Math.max(0, Math.round(rawQty)) : 0;
  const totalValue = roundMoney(price * stockQty);
  return {
    id: item.id !== undefined && item.id !== null ? String(item.id) : '',
    barcode: String(item.barcode || '').trim(),
    name: String(item.name || '').trim(),
    brand: String(item.brand || '').trim(),
    quantity: String(item.quantity || '').trim(),
    category: String(item.category || item.categories || '').trim(),
    price,
    stockQty,
    totalValue,
    lowestSefazPrice: roundOptionalMoney(item.lowestSefazPrice),
    bestSefazStore: String(item.bestSefazStore || '').trim(),
    bestSefazAddress: String(item.bestSefazAddress || '').trim(),
    imageUrl: item.imageUrl ? String(item.imageUrl).trim() : null,
    notes: String(item.notes || '').trim(),
    createdAt: toSafeIso(item.createdAt),
    updatedAt: toSafeIso(item.updatedAt),
  };
}

/**
 * Monta o objeto JSON completo (somente estoque) com resumo agregado.
 */
export function buildInventoryJsonPayload(inventory = [], opts = {}) {
  const list = Array.isArray(inventory) ? inventory : [];
  const items = list.map(normalizeInventoryItemForJson);
  const nowMs =
    Number.isFinite(Number(opts.updatedAtMs)) && Number(opts.updatedAtMs) > 0
      ? Math.round(Number(opts.updatedAtMs))
      : Date.now();
  let totalUnits = 0;
  let totalValue = 0;
  for (const it of items) {
    totalUnits += it.stockQty;
    totalValue += it.totalValue;
  }
  return {
    schema: INVENTORY_JSON_SCHEMA,
    app: 'BoaLista',
    updatedAt: new Date(nowMs).toISOString(),
    updatedAtMs: nowMs,
    summary: {
      totalProducts: items.length,
      totalUnits,
      totalValue: roundMoney(totalValue),
    },
    items,
  };
}

export function serializeInventoryJson(inventory = [], opts = {}) {
  return JSON.stringify(buildInventoryJsonPayload(inventory, opts), null, 2);
}

/**
 * Faz o parse tolerante de um arquivo JSON de estoque:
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
        error: 'Formato JSON inválido: esperado objeto com "items" (ou lista de produtos).',
      };
    }

    const items = rawItems.filter(
      (it) =>
        it &&
        typeof it === 'object' &&
        (String(it.name || '').trim().length > 0 || String(it.barcode || '').trim().length > 0)
    );

    return {
      ok: true,
      items,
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
 * Encontra URIs SAF dentro da pasta cujo nome final corresponda ao arquivo alvo
 * (também captura `.json.json` acidental criado por versões antigas do provider Android).
 */
export function findMatchingSafFileUris(entries = [], targetFileName = DEFAULT_INVENTORY_JSON_FILENAME) {
  if (!Array.isArray(entries)) return [];
  const lowerTarget = String(targetFileName || DEFAULT_INVENTORY_JSON_FILENAME).trim().toLowerCase();
  const baseName = lowerTarget.endsWith('.json') ? lowerTarget.slice(0, -5) : lowerTarget;
  const accepted = new Set([lowerTarget, `${baseName}.json.json`]);
  const matches = [];
  for (const uri of entries) {
    if (!uri) continue;
    const name = getTrailingFileNameFromUri(uri).toLowerCase();
    if (accepted.has(name)) {
      matches.push(String(uri));
    }
  }
  return matches;
}

/**
 * Grava `jsonString` na pasta SAF de forma segura contra o bug do Android SAF onde
 * `openOutputStream(uri)` em modo `"w"` não trunca o arquivo antigo (deixando lixo no final
 * quando o JSON encolhe) e contra duplicação `(1)` ao chamar `createFileAsync`.
 */
export async function writeInventoryJsonToSafDirectory(directoryUri, jsonString, opts = {}) {
  const fsMod = getFileSystemModule();
  const saf = opts.saf || fsMod?.StorageAccessFramework;
  const encoding = opts.encoding || fsMod?.EncodingType?.UTF8 || 'utf8';
  const fileName = opts.fileName || DEFAULT_INVENTORY_JSON_FILENAME;
  const baseName = fileName.toLowerCase().endsWith('.json') ? fileName.slice(0, -5) : fileName;

  if (!directoryUri) {
    return { ok: false, error: 'Nenhuma pasta configurada.', permissionLost: false };
  }
  if (!saf || typeof saf.readDirectoryAsync !== 'function' || typeof saf.createFileAsync !== 'function') {
    return { ok: false, error: 'SAF indisponível neste dispositivo.', permissionLost: false };
  }

  let existingUris = [];
  try {
    const entries = await saf.readDirectoryAsync(directoryUri);
    existingUris = findMatchingSafFileUris(entries, fileName);
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Sem permissão para acessar a pasta escolhida.',
      permissionLost: isPermissionError(err),
    };
  }

  const candidateSet = new Set(existingUris);
  if (opts.previousFileUri && findMatchingSafFileUris([opts.previousFileUri], fileName).length > 0) {
    candidateSet.add(String(opts.previousFileUri));
  }
  const toDelete = Array.from(candidateSet);

  let deleteFailedUri = null;
  for (const oldUri of toDelete) {
    try {
      if (typeof saf.deleteAsync === 'function') {
        await saf.deleteAsync(oldUri, { idempotent: true });
      }
    } catch (err) {
      if (isPermissionError(err)) {
        return {
          ok: false,
          error: err?.message || 'Permissão revogada para gravar na pasta escolhida.',
          permissionLost: true,
        };
      }
      deleteFailedUri = deleteFailedUri || oldUri;
    }
  }

  if (deleteFailedUri) {
    try {
      const prevLen = Number(opts.previousBytes) || 0;
      const padded =
        prevLen > jsonString.length
          ? `${jsonString}${' '.repeat(prevLen - jsonString.length)}`
          : jsonString;
      await saf.writeAsStringAsync(deleteFailedUri, padded, { encoding });
      return {
        ok: true,
        fileUri: deleteFailedUri,
        bytes: padded.length,
        usedFallbackOverwrite: true,
      };
    } catch (err) {
      return {
        ok: false,
        error: err?.message || 'Falha ao atualizar o arquivo JSON existente.',
        permissionLost: isPermissionError(err),
      };
    }
  }

  try {
    const newUri = await saf.createFileAsync(directoryUri, baseName, 'application/json');
    await saf.writeAsStringAsync(newUri, jsonString, { encoding });
    return {
      ok: true,
      fileUri: newUri,
      bytes: jsonString.length,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Falha ao criar/salvar boalista_estoque.json na pasta.',
      permissionLost: isPermissionError(err),
    };
  }
}

/**
 * Lê e interpreta `boalista_estoque.json` a partir da pasta SAF escolhida.
 */
export async function readInventoryJsonFromSafDirectory(directoryUri, opts = {}) {
  const fsMod = getFileSystemModule();
  const saf = opts.saf || fsMod?.StorageAccessFramework;
  const encoding = opts.encoding || fsMod?.EncodingType?.UTF8 || 'utf8';
  const fileName = opts.fileName || DEFAULT_INVENTORY_JSON_FILENAME;

  if (!directoryUri) {
    return { ok: false, error: 'Nenhuma pasta configurada.' };
  }
  if (!saf || typeof saf.readDirectoryAsync !== 'function' || typeof saf.readAsStringAsync !== 'function') {
    return { ok: false, error: 'SAF indisponível neste dispositivo.' };
  }

  let targetUri = null;
  try {
    const entries = await saf.readDirectoryAsync(directoryUri);
    const matches = findMatchingSafFileUris(entries, fileName);
    targetUri = matches[0] || null;
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Sem permissão para ler a pasta escolhida.',
      permissionLost: isPermissionError(err),
    };
  }

  if (!targetUri && opts.previousFileUri) {
    targetUri = String(opts.previousFileUri);
  }
  if (!targetUri) {
    return {
      ok: false,
      error: `Arquivo "${fileName}" não encontrado na pasta configurada.`,
    };
  }

  try {
    const raw = await saf.readAsStringAsync(targetUri, { encoding });
    const parsed = parseInventoryJsonPayload(raw);
    if (!parsed.ok) return parsed;
    return {
      ...parsed,
      fileUri: targetUri,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Falha ao ler o arquivo JSON da pasta.',
      permissionLost: isPermissionError(err),
    };
  }
}

export function isInventoryAutoBackupSupported() {
  if (Platform.OS !== 'android') return false;
  const fsMod = getFileSystemModule();
  return typeof fsMod?.StorageAccessFramework?.requestDirectoryPermissionsAsync === 'function';
}

async function saveConfigToStorage(nextConfig) {
  cachedConfig = { ...createDefaultConfig(), ...nextConfig };
  notifyListeners();
  const storage = getAsyncStorage();
  if (!storage) return cachedConfig;
  try {
    const persisted = { ...cachedConfig, syncing: false };
    await storage.setItem(INVENTORY_AUTOBACKUP_CONFIG_KEY, JSON.stringify(persisted));
  } catch (e) {}
  return cachedConfig;
}

export async function loadInventoryAutoBackupConfig() {
  if (configLoaded) return { ...cachedConfig };
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const storage = getAsyncStorage();
    if (storage) {
      try {
        const raw = await storage.getItem(INVENTORY_AUTOBACKUP_CONFIG_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            cachedConfig = {
              ...createDefaultConfig(),
              ...parsed,
              fileName: parsed.fileName || DEFAULT_INVENTORY_JSON_FILENAME,
              syncing: false,
            };
          }
        }
      } catch (e) {}
    }
    configLoaded = true;
    loadPromise = null;
    notifyListeners();
    return { ...cachedConfig };
  })();

  return loadPromise;
}

export function getInventoryAutoBackupState() {
  return { ...cachedConfig };
}

export function subscribeInventoryAutoBackup(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function enqueueWrite(taskFn) {
  const run = writeQueue.then(taskFn, taskFn);
  writeQueue = run.catch(() => {});
  return run;
}

async function executeSyncWrite(inventorySnapshot) {
  await loadInventoryAutoBackupConfig();
  if (!cachedConfig.enabled || !cachedConfig.directoryUri) {
    return { ok: false, skipped: true, error: 'Pasta JSON automática não configurada.' };
  }
  if (!isInventoryAutoBackupSupported()) {
    return { ok: false, skipped: true, error: 'Disponível apenas no aplicativo Android.' };
  }

  cachedConfig = { ...cachedConfig, syncing: true };
  notifyListeners();

  const items = Array.isArray(inventorySnapshot) ? inventorySnapshot : [];
  const jsonString = serializeInventoryJson(items);
  const res = await writeInventoryJsonToSafDirectory(cachedConfig.directoryUri, jsonString, {
    fileName: cachedConfig.fileName || DEFAULT_INVENTORY_JSON_FILENAME,
    previousFileUri: cachedConfig.fileUri,
    previousBytes: cachedConfig.lastBytes,
  });

  if (res.ok) {
    await saveConfigToStorage({
      ...cachedConfig,
      fileUri: res.fileUri,
      lastSyncedAt: Date.now(),
      lastItemCount: items.length,
      lastBytes: res.bytes,
      lastError: null,
      syncing: false,
    });
    return {
      ok: true,
      fileUri: res.fileUri,
      bytes: res.bytes,
      itemCount: items.length,
      folderLabel: cachedConfig.folderLabel,
    };
  }

  await saveConfigToStorage({
    ...cachedConfig,
    lastError: res.error || 'Erro ao salvar boalista_estoque.json.',
    syncing: false,
  });
  return {
    ok: false,
    error: res.error || 'Erro ao salvar boalista_estoque.json.',
    permissionLost: Boolean(res.permissionLost),
  };
}

/**
 * Agenda uma atualização com debounce e escrita serializada (single-flight),
 * garantindo que toques rápidos em + / - nunca corrompam ou dupliquem o arquivo.
 */
export function scheduleInventoryAutoBackup(inventory = [], delayMs = 350) {
  pendingInventorySnapshot = Array.isArray(inventory) ? [...inventory] : [];
  if (!cachedConfig.enabled || !cachedConfig.directoryUri) return;
  if (!isInventoryAutoBackupSupported()) return;

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    const latest = pendingInventorySnapshot;
    pendingInventorySnapshot = null;
    if (latest) {
      enqueueWrite(() => executeSyncWrite(latest));
    }
  }, Math.max(50, Number(delayMs) || 350));
}

export async function syncInventoryBackupNow(inventory = []) {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingInventorySnapshot = null;
  const snapshot = Array.isArray(inventory) ? [...inventory] : [];
  return enqueueWrite(() => executeSyncWrite(snapshot));
}

export async function pickInventoryBackupDirectory(currentInventory = []) {
  if (!isInventoryAutoBackupSupported()) {
    return {
      ok: false,
      error: 'A pasta automática via Android SAF só está disponível no aplicativo Android.',
    };
  }
  const fsMod = getFileSystemModule();
  const saf = fsMod?.StorageAccessFramework;
  try {
    const initialUri =
      typeof saf.getUriForDirectoryInRoot === 'function'
        ? saf.getUriForDirectoryInRoot('Documents')
        : undefined;
    const perm = await saf.requestDirectoryPermissionsAsync(initialUri);
    if (!perm?.granted || !perm?.directoryUri) {
      return { ok: false, cancelled: true };
    }
    const directoryUri = perm.directoryUri;
    const folderLabel = extractFriendlySafFolderLabel(directoryUri);
    await saveConfigToStorage({
      ...createDefaultConfig(),
      enabled: true,
      directoryUri,
      folderLabel,
      fileName: DEFAULT_INVENTORY_JSON_FILENAME,
    });
    const syncRes = await syncInventoryBackupNow(currentInventory);
    return {
      ...syncRes,
      directoryUri,
      folderLabel,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Não foi possível selecionar a pasta no aparelho.',
    };
  }
}

export async function disableInventoryAutoBackup() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingInventorySnapshot = null;
  await saveConfigToStorage(createDefaultConfig());
  return { ok: true };
}

export async function readConfiguredInventoryBackup() {
  await loadInventoryAutoBackupConfig();
  if (!cachedConfig.enabled || !cachedConfig.directoryUri) {
    return { ok: false, error: 'Nenhuma pasta JSON automática configurada.' };
  }
  return readInventoryJsonFromSafDirectory(cachedConfig.directoryUri, {
    fileName: cachedConfig.fileName || DEFAULT_INVENTORY_JSON_FILENAME,
    previousFileUri: cachedConfig.fileUri,
  });
}
