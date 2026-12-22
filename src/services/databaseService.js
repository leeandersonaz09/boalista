import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createInitialAppState,
  getCatalogMeta,
  getCategoryById,
  getCategoryBreadcrumb,
  resolveProduct,
  findProductByBarcode,
  getPriceStatsForProduct,
  searchProducts,
  getStores,
  enrichStore,
  getProductDetails,
  getDeals,
  getCoupons,
  getInvoices,
  getInventory,
  upsertInventoryItemSafely,
  findUnbarcodedInventoryMatch,
  syncCatalogAndListsWithInventoryItem,
  buildSeedInventory,
  getAvailableCities,
  compareShopListAcrossStores,
  normalizeText,
} from './catalogEngine';
import { migrateAppStateInventory } from './inventoryMigrationService';
import {
  loadInventoryAutoBackupConfig,
  scheduleInventoryAutoBackup,
  parseInventoryJsonPayload,
} from './inventoryAutoBackupService';
import { formatStoreFullAddress, haversineMeters } from './locationService';
import { STORE_GROUPS, SEED_STORES, buildSeedCoupons } from '../data/seedData';
import { hashBarcodeBoaLista, normalizeBarcode } from '../utils/barcodeCrypto';

const STORAGE_KEY = 'BOALISTA_OFFLINE_STATE_V2';
const PRE_MIGRATION_BACKUP_KEY = 'BOALISTA_PRE_MIGRATION_BACKUP_V2';
const SQLITE_DB_NAME = 'boalista_local_v2.db';

let lastMigrationReport = null;

let sqliteDb = null;
let appState = createInitialAppState();
let initialized = false;
let initPromise = null;
const listeners = new Set();

function notifyListeners() {
  for (const cb of listeners) {
    try {
      cb(appState);
    } catch (e) {
      // ignora erro de listener isolado
    }
  }
}

async function openNativeSqlite() {
  if (Platform.OS === 'web') return null;
  if (sqliteDb) return sqliteDb;
  try {
    const SQLite = require('expo-sqlite');
    sqliteDb = await SQLite.openDatabaseAsync(SQLITE_DB_NAME);
    await sqliteDb.execAsync(`
      CREATE TABLE IF NOT EXISTS app_kv (
        key TEXT PRIMARY KEY NOT NULL,
        val TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS local_stores (
        id INTEGER PRIMARY KEY,
        group_id TEXT,
        group_name TEXT,
        branch_name TEXT,
        city TEXT,
        state TEXT,
        distance_meters REAL,
        is_online INTEGER,
        is_favorite INTEGER
      );
      CREATE TABLE IF NOT EXISTS local_prices (
        id INTEGER PRIMARY KEY,
        product_id INTEGER,
        store_id INTEGER,
        value REAL,
        original_value REAL,
        source TEXT,
        description TEXT,
        updated_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS local_shoplists (
        id INTEGER PRIMARY KEY,
        name TEXT,
        icon_id INTEGER,
        items_json TEXT,
        updated_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS local_purchases (
        id INTEGER PRIMARY KEY,
        name TEXT,
        store_id INTEGER,
        items_json TEXT,
        created_at INTEGER,
        finalized_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS local_coupons (
        id TEXT PRIMARY KEY NOT NULL,
        group_id TEXT,
        store_name TEXT,
        title TEXT,
        description TEXT,
        discount_label TEXT,
        code TEXT,
        url TEXT,
        valid_until TEXT,
        source_name TEXT,
        source_type TEXT,
        city TEXT,
        state TEXT,
        updated_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS local_invoices (
        id TEXT PRIMARY KEY NOT NULL,
        access_key TEXT,
        model TEXT,
        number TEXT,
        series TEXT,
        store_name TEXT,
        cnpj TEXT,
        group_id TEXT,
        city TEXT,
        state TEXT,
        issue_date TEXT,
        issue_time TEXT,
        total_value REAL,
        subtotal_value REAL,
        discount_value REAL,
        payment_method TEXT,
        category TEXT,
        items_count INTEGER,
        items_json TEXT,
        qr_url TEXT,
        notes TEXT,
        source_status TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS local_inventory (
        id TEXT PRIMARY KEY NOT NULL,
        barcode TEXT,
        name TEXT,
        brand TEXT,
        image_url TEXT,
        quantity TEXT,
        categories TEXT,
        price REAL,
        stock_qty INTEGER,
        lowest_sefaz_price REAL,
        best_sefaz_store TEXT,
        notes TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );
    `);
    return sqliteDb;
  } catch (err) {
    return null;
  }
}

async function persistState(nextState, options = {}) {
  const inventoryChanged = appState?.inventory !== nextState?.inventory;
  appState = nextState;
  notifyListeners();

  if (inventoryChanged && !options.skipAutoBackup) {
    try {
      scheduleInventoryAutoBackup(appState.inventory || []);
    } catch (e) {}
  }

  const serialized = JSON.stringify(appState);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, serialized);
  } catch (e) {
    // fallback silencioso
  }

  const db = await openNativeSqlite();
  if (db) {
    try {
      const now = Date.now();
      await db.runAsync(
        'INSERT OR REPLACE INTO app_kv (key, val, updated_at) VALUES (?, ?, ?)',
        [STORAGE_KEY, serialized, now]
      );
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM local_stores');
        for (const s of appState.stores) {
          await db.runAsync(
            'INSERT INTO local_stores (id, group_id, group_name, branch_name, city, state, distance_meters, is_online, is_favorite) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              s.id,
              s.groupId,
              s.groupName,
              s.branchName,
              s.city || '',
              s.state || '',
              s.distanceMeters,
              s.isOnline ? 1 : 0,
              s.isFavorite ? 1 : 0,
            ]
          );
        }

        await db.runAsync('DELETE FROM local_prices');
        for (const p of appState.prices) {
          await db.runAsync(
            'INSERT INTO local_prices (id, product_id, store_id, value, original_value, source, description, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [
              p.id,
              p.productId,
              p.storeId,
              p.value,
              p.originalValue,
              p.source || 'user',
              p.description || '',
              p.updatedAt,
            ]
          );
        }

        await db.runAsync('DELETE FROM local_shoplists');
        for (const l of appState.shoplists) {
          await db.runAsync(
            'INSERT INTO local_shoplists (id, name, icon_id, items_json, updated_at) VALUES (?, ?, ?, ?, ?)',
            [l.id, l.name, l.iconId || 1, JSON.stringify(l.items || []), l.updatedAt || now]
          );
        }

        await db.runAsync('DELETE FROM local_purchases');
        for (const pu of appState.purchases) {
          await db.runAsync(
            'INSERT INTO local_purchases (id, name, store_id, items_json, created_at, finalized_at) VALUES (?, ?, ?, ?, ?, ?)',
            [
              pu.id,
              pu.name,
              pu.storeId,
              JSON.stringify(pu.items || []),
              pu.createdAt || now,
              pu.finalizedAt || null,
            ]
          );
        }

        await db.runAsync('DELETE FROM local_coupons');
        for (const c of appState.coupons || []) {
          await db.runAsync(
            'INSERT OR REPLACE INTO local_coupons (id, group_id, store_name, title, description, discount_label, code, url, valid_until, source_name, source_type, city, state, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              String(c.id),
              c.groupId || 'outras',
              c.storeName || '',
              c.title || '',
              c.description || '',
              c.discountLabel || '',
              c.code || null,
              c.url || '',
              c.validUntil || '',
              c.sourceName || '',
              c.sourceType || 'seed',
              c.city || '',
              c.state || '',
              c.updatedAt || now,
            ]
          );
        }

        await db.runAsync('DELETE FROM local_invoices');
        for (const inv of appState.invoices || []) {
          await db.runAsync(
            'INSERT OR REPLACE INTO local_invoices (id, access_key, model, number, series, store_name, cnpj, group_id, city, state, issue_date, issue_time, total_value, subtotal_value, discount_value, payment_method, category, items_count, items_json, qr_url, notes, source_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              String(inv.id),
              inv.accessKey || '',
              inv.model || 'NFC-e',
              inv.number || '',
              inv.series || '',
              inv.storeName || '',
              inv.cnpj || '',
              inv.groupId || 'outras',
              inv.city || '',
              inv.state || '',
              inv.issueDate || '',
              inv.issueTime || '',
              Number(inv.totalValue) || 0,
              Number(inv.subtotalValue ?? inv.totalValue) || 0,
              Number(inv.discountValue) || 0,
              inv.paymentMethod || '',
              inv.category || 'Supermercado',
              Number(inv.itemsCount) || (Array.isArray(inv.items) ? inv.items.length : 0),
              JSON.stringify(inv.items || []),
              inv.qrUrl || '',
              inv.notes || '',
              inv.sourceStatus || 'manual',
              inv.createdAt || now,
              inv.updatedAt || now,
            ]
          );
        }

        await db.runAsync('DELETE FROM local_inventory');
        for (const item of appState.inventory || []) {
          await db.runAsync(
            'INSERT OR REPLACE INTO local_inventory (id, barcode, name, brand, image_url, quantity, categories, price, stock_qty, lowest_sefaz_price, best_sefaz_store, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
              String(item.id),
              item.barcode || '',
              item.name || '',
              item.brand || '',
              item.imageUrl || '',
              item.quantity || '',
              item.categories || '',
              Number(item.price) || 0,
              Number(item.stockQty ?? 1) || 0,
              item.lowestSefazPrice !== null && item.lowestSefazPrice !== undefined ? Number(item.lowestSefazPrice) : null,
              item.bestSefazStore || '',
              item.notes || '',
              item.createdAt || now,
              item.updatedAt || now,
            ]
          );
        }
      });
    } catch (err) {
      // mantém estado em memória e AsyncStorage mesmo se transação falhar
    }
  }
}

export async function initDatabase() {
  if (initialized) return appState;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      let raw = null;
      const db = await openNativeSqlite();
      if (db) {
        const row = await db.getFirstAsync('SELECT val FROM app_kv WHERE key = ?', [STORAGE_KEY]);
        if (row && row.val) raw = row.val;
      }
      if (!raw) {
        raw = await AsyncStorage.getItem(STORAGE_KEY);
      }

      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.stores) && Array.isArray(parsed.prices)) {
          const existingStoreIds = new Set(parsed.stores.map((s) => s.id));
          const mergedStores = [...parsed.stores];
          for (const seedStore of SEED_STORES) {
            if (!existingStoreIds.has(seedStore.id)) {
              mergedStores.push({ ...seedStore });
            }
          }
          const candidateState = {
            ...createInitialAppState(),
            ...parsed,
            stores: mergedStores,
            coupons:
              Array.isArray(parsed.coupons) && parsed.coupons.length > 0
                ? parsed.coupons
                : buildSeedCoupons(),
            invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
            inventory: Array.isArray(parsed.inventory) ? parsed.inventory : buildSeedInventory(),
            settings: {
              ...createInitialAppState().settings,
              ...(parsed.settings || {}),
            },
          };

          const shouldBackup = Number(candidateState.version || 2) < 3;
          if (shouldBackup) {
            try {
              const existingBak = await AsyncStorage.getItem(PRE_MIGRATION_BACKUP_KEY);
              if (!existingBak) {
                await AsyncStorage.setItem(PRE_MIGRATION_BACKUP_KEY, raw);
                if (db) {
                  await db.runAsync(
                    'INSERT OR REPLACE INTO app_kv (key, val, updated_at) VALUES (?, ?, ?)',
                    [PRE_MIGRATION_BACKUP_KEY, raw, Date.now()]
                  );
                }
              }
            } catch (e) {}
          }

          const mig = migrateAppStateInventory(candidateState);
          lastMigrationReport = mig.report;
          appState = mig.state;
          if (
            mig.report.totalChanged > 0 ||
            mig.report.customProductsSynced > 0 ||
            Number(candidateState.version || 2) < 3
          ) {
            await persistState(appState);
          }
        }
      } else {
        appState = createInitialAppState();
        await persistState(appState);
      }
    } catch (e) {
      appState = createInitialAppState();
    }
    initialized = true;
    loadInventoryAutoBackupConfig().catch(() => {});
    notifyListeners();
    return appState;
  })();

  return initPromise;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState() {
  return appState;
}

export const databaseService = {
  init: initDatabase,
  subscribe,
  getState,
  getCatalogMeta,
  getCategoryById,
  getCategoryBreadcrumb,

  getStorageStats() {
    const meta = getCatalogMeta();
    return {
      totalApkProducts: meta.totalApkProducts,
      totalApkCategories: meta.totalApkCategories,
      customProductsCount: (appState.customProducts || []).length,
      storesCount: appState.stores.length,
      pricesCount: appState.prices.length,
      shoplistsCount: appState.shoplists.length,
      purchasesCount: appState.purchases.length,
      commentsCount: appState.comments.length,
      historyCount: appState.history.length,
      couponsCount: (appState.coupons || []).length,
      invoicesCount: (appState.invoices || []).length,
      inventoryCount: (appState.inventory || []).length,
      storageEngine: Platform.OS === 'web' ? 'LocalStorage + Memória (Offline Web)' : 'Expo SQLite Nativo (boalista_local_v2.db)',
    };
  },

  searchProducts(opts) {
    return searchProducts(appState, opts);
  },

  findProductByBarcode(barcode) {
    return findProductByBarcode(appState, barcode);
  },

  resolveProduct(productId) {
    return resolveProduct(appState, productId);
  },

  getPriceStatsForProduct(productId) {
    return getPriceStatsForProduct(appState, productId);
  },

  getProductDetails(productId, sortBy = 'price') {
    return getProductDetails(appState, productId, sortBy);
  },

  getStores(opts) {
    return getStores(appState, opts);
  },

  getStoreById(storeId) {
    const found = appState.stores.find((s) => s.id === storeId);
    return found ? enrichStore(found) : null;
  },

  getDeals(opts) {
    return getDeals(appState, opts);
  },

  getCoupons(opts) {
    return getCoupons(appState, opts);
  },

  getAvailableCities() {
    return getAvailableCities(appState);
  },

  getUserLocation() {
    return appState.settings?.userLocation || null;
  },

  compareShopListAcrossStores(shopListId) {
    return compareShopListAcrossStores(appState, shopListId);
  },

  getShopLists() {
    return appState.shoplists
      .slice()
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
      .map((l) => {
        let minEstimatedTotal = 0;
        let quotedCount = 0;
        let totalUnits = 0;
        for (const item of l.items) {
          totalUnits += item.quantity || 1;
          if (item.productId) {
            const stats = getPriceStatsForProduct(appState, item.productId);
            if (stats.minPrice !== null) {
              quotedCount++;
              minEstimatedTotal += stats.minPrice * (item.quantity || 1);
            }
          }
        }
        return {
          ...l,
          totalUnits,
          quotedCount,
          minEstimatedTotal,
        };
      });
  },

  getShopListById(shopListId) {
    const list = appState.shoplists.find((l) => l.id === shopListId);
    if (!list) return null;
    const enrichedItems = list.items.map((item) => {
      const prod = item.productId ? resolveProduct(appState, item.productId) : null;
      const stats = item.productId ? getPriceStatsForProduct(appState, item.productId) : { count: 0, minPrice: null };
      const rawBestStore = stats.bestStoreId
        ? appState.stores.find((s) => s.id === stats.bestStoreId)
        : null;
      const bestStore = rawBestStore ? enrichStore(rawBestStore) : null;
      const cat = prod ? getCategoryById(prod.topCategoryId) : { name: 'Geral' };
      return {
        ...item,
        product: prod,
        categoryName: cat.name,
        minPrice: stats.minPrice,
        priceCount: stats.count,
        bestStore,
        bestStoreAddress:
          stats.bestStoreAddress || (bestStore ? formatStoreFullAddress(bestStore) : ''),
      };
    });
    return {
      ...list,
      items: enrichedItems,
    };
  },

  async createShopList({ name, iconId = 1, iconName = 'Genérica' }) {
    const now = Date.now();
    const id = Math.max(0, ...appState.shoplists.map((l) => l.id)) + 1;
    const newList = {
      id,
      name: (name || 'Nova Lista').trim(),
      iconId,
      iconName,
      createdAt: now,
      updatedAt: now,
      items: [],
    };
    await persistState({
      ...appState,
      shoplists: [newList, ...appState.shoplists],
    });
    return newList;
  },

  async deleteShopList(shopListId) {
    await persistState({
      ...appState,
      shoplists: appState.shoplists.filter((l) => l.id !== shopListId),
    });
  },

  async addShopListItem(shopListId, { productId = null, name, quantity = 1, unit = 'un' }) {
    const now = Date.now();
    const prod = productId ? resolveProduct(appState, productId) : null;
    const finalName = (name || prod?.name || 'Item').trim();
    const shoplists = appState.shoplists.map((l) => {
      if (l.id !== shopListId) return l;
      const existing = l.items.find(
        (it) =>
          (productId && it.productId === productId) ||
          (!productId && normalizeText(it.name) === normalizeText(finalName))
      );
      if (existing) {
        return {
          ...l,
          updatedAt: now,
          items: l.items.map((it) =>
            it.id === existing.id ? { ...it, quantity: it.quantity + quantity } : it
          ),
        };
      }
      const nextItemId = Math.max(100, ...l.items.map((it) => it.id)) + 1;
      return {
        ...l,
        updatedAt: now,
        items: [
          ...l.items,
          {
            id: nextItemId,
            productId: productId || null,
            name: finalName,
            quantity,
            unit: unit || prod?.unitAbbr || 'un',
          },
        ],
      };
    });
    await persistState({ ...appState, shoplists });
  },

  async updateShopListItemQty(shopListId, itemId, deltaOrExact, exact = false) {
    const now = Date.now();
    const shoplists = appState.shoplists.map((l) => {
      if (l.id !== shopListId) return l;
      const items = l.items
        .map((it) => {
          if (it.id !== itemId) return it;
          const nextQty = exact ? deltaOrExact : it.quantity + deltaOrExact;
          return { ...it, quantity: Math.max(0, nextQty) };
        })
        .filter((it) => it.quantity > 0);
      return { ...l, updatedAt: now, items };
    });
    await persistState({ ...appState, shoplists });
  },

  async removeShopListItem(shopListId, itemId) {
    const now = Date.now();
    const shoplists = appState.shoplists.map((l) =>
      l.id === shopListId
        ? { ...l, updatedAt: now, items: l.items.filter((it) => it.id !== itemId) }
        : l
    );
    await persistState({ ...appState, shoplists });
  },

  async upsertPrice({ productId, storeId, value, originalValue = null, source = 'user', description = '' }) {
    const numVal = Number(value);
    if (!Number.isFinite(numVal) || numVal <= 0) return null;
    const now = Date.now();

    const existing = appState.prices.find((p) => p.productId === productId && p.storeId === storeId);
    let prices;
    if (existing) {
      prices = appState.prices.map((p) =>
        p.id === existing.id
          ? {
              ...p,
              value: numVal,
              originalValue: originalValue ? Number(originalValue) : p.originalValue,
              source,
              description: description || p.description,
              updatedAt: now,
            }
          : p
      );
    } else {
      const nextId = Math.max(0, ...appState.prices.map((p) => p.id)) + 1;
      prices = [
        {
          id: nextId,
          productId,
          storeId,
          value: numVal,
          originalValue: originalValue ? Number(originalValue) : null,
          source,
          description,
          updatedAt: now,
        },
        ...appState.prices,
      ];
    }
    await persistState({ ...appState, prices });
    return prices.find((p) => p.productId === productId && p.storeId === storeId);
  },

  async addCustomProduct({ name, barcode = '', categoryId = 75, unitAbbr = 'un', initialPrice = null, storeId = null }) {
    const cleanCode = normalizeBarcode(barcode);
    const nextId =
      Math.max(900000, ...(appState.customProducts || []).map((p) => p.id)) + 1;

    const newProd = {
      id: nextId,
      type: 0,
      barcode: cleanCode || null,
      hashedBarcode: cleanCode ? hashBarcodeBoaLista(cleanCode) : null,
      name: name.trim(),
      normName: normalizeText(name),
      unitId: 4,
      unitAbbr,
      pricingQty: 1,
      categoryId: categoryId || 75,
      topCategoryId: categoryId || 75,
      isCustom: true,
    };

    const nextState = {
      ...appState,
      customProducts: [newProd, ...(appState.customProducts || [])],
    };

    if (initialPrice && storeId) {
      const nextPriceId = Math.max(0, ...appState.prices.map((p) => p.id)) + 1;
      nextState.prices = [
        {
          id: nextPriceId,
          productId: newProd.id,
          storeId,
          value: Number(initialPrice),
          originalValue: null,
          source: 'user',
          description: 'Cadastro local',
          updatedAt: Date.now(),
        },
        ...appState.prices,
      ];
    }

    await persistState(nextState);
    return newProd;
  },

  async recordScanHistory(productId, barcode) {
    const now = Date.now();
    const nextId = Math.max(0, ...appState.history.map((h) => h.id)) + 1;
    const filtered = appState.history.filter(
      (h) => !(h.productId === productId && h.barcode === barcode)
    );
    const history = [{ id: nextId, productId, barcode, scannedAt: now }, ...filtered].slice(0, 50);
    await persistState({ ...appState, history });
  },

  getScanHistory() {
    return appState.history
      .map((h) => {
        const product = h.productId ? resolveProduct(appState, h.productId) : null;
        const stats = h.productId ? getPriceStatsForProduct(appState, h.productId) : null;
        return {
          ...h,
          product,
          minPrice: stats?.minPrice ?? null,
        };
      })
      .filter((h) => h.product || h.barcode);
  },

  async addComment(productId, { author = 'Você (Offline)', rating = 5, text }) {
    if (!text || !text.trim()) return;
    const now = Date.now();
    const nextId = Math.max(0, ...appState.comments.map((c) => c.id)) + 1;
    const comments = [
      {
        id: nextId,
        productId,
        author: author.trim() || 'Consumidor Local',
        rating: Math.max(1, Math.min(5, Number(rating) || 5)),
        text: text.trim(),
        createdAt: now,
      },
      ...appState.comments,
    ];
    await persistState({ ...appState, comments });
  },

  async addStore({ groupId = 'outras', branchName, street = '', neighborhood = '', city = 'São Paulo', state = 'SP', distanceMeters = 500, isOnline = false }) {
    const group = STORE_GROUPS[groupId] || STORE_GROUPS.outras;
    const nextId = Math.max(0, ...appState.stores.map((s) => s.id)) + 1;
    const newStore = {
      id: nextId,
      groupId,
      groupName: group.name,
      branchName: branchName.trim(),
      street: street.trim(),
      neighborhood: neighborhood.trim(),
      city: city.trim(),
      state: state.trim().toUpperCase(),
      distanceMeters: isOnline ? null : Number(distanceMeters) || 500,
      isOnline: Boolean(isOnline),
      isFavorite: false,
      latitude: -23.55,
      longitude: -46.63,
      phone: '',
    };
    await persistState({
      ...appState,
      stores: [...appState.stores, newStore],
    });
    return enrichStore(newStore);
  },

  async toggleFavoriteStore(storeId) {
    const stores = appState.stores.map((s) =>
      s.id === storeId ? { ...s, isFavorite: !s.isFavorite } : s
    );
    await persistState({ ...appState, stores });
  },

  getPurchases() {
    const storeMap = new Map(appState.stores.map((s) => [s.id, enrichStore(s)]));
    return appState.purchases
      .slice()
      .sort((a, b) => (b.finalizedAt ? 0 : 1) - (a.finalizedAt ? 0 : 1) || b.createdAt - a.createdAt)
      .map((pu) => {
        const store = storeMap.get(pu.storeId) || null;
        let checkedTotal = 0;
        let fullTotal = 0;
        let checkedCount = 0;
        for (const it of pu.items) {
          const line = (it.price || 0) * (it.quantity || 1);
          fullTotal += line;
          if (it.checked) {
            checkedTotal += line;
            checkedCount++;
          }
        }
        return {
          ...pu,
          store,
          checkedTotal,
          fullTotal,
          checkedCount,
          totalItems: pu.items.length,
        };
      });
  },

  getPurchaseById(purchaseId) {
    return this.getPurchases().find((p) => p.id === purchaseId) || null;
  },

  async startPurchase({ name, storeId, shopListId = null }) {
    const now = Date.now();
    const store = this.getStoreById(storeId);
    const nextId = Math.max(0, ...appState.purchases.map((p) => p.id)) + 1;

    let items = [];
    if (shopListId) {
      const list = appState.shoplists.find((l) => l.id === shopListId);
      if (list) {
        items = list.items.map((it, idx) => {
          const storePrice = it.productId
            ? appState.prices.find((p) => p.productId === it.productId && p.storeId === storeId)
            : null;
          const fallbackStats = it.productId ? getPriceStatsForProduct(appState, it.productId) : null;
          return {
            id: nextId * 1000 + idx + 1,
            productId: it.productId || null,
            name: it.name,
            quantity: it.quantity || 1,
            unit: it.unit || 'un',
            price: storePrice?.value ?? fallbackStats?.minPrice ?? 0,
            checked: false,
          };
        });
      }
    }

    const purchaseName =
      name || (store ? `Compra em ${store.groupName} (${store.branchName})` : 'Nova Compra');

    const newPurchase = {
      id: nextId,
      name: purchaseName,
      storeId,
      createdAt: now,
      finalizedAt: null,
      items,
    };

    await persistState({
      ...appState,
      purchases: [newPurchase, ...appState.purchases],
    });
    return newPurchase;
  },

  async addPurchaseItem(purchaseId, { productId = null, name, quantity = 1, unit = 'un', price = null }) {
    const purchase = appState.purchases.find((p) => p.id === purchaseId);
    if (!purchase) return;
    const prod = productId ? resolveProduct(appState, productId) : null;
    const storePrice = productId
      ? appState.prices.find((p) => p.productId === productId && p.storeId === purchase.storeId)
      : null;
    const fallbackStats = productId ? getPriceStatsForProduct(appState, productId) : null;
    const finalPrice = price !== null ? Number(price) : storePrice?.value ?? fallbackStats?.minPrice ?? 0;

    const purchases = appState.purchases.map((p) => {
      if (p.id !== purchaseId) return p;
      const nextItemId = Math.max(1000, ...p.items.map((it) => it.id)) + 1;
      return {
        ...p,
        items: [
          ...p.items,
          {
            id: nextItemId,
            productId: productId || null,
            name: (name || prod?.name || 'Produto').trim(),
            quantity,
            unit: unit || prod?.unitAbbr || 'un',
            price: finalPrice,
            checked: true,
          },
        ],
      };
    });

    await persistState({ ...appState, purchases });
  },

  async updatePurchaseItem(purchaseId, itemId, patch) {
    const purchases = appState.purchases.map((p) => {
      if (p.id !== purchaseId) return p;
      return {
        ...p,
        items: p.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
      };
    });
    await persistState({ ...appState, purchases });
  },

  async removePurchaseItem(purchaseId, itemId) {
    const purchases = appState.purchases.map((p) => {
      if (p.id !== purchaseId) return p;
      return {
        ...p,
        items: p.items.filter((it) => it.id !== itemId),
      };
    });
    await persistState({ ...appState, purchases });
  },

  async finalizePurchase(purchaseId) {
    const purchase = appState.purchases.find((p) => p.id === purchaseId);
    if (!purchase) return;
    const now = Date.now();

    // Atualiza o banco local de preços com os valores reais pagos na compra!
    let nextPrices = [...appState.prices];
    for (const it of purchase.items) {
      if (it.checked && it.productId && it.price > 0) {
        const existingIdx = nextPrices.findIndex(
          (pr) => pr.productId === it.productId && pr.storeId === purchase.storeId
        );
        if (existingIdx >= 0) {
          nextPrices[existingIdx] = {
            ...nextPrices[existingIdx],
            value: Number(it.price),
            source: 'user',
            description: 'Atualizado via compra finalizada',
            updatedAt: now,
          };
        } else {
          const nextPriceId = Math.max(0, ...nextPrices.map((pr) => pr.id)) + 1;
          nextPrices.unshift({
            id: nextPriceId,
            productId: it.productId,
            storeId: purchase.storeId,
            value: Number(it.price),
            originalValue: null,
            source: 'user',
            description: 'Atualizado via compra finalizada',
            updatedAt: now,
          });
        }
      }
    }

    const purchases = appState.purchases.map((p) =>
      p.id === purchaseId ? { ...p, finalizedAt: now } : p
    );

    await persistState({ ...appState, prices: nextPrices, purchases });
  },

  async updateSettings(patch) {
    await persistState({
      ...appState,
      settings: { ...appState.settings, ...patch },
    });
  },

  async updateUserLocation(loc) {
    if (!loc) return null;
    const uLat = loc.latitude;
    const uLon = loc.longitude;
    const stores = appState.stores.map((s) => {
      if (s.isOnline) return s;
      if (Number.isFinite(uLat) && Number.isFinite(uLon) && Number.isFinite(s.latitude) && Number.isFinite(s.longitude)) {
        return {
          ...s,
          distanceMeters: haversineMeters(uLat, uLon, s.latitude, s.longitude),
        };
      }
      return s;
    });

    const cityLabel = loc.city ? `${loc.city}${loc.state ? ' - ' + loc.state : ''}` : 'Todas';
    const nextState = {
      ...appState,
      stores,
      settings: {
        ...appState.settings,
        userLocation: loc,
        selectedCity: cityLabel,
      },
    };
    await persistState(nextState);
    return loc;
  },

  async upsertDiscoveredStores(discoveredList) {
    if (!Array.isArray(discoveredList) || discoveredList.length === 0) return 0;
    const uLoc = appState.settings?.userLocation;
    let stores = [...appState.stores];
    let added = 0;
    let nextId = Math.max(0, ...stores.map((s) => s.id)) + 1;

    for (const d of discoveredList) {
      const group = STORE_GROUPS[d.groupId] || STORE_GROUPS.outras;
      const gName = d.groupId === 'outras' && d.customGroupName ? d.customGroupName : group.name;
      const exists = stores.find(
        (s) =>
          normalizeText(s.city) === normalizeText(d.city) &&
          (normalizeText(s.groupName) === normalizeText(gName) ||
            normalizeText(`${s.groupName} ${s.branchName}`) === normalizeText(`${gName} ${d.branchName}`)) &&
          normalizeText(s.branchName) === normalizeText(d.branchName)
      );
      if (exists) continue;

      let dist = d.distanceMeters ?? null;
      if (
        dist === null &&
        Number.isFinite(uLoc?.latitude) &&
        Number.isFinite(uLoc?.longitude) &&
        Number.isFinite(d.latitude) &&
        Number.isFinite(d.longitude)
      ) {
        dist = haversineMeters(uLoc.latitude, uLoc.longitude, d.latitude, d.longitude);
      }

      stores.push({
        id: nextId++,
        groupId: d.groupId || 'outras',
        groupName: gName,
        branchName: d.branchName || d.city || 'Centro',
        street: d.street || '',
        neighborhood: d.neighborhood || '',
        city: d.city || uLoc?.city || '',
        state: (d.state || uLoc?.state || '').toUpperCase(),
        distanceMeters: dist,
        isOnline: Boolean(d.isOnline),
        isFavorite: false,
        latitude: d.latitude ?? null,
        longitude: d.longitude ?? null,
        phone: '',
      });
      added++;
    }

    if (added > 0) {
      await persistState({ ...appState, stores });
    }
    return added;
  },

  ensureStoreIdInMemory(storesArr, entry, userLocation) {
    if (entry.storeId && storesArr.some((s) => s.id === entry.storeId)) {
      return entry.storeId;
    }
    const groupId = entry.groupId || 'outras';
    const group = STORE_GROUPS[groupId] || STORE_GROUPS.outras;
    const targetCity = entry.city || userLocation?.city || 'Brasil (Online)';
    const targetState = (entry.state || userLocation?.state || 'BR').toUpperCase();
    const normBranch = normalizeText(entry.branchName || '');

    // Se vier de nota fiscal (SEFAZ-BA) ou tiver filial/bairro específico, distingue filiais reais
    if ((entry.source === 'sefaz_ba' || entry.rawStoreName) && normBranch) {
      const exactBranch = storesArr.find(
        (s) =>
          normalizeText(s.city) === normalizeText(targetCity) &&
          normalizeText(s.branchName) === normBranch &&
          s.groupId === groupId
      );
      if (exactBranch) {
        if (Number.isFinite(entry.distanceMeters)) {
          exactBranch.distanceMeters = entry.distanceMeters;
        }
        if (entry.storeAddress && (!exactBranch.street || exactBranch.street === 'Nota Fiscal SEFAZ-BA')) {
          exactBranch.street = entry.storeAddress;
        }
        if (entry.storeLatitude && !exactBranch.latitude) {
          exactBranch.latitude = entry.storeLatitude;
        }
        if (entry.storeLongitude && !exactBranch.longitude) {
          exactBranch.longitude = entry.storeLongitude;
        }
        return exactBranch.id;
      }

      const displayGroupName =
        groupId === 'outras' && entry.rawStoreName
          ? entry.rawStoreName.split('•')[0].trim().slice(0, 32)
          : group.name;

      const nextId = Math.max(0, ...storesArr.map((s) => s.id)) + 1;
      storesArr.push({
        id: nextId,
        groupId,
        groupName: displayGroupName,
        branchName: entry.branchName,
        street: entry.storeAddress || (entry.neighborhood ? `Bairro ${entry.neighborhood}` : 'Nota Fiscal SEFAZ-BA'),
        neighborhood: entry.neighborhood || userLocation?.neighborhood || '',
        city: targetCity,
        state: targetState,
        distanceMeters: Number.isFinite(entry.distanceMeters)
          ? entry.distanceMeters
          : entry.isOnline
            ? null
            : 500,
        isOnline: Boolean(entry.isOnline),
        isFavorite: false,
        latitude: entry.storeLatitude ?? userLocation?.latitude ?? null,
        longitude: entry.storeLongitude ?? userLocation?.longitude ?? null,
        phone: '',
      });
      return nextId;
    }

    // Tenta localizar loja da mesma bandeira na cidade do usuário
    const inCity = storesArr.find(
      (s) =>
        s.groupId === groupId &&
        normalizeText(s.city) === normalizeText(targetCity)
    );
    if (inCity) return inCity.id;

    // Tenta localizar loja da mesma bandeira no estado do usuário
    const inState = storesArr.find(
      (s) =>
        s.groupId === groupId &&
        normalizeText(s.state) === normalizeText(targetState)
    );
    if (inState) return inState.id;

    // Cria nova entrada regional da bandeira na cidade do usuário!
    const nextId = Math.max(0, ...storesArr.map((s) => s.id)) + 1;
    storesArr.push({
      id: nextId,
      groupId,
      groupName: group.name,
      branchName: entry.branchName || `${targetCity} (Online/Regional)`,
      street: 'Cotação Online Regionalizada',
      neighborhood: userLocation?.neighborhood || '',
      city: targetCity,
      state: targetState,
      distanceMeters: entry.isOnline ? null : 500,
      isOnline: Boolean(entry.isOnline),
      isFavorite: false,
      latitude: userLocation?.latitude ?? null,
      longitude: userLocation?.longitude ?? null,
      phone: '',
    });
    return nextId;
  },

  async upsertScrapedCoupons(list) {
    if (!Array.isArray(list) || list.length === 0) return 0;
    const now = Date.now();
    const coupons = [...(appState.coupons || [])];
    let addedOrUpdated = 0;

    for (const item of list) {
      if (!item || !item.title) continue;
      const itemId =
        item.id ||
        `${item.groupId || 'outras'}_${normalizeText(item.title).replace(/\s+/g, '_').slice(0, 48)}`;

      const record = {
        id: itemId,
        groupId: item.groupId || 'outras',
        storeName: item.storeName || STORE_GROUPS[item.groupId]?.name || 'Supermercado',
        title: item.title.trim(),
        description: (item.description || '').trim(),
        discountLabel: item.discountLabel || 'Cupom / Oferta',
        code: item.code || null,
        url: item.url || '',
        validUntil: item.validUntil || null,
        sourceName: item.sourceName || 'Raspagem Web',
        sourceType: item.sourceType || 'scraper',
        city: item.city || null,
        state: item.state || null,
        updatedAt: item.updatedAt || now,
      };

      const idx = coupons.findIndex(
        (c) =>
          c.id === record.id ||
          (normalizeText(c.storeName) === normalizeText(record.storeName) &&
            normalizeText(c.title) === normalizeText(record.title))
      );
      if (idx >= 0) {
        coupons[idx] = { ...coupons[idx], ...record };
      } else {
        coupons.unshift(record);
      }
      addedOrUpdated++;
    }

    if (addedOrUpdated > 0) {
      await persistState({
        ...appState,
        coupons: coupons.slice(0, 120),
        settings: { ...appState.settings, lastScrapeAt: now },
      });
    }
    return addedOrUpdated;
  },

  async applyScrapedPrices(entries) {
    let count = 0;
    const now = Date.now();
    let prices = [...appState.prices];
    let customProducts = [...(appState.customProducts || [])];
    let stores = [...appState.stores];
    const uLoc = appState.settings?.userLocation;

    for (const entry of entries) {
      let targetProductId = entry.productId;

      // Match automático nos 28.231 produtos do APK se vier código de barras EAN!
      if (!targetProductId && entry.barcode) {
        const apkMatch = findProductByBarcode(
          { ...appState, customProducts },
          entry.barcode
        );
        if (apkMatch?.product) {
          targetProductId = apkMatch.product.id;
        }
      }

      if (!targetProductId && entry.productName) {
        const existingIdx = customProducts.findIndex(
          (c) => normalizeText(c.name) === normalizeText(entry.productName)
        );
        if (existingIdx >= 0) {
          targetProductId = customProducts[existingIdx].id;
          if ((entry.imageUrl && !customProducts[existingIdx].imageUrl) || (entry.brand && !customProducts[existingIdx].brand)) {
            customProducts[existingIdx] = {
              ...customProducts[existingIdx],
              imageUrl: customProducts[existingIdx].imageUrl || entry.imageUrl || null,
              brand: customProducts[existingIdx].brand || entry.brand || null,
            };
          }
        } else {
          const nextProdId = Math.max(900000, ...customProducts.map((p) => p.id)) + 1;
          const newProd = {
            id: nextProdId,
            type: 0,
            barcode: entry.barcode || null,
            hashedBarcode: entry.barcode ? hashBarcodeBoaLista(entry.barcode) : null,
            name: entry.productName.trim(),
            sourceName: entry.productName.trim(),
            normName: normalizeText(entry.productName),
            unitId: 4,
            unitAbbr: entry.unitAbbr || 'un',
            pricingQty: 1,
            categoryId: entry.categoryId || 75,
            topCategoryId: entry.categoryId || 75,
            imageUrl: entry.imageUrl || null,
            brand: entry.brand || null,
            isCustom: true,
          };
          customProducts.unshift(newProd);
          targetProductId = newProd.id;
        }
      }

      const resolvedStoreId = this.ensureStoreIdInMemory(stores, entry, uLoc);
      if (!targetProductId || !resolvedStoreId || !(entry.value > 0)) continue;

      const idx = prices.findIndex(
        (p) => p.productId === targetProductId && p.storeId === resolvedStoreId
      );
      if (idx >= 0) {
        prices[idx] = {
          ...prices[idx],
          value: Number(entry.value),
          originalValue: entry.originalValue ? Number(entry.originalValue) : prices[idx].originalValue,
          source: entry.source || 'store',
          description: entry.description || 'Raspagem Varejo Online',
          imageUrl: entry.imageUrl || prices[idx].imageUrl || null,
          productUrl: entry.productUrl || prices[idx].productUrl || null,
          promoTag: entry.promoTag || prices[idx].promoTag || null,
          validUntil: entry.validUntil || prices[idx].validUntil || null,
          brand: entry.brand || prices[idx].brand || null,
          storeAddress: entry.storeAddress || prices[idx].storeAddress || null,
          updatedAt: now,
        };
      } else {
        const nextPriceId = Math.max(0, ...prices.map((p) => p.id)) + 1;
        prices.unshift({
          id: nextPriceId,
          productId: targetProductId,
          storeId: resolvedStoreId,
          value: Number(entry.value),
          originalValue: entry.originalValue ? Number(entry.originalValue) : null,
          source: entry.source || 'store',
          description: entry.description || 'Raspagem Varejo Online',
          imageUrl: entry.imageUrl || null,
          productUrl: entry.productUrl || null,
          promoTag: entry.promoTag || null,
          validUntil: entry.validUntil || null,
          brand: entry.brand || null,
          storeAddress: entry.storeAddress || null,
          updatedAt: now,
        });
      }
      count++;
    }

    await persistState({
      ...appState,
      stores,
      customProducts,
      prices,
      settings: { ...appState.settings, lastScrapeAt: now },
    });
    return count;
  },

  getInvoices(opts) {
    return getInvoices(appState, opts);
  },

  async saveInvoice(data) {
    const now = Date.now();
    const cleanKey = String(data?.accessKey || '').replace(/\D/g, '');
    const invoices = [...(appState.invoices || [])];
    const items = Array.isArray(data?.items) ? data.items : [];
    const existingIdx = cleanKey
      ? invoices.findIndex((i) => i.accessKey === cleanKey && cleanKey.length === 44)
      : -1;

    const record = {
      id: existingIdx >= 0 ? invoices[existingIdx].id : (data?.id || `nf_${now}_${Math.floor(Math.random() * 1000)}`),
      accessKey: cleanKey,
      model: data?.model || 'NFC-e',
      number: String(data?.number || '').trim(),
      series: String(data?.series || '').trim(),
      storeName: String(data?.storeName || 'Estabelecimento').trim(),
      cnpj: String(data?.cnpj || '').trim(),
      groupId: data?.groupId || 'outras',
      city: String(data?.city || '').trim(),
      state: String(data?.state || '').trim().toUpperCase(),
      issueDate: String(data?.issueDate || '').trim(),
      issueTime: String(data?.issueTime || '').trim(),
      totalValue: Number(data?.totalValue) || 0,
      subtotalValue: Number(data?.subtotalValue ?? data?.totalValue) || 0,
      discountValue: Number(data?.discountValue) || 0,
      paymentMethod: String(data?.paymentMethod || 'Não informado').trim(),
      category: String(data?.category || 'Supermercado').trim(),
      items,
      itemsCount: Number(data?.itemsCount) || items.length,
      qrUrl: String(data?.qrUrl || '').trim(),
      notes: String(data?.notes || '').trim(),
      sourceStatus: data?.sourceStatus || 'manual',
      createdAt: existingIdx >= 0 ? invoices[existingIdx].createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      invoices[existingIdx] = record;
    } else {
      invoices.unshift(record);
    }

    await persistState({ ...appState, invoices });
    return { record, updated: existingIdx >= 0 };
  },

  async updateInvoice(id, patch) {
    const now = Date.now();
    const invoices = (appState.invoices || []).map((inv) =>
      inv.id === id ? { ...inv, ...patch, updatedAt: now } : inv
    );
    await persistState({ ...appState, invoices });
  },

  async deleteInvoice(id) {
    const invoices = (appState.invoices || []).filter((inv) => inv.id !== id);
    await persistState({ ...appState, invoices });
  },

  getInventory(opts) {
    return getInventory(appState, opts);
  },

  getInventoryItemByBarcode(rawBarcode) {
    const clean = normalizeBarcode(rawBarcode);
    if (!clean) return null;
    return (
      (appState.inventory || []).find(
        (it) => normalizeBarcode(it?.barcode) === clean
      ) || null
    );
  },

  async saveInventoryItem(itemInput = {}) {
    const now = Date.now();
    const cleanBar = normalizeBarcode(itemInput.barcode || '');
    const previousItem = itemInput.id
      ? (appState.inventory || []).find((it) => it.id === itemInput.id) || null
      : null;
    const previousBarcode = previousItem?.barcode || '';

    const res = upsertInventoryItemSafely(
      appState.inventory || [],
      { ...itemInput, barcode: cleanBar },
      now
    );

    if (res.duplicate) {
      return {
        ok: false,
        duplicate: true,
        updated: false,
        existing: res.existing,
        record: res.existing,
      };
    }

    const { record, inventory } = res;

    // Fonte única de verdade: sempre sincroniza inventory -> customProducts (recalculando normName) -> shoplists
    let customProducts = [...(appState.customProducts || [])];
    let shoplists = [...(appState.shoplists || [])];
    if (record.barcode) {
      const syncRes = syncCatalogAndListsWithInventoryItem(
        { ...appState, customProducts, shoplists },
        record,
        previousBarcode
      );
      customProducts = syncRes.customProducts;
      shoplists = syncRes.shoplists;
    }

    await persistState({ ...appState, inventory, customProducts, shoplists });
    return {
      ok: true,
      duplicate: false,
      updated: res.updated,
      record,
    };
  },

  async updateInventoryItem(id, patch = {}) {
    const now = Date.now();
    const previousItem = (appState.inventory || []).find((it) => it.id === id) || null;
    if (!previousItem) return;

    let updatedRecord = null;
    const inventory = (appState.inventory || []).map((it) => {
      if (it.id !== id) return it;
      const cleanBar = patch.barcode !== undefined ? normalizeBarcode(patch.barcode) : it.barcode;
      const nameChanged = patch.name !== undefined && String(patch.name).trim() !== String(it.name || '').trim();
      const nextPatch = { ...patch };
      // Nunca sobrescreve sourceName já gravado
      if (it.sourceName) {
        nextPatch.sourceName = it.sourceName;
      }
      if (nameChanged) {
        nextPatch.name = String(patch.name).trim();
        nextPatch.nameEditedByUser = true;
        nextPatch.needsNameReview = false;
      }
      updatedRecord = {
        ...it,
        ...nextPatch,
        sourceName: it.sourceName || nextPatch.sourceName || it.name,
        barcode: cleanBar,
        updatedAt: now,
      };
      return updatedRecord;
    });

    const shouldSyncCatalog = Boolean(
      updatedRecord &&
        updatedRecord.barcode &&
        (patch.name !== undefined ||
          patch.barcode !== undefined ||
          patch.brand !== undefined ||
          patch.quantity !== undefined ||
          patch.imageUrl !== undefined)
    );

    if (shouldSyncCatalog) {
      const syncRes = syncCatalogAndListsWithInventoryItem(
        appState,
        updatedRecord,
        previousItem.barcode || ''
      );
      await persistState({
        ...appState,
        inventory,
        customProducts: syncRes.customProducts,
        shoplists: syncRes.shoplists,
      });
    } else {
      await persistState({ ...appState, inventory });
    }
  },

  findUnbarcodedInventoryMatch(candidateName = '') {
    return findUnbarcodedInventoryMatch(appState.inventory || [], candidateName);
  },

  async runInventoryMigration() {
    const preRaw = JSON.stringify(appState);
    const mig = migrateAppStateInventory(appState);
    lastMigrationReport = mig.report;
    if (mig.report.totalChanged > 0 || mig.report.customProductsSynced > 0) {
      try {
        await AsyncStorage.setItem(PRE_MIGRATION_BACKUP_KEY, preRaw);
      } catch (e) {}
      await persistState(mig.state);
    }
    return mig.report;
  },

  getLastMigrationReport() {
    return lastMigrationReport;
  },

  async adjustInventoryStock(id, delta = 1) {
    const now = Date.now();
    const inventory = (appState.inventory || []).map((it) => {
      if (it.id !== id) return it;
      const cur = Number(it.stockQty ?? 1);
      return {
        ...it,
        stockQty: Math.max(0, cur + Number(delta || 0)),
        updatedAt: now,
      };
    });
    await persistState({ ...appState, inventory });
  },

  async deleteInventoryItem(id) {
    const inventory = (appState.inventory || []).filter((it) => it.id !== id);
    await persistState({ ...appState, inventory });
  },

  async clearAllInventory() {
    await persistState({ ...appState, inventory: [] });
  },

  async importInventoryFromJson(rawJsonOrObj, mode = 'merge', options = {}) {
    const parsed = parseInventoryJsonPayload(rawJsonOrObj);
    if (!parsed.ok) return parsed;

    const now = Date.now();
    const toTs = (val, fallback) => {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
      if (typeof val === 'string' && val.trim()) {
        const ms = Date.parse(val);
        if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
      }
      return fallback;
    };

    const normalizedIncoming = parsed.items.map((it, idx) => {
      const cleanBar = normalizeBarcode(it.barcode || '');
      const priceNum = Number(it.price);
      const price = Number.isFinite(priceNum) && priceNum >= 0 ? Number(priceNum.toFixed(2)) : 0;
      const qtyNum = Number(it.stockQty ?? 1);
      const stockQty = Number.isFinite(qtyNum) ? Math.max(0, Math.round(qtyNum)) : 1;
      const sefazNum = Number(it.lowestSefazPrice);
      const lowestSefazPrice =
        it.lowestSefazPrice !== null &&
        it.lowestSefazPrice !== undefined &&
        it.lowestSefazPrice !== '' &&
        Number.isFinite(sefazNum) &&
        sefazNum > 0
          ? Number(sefazNum.toFixed(2))
          : null;
      const name = String(it.name || '').trim() || (cleanBar ? `Produto ${cleanBar}` : `Item ${idx + 1}`);
      return {
        id: it.id ? String(it.id) : `inv_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        barcode: cleanBar,
        name,
        sourceName: it.sourceName ? String(it.sourceName).trim() : name,
        brand: String(it.brand || '').trim(),
        quantity: String(it.quantity || '').trim(),
        categories: String(it.category || it.categories || 'Mercearia').trim() || 'Mercearia',
        price,
        stockQty,
        lowestSefazPrice,
        bestSefazStore: String(it.bestSefazStore || '').trim(),
        bestSefazAddress: String(it.bestSefazAddress || '').trim(),
        imageUrl: it.imageUrl ? String(it.imageUrl).trim() : null,
        notes: String(it.notes || '').trim(),
        createdAt: toTs(it.createdAt, now),
        updatedAt: toTs(it.updatedAt, now),
      };
    });

    let nextInventory = [];
    let added = 0;
    let skipped = 0;

    if (mode === 'replace') {
      nextInventory = normalizedIncoming;
      added = normalizedIncoming.length;
    } else {
      nextInventory = [...(appState.inventory || [])];
      const existingBarcodes = new Set(
        nextInventory.map((it) => normalizeBarcode(it?.barcode || '')).filter(Boolean)
      );
      const existingIds = new Set(nextInventory.map((it) => String(it?.id || '')).filter(Boolean));
      const existingNames = new Set(
        nextInventory
          .filter((it) => !normalizeBarcode(it?.barcode || ''))
          .map((it) => normalizeText(it?.name || ''))
          .filter(Boolean)
      );

      for (const item of normalizedIncoming) {
        const dupByBar = item.barcode && existingBarcodes.has(item.barcode);
        const dupById = item.id && existingIds.has(item.id);
        const dupByName = !item.barcode && existingNames.has(normalizeText(item.name));
        if (dupByBar || dupById || dupByName) {
          skipped += 1;
          continue;
        }
        nextInventory.push(item);
        if (item.barcode) existingBarcodes.add(item.barcode);
        if (item.id) existingIds.add(item.id);
        if (!item.barcode) existingNames.add(normalizeText(item.name));
        added += 1;
      }
    }

    let customProducts = [...(appState.customProducts || [])];
    let shoplists = [...(appState.shoplists || [])];
    for (const record of nextInventory) {
      if (record.barcode) {
        const syncRes = syncCatalogAndListsWithInventoryItem(
          { ...appState, customProducts, shoplists },
          record,
          ''
        );
        customProducts = syncRes.customProducts;
        shoplists = syncRes.shoplists;
      }
    }

    await persistState(
      { ...appState, inventory: nextInventory, customProducts, shoplists },
      { skipAutoBackup: Boolean(options?.skipAutoBackup) }
    );
    return {
      ok: true,
      mode: mode === 'replace' ? 'replace' : 'merge',
      added,
      skipped,
      total: nextInventory.length,
    };
  },

  async importBackupJSON(rawJsonString) {
    try {
      const parsed = typeof rawJsonString === 'string' ? JSON.parse(rawJsonString) : rawJsonString;
      if (!parsed || !Array.isArray(parsed.stores) || !Array.isArray(parsed.prices)) {
        return { ok: false, error: 'JSON inválido: faltam estruturas principais de lojas/preços.' };
      }
      const candidateState = {
        ...createInitialAppState(),
        ...parsed,
        coupons: Array.isArray(parsed.coupons) ? parsed.coupons : buildSeedCoupons(),
        invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
        settings: {
          ...createInitialAppState().settings,
          ...(parsed.settings || {}),
        },
      };
      try {
        await AsyncStorage.setItem(
          PRE_MIGRATION_BACKUP_KEY,
          typeof rawJsonString === 'string' ? rawJsonString : JSON.stringify(parsed)
        );
      } catch (e) {}
      const mig = migrateAppStateInventory(candidateState);
      lastMigrationReport = mig.report;
      const nextState = mig.state;
      await persistState(nextState);
      return {
        ok: true,
        migrationReport: mig.report,
        counts: {
          inventory: nextState.inventory.length,
          invoices: nextState.invoices.length,
          prices: nextState.prices.length,
          stores: nextState.stores.length,
        },
      };
    } catch (e) {
      return { ok: false, error: e?.message || 'Erro ao ler JSON de backup.' };
    }
  },

  exportBackupJSON() {
    return JSON.stringify(appState, null, 2);
  },

  async resetToDefaultSeed() {
    await persistState(createInitialAppState());
  },
};

export default databaseService;
