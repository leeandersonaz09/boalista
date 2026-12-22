import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  ScrollView,
  Alert,
  Platform,
  Image,
  KeyboardAvoidingView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import { formatStoreFullAddress, inferStoreGroupId } from '../services/locationService';
import { lookupBarcodeMultiSource, searchSefazBaPrecoDaHora } from '../services/sefazBaService';
import {
  exportInventoryToExcelFile,
  exportInventoryToCsvFile,
  exportInventoryToHtmlFile,
  exportInventoryToJsonFile,
} from '../services/excelExportService';
import {
  DEFAULT_INVENTORY_JSON_FILENAME,
  loadInventoryAutoBackupConfig,
  subscribeInventoryAutoBackup,
  getInventoryAutoBackupState,
  isInventoryAutoBackupSupported,
  pickInventoryBackupDirectory,
  syncInventoryBackupNow,
  disableInventoryAutoBackup,
  readConfiguredInventoryBackup,
} from '../services/inventoryAutoBackupService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import ProductIcon from '../components/ProductIcon';
import PriceSourceBadge from '../components/PriceSourceBadge';
import StoreBadge from '../components/StoreBadge';
import StoreAddressModal from '../components/StoreAddressModal';

function parseDecimalInput(raw) {
  const clean = String(raw || '').replace(/[^\d.,]/g, '').trim();
  if (!clean) return null;
  const normalized =
    clean.includes(',') && clean.includes('.')
      ? clean.replace(/\./g, '').replace(',', '.')
      : clean.includes(',')
        ? clean.replace(',', '.')
        : clean;
  const num = Number(normalized);
  return Number.isFinite(num) && num >= 0 ? Number(num.toFixed(2)) : null;
}

function formatMoneyEdit(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n.toFixed(2).replace('.', ',') : '';
}

function formatSyncTimeLabel(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '';
  try {
    const d = new Date(n);
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch (e) {
    return '';
  }
}

export default function InventoryScreen({ navigation, route }) {
  const { state } = useAppDatabase();
  const insets = useSafeAreaInsets();
  const modalBottomPad = Math.max(20, insets.bottom + 12);
  const userLoc = state.settings?.userLocation || null;

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'price_asc' | 'name'

  // Scanner & Busca Multi-Fontes
  const [scannerVisible, setScannerVisible] = useState(false);
  const [torch, setTorch] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const isProcessingRef = useRef(false);
  const [manualCodeVisible, setManualCodeVisible] = useState(false);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [scanNameInput, setScanNameInput] = useState('');
  const [scanBrandInput, setScanBrandInput] = useState('');
  const [scanQtyInput, setScanQtyInput] = useState('');
  const [scanPriceInput, setScanPriceInput] = useState('');
  const [scanStockInput, setScanStockInput] = useState('1');
  const [permission, requestPermission] = useCameraPermissions();

  // Cadastro Manual / Edição
  const [formVisible, setFormVisible] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formBarcode, setFormBarcode] = useState('');
  const [formName, setFormName] = useState('');
  const [formBrand, setFormBrand] = useState('');
  const [formQty, setFormQty] = useState('');
  const [formCat, setFormCat] = useState('Mercearia');
  const [formPrice, setFormPrice] = useState('');
  const [formStock, setFormStock] = useState('1');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [autofilling, setAutofilling] = useState(false);

  // Comparador SEFAZ-BA ao Vivo
  const [compareVisible, setCompareVisible] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareItem, setCompareItem] = useState(null);
  const [compareData, setCompareData] = useState(null);

  // Exportação
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exportScope, setExportScope] = useState('all'); // 'all' | 'filtered'
  const [exporting, setExporting] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);

  // Espelhamento JSON automático do estoque (pasta pública Android SAF)
  const [autoBackup, setAutoBackup] = useState(() => getInventoryAutoBackupState());
  const [autoBackupModalVisible, setAutoBackupModalVisible] = useState(false);
  const [autoBackupBusy, setAutoBackupBusy] = useState(false);

  // Modal de Endereço do Mercado + Waze / Google Maps
  const [selectedStoreModal, setSelectedStoreModal] = useState(null);
  const [resumeModalAfterAddress, setResumeModalAfterAddress] = useState(null);
  const addressFetchTokenRef = useRef(0);

  // Banner de confirmação no scanner contínuo ("Cadastrar Outro")
  const [lastSavedBanner, setLastSavedBanner] = useState('');
  const lastSavedTimerRef = useRef(null);

  useEffect(() => {
    const unsub = subscribeInventoryAutoBackup(setAutoBackup);
    loadInventoryAutoBackupConfig().catch(() => {});
    return () => {
      unsub();
      if (lastSavedTimerRef.current) clearTimeout(lastSavedTimerRef.current);
    };
  }, []);

  const showSavedBanner = (msg) => {
    if (lastSavedTimerRef.current) clearTimeout(lastSavedTimerRef.current);
    setLastSavedBanner(msg);
    lastSavedTimerRef.current = setTimeout(() => {
      setLastSavedBanner('');
      lastSavedTimerRef.current = null;
    }, 3200);
  };

  const allInventory = Array.isArray(state.inventory) ? state.inventory : [];
  const summary = useMemo(
    () =>
      databaseService.getInventory({
        query,
        category: selectedCategory,
        sortBy,
      }),
    [state.inventory, query, selectedCategory, sortBy]
  );
  const hasActiveFilter = allInventory.length > 0 && summary.items.length !== allInventory.length;

  const resetScannerState = () => {
    isProcessingRef.current = false;
    setScanned(false);
    setScanLoading(false);
    setScanResult(null);
    setScanNameInput('');
    setScanBrandInput('');
    setScanQtyInput('');
    setScanPriceInput('');
    setScanStockInput('1');
    setManualCodeInput('');
  };

  const openScanner = async () => {
    resetScannerState();
    if (Platform.OS === 'web') {
      setManualCodeVisible(true);
      return;
    }
    if (!permission?.granted) {
      await requestPermission();
    }
    setScannerVisible(true);
  };

  const processScannedCode = async (rawCode) => {
    const clean = String(rawCode || '').replace(/\D/g, '');
    if (clean.length < 4 || isProcessingRef.current) return;

    isProcessingRef.current = true;
    setScanned(true);
    setScanLoading(true);
    setManualCodeVisible(false);

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {}

    try {
      const invMatch = databaseService.getInventoryItemByBarcode(clean);
      if (invMatch) {
        setScanLoading(false);
        Alert.alert(
          'Produto já cadastrado',
          `"${invMatch.name}" (EAN ${clean}) já está cadastrado no seu estoque.\n\nQtd atual: ${invMatch.stockQty ?? 1} un. • Preço: ${formatCurrencyBRL(invMatch.price)}\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
          [
            {
              text: 'Manter e Escanear Outro',
              style: 'cancel',
              onPress: () => resetScannerState(),
            },
            {
              text: 'Abrir para Editar',
              onPress: () => {
                setScannerVisible(false);
                resetScannerState();
                openManualForm(invMatch);
              },
            },
          ]
        );
        return;
      }

      const apkMatch = databaseService.findProductByBarcode(clean);
      const multi = await lookupBarcodeMultiSource(clean, userLoc, {
        localCatalogName: apkMatch?.product?.name || '',
      });

      const resolvedName =
        multi?.ok && multi.name
          ? multi.name
          : invMatch?.name || apkMatch?.product?.name || '';

      if (!resolvedName) {
        Alert.alert(
          'Código Não Encontrado',
          `O EAN ${clean} não retornou dados no momento. Deseja cadastrar manualmente no estoque?`,
          [
            { text: 'Tentar outro', onPress: resetScannerState },
            {
              text: 'Cadastrar Manual',
              onPress: () => {
                setScannerVisible(false);
                resetScannerState();
                openManualForm({ barcode: clean });
              },
            },
          ]
        );
        return;
      }

      const sefazOffers = Array.isArray(multi?.sefazOffers) ? multi.sefazOffers : [];
      const lowestSefazPrice =
        multi?.lowestSefazPrice || invMatch?.lowestSefazPrice || null;
      const bestSefazStore =
        multi?.bestSefazStore || invMatch?.bestSefazStore || null;
      const bestSefazAddress =
        multi?.bestSefazAddress ||
        sefazOffers[0]?.storeInfo?.address ||
        invMatch?.bestSefazAddress ||
        null;
      const bestSefazLatitude =
        multi?.bestSefazLatitude ?? sefazOffers[0]?.storeInfo?.latitude ?? invMatch?.bestSefazLatitude ?? null;
      const bestSefazLongitude =
        multi?.bestSefazLongitude ?? sefazOffers[0]?.storeInfo?.longitude ?? invMatch?.bestSefazLongitude ?? null;
      const suggestedPrice =
        invMatch?.price > 0
          ? invMatch.price
          : lowestSefazPrice || 0;

      const sourceLabel = invMatch
        ? multi?.ok && sefazOffers.length > 0
          ? 'Estoque Local + SEFAZ-BA Ao Vivo'
          : 'Encontrado no Estoque Local'
        : multi?.ok
          ? multi.sourcesUsed?.join(' + ') || 'Consulta Online'
          : 'Catálogo Local';

      const showScanSheet = () => {
        const resolvedBrand = multi?.brand || invMatch?.brand || apkMatch?.product?.brand || '';
        const resolvedQty = multi?.quantity || invMatch?.quantity || '';
        const resolvedSourceName = multi?.sourceName || resolvedName;
        setScanResult({
          id: invMatch?.id || null,
          barcode: clean,
          name: resolvedName,
          sourceName: resolvedSourceName,
          nameSource: multi?.nameSource || (apkMatch?.product ? 'catalog_local' : 'scan'),
          needsNameReview: Boolean(multi?.needsNameReview),
          brand: resolvedBrand,
          quantity: resolvedQty,
          categories:
            multi?.categories ||
            invMatch?.categories ||
            (apkMatch?.product ? databaseService.getCategoryById(apkMatch.product.topCategoryId).name : 'Mercearia'),
          imageUrl: multi?.imageUrl || invMatch?.imageUrl || apkMatch?.product?.imageUrl || null,
          lowestSefazPrice,
          bestSefazStore,
          bestSefazAddress,
          bestSefazLatitude,
          bestSefazLongitude,
          sefazOffers,
          sefazSummary: multi?.sefazSummary || null,
          sourceLabel,
          isExisting: Boolean(invMatch),
          apkProductId: apkMatch?.product?.id || null,
        });
        setScanNameInput(resolvedName);
        setScanBrandInput(resolvedBrand);
        setScanQtyInput(resolvedQty);
        setScanPriceInput(formatMoneyEdit(suggestedPrice));
        setScanStockInput(String(invMatch?.stockQty ?? 1));
      };

      const unbarcoded = databaseService.findUnbarcodedInventoryMatch(resolvedName);
      if (unbarcoded) {
        setScanLoading(false);
        Alert.alert(
          'Item sem código de barras encontrado',
          `"${unbarcoded.name}" já existe no seu estoque sem EAN.\n\nDeseja vincular o código ${clean} a esse produto existente (mantendo seus dados) em vez de criar um duplicado?`,
          [
            { text: 'Criar Novo', onPress: showScanSheet },
            {
              text: 'Vincular EAN e Editar',
              onPress: async () => {
                await databaseService.updateInventoryItem(unbarcoded.id, { barcode: clean });
                setScannerVisible(false);
                resetScannerState();
                openManualForm({ ...unbarcoded, barcode: clean });
              },
            },
          ]
        );
        return;
      }

      showScanSheet();
    } catch (err) {
      Alert.alert('Erro na consulta', err?.message || 'Não foi possível consultar este código.');
      resetScannerState();
    } finally {
      setScanLoading(false);
    }
  };

  const handleSaveScanResult = async (goToDetails = false) => {
    if (!scanResult) return;
    const editedName = scanNameInput.trim() || scanResult.name;
    if (!editedName) {
      Alert.alert('Nome obrigatório', 'Informe o nome do produto antes de salvar.');
      return;
    }
    const parsedPrice = scanPriceInput.trim() ? parseDecimalInput(scanPriceInput) : 0;
    if (scanPriceInput.trim() && parsedPrice === null) {
      Alert.alert('Preço inválido', 'Digite um valor numérico, como 12,90.');
      return;
    }
    const parsedStock = Math.max(0, parseInt(scanStockInput || '1', 10) || 1);
    const originalSourceName = scanResult.sourceName || scanResult.name;
    const wasEdited = editedName !== originalSourceName;

    const executeSave = async (priceToSave) => {
      const saved = await databaseService.saveInventoryItem({
        id: scanResult.id || undefined,
        barcode: scanResult.barcode,
        name: editedName,
        sourceName: originalSourceName,
        nameEditedByUser: wasEdited,
        nameSource: wasEdited ? 'user_scan_edit' : (scanResult.nameSource || 'scan'),
        needsNameReview: wasEdited ? false : Boolean(scanResult.needsNameReview),
        brand: scanBrandInput.trim(),
        quantity: scanQtyInput.trim(),
        categories: scanResult.categories,
        imageUrl: scanResult.imageUrl,
        price: priceToSave,
        stockQty: parsedStock,
        lowestSefazPrice: scanResult.lowestSefazPrice,
        bestSefazStore: scanResult.bestSefazStore,
        bestSefazAddress:
          scanResult.bestSefazAddress || scanResult.sefazOffers?.[0]?.storeInfo?.address || null,
        bestSefazLatitude:
          scanResult.bestSefazLatitude ?? scanResult.sefazOffers?.[0]?.storeInfo?.latitude ?? null,
        bestSefazLongitude:
          scanResult.bestSefazLongitude ?? scanResult.sefazOffers?.[0]?.storeInfo?.longitude ?? null,
      });

      if (saved?.duplicate && saved.existing) {
        Alert.alert(
          'Produto já cadastrado',
          `"${saved.existing.name}" (EAN ${saved.existing.barcode || scanResult.barcode}) já está salvo no seu estoque.\n\nQtd atual: ${saved.existing.stockQty ?? 1} un. • Preço: ${formatCurrencyBRL(saved.existing.price)}\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
          [
            {
              text: 'Manter e Escanear Outro',
              style: 'cancel',
              onPress: () => resetScannerState(),
            },
            {
              text: 'Abrir para Editar',
              onPress: () => {
                setScannerVisible(false);
                resetScannerState();
                openManualForm(saved.existing);
              },
            },
          ]
        );
        return;
      }

      // Salva também cotações SEFAZ-BA retornadas no banco de preços do BoaLista
      if (Array.isArray(scanResult.sefazOffers) && scanResult.sefazOffers.length > 0) {
        const entries = scanResult.sefazOffers.slice(0, 10).map((off) => ({
          productId: scanResult.apkProductId || null,
          productName: editedName,
          barcode: scanResult.barcode,
          groupId: off.groupId,
          rawStoreName: off.storeInfo?.rawName || off.storeName,
          branchName: off.branchName,
          city: off.city || userLoc?.city || 'Salvador',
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
          imageUrl: off.imageUrl || scanResult.imageUrl,
          promoTag: off.promoTag,
        }));
        await databaseService.applyScrapedPrices(entries);
      }

      const barcodeSaved = saved.record.barcode;

      if (goToDetails && barcodeSaved) {
        setScannerVisible(false);
        resetScannerState();
        setLastSavedBanner('');
        const prodMatch = databaseService.findProductByBarcode(barcodeSaved);
        if (prodMatch?.product) {
          navigation.navigate('ProductDetail', {
            productId: prodMatch.product.id,
            barcode: barcodeSaved,
          });
          return;
        }
      }

      Alert.alert(
        saved.updated ? 'Estoque Atualizado' : 'Salvo no Estoque',
        `"${saved.record.name}" salvo (${saved.record.stockQty} un. • ${formatCurrencyBRL(saved.record.price)}).\n\nDeseja cadastrar outro produto agora?`,
        [
          {
            text: 'Ver Estoque',
            style: 'cancel',
            onPress: () => {
              setScannerVisible(false);
              resetScannerState();
              setLastSavedBanner('');
            },
          },
          {
            text: 'Cadastrar Outro',
            onPress: () => {
              resetScannerState();
              showSavedBanner(`"${saved.record.name}" salvo! Aponte para o próximo.`);
            },
          },
        ]
      );
    };

    if (!parsedPrice || parsedPrice <= 0) {
      Alert.alert(
        'Preço zerado (R$ 0,00)',
        'Deseja informar o preço do produto antes de salvar ou gravar como R$ 0,00?',
        [
          { text: 'Informar Preço', style: 'cancel' },
          {
            text: 'Salvar R$ 0,00',
            style: 'destructive',
            onPress: () => executeSave(0),
          },
        ]
      );
      return;
    }

    await executeSave(parsedPrice);
  };

  const openManualForm = (prefill = null) => {
    setEditingId(prefill?.id || null);
    setFormBarcode(prefill?.barcode || '');
    setFormName(prefill?.name || '');
    setFormBrand(prefill?.brand || '');
    setFormQty(prefill?.quantity || '');
    setFormCat(prefill?.categories || 'Mercearia');
    setFormPrice(formatMoneyEdit(prefill?.price));
    setFormStock(String(prefill?.stockQty ?? 1));
    setFormImageUrl(prefill?.imageUrl || '');
    setFormNotes(prefill?.notes || '');
    setFormVisible(true);
  };

  useEffect(() => {
    const editItemId = route?.params?.editItemId;
    if (!editItemId) return;
    const match = (state.inventory || []).find((it) => it.id === editItemId);
    if (match) {
      openManualForm(match);
    }
    navigation.setParams({ editItemId: undefined });
  }, [route?.params?.editItemId, state.inventory]);

  const handleAutofillByEan = async () => {
    const clean = String(formBarcode || '').replace(/\D/g, '');
    if (!/^\d{8,14}$/.test(clean)) {
      Alert.alert('EAN inválido', 'Informe 8 a 14 dígitos numéricos para autopreencher.');
      return;
    }
    const invMatch = databaseService.getInventoryItemByBarcode(clean);
    if (invMatch && invMatch.id !== editingId) {
      Alert.alert(
        'Produto já cadastrado',
        `"${invMatch.name}" (EAN ${clean}) já está salvo no seu estoque (${invMatch.stockQty ?? 1} un. • ${formatCurrencyBRL(invMatch.price)}).\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
        [
          { text: 'Manter como está', style: 'cancel' },
          { text: 'Abrir para Editar', onPress: () => openManualForm(invMatch) },
        ]
      );
      return;
    }
    setAutofilling(true);
    const localProd = databaseService.findProductByBarcode(clean)?.product;
    const online = await lookupBarcodeMultiSource(clean, userLoc, {
      localCatalogName: localProd?.name || '',
    });
    setAutofilling(false);

    if (online?.ok || localProd) {
      setFormBarcode(clean);
      if (editingId) {
        if (!formName.trim() && (online?.name || localProd?.name)) {
          setFormName(online?.name || localProd?.name);
        }
        if (!formBrand.trim() && (online?.brand || localProd?.brand)) {
          setFormBrand(online?.brand || localProd?.brand);
        }
        if (!formQty.trim() && online?.quantity) {
          setFormQty(online.quantity);
        }
        if (!formCat.trim() && online?.categories) {
          setFormCat(online.categories);
        }
        if (!formImageUrl.trim() && (online?.imageUrl || localProd?.imageUrl)) {
          setFormImageUrl(online?.imageUrl || localProd?.imageUrl);
        }
        if (!formPrice.trim() && online?.lowestSefazPrice > 0) {
          setFormPrice(formatMoneyEdit(online.lowestSefazPrice));
        }
      } else {
        setFormName(online?.name || localProd?.name || formName);
        setFormBrand(online?.brand || localProd?.brand || formBrand);
        setFormQty(online?.quantity || formQty);
        setFormCat(online?.categories || formCat);
        setFormImageUrl(online?.imageUrl || localProd?.imageUrl || formImageUrl);
        if (online?.lowestSefazPrice > 0 && !formPrice) {
          setFormPrice(formatMoneyEdit(online.lowestSefazPrice));
        }
      }
      Alert.alert(
        'Produto Identificado',
        `${online?.name || localProd?.name}${
          online?.lowestSefazPrice ? `\nMenor SEFAZ-BA: R$ ${formatMoneyEdit(online.lowestSefazPrice)} (${online.bestSefazStore})` : ''
        }`
      );
    } else {
      Alert.alert('Não encontrado', 'Nenhuma base online retornou este EAN. Preencha manualmente.');
    }
  };

  const handleSaveForm = async () => {
    if (!formName.trim()) {
      Alert.alert('Nome obrigatório', 'Informe pelo menos o nome do produto.');
      return;
    }
    const cleanBar = String(formBarcode || '').replace(/\D/g, '');
    const existingByBar = cleanBar ? databaseService.getInventoryItemByBarcode(cleanBar) : null;
    if (existingByBar && existingByBar.id !== editingId) {
      Alert.alert(
        'Produto já cadastrado',
        `"${existingByBar.name}" (EAN ${cleanBar}) já está no seu estoque.\n\nOs dados salvos foram mantidos. Deseja abrir o produto existente para editar?`,
        [
          { text: 'Manter como está', style: 'cancel' },
          { text: 'Abrir para Editar', onPress: () => openManualForm(existingByBar) },
        ]
      );
      return;
    }
    const parsedPrice = formPrice.trim() ? parseDecimalInput(formPrice) : 0;
    if (formPrice.trim() && parsedPrice === null) {
      Alert.alert('Preço inválido', 'Digite um valor como 12,90.');
      return;
    }
    const stockQty = Math.max(0, parseInt(formStock || '1', 10) || 0);

    const commitFormSave = async (priceToSave) => {
      const res = await databaseService.saveInventoryItem({
        id: editingId || undefined,
        barcode: cleanBar,
        name: formName.trim(),
        nameEditedByUser: true,
        nameSource: editingId ? 'user_edit' : 'user_manual',
        needsNameReview: false,
        brand: formBrand.trim(),
        quantity: formQty.trim(),
        categories: formCat.trim() || 'Mercearia',
        imageUrl: formImageUrl.trim() || null,
        price: priceToSave,
        stockQty,
        notes: formNotes.trim(),
      });
      if (res?.duplicate && res.existing) {
        Alert.alert(
          'Produto já cadastrado',
          `"${res.existing.name}" (EAN ${cleanBar}) já está no seu estoque.\n\nOs dados salvos foram mantidos. Deseja abrir o produto existente para editar?`,
          [
            { text: 'Manter como está', style: 'cancel' },
            { text: 'Abrir para Editar', onPress: () => openManualForm(res.existing) },
          ]
        );
        return;
      }
      if (editingId) {
        setFormVisible(false);
        return;
      }

      Alert.alert(
        'Produto Salvo no Estoque',
        `"${res.record.name}" salvo (${res.record.stockQty} un. • ${formatCurrencyBRL(res.record.price)}).\n\nDeseja cadastrar outro produto?`,
        [
          {
            text: 'Ver Estoque',
            style: 'cancel',
            onPress: () => setFormVisible(false),
          },
          {
            text: 'Escanear Próximo',
            onPress: () => {
              setFormVisible(false);
              openScanner();
            },
          },
          {
            text: 'Cadastrar Outro',
            onPress: () => openManualForm(null),
          },
        ]
      );
    };

    const runChecksAndSave = () => {
      if (!parsedPrice || parsedPrice <= 0) {
        Alert.alert(
          'Preço zerado (R$ 0,00)',
          'Deseja informar o preço do produto antes de salvar ou gravar como R$ 0,00?',
          [
            { text: 'Informar Preço', style: 'cancel' },
            {
              text: 'Salvar R$ 0,00',
              style: 'destructive',
              onPress: () => commitFormSave(0),
            },
          ]
        );
        return;
      }
      commitFormSave(parsedPrice);
    };

    if (!editingId && !cleanBar) {
      const unbarcodedMatch = databaseService.findUnbarcodedInventoryMatch(formName.trim());
      if (unbarcodedMatch) {
        Alert.alert(
          'Item sem código de barras encontrado',
          `"${unbarcodedMatch.name}" já está cadastrado sem EAN.\n\nDeseja abrir o existente para editar em vez de duplicar?`,
          [
            { text: 'Criar Mesmo Assim', onPress: runChecksAndSave },
            { text: 'Abrir Existente', onPress: () => openManualForm(unbarcodedMatch) },
          ]
        );
        return;
      }
      Alert.alert(
        'Produto sem código de barras',
        'Salvar sem EAN dificulta a comparação de preços. Deseja informar o código agora ou salvar mesmo assim?',
        [
          { text: 'Informar EAN', style: 'cancel' },
          { text: 'Salvar sem EAN', onPress: runChecksAndSave },
        ]
      );
      return;
    }

    runChecksAndSave();
  };

  const handleDeleteItem = (item) => {
    Alert.alert('Apagar Produto', `Deseja remover "${item.name}" do seu estoque?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar',
        style: 'destructive',
        onPress: async () => {
          await databaseService.deleteInventoryItem(item.id);
          setFormVisible(false);
        },
      },
    ]);
  };

  const handleCompareSefaz = async (item) => {
    setCompareItem(item);
    setCompareData(null);
    setCompareLoading(true);
    setCompareVisible(true);

    const res = await searchSefazBaPrecoDaHora({
      query: item.name,
      ean: item.barcode,
      userLocation: userLoc,
      radiusKm: 20,
    });
    setCompareData(res);
    setCompareLoading(false);

    if (res.ok && res.summary?.minPrice) {
      const topOffer = res.offers?.[0] || null;
      await databaseService.updateInventoryItem(item.id, {
        lowestSefazPrice: res.summary.minPrice,
        bestSefazStore: res.summary.bestStoreName,
        bestSefazAddress: topOffer?.storeInfo?.address || item.bestSefazAddress || null,
        bestSefazLatitude: topOffer?.storeInfo?.latitude ?? item.bestSefazLatitude ?? null,
        bestSefazLongitude: topOffer?.storeInfo?.longitude ?? item.bestSefazLongitude ?? null,
      });

      const apkProd = item.barcode ? databaseService.findProductByBarcode(item.barcode)?.product : null;
      const entries = res.offers.slice(0, 12).map((off) => ({
        productId: apkProd?.id || null,
        productName: item.name,
        barcode: item.barcode || off.ean,
        groupId: off.groupId,
        rawStoreName: off.storeInfo?.rawName || off.storeName,
        branchName: off.branchName,
        city: off.city || userLoc?.city || 'Salvador',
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
        imageUrl: off.imageUrl || item.imageUrl,
        promoTag: off.promoTag,
      }));
      await databaseService.applyScrapedPrices(entries);
    }
  };

  const handleExport = async (kind) => {
    const list =
      exportScope === 'filtered' && summary.items.length > 0
        ? summary.items
        : allInventory;
    setExportModalVisible(false);
    setExporting(true);
    await new Promise((r) => setTimeout(r, 180));
    try {
      const res =
        kind === 'xlsx'
          ? await exportInventoryToExcelFile(list)
          : kind === 'csv'
            ? await exportInventoryToCsvFile(list)
            : kind === 'json'
              ? await exportInventoryToJsonFile(list)
              : await exportInventoryToHtmlFile(list);
      if (!res.ok) {
        Alert.alert('Exportação', res.error || 'Falha ao gerar arquivo.');
      } else if (Platform.OS === 'web') {
        Alert.alert('Arquivo Gerado', `Exportado "${res.filename}" com ${res.totalItems} produtos!`);
      }
    } catch (e) {
      Alert.alert('Erro na exportação', e?.message || 'Não foi possível exportar.');
    } finally {
      setExporting(false);
    }
  };

  const handlePickAutoBackupFolder = async () => {
    setAutoBackupBusy(true);
    try {
      const res = await pickInventoryBackupDirectory(allInventory);
      if (res?.cancelled) return;
      if (res?.ok) {
        Alert.alert(
          'Pasta JSON Ativada',
          `Arquivo "${DEFAULT_INVENTORY_JSON_FILENAME}" salvo em "${res.folderLabel}" com ${res.itemCount} produto(s).\n\nA partir de agora, sempre que você salvar, editar ou apagar um item do estoque, esse arquivo será atualizado automaticamente.`
        );
      } else {
        Alert.alert(
          'Não foi possível ativar',
          res?.error || 'Tente escolher uma subpasta como Documentos/BoaLista ou Download/BoaLista.'
        );
      }
    } finally {
      setAutoBackupBusy(false);
    }
  };

  const handleSyncAutoBackupNow = async () => {
    setAutoBackupBusy(true);
    try {
      const res = await syncInventoryBackupNow(allInventory);
      if (res?.ok) {
        Alert.alert(
          'JSON Atualizado',
          `"${DEFAULT_INVENTORY_JSON_FILENAME}" atualizado em "${res.folderLabel}" com ${res.itemCount} produto(s).`
        );
      } else {
        Alert.alert(
          'Falha ao atualizar',
          res?.error || 'Verifique se a pasta ainda existe e tem permissão de escrita.'
        );
      }
    } finally {
      setAutoBackupBusy(false);
    }
  };

  const handleRestoreFromAutoBackup = async () => {
    setAutoBackupBusy(true);
    try {
      const readRes = await readConfiguredInventoryBackup();
      if (!readRes?.ok) {
        Alert.alert(
          'Não foi possível ler',
          readRes?.error || `Arquivo "${DEFAULT_INVENTORY_JSON_FILENAME}" não encontrado.`
        );
        return;
      }
      const foundCount = readRes.items.length;
      if (foundCount === 0) {
        Alert.alert('Arquivo vazio', 'O arquivo JSON encontrado não contém produtos válidos.');
        return;
      }
      Alert.alert(
        'Restaurar Estoque do JSON',
        `Foram encontrados ${foundCount} produto(s) em "${autoBackup.fileName || DEFAULT_INVENTORY_JSON_FILENAME}".\n\nComo deseja restaurar?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Mesclar (novos)',
            onPress: async () => {
              const imp = await databaseService.importInventoryFromJson(readRes.items, 'merge', {
                skipAutoBackup: true,
              });
              if (imp?.ok) {
                Alert.alert(
                  'Estoque Mesclado',
                  `${imp.added} produto(s) adicionado(s), ${imp.skipped} já existente(s). Total atual: ${imp.total}.`
                );
              }
            },
          },
          {
            text: 'Substituir tudo',
            style: 'destructive',
            onPress: async () => {
              const imp = await databaseService.importInventoryFromJson(readRes.items, 'replace', {
                skipAutoBackup: true,
              });
              if (imp?.ok) {
                Alert.alert(
                  'Estoque Restaurado',
                  `Estoque substituído com ${imp.total} produto(s) do arquivo JSON.`
                );
              }
            },
          },
        ]
      );
    } finally {
      setAutoBackupBusy(false);
    }
  };

  const handleDisableAutoBackup = () => {
    Alert.alert(
      'Desativar Pasta Automática',
      'O BoaLista vai parar de atualizar o arquivo automaticamente.\n\nO arquivo JSON já salvo na pasta do celular NÃO será apagado.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desativar',
          style: 'destructive',
          onPress: async () => {
            await disableInventoryAutoBackup();
          },
        },
      ]
    );
  };

  const handleCopyBarcode = async (code) => {
    if (!code) return;
    try {
      await Clipboard.setStringAsync(code);
    } catch (e) {}
    Alert.alert('Código Copiado', `EAN ${code} copiado para a área de transferência.`);
  };

  const handleOpenOfferAddress = (off, productInfo = null, resumeTarget = null) => {
    if (!off) return;
    if (resumeTarget === 'compare') {
      setCompareVisible(false);
      setResumeModalAfterAddress('compare');
    } else if (resumeTarget === 'scanner') {
      setScannerVisible(false);
      setResumeModalAfterAddress('scanner');
    } else {
      setResumeModalAfterAddress(null);
    }
    setSelectedStoreModal({
      productName: productInfo?.name || off.productName || 'Produto',
      barcode: productInfo?.barcode || off.ean || '',
      price: off.price || 0,
      originalValue: off.originalValue || null,
      storeName: off.storeName || off.branchName || 'Mercado',
      branchName: off.branchName || '',
      groupId: off.groupId || inferStoreGroupId(off.storeName || off.branchName),
      address: off.storeInfo?.address || formatStoreFullAddress(off),
      neighborhood: off.storeInfo?.neighborhood || '',
      city: off.city || userLoc?.city || 'Salvador',
      state: off.state || userLoc?.state || 'BA',
      cnpj: off.storeInfo?.cnpj || '',
      distanceLabel:
        off.distanceKm !== null && off.distanceKm !== undefined
          ? `${off.distanceKm.toFixed(1).replace('.', ',')} km`
          : '',
      updatedLabel: off.intervalLabel || '',
      source: 'sefaz_ba',
      latitude: off.storeInfo?.latitude ?? null,
      longitude: off.storeInfo?.longitude ?? null,
      productUrl: 'https://precodahora.ba.gov.br/',
      loading: false,
      inventoryItem: productInfo || null,
    });
  };

  const handleOpenItemAddress = async (item) => {
    if (!item) return;
    setResumeModalAfterAddress(null);

    const apkProd = item.barcode ? databaseService.findProductByBarcode(item.barcode)?.product : null;
    const allPrices = state.prices || [];
    const allStores = state.stores || [];
    const storeMap = new Map(allStores.map((s) => [s.id, s]));

    let bestLocalPrice = null;
    let bestLocalStore = null;
    if (apkProd) {
      const prodPrices = allPrices
        .filter((p) => p.productId === apkProd.id)
        .sort((a, b) => a.value - b.value);
      for (const p of prodPrices) {
        const st = storeMap.get(p.storeId);
        if (st && !st.isOnline) {
          bestLocalPrice = p;
          bestLocalStore = st;
          break;
        }
      }
    }

    if (!bestLocalStore && item.bestSefazStore) {
      const targetNorm = item.bestSefazStore.toLowerCase();
      bestLocalStore =
        allStores.find(
          (s) =>
            !s.isOnline &&
            (`${s.groupName} - ${s.branchName}`.toLowerCase().includes(targetNorm) ||
              targetNorm.includes(String(s.groupName || '').toLowerCase()) ||
              targetNorm.includes(String(s.branchName || '').toLowerCase()))
        ) || null;
    }

    const initialAddress =
      item.bestSefazAddress ||
      bestLocalPrice?.storeAddress ||
      (bestLocalStore ? formatStoreFullAddress(bestLocalStore) : '');
    const initialStoreName =
      item.bestSefazStore ||
      (bestLocalStore ? `${bestLocalStore.groupName} - ${bestLocalStore.branchName}` : '') ||
      'Buscando menor preço...';
    const initialPrice = Number(item.lowestSefazPrice) > 0
      ? Number(item.lowestSefazPrice)
      : bestLocalPrice?.value || item.price || 0;

    const needsSefazLookup = !item.bestSefazAddress;
    const reqToken = ++addressFetchTokenRef.current;

    setSelectedStoreModal({
      productName: item.name,
      barcode: item.barcode || '',
      price: initialPrice,
      storeName: initialStoreName,
      branchName: bestLocalStore?.branchName || '',
      groupId: bestLocalStore?.groupId || inferStoreGroupId(initialStoreName),
      address: initialAddress,
      neighborhood: bestLocalStore?.neighborhood || userLoc?.neighborhood || '',
      city: bestLocalStore?.city || userLoc?.city || 'Salvador',
      state: bestLocalStore?.state || userLoc?.state || 'BA',
      phone: bestLocalStore?.phone || '',
      distanceLabel: bestLocalStore?.distanceMeters
        ? `${(bestLocalStore.distanceMeters / 1000).toFixed(1).replace('.', ',')} km`
        : '',
      source: Number(item.lowestSefazPrice) > 0 ? 'sefaz_ba' : bestLocalPrice?.source || 'sefaz_ba',
      latitude: item.bestSefazLatitude ?? bestLocalStore?.latitude ?? null,
      longitude: item.bestSefazLongitude ?? bestLocalStore?.longitude ?? null,
      loading: needsSefazLookup,
      inventoryItem: item,
    });

    if (needsSefazLookup) {
      try {
        const res = await searchSefazBaPrecoDaHora({
          query: item.name,
          ean: item.barcode,
          userLocation: userLoc,
          radiusKm: 20,
        });
        const top = res?.ok && res.offers?.[0] ? res.offers[0] : null;
        if (top) {
          await databaseService.updateInventoryItem(item.id, {
            lowestSefazPrice: res.summary?.minPrice || top.price,
            bestSefazStore: res.summary?.bestStoreName || top.branchName,
            bestSefazAddress: top.storeInfo?.address || null,
            bestSefazLatitude: top.storeInfo?.latitude ?? null,
            bestSefazLongitude: top.storeInfo?.longitude ?? null,
          });
          if (addressFetchTokenRef.current === reqToken) {
            setSelectedStoreModal((prev) =>
              prev
                ? {
                    ...prev,
                    loading: false,
                    price: res.summary?.minPrice || top.price,
                    storeName: top.storeName || top.branchName,
                    branchName: top.branchName || '',
                    groupId: top.groupId || prev.groupId,
                    address: top.storeInfo?.address || formatStoreFullAddress(top),
                    neighborhood: top.storeInfo?.neighborhood || prev.neighborhood,
                    city: top.city || prev.city,
                    state: top.state || prev.state,
                    cnpj: top.storeInfo?.cnpj || '',
                    distanceLabel:
                      top.distanceKm !== null && top.distanceKm !== undefined
                        ? `${top.distanceKm.toFixed(1).replace('.', ',')} km`
                        : prev.distanceLabel,
                    updatedLabel: top.intervalLabel || '',
                    source: 'sefaz_ba',
                    latitude: top.storeInfo?.latitude ?? prev.latitude,
                    longitude: top.storeInfo?.longitude ?? prev.longitude,
                  }
                : null
            );
          }
        } else if (addressFetchTokenRef.current === reqToken) {
          setSelectedStoreModal((prev) => (prev ? { ...prev, loading: false } : null));
        }
      } catch (e) {
        if (addressFetchTokenRef.current === reqToken) {
          setSelectedStoreModal((prev) => (prev ? { ...prev, loading: false } : null));
        }
      }
    }
  };

  const handleCloseAddressModal = () => {
    addressFetchTokenRef.current++;
    const resume = resumeModalAfterAddress;
    setSelectedStoreModal(null);
    setResumeModalAfterAddress(null);
    if (resume === 'compare') setCompareVisible(true);
    if (resume === 'scanner') setScannerVisible(true);
  };

  const renderInventoryCard = ({ item }) => {
    const qty = Math.max(0, Number(item.stockQty ?? 1));
    const sefazLow = Number(item.lowestSefazPrice);
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.86}
        onPress={() => handleOpenItemAddress(item)}
      >
        <View style={styles.cardTop}>
          <ProductIcon topCategoryId={75} size={56} imageUrl={item.imageUrl} />
          <View style={styles.cardBody}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <Text style={[styles.cardTitle, { flex: 1 }]} numberOfLines={2}>
                {item.name}
              </Text>
              <TouchableOpacity
                style={styles.cardDeleteIconBtn}
                onPress={() => handleDeleteItem(item)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="trash-outline" size={17} color={colors.red} />
              </TouchableOpacity>
            </View>
            <View style={styles.badgeLine}>
              {item.brand ? (
                <Text style={styles.brandText}>{item.brand}</Text>
              ) : null}
              {item.quantity ? (
                <View style={styles.metaPill}>
                  <Text style={styles.metaPillText}>{item.quantity}</Text>
                </View>
              ) : null}
              {item.categories ? (
                <View style={styles.catPill}>
                  <Text style={styles.catPillText} numberOfLines={1}>
                    {String(item.categories).split('>')[0].split(',')[0].trim()}
                  </Text>
                </View>
              ) : null}
            </View>

            {item.barcode ? (
              <TouchableOpacity
                style={styles.barcodePill}
                onPress={() => handleCopyBarcode(item.barcode)}
              >
                <Ionicons name="barcode-outline" size={13} color={colors.textSecondary} />
                <Text style={styles.barcodeText}>{item.barcode}</Text>
                <Ionicons name="copy-outline" size={12} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.missingBarcodePill}
                onPress={() => openManualForm(item)}
              >
                <Ionicons name="alert-circle" size={13} color="#B45309" />
                <Text style={styles.missingBarcodeText}>
                  Sem código de barras • Toque para vincular
                </Text>
              </TouchableOpacity>
            )}
            {item.needsNameReview ? (
              <TouchableOpacity
                style={styles.reviewNamePill}
                onPress={() => openManualForm(item)}
              >
                <Ionicons name="create-outline" size={12} color="#92400E" />
                <Text style={styles.reviewNameText}>Revisar nome</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Linha de Preço + Menor Preço SEFAZ-BA + Controle de Quantidade */}
        <View style={styles.cardMid}>
          <View style={{ flex: 1 }}>
            <Text style={styles.priceLabel}>Preço Registrado:</Text>
            <Text style={styles.unitPrice}>{formatCurrencyBRL(item.price)}</Text>
            {sefazLow > 0 ? (
              <View style={styles.sefazBadge}>
                <Ionicons name="shield-checkmark" size={12} color="#047857" />
                <Text style={styles.sefazBadgeText} numberOfLines={1}>
                  Menor SEFAZ-BA: {formatCurrencyBRL(sefazLow)} ({item.bestSefazStore || 'Mercado'})
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.qtyBox}>
            <TouchableOpacity
              style={styles.qtyBtn}
              onPress={() => databaseService.adjustInventoryStock(item.id, -1)}
            >
              <Ionicons name="remove" size={16} color={colors.primaryDark} />
            </TouchableOpacity>
            <View style={styles.qtyValWrap}>
              <Text style={styles.qtyVal}>{qty}</Text>
              <Text style={styles.qtySub}>un.</Text>
            </View>
            <TouchableOpacity
              style={[styles.qtyBtn, { backgroundColor: colors.primary }]}
              onPress={() => databaseService.adjustInventoryStock(item.id, 1)}
            >
              <Ionicons name="add" size={16} color={colors.white} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Endereço clicável (Waze / Maps) */}
        <View style={styles.addressPreviewRow}>
          <Ionicons name="location" size={14} color={colors.primaryDark} />
          <Text style={styles.addressPreviewText} numberOfLines={1}>
            {item.bestSefazAddress
              ? `${item.bestSefazStore ? `${item.bestSefazStore} • ` : ''}${item.bestSefazAddress}`
              : 'Toque para ver o endereço do mercado (Waze / Maps)'}
          </Text>
          <Ionicons name="navigate-outline" size={14} color={colors.primary} />
        </View>

        {/* Botões de Ação */}
        <View style={styles.cardActions}>
          <TouchableOpacity
            style={styles.sefazCompareBtn}
            onPress={() => handleCompareSefaz(item)}
          >
            <Ionicons name="flash" size={15} color={colors.white} />
            <Text style={styles.sefazCompareText}>Comparar SEFAZ-BA</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => openManualForm(item)}
          >
            <Ionicons name="create-outline" size={15} color={colors.primaryDark} />
            <Text style={styles.editBtnText}>Editar</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.cardDeleteActionBtn}
            onPress={() => handleDeleteItem(item)}
          >
            <Ionicons name="trash-outline" size={16} color={colors.red} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header Verde Esmeralda */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Estoque & Catálogo EAN</Text>
            <Text style={styles.headerSub}>
              BarCode Inventário + Menor Preço SEFAZ-BA NFC-e
            </Text>
          </View>
          <TouchableOpacity
            style={styles.exportHeaderBtn}
            onPress={() => {
              setExportScope('all');
              setExportModalVisible(true);
            }}
          >
            <Ionicons name="download-outline" size={16} color={colors.primaryDark} />
            <Text style={styles.exportHeaderText}>Exportar</Text>
          </TouchableOpacity>
        </View>

        {/* Barra de KPIs */}
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiNum}>{summary.totalItems}</Text>
            <Text style={styles.kpiLabel}>Itens EAN</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiNum}>{summary.totalUnits}</Text>
            <Text style={styles.kpiLabel}>Unidades</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiNum}>{formatCurrencyBRL(summary.totalValue)}</Text>
            <Text style={styles.kpiLabel}>Total Estoque</Text>
          </View>
        </View>

        {/* Barra de Pesquisa por Nome, Marca ou EAN */}
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar por nome, marca ou código EAN..."
            placeholderTextColor={colors.textTertiary}
            value={query}
            onChangeText={setQuery}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.camInlineBtn} onPress={openScanner}>
            <Ionicons name="barcode-outline" size={18} color={colors.white} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Ações Rápidas (Escâner | Cadastro Manual | Ordenação) */}
      <View style={styles.quickActionBar}>
        <TouchableOpacity style={styles.scanPrimaryBtn} onPress={openScanner}>
          <Ionicons name="camera" size={17} color={colors.white} />
          <Text style={styles.scanPrimaryText}>Escanear / Digitar EAN</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.manualBtn} onPress={() => openManualForm(null)}>
          <Ionicons name="add-circle-outline" size={17} color={colors.primaryDark} />
          <Text style={styles.manualBtnText}>Manual</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.sortBtn}
          onPress={() =>
            setSortBy((prev) =>
              prev === 'recent' ? 'price_asc' : prev === 'price_asc' ? 'name' : 'recent'
            )
          }
        >
          <Ionicons name="swap-vertical" size={15} color={colors.textPrimary} />
          <Text style={styles.sortBtnText}>
            {sortBy === 'recent' ? 'Recentes' : sortBy === 'price_asc' ? 'Menor R$' : 'A-Z'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Barra discreta de status da Pasta JSON Automática */}
      <TouchableOpacity
        style={[
          styles.autoBackupStrip,
          autoBackup.enabled && !autoBackup.lastError && styles.autoBackupStripActive,
          autoBackup.enabled && autoBackup.lastError && styles.autoBackupStripError,
        ]}
        activeOpacity={0.82}
        onPress={() => setAutoBackupModalVisible(true)}
      >
        {autoBackup.syncing ? (
          <ActivityIndicator size="small" color={colors.primaryDark} />
        ) : (
          <Ionicons
            name={
              !autoBackup.enabled
                ? 'folder-open-outline'
                : autoBackup.lastError
                  ? 'alert-circle'
                  : 'checkmark-circle'
            }
            size={16}
            color={
              !autoBackup.enabled
                ? colors.textSecondary
                : autoBackup.lastError
                  ? colors.red
                  : colors.primaryDark
            }
          />
        )}
        <Text
          style={[
            styles.autoBackupStripText,
            autoBackup.enabled && !autoBackup.lastError && { color: colors.primaryDark },
            autoBackup.enabled && autoBackup.lastError && { color: colors.red },
          ]}
          numberOfLines={1}
        >
          {autoBackup.syncing
            ? `Atualizando ${autoBackup.fileName || DEFAULT_INVENTORY_JSON_FILENAME}...`
            : !autoBackup.enabled
              ? 'Pasta JSON automática: Desativada'
              : autoBackup.lastError
                ? 'Erro no JSON automático • Toque para corrigir'
                : `JSON auto: ${autoBackup.folderLabel || 'Pasta do celular'}${
                    autoBackup.lastSyncedAt ? ` • ${formatSyncTimeLabel(autoBackup.lastSyncedAt)}` : ''
                  }`}
        </Text>
        <View
          style={[
            styles.autoBackupStripPill,
            autoBackup.enabled && !autoBackup.lastError && { backgroundColor: colors.primary },
            autoBackup.enabled && autoBackup.lastError && { backgroundColor: colors.red },
          ]}
        >
          <Text
            style={[
              styles.autoBackupStripPillText,
              autoBackup.enabled && { color: colors.white },
            ]}
          >
            {autoBackup.enabled ? (autoBackup.lastError ? 'Corrigir' : 'Configurar') : 'Ativar'}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Filtros de Categoria */}
      <View style={{ flexShrink: 0 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.catStrip}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 5, gap: 8, alignItems: 'center' }}
        >
          {summary.categoriesList.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[styles.catChip, active && styles.catChipActive]}
                onPress={() => setSelectedCategory(cat)}
              >
                <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{cat}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Lista do Inventário */}
      <FlatList
        data={summary.items}
        keyExtractor={(it) => String(it.id)}
        renderItem={renderInventoryCard}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="cube-outline" size={46} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>Nenhum produto no estoque</Text>
            <Text style={styles.emptySub}>
              Escaneie um código de barras com a câmera ou cadastre manualmente para consultar na SEFAZ-BA, Cosmos e OpenFoodFacts.
            </Text>
            <TouchableOpacity style={styles.emptyBtn} onPress={openScanner}>
              <Text style={styles.emptyBtnText}>Escanear Primeiro Produto</Text>
            </TouchableOpacity>
          </View>
        }
      />

      {/* Botão Flutuante + (Speed-Dial: Escanear Código / Cadastrar Produto) */}
      {fabOpen && (
        <TouchableOpacity
          style={styles.fabBackdrop}
          activeOpacity={1}
          onPress={() => setFabOpen(false)}
        />
      )}
      {fabOpen && (
        <View style={styles.fabMenu}>
          <TouchableOpacity
            style={styles.fabMenuItem}
            activeOpacity={0.85}
            onPress={() => {
              setFabOpen(false);
              openScanner();
            }}
          >
            <View style={[styles.fabMenuIcon, { backgroundColor: colors.primaryDark }]}>
              <Ionicons name="camera" size={18} color={colors.white} />
            </View>
            <Text style={styles.fabMenuLabel}>Escanear Código</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.fabMenuItem}
            activeOpacity={0.85}
            onPress={() => {
              setFabOpen(false);
              openManualForm(null);
            }}
          >
            <View style={[styles.fabMenuIcon, { backgroundColor: colors.primary }]}>
              <Ionicons name="add-circle" size={18} color={colors.white} />
            </View>
            <Text style={styles.fabMenuLabel}>Cadastrar Produto</Text>
          </TouchableOpacity>
        </View>
      )}
      <TouchableOpacity
        style={styles.fabButton}
        activeOpacity={0.88}
        accessibilityLabel={fabOpen ? 'Fechar ações rápidas' : 'Adicionar ou escanear produto'}
        onPress={() => setFabOpen((v) => !v)}
      >
        <Ionicons name={fabOpen ? 'close' : 'add'} size={28} color={colors.white} />
      </TouchableOpacity>

      {/* MODAL 1: ESCÂNER DE CÓDIGO DE BARRAS AO VIVO + RESULTADO MULTI-FONTES */}
      <Modal visible={scannerVisible} animationType="slide" onRequestClose={() => setScannerVisible(false)}>
        <View style={styles.camContainer}>
          {Platform.OS !== 'web' && permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFillObject}
              facing="back"
              enableTorch={torch}
              active={!scanResult && !manualCodeVisible}
              barcodeScannerSettings={{
                barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'qr'],
              }}
              onBarcodeScanned={scanned ? undefined : ({ data }) => processScannedCode(data)}
            />
          ) : (
            <View style={styles.camPermissionFallback}>
              <Ionicons name="camera-outline" size={50} color={colors.white} />
              <Text style={styles.camFallbackTitle}>Câmera aguardando permissão</Text>
              <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                <Text style={styles.permBtnText}>Permitir Câmera</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Top Bar do Escâner */}
          <View style={[styles.camTopBar, { top: Math.max(14, insets.top + 8) }]}>
            <TouchableOpacity
              style={styles.camManualPill}
              onPress={() => setManualCodeVisible(true)}
            >
              <Ionicons name="keypad" size={16} color={colors.white} />
              <Text style={styles.camManualText}>DIGITAR CÓDIGO</Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity style={styles.camIconBtn} onPress={() => setTorch((v) => !v)}>
                <Ionicons name={torch ? 'flash' : 'flash-outline'} size={20} color={colors.white} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.camIconBtn}
                onPress={() => {
                  setScannerVisible(false);
                  resetScannerState();
                  setLastSavedBanner('');
                }}
              >
                <Ionicons name="close" size={22} color={colors.white} />
              </TouchableOpacity>
            </View>
          </View>

          {!scanResult && Boolean(lastSavedBanner) && (
            <View style={[styles.savedToastPill, { top: Math.max(66, insets.top + 58) }]} pointerEvents="none">
              <Ionicons name="checkmark-circle" size={16} color="#DCFCE7" />
              <Text style={styles.savedToastText} numberOfLines={2}>
                {lastSavedBanner}
              </Text>
            </View>
          )}

          {/* Mira (oculta quando resultado ou loading está aberto) */}
          {!scanResult && !scanLoading && (
            <View style={styles.camOverlay} pointerEvents="none">
              <View style={styles.focusFrame}>
                <View style={styles.laserRed} />
              </View>
              <Text style={styles.camHintText}>
                Aponte para o código de barras EAN / UPC do produto
              </Text>
            </View>
          )}

          {scanLoading && (
            <View style={styles.camLoading}>
              <ActivityIndicator size="large" color={colors.white} />
              <Text style={styles.camLoadingText}>
                Consultando SEFAZ-BA Preço da Hora, Cosmos e OpenFoodFacts...
              </Text>
            </View>
          )}

          {/* Bottom Sheet de Resultado Encontrado (cabeçalho e rodapé fixos + formulário rolável) */}
          {scanResult && (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
              style={styles.resultSheetKeyboardWrap}
              pointerEvents="box-none"
            >
              <View style={[styles.resultSheet, { paddingBottom: Math.max(14, insets.bottom + 10) }]}>
                <View style={styles.resultTopRow}>
                  {scanResult.imageUrl ? (
                    <Image
                      source={{ uri: scanResult.imageUrl }}
                      style={styles.resultImg}
                      resizeMode="contain"
                    />
                  ) : (
                    <ProductIcon topCategoryId={75} size={48} />
                  )}
                  <View style={{ flex: 1 }}>
                    <View style={styles.sourcePill}>
                      <Text style={styles.sourcePillText} numberOfLines={1}>{scanResult.sourceLabel}</Text>
                    </View>
                    <Text style={styles.resultName} numberOfLines={2}>
                      {scanResult.name}
                    </Text>
                    <Text style={styles.resultSub} numberOfLines={1}>
                      {scanResult.brand || 'Marca não informada'}
                      {scanResult.quantity ? ` • ${scanResult.quantity}` : ''} • EAN {scanResult.barcode}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={resetScannerState} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Ionicons name="close-circle" size={26} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={true}
                  keyboardShouldPersistTaps="handled"
                  style={styles.resultSheetScroll}
                  contentContainerStyle={{ paddingBottom: 8 }}
                >
                  {/* Destaque Menor Preço SEFAZ-BA */}
                  {scanResult.lowestSefazPrice ? (
                    <View style={styles.sefazHighlightCard}>
                      <View style={styles.sefazHighlightHead}>
                        <Ionicons name="shield-checkmark" size={15} color="#047857" />
                        <Text style={styles.sefazHighlightTitle} numberOfLines={2}>
                          Menor preço SEFAZ-BA: {formatCurrencyBRL(scanResult.lowestSefazPrice)} no {scanResult.bestSefazStore}
                        </Text>
                      </View>
                      {scanResult.sefazSummary?.maxSavings > 0 ? (
                        <Text style={styles.sefazSavingsText}>
                          Economize até {formatCurrencyBRL(scanResult.sefazSummary.maxSavings)} (-
                          {scanResult.sefazSummary.maxSavingsPct}%) comparando {scanResult.sefazOffers.length} notas fiscais!
                        </Text>
                      ) : null}
                      {scanResult.sefazOffers.slice(0, 3).map((off, idx) => (
                        <TouchableOpacity
                          key={`${off.branchName}_${idx}`}
                          style={styles.sefazMiniRow}
                          activeOpacity={0.8}
                          onPress={() => handleOpenOfferAddress(off, scanResult, 'scanner')}
                        >
                          <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={styles.sefazMiniStore} numberOfLines={1}>
                              {idx === 0 ? '★ ' : '• '}
                              {off.branchName}
                            </Text>
                            {off.storeInfo?.address ? (
                              <Text style={styles.sefazMiniAddr} numberOfLines={1}>
                                📍 {off.storeInfo.address}
                              </Text>
                            ) : null}
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Text style={[styles.sefazMiniPrice, idx === 0 && { color: '#047857', fontWeight: '900' }]}>
                              {formatCurrencyBRL(off.price)}
                            </Text>
                            <Ionicons name="location-outline" size={13} color="#047857" />
                          </View>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}

                  {/* Aviso quando descrição da fonte pode estar truncada/abreviada */}
                  {scanResult.needsNameReview ? (
                    <View style={styles.reviewBanner}>
                      <Ionicons name="warning-outline" size={16} color="#B45309" />
                      <Text style={styles.reviewBannerText}>
                        Descrição da NFC-e pode estar abreviada — revise o nome abaixo antes de salvar.
                      </Text>
                    </View>
                  ) : null}

                  <View style={{ marginBottom: 8 }}>
                    <Text style={styles.fieldLabel}>Nome do Produto (editável):</Text>
                    <TextInput
                      style={styles.sheetTextInput}
                      placeholder="Nome completo do produto"
                      value={scanNameInput}
                      onChangeText={setScanNameInput}
                    />
                  </View>

                  <View style={[styles.inputPairRow, { marginBottom: 8 }]}>
                    <View style={{ flex: 2 }}>
                      <Text style={styles.fieldLabel}>Marca:</Text>
                      <TextInput
                        style={styles.sheetTextInput}
                        placeholder="Ex: Maratá, Natasha..."
                        value={scanBrandInput}
                        onChangeText={setScanBrandInput}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Volume / Peso:</Text>
                      <TextInput
                        style={styles.sheetTextInput}
                        placeholder="Ex: 900ML"
                        value={scanQtyInput}
                        onChangeText={setScanQtyInput}
                      />
                    </View>
                  </View>

                  <View style={styles.inputPairRow}>
                    <View style={{ flex: 2 }}>
                      <Text style={styles.fieldLabel}>Preço Unitário (R$):</Text>
                      <TextInput
                        style={styles.sheetInput}
                        placeholder="Ex: 8,99"
                        keyboardType="decimal-pad"
                        value={scanPriceInput}
                        onChangeText={setScanPriceInput}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Qtd Estoque:</Text>
                      <TextInput
                        style={styles.sheetInput}
                        placeholder="1"
                        keyboardType="number-pad"
                        value={scanStockInput}
                        onChangeText={setScanStockInput}
                      />
                    </View>
                  </View>
                </ScrollView>

                <View style={styles.pinnedSheetFooter}>
                  <TouchableOpacity
                    style={[styles.sheetPrimaryBtn, { flex: 2 }]}
                    onPress={() => handleSaveScanResult(false)}
                  >
                    <Ionicons name="checkmark-circle" size={18} color={colors.white} />
                    <Text style={styles.sheetPrimaryText}>Salvar no Estoque</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.sheetSecondaryBtn}
                    onPress={() => handleSaveScanResult(true)}
                  >
                    <Ionicons name="pricetags" size={16} color={colors.primaryDark} />
                    <Text style={styles.sheetSecondaryText}>Comparar</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </KeyboardAvoidingView>
          )}
        </View>
      </Modal>

      {/* MODAL 2: DIGITAR CÓDIGO EAN MANUALMENTE (ACESSADO DO ESCÂNER OU WEB) */}
      <Modal visible={manualCodeVisible} transparent animationType="fade" onRequestClose={() => setManualCodeVisible(false)}>
        <View style={styles.centerModalOverlay}>
          <View style={styles.centerModalCard}>
            <Text style={styles.centerModalTitle}>Digitar Código de Barras</Text>
            <Text style={styles.centerModalSub}>
              Consultaremos na SEFAZ-BA Preço da Hora, Cosmos Bluesoft e OpenFoodFacts:
            </Text>
            <TextInput
              style={styles.codeBigInput}
              placeholder="Ex: 7891000100103"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              value={manualCodeInput}
              onChangeText={setManualCodeInput}
              autoFocus
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                style={styles.cancelModalBtn}
                onPress={() => setManualCodeVisible(false)}
              >
                <Text style={styles.cancelModalText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmModalBtn}
                onPress={() => processScannedCode(manualCodeInput)}
              >
                <Text style={styles.confirmModalText}>Pesquisar EAN</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: CADASTRO MANUAL / EDIÇÃO DE ITEM DO ESTOQUE */}
      <Modal visible={formVisible} transparent animationType="slide" onRequestClose={() => setFormVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalCard, { maxHeight: '90%', paddingBottom: modalBottomPad }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {editingId ? 'Editar Produto do Estoque' : 'Novo Produto no Estoque'}
                </Text>
                <TouchableOpacity onPress={() => setFormVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 8 }}
              >
              <Text style={styles.fieldLabel}>Código EAN / UPC:</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                <TextInput
                  style={[styles.formInput, { flex: 1, marginBottom: 0 }]}
                  placeholder="789..."
                  keyboardType="number-pad"
                  value={formBarcode}
                  onChangeText={setFormBarcode}
                />
                <TouchableOpacity
                  style={styles.autofillBtn}
                  disabled={autofilling}
                  onPress={handleAutofillByEan}
                >
                  {autofilling ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="flash" size={14} color={colors.white} />
                      <Text style={styles.autofillBtnText}>Buscar EAN</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>Nome do Produto:</Text>
              <TextInput
                style={styles.formInput}
                placeholder="Ex: Café Melitta Tradicional 500g"
                value={formName}
                onChangeText={setFormName}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Marca:</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Melitta"
                    value={formBrand}
                    onChangeText={setFormBrand}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Peso / Embalagem:</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="500g, 2L..."
                    value={formQty}
                    onChangeText={setFormQty}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Categoria:</Text>
              <TextInput
                style={styles.formInput}
                placeholder="Mercearia, Bebidas, Higiene..."
                value={formCat}
                onChangeText={setFormCat}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Preço Unitário (R$):</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="0,00"
                    keyboardType="decimal-pad"
                    value={formPrice}
                    onChangeText={setFormPrice}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Qtd em Estoque:</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="1"
                    keyboardType="number-pad"
                    value={formStock}
                    onChangeText={setFormStock}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>URL da Imagem (opcional):</Text>
              <TextInput
                style={styles.formInput}
                placeholder="https://..."
                autoCapitalize="none"
                value={formImageUrl}
                onChangeText={setFormImageUrl}
              />

              <Text style={styles.fieldLabel}>Observações:</Text>
              <TextInput
                style={styles.formInput}
                placeholder="Corredor, lote, validade..."
                value={formNotes}
                onChangeText={setFormNotes}
              />
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              {editingId ? (
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => handleDeleteItem({ id: editingId, name: formName })}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.red} />
                  <Text style={styles.deleteBtnText}>Apagar</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[styles.saveBtn, { flex: 2 }]}
                onPress={handleSaveForm}
              >
                <Ionicons name="save-outline" size={18} color={colors.white} />
                <Text style={styles.saveBtnText}>Salvar Produto</Text>
              </TouchableOpacity>
            </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL 4: COMPARADOR SEFAZ-BA MENOR PREÇO POR ESTABELECIMENTO */}
      <Modal visible={compareVisible} transparent animationType="slide" onRequestClose={() => setCompareVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '88%', paddingBottom: modalBottomPad }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle} numberOfLines={2}>
                  {compareItem?.name || 'Comparador SEFAZ-BA'}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                  Notas Fiscais recentes (últimas 72h) • {userLoc?.city || 'Salvador - BA'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCompareVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {compareLoading ? (
              <View style={{ padding: 36, alignItems: 'center', gap: 10 }}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textSecondary }}>
                  Buscando menor preço na SEFAZ-BA Preço da Hora...
                </Text>
              </View>
            ) : !compareData?.ok ? (
              <View style={{ padding: 24, alignItems: 'center', gap: 8 }}>
                <Ionicons name="cloud-offline-outline" size={38} color={colors.textTertiary} />
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' }}>
                  Nenhuma NFC-e encontrada agora para este item
                </Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary, textAlign: 'center' }}>
                  {compareData?.error || 'Verifique a conexão com a internet ou pesquise pelo código de barras EAN.'}
                </Text>
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                {/* Destaque de Menor Preço + Economia Potencial */}
                <View style={styles.bestDealBanner}>
                  <Text style={styles.bestDealEyebrow}>MENOR PREÇO ENCONTRADO NA REGIÃO</Text>
                  <Text style={styles.bestDealHeadline}>
                    {formatCurrencyBRL(compareData.summary.minPrice)} em {compareData.summary.bestStoreName}
                  </Text>
                  {compareData.summary.maxSavings > 0 ? (
                    <Text style={styles.bestDealSavings}>
                      Economize até {formatCurrencyBRL(compareData.summary.maxSavings)} (-
                      {compareData.summary.maxSavingsPct}%) frente ao maior preço encontrado ({formatCurrencyBRL(compareData.summary.maxPrice)})
                    </Text>
                  ) : null}
                </View>

                {compareData.offers.slice(0, 15).map((off, idx) => (
                  <TouchableOpacity
                    key={`${off.branchName}_${idx}`}
                    style={[styles.compareCard, idx === 0 && styles.compareCardBest]}
                    activeOpacity={0.85}
                    onPress={() => handleOpenOfferAddress(off, compareItem, 'compare')}
                  >
                    <StoreBadge groupId={off.groupId} size={40} />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {idx === 0 && (
                          <View style={styles.bestTag}>
                            <Text style={styles.bestTagText}>MELHOR PREÇO</Text>
                          </View>
                        )}
                        <PriceSourceBadge source="sefaz_ba" compact />
                        {off.distanceKm !== null && (
                          <Text style={styles.distBadge}>{off.distanceKm.toFixed(1).replace('.', ',')} km</Text>
                        )}
                      </View>
                      <Text style={styles.compareStoreName} numberOfLines={2}>
                        {off.branchName}
                      </Text>
                      {off.storeInfo?.address ? (
                        <Text style={styles.compareAddrText} numberOfLines={2}>
                          📍 {off.storeInfo.address}
                        </Text>
                      ) : null}
                      <Text style={styles.compareSub} numberOfLines={1}>
                        {off.intervalLabel} • Toque p/ Waze ou Maps
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.comparePrice, idx === 0 && { color: '#047857' }]}>
                        {formatCurrencyBRL(off.price)}
                      </Text>
                      <Text style={styles.compareUnit}>{off.unitAbbr || 'un'}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* MODAL 5: EXPORTAR CATÁLOGO (EXCEL .xlsx / CSV / HTML A4) */}
      <Modal visible={exportModalVisible} transparent animationType="fade" onRequestClose={() => setExportModalVisible(false)}>
        <View style={styles.centerModalOverlay}>
          <View style={styles.centerModalCard}>
            <View style={[styles.modalHeader, { marginBottom: 4 }]}>
              <Text style={styles.centerModalTitle}>Exportar Estoque</Text>
              <TouchableOpacity onPress={() => setExportModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.centerModalSub}>
              Escolha o formato para exportar{' '}
              {exportScope === 'filtered' && hasActiveFilter
                ? `${summary.items.length} produto(s) filtrado(s)`
                : `todos os ${allInventory.length} produto(s)`}{' '}
              salvos offline:
            </Text>

            {hasActiveFilter && (
              <View style={styles.scopeToggleRow}>
                <TouchableOpacity
                  style={[styles.scopePill, exportScope === 'all' && styles.scopePillActive]}
                  onPress={() => setExportScope('all')}
                >
                  <Text style={[styles.scopePillText, exportScope === 'all' && styles.scopePillTextActive]}>
                    Todos ({allInventory.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.scopePill, exportScope === 'filtered' && styles.scopePillActive]}
                  onPress={() => setExportScope('filtered')}
                >
                  <Text style={[styles.scopePillText, exportScope === 'filtered' && styles.scopePillTextActive]}>
                    Filtrados ({summary.items.length})
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => handleExport('xlsx')}
            >
              <Ionicons name="grid" size={20} color="#15803D" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Planilha Excel (.xlsx)</Text>
                <Text style={styles.exportOptSub}>2 abas completas + resumo por categoria</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => handleExport('csv')}
            >
              <Ionicons name="document-text" size={20} color={colors.blue} />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Tabela CSV UTF-8 (.csv)</Text>
                <Text style={styles.exportOptSub}>Compatível com Excel, LibreOffice e Sheets</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => handleExport('html')}
            >
              <Ionicons name="print" size={20} color="#B45309" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Relatório Visual A4 (.html)</Text>
                <Text style={styles.exportOptSub}>Lista formatada com fotos, EAN e preços</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => handleExport('json')}
            >
              <Ionicons name="code-slash-outline" size={20} color="#6D28D9" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Dados JSON do Estoque (.json)</Text>
                <Text style={styles.exportOptSub}>Exportação avulsa no formato boalista.inventory.v1</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.exportOptionBtn,
                { borderColor: colors.primary, backgroundColor: colors.primaryTint },
              ]}
              disabled={exporting}
              onPress={() => {
                setExportModalVisible(false);
                setAutoBackupModalVisible(true);
              }}
            >
              <Ionicons name="folder-open" size={20} color={colors.primaryDark} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.exportOptTitle, { color: colors.primaryDark }]}>
                  Pasta JSON Automática (outros apps)
                </Text>
                <Text style={styles.exportOptSub}>
                  {autoBackup.enabled
                    ? `Ativa em ${autoBackup.folderLabel || 'Pasta do celular'}`
                    : 'Salva sozinho a cada produto adicionado ou editado'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.primaryDark} />
            </TouchableOpacity>

            {exporting && <ActivityIndicator color={colors.primary} style={{ marginTop: 8 }} />}
          </View>
        </View>
      </Modal>

      {/* MODAL 7: PASTA JSON AUTOMÁTICA DO ESTOQUE (ANDROID SAF) */}
      <Modal
        visible={autoBackupModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAutoBackupModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '88%', paddingBottom: modalBottomPad }]}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Pasta JSON Automática</Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                  Espelha somente o estoque em {DEFAULT_INVENTORY_JSON_FILENAME}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setAutoBackupModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.autoBackupInfoBox}>
                <Ionicons name="information-circle-outline" size={18} color={colors.primaryDark} />
                <Text style={styles.autoBackupInfoText}>
                  Escolha uma pasta pública do celular (ex.: Documentos/BoaLista). Sempre que você adicionar, editar, alterar quantidade ou apagar um produto, o arquivo JSON é atualizado automaticamente — acessível por outros apps e preservado mesmo se o BoaLista for desinstalado.
                </Text>
              </View>

              {!autoBackup.enabled ? (
                isInventoryAutoBackupSupported() ? (
                  <View style={{ gap: 10 }}>
                    <TouchableOpacity
                      style={[styles.saveBtn, { paddingVertical: 13 }]}
                      disabled={autoBackupBusy}
                      onPress={handlePickAutoBackupFolder}
                    >
                      {autoBackupBusy ? (
                        <ActivityIndicator size="small" color={colors.white} />
                      ) : (
                        <>
                          <Ionicons name="folder-open" size={18} color={colors.white} />
                          <Text style={styles.saveBtnText}>Escolher Pasta no Celular</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <Text style={styles.autoBackupHint}>
                      Dica: no Android, escolha ou crie uma subpasta dentro de Documentos ou Download (o sistema não libera a raiz de Download).
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <View style={styles.autoBackupDetailCard}>
                      <Text style={styles.autoBackupDetailValue}>
                        A sincronização contínua em pasta pública usa o seletor nativo Android (SAF) e fica disponível no aplicativo Android.
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.saveBtn, { paddingVertical: 13 }]}
                      disabled={exporting}
                      onPress={() => {
                        setAutoBackupModalVisible(false);
                        handleExport('json');
                      }}
                    >
                      <Ionicons name="download-outline" size={18} color={colors.white} />
                      <Text style={styles.saveBtnText}>Baixar {DEFAULT_INVENTORY_JSON_FILENAME}</Text>
                    </TouchableOpacity>
                  </View>
                )
              ) : (
                <View style={{ gap: 10 }}>
                  <View style={styles.autoBackupDetailCard}>
                    <View style={styles.autoBackupDetailRow}>
                      <Text style={styles.autoBackupDetailLabel}>Pasta</Text>
                      <Text style={styles.autoBackupDetailValue} numberOfLines={2}>
                        {autoBackup.folderLabel || 'Pasta do celular'}
                      </Text>
                    </View>
                    <View style={styles.autoBackupDetailRow}>
                      <Text style={styles.autoBackupDetailLabel}>Arquivo</Text>
                      <Text style={styles.autoBackupDetailValue}>
                        {autoBackup.fileName || DEFAULT_INVENTORY_JSON_FILENAME}
                      </Text>
                    </View>
                    <View style={styles.autoBackupDetailRow}>
                      <Text style={styles.autoBackupDetailLabel}>Último salvamento</Text>
                      <Text style={styles.autoBackupDetailValue}>
                        {autoBackup.lastSyncedAt
                          ? `${formatSyncTimeLabel(autoBackup.lastSyncedAt)} • ${
                              autoBackup.lastItemCount ?? 0
                            } prod. • ${((Number(autoBackup.lastBytes) || 0) / 1024)
                              .toFixed(1)
                              .replace('.', ',')} KB`
                          : 'Aguardando'}
                      </Text>
                    </View>
                    {autoBackup.lastError ? (
                      <View style={styles.autoBackupErrorBox}>
                        <Ionicons name="warning" size={15} color={colors.red} />
                        <Text style={styles.autoBackupErrorText}>{autoBackup.lastError}</Text>
                      </View>
                    ) : null}
                  </View>

                  <TouchableOpacity
                    style={[styles.saveBtn, { paddingVertical: 12 }]}
                    disabled={autoBackupBusy}
                    onPress={handleSyncAutoBackupNow}
                  >
                    {autoBackupBusy ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <>
                        <Ionicons name="sync" size={18} color={colors.white} />
                        <Text style={styles.saveBtnText}>Atualizar Arquivo Agora</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.autoBackupSecondaryBtn}
                    disabled={autoBackupBusy}
                    onPress={handlePickAutoBackupFolder}
                  >
                    <Ionicons name="folder-outline" size={18} color={colors.primaryDark} />
                    <Text style={styles.autoBackupSecondaryBtnText}>Trocar Pasta</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.autoBackupSecondaryBtn}
                    disabled={autoBackupBusy}
                    onPress={handleRestoreFromAutoBackup}
                  >
                    <Ionicons name="cloud-upload-outline" size={18} color={colors.blue} />
                    <Text style={[styles.autoBackupSecondaryBtnText, { color: colors.blue }]}>
                      Restaurar Estoque deste JSON
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.autoBackupSecondaryBtn, { borderColor: colors.redLight, backgroundColor: '#FEF2F2' }]}
                    disabled={autoBackupBusy}
                    onPress={handleDisableAutoBackup}
                  >
                    <Ionicons name="power-outline" size={18} color={colors.red} />
                    <Text style={[styles.autoBackupSecondaryBtnText, { color: colors.red }]}>
                      Desativar Pasta Automática
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 6: ENDEREÇO DO MERCADO + ROTA WAZE / GOOGLE MAPS */}
      <StoreAddressModal
        visible={Boolean(selectedStoreModal)}
        item={selectedStoreModal}
        onClose={handleCloseAddressModal}
        comparisonLabel="Comparar Outros Mercados"
        onOpenComparison={
          selectedStoreModal?.inventoryItem
            ? (modalItem) => handleCompareSefaz(modalItem.inventoryItem)
            : undefined
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.grayBackground },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    ...shadows.medium,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerTitle: { fontSize: 20, fontWeight: '900', color: colors.white },
  headerSub: { fontSize: 11, color: colors.primarySoft, marginTop: 1 },
  exportHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  exportHeaderText: { fontSize: 12, fontWeight: '800', color: colors.primaryDark },
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  kpiCard: {
    flex: 1,
    backgroundColor: colors.primaryDark,
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  kpiNum: { fontSize: 14, fontWeight: '900', color: colors.white },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: colors.primarySoft, marginTop: 1 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingLeft: 10,
    paddingRight: 5,
    paddingVertical: 5,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary, paddingVertical: 4 },
  camInlineBtn: {
    backgroundColor: colors.primary,
    padding: 8,
    borderRadius: radius.sm,
  },
  quickActionBar: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  scanPrimaryBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primaryDark,
    paddingVertical: 10,
    borderRadius: radius.md,
    ...shadows.small,
  },
  scanPrimaryText: { color: colors.white, fontWeight: '800', fontSize: 12 },
  manualBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  manualBtnText: { color: colors.primaryDark, fontWeight: '800', fontSize: 12 },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingHorizontal: 10,
    borderRadius: radius.md,
  },
  sortBtnText: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
  catStrip: { flexGrow: 0, flexShrink: 0, marginTop: 8, marginBottom: 4 },
  catChip: {
    minHeight: 34,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  catChipText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  catChipTextActive: { color: colors.white },
  listContent: { padding: 14, paddingBottom: 110, gap: 10 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  cardTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  cardBody: { flex: 1, gap: 4 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  badgeLine: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center' },
  brandText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  metaPill: {
    backgroundColor: colors.grayBackground,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  metaPillText: { fontSize: 10, fontWeight: '700', color: colors.textPrimary },
  catPill: {
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  catPillText: { fontSize: 10, fontWeight: '700', color: colors.primaryDark },
  barcodePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 2,
  },
  barcodeText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  cardMid: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    gap: 10,
  },
  priceLabel: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },
  unitPrice: { fontSize: 20, fontWeight: '900', color: colors.primaryDark },
  sefazBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.full,
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  sefazBadgeText: { fontSize: 11, fontWeight: '800', color: '#047857' },
  qtyBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyValWrap: { alignItems: 'center', minWidth: 32 },
  qtyVal: { fontSize: 15, fontWeight: '900', color: colors.textPrimary },
  qtySub: { fontSize: 9, fontWeight: '700', color: colors.textSecondary },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  sefazCompareBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#047857',
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  sefazCompareText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  editBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  editBtnText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  emptyBox: { alignItems: 'center', padding: 34, gap: 10 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  emptyBtn: {
    marginTop: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.full,
  },
  emptyBtnText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  camContainer: { flex: 1, backgroundColor: '#000' },
  camPermissionFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  camFallbackTitle: { color: colors.white, fontSize: 18, fontWeight: '800' },
  permBtn: { backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 12, borderRadius: radius.full },
  permBtnText: { color: colors.white, fontWeight: '800' },
  camTopBar: {
    position: 'absolute',
    top: 48,
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  camManualPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  camManualText: { color: colors.white, fontWeight: '900', fontSize: 12 },
  camIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  camOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    padding: 24,
  },
  focusFrame: {
    width: 270,
    height: 165,
    borderWidth: 2.5,
    borderColor: colors.white,
    borderRadius: 20,
    justifyContent: 'center',
  },
  laserRed: { height: 2, backgroundColor: '#EF4444', marginHorizontal: 14 },
  camHintText: { color: colors.white, fontWeight: '800', fontSize: 14, marginTop: 18, textAlign: 'center' },
  camLoading: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    zIndex: 20,
  },
  camLoadingText: { color: colors.white, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  resultSheetKeyboardWrap: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 30,
  },
  resultSheet: {
    maxHeight: '86%',
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  resultSheetScroll: {
    flexShrink: 1,
  },
  pinnedSheetFooter: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    marginTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.white,
  },
  savedToastPill: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(21, 128, 61, 0.94)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  savedToastText: {
    flex: 1,
    color: colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
  resultTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  resultImg: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#F8FAFC' },
  sourcePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    marginBottom: 3,
  },
  sourcePillText: { fontSize: 10, fontWeight: '900', color: '#047857' },
  resultName: { fontSize: 15, fontWeight: '900', color: colors.textPrimary },
  resultSub: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  sefazHighlightCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: radius.md,
    padding: 8,
    marginBottom: 8,
  },
  sefazHighlightHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sefazHighlightTitle: { flex: 1, fontSize: 12, fontWeight: '900', color: '#065F46' },
  sefazSavingsText: { fontSize: 11, fontWeight: '700', color: '#047857', marginTop: 3 },
  sefazMiniRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  sefazMiniStore: { flex: 1, fontSize: 11, color: colors.textPrimary, fontWeight: '600' },
  sefazMiniPrice: { fontSize: 12, color: colors.textPrimary, fontWeight: '800', marginLeft: 8 },
  inputPairRow: { flexDirection: 'row', gap: 10 },
  sheetTextInput: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'left',
    backgroundColor: colors.white,
  },
  sheetInput: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
    fontWeight: '900',
    color: colors.textPrimary,
    textAlign: 'center',
    backgroundColor: colors.white,
  },
  sheetPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  sheetPrimaryText: { color: colors.white, fontWeight: '900', fontSize: 14 },
  sheetSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  sheetSecondaryText: { color: colors.primaryDark, fontWeight: '800', fontSize: 13 },
  centerModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  centerModalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 20,
    gap: 10,
  },
  centerModalTitle: { fontSize: 18, fontWeight: '900', color: colors.textPrimary },
  centerModalSub: { fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
  codeBigInput: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center',
    color: colors.textPrimary,
  },
  cancelModalBtn: {
    flex: 1,
    backgroundColor: colors.grayBackground,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  cancelModalText: { fontWeight: '800', color: colors.textSecondary },
  confirmModalBtn: {
    flex: 2,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  confirmModalText: { fontWeight: '900', color: colors.white },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.55)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '900', color: colors.textPrimary },
  fieldLabel: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, marginBottom: 4, textTransform: 'uppercase' },
  formInput: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 10,
  },
  autofillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#047857',
    paddingHorizontal: 12,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  autofillBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  deleteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.red,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  deleteBtnText: { color: colors.red, fontWeight: '800', fontSize: 14 },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  saveBtnText: { color: colors.white, fontWeight: '900', fontSize: 14 },
  bestDealBanner: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#34D399',
    borderRadius: radius.lg,
    padding: 12,
    marginBottom: 12,
  },
  bestDealEyebrow: { fontSize: 10, fontWeight: '900', color: '#047857', letterSpacing: 0.5 },
  bestDealHeadline: { fontSize: 16, fontWeight: '900', color: '#065F46', marginTop: 2 },
  bestDealSavings: { fontSize: 12, fontWeight: '700', color: '#047857', marginTop: 4 },
  compareCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    marginBottom: 8,
  },
  compareCardBest: { backgroundColor: '#F0FDF4', borderColor: '#16A34A', borderWidth: 1.5 },
  bestTag: { backgroundColor: '#16A34A', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  bestTagText: { fontSize: 9, fontWeight: '900', color: colors.white },
  distBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primaryDark,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  compareStoreName: { fontSize: 13, fontWeight: '800', color: colors.textPrimary, marginTop: 3 },
  compareSub: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  comparePrice: { fontSize: 17, fontWeight: '900', color: colors.textPrimary },
  compareUnit: { fontSize: 10, color: colors.textSecondary, fontWeight: '700' },
  exportOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    padding: 12,
  },
  exportOptTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  exportOptSub: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  cardDeleteIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.redLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.md,
    marginTop: 9,
  },
  addressPreviewText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  sefazMiniAddr: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  compareAddrText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primaryDark,
    marginTop: 2,
  },
  cardDeleteActionBtn: {
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.redLight,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  scopeToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  scopePill: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopePillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  scopePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  scopePillTextActive: {
    color: colors.white,
  },
  fabBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.28)',
    zIndex: 19,
  },
  fabMenu: {
    position: 'absolute',
    right: 16,
    bottom: 84,
    alignItems: 'flex-end',
    gap: 10,
    zIndex: 20,
  },
  fabMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.medium,
  },
  fabMenuIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabMenuLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    paddingRight: 6,
  },
  fabButton: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 21,
    elevation: 6,
    ...shadows.large,
  },
  missingBarcodePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 2,
  },
  missingBarcodeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  reviewNamePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 3,
  },
  reviewNameText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  reviewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  reviewBannerText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  autoBackupStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  autoBackupStripActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  autoBackupStripError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  autoBackupStripText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  autoBackupStripPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
  },
  autoBackupStripPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  autoBackupInfoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 12,
  },
  autoBackupInfoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.primaryDark,
    fontWeight: '600',
  },
  autoBackupHint: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  autoBackupDetailCard: {
    backgroundColor: colors.grayBackground,
    borderRadius: radius.md,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  autoBackupDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  autoBackupDetailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  autoBackupDetailValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  autoBackupErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderRadius: radius.sm,
    padding: 8,
    marginTop: 2,
  },
  autoBackupErrorText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.red,
  },
  autoBackupSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.white,
  },
  autoBackupSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primaryDark,
  },
});
