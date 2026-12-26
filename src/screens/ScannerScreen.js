import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ScrollView,
  Modal,
  ActivityIndicator,
  Platform,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL, formatRelativeTime } from '../services/catalogEngine';
import { lookupBarcodeOnline, scrapeRetailPricesForProduct } from '../services/scraperService';
import { lookupBarcodeMultiSource } from '../services/sefazBaService';
import { QUICK_SCAN_PRESETS } from '../data/seedData';
import { normalizeBarcode, validateEAN13 } from '../utils/barcodeCrypto';
import { useAppDatabase } from '../hooks/useAppDatabase';
import BarcodeGraphic from '../components/BarcodeGraphic';
import ProductIcon from '../components/ProductIcon';

export default function ScannerScreen({ navigation, route }) {
  useAppDatabase(['scanHistory', 'customProducts', 'settings']);
  const isFocused = useIsFocused();
  const initialTab = route?.params?.initialTab || (Platform.OS === 'web' ? 'type' : 'camera');
  const [activeTab, setActiveTab] = useState(initialTab); // 'camera' | 'type' | 'search' | 'history'
  const [torch, setTorch] = useState(false);
  const [scannedLock, setScannedLock] = useState(false);
  const [typedCode, setTypedCode] = useState('7894900011517');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScraping, setSearchScraping] = useState(false);

  const [notFoundCode, setNotFoundCode] = useState(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [newProdName, setNewProdName] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');

  // Modal de Cadastro Manual (botão flutuante +)
  const [registerModalVisible, setRegisterModalVisible] = useState(false);
  const [regEditingId, setRegEditingId] = useState(null);
  const [regBarcode, setRegBarcode] = useState('');
  const [regName, setRegName] = useState('');
  const [regBrand, setRegBrand] = useState('');
  const [regQty, setRegQty] = useState('');
  const [regCategory, setRegCategory] = useState('Mercearia');
  const [regPrice, setRegPrice] = useState('');
  const [regStock, setRegStock] = useState('1');
  const [regNotes, setRegNotes] = useState('');
  const [regAutofilling, setRegAutofilling] = useState(false);

  const [permission, requestPermission] = useCameraPermissions();

  const history = databaseService.getScanHistory();
  const searchResults = useMemo(() => {
    if (activeTab !== 'search') return { total: 0, items: [] };
    return databaseService.searchProducts({ query: searchQuery, limit: 60 });
  }, [activeTab, searchQuery]);

  const eanCheck = useMemo(() => validateEAN13(typedCode), [typedCode]);

  const processBarcode = async (rawCode) => {
    const clean = normalizeBarcode(rawCode);
    if (!clean) return;

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {}

    const result = databaseService.findProductByBarcode(clean);
    if (result.product) {
      await databaseService.recordScanHistory(result.product.id, clean);
      setScannedLock(false);
      navigation.navigate('ProductDetail', {
        productId: result.product.id,
        barcode: clean,
      });
    } else {
      setNotFoundCode(clean);
      setNewProdName('');
      setNewProdPrice('');
    }
  };

  const handleBarCodeScanned = ({ data }) => {
    if (scannedLock) return;
    setScannedLock(true);
    processBarcode(data);
  };

  const handleOnlineLookupAndScrape = async () => {
    if (!notFoundCode) return;
    setOnlineLoading(true);
    const userLoc = databaseService.getUserLocation();
    const info = await lookupBarcodeOnline(notFoundCode, userLoc);
    const prodName = info.ok ? info.name : newProdName.trim() || `Produto EAN ${notFoundCode}`;
    const stores = databaseService.getStores();
    const created = await databaseService.addCustomProduct({
      name: prodName,
      barcode: notFoundCode,
      categoryId: 75,
      initialPrice: newProdPrice ? parseFloat(newProdPrice.replace(',', '.')) : info?.lowestSefazPrice || null,
      storeId: stores[0]?.id || 1,
    });
    await databaseService.saveInventoryItem({
      barcode: notFoundCode,
      name: prodName,
      brand: info?.brand || '',
      quantity: info?.quantity || '',
      categories: info?.categories || 'Mercearia',
      imageUrl: info?.imageUrl || null,
      price: newProdPrice ? parseFloat(newProdPrice.replace(',', '.')) : info?.lowestSefazPrice || 0,
      stockQty: 1,
      lowestSefazPrice: info?.lowestSefazPrice || null,
      bestSefazStore: info?.bestSefazStore || null,
    });
    await scrapeRetailPricesForProduct({
      query: prodName,
      ean: notFoundCode,
      productId: created.id,
      userLocation: userLoc,
    });
    await databaseService.recordScanHistory(created.id, notFoundCode);
    setOnlineLoading(false);
    setNotFoundCode(null);
    setScannedLock(false);
    navigation.navigate('ProductDetail', { productId: created.id, barcode: notFoundCode });
  };

  const handleSaveOfflineCustom = async () => {
    if (!notFoundCode || !newProdName.trim()) {
      Alert.alert('Informe o nome', 'Digite o nome do produto para salvar no banco local.');
      return;
    }
    const stores = databaseService.getStores();
    const priceNum = newProdPrice ? parseFloat(newProdPrice.replace(',', '.')) : null;
    const created = await databaseService.addCustomProduct({
      name: newProdName.trim(),
      barcode: notFoundCode,
      categoryId: 75,
      initialPrice: priceNum,
      storeId: stores[0]?.id || 1,
    });
    await databaseService.saveInventoryItem({
      barcode: notFoundCode,
      name: newProdName.trim(),
      brand: '',
      categories: 'Mercearia',
      price: priceNum || 0,
      stockQty: 1,
    });
    await databaseService.recordScanHistory(created.id, notFoundCode);
    setNotFoundCode(null);
    setScannedLock(false);
    navigation.navigate('ProductDetail', { productId: created.id, barcode: notFoundCode });
  };

  const openRegisterModal = () => {
    setScannedLock(true);
    const prefillCode =
      activeTab === 'type' && String(typedCode || '').trim().length >= 8
        ? String(typedCode).replace(/\D/g, '')
        : '';
    setRegEditingId(null);
    setRegBarcode(prefillCode);
    setRegName('');
    setRegBrand('');
    setRegQty('');
    setRegCategory('Mercearia');
    setRegPrice('');
    setRegStock('1');
    setRegNotes('');
    setRegAutofilling(false);
    setRegisterModalVisible(true);
  };

  const openRegisterModalWithExisting = (invItem) => {
    if (!invItem) return;
    setScannedLock(true);
    setRegEditingId(invItem.id || null);
    setRegBarcode(invItem.barcode || '');
    setRegName(invItem.name || '');
    setRegBrand(invItem.brand || '');
    setRegQty(invItem.quantity || '');
    setRegCategory(invItem.categories || 'Mercearia');
    setRegPrice(
      Number(invItem.price) > 0
        ? Number(invItem.price).toFixed(2).replace('.', ',')
        : ''
    );
    setRegStock(String(invItem.stockQty ?? 1));
    setRegNotes(invItem.notes || '');
    setRegAutofilling(false);
    setRegisterModalVisible(true);
  };

  const closeRegisterModal = () => {
    setRegisterModalVisible(false);
    setRegEditingId(null);
    setScannedLock(false);
  };

  const handleRegAutofillByEan = async () => {
    const clean = String(regBarcode || '').replace(/\D/g, '');
    if (!/^\d{8,14}$/.test(clean)) {
      Alert.alert('EAN inválido', 'Informe 8 a 14 dígitos numéricos para buscar o produto.');
      return;
    }
    const invMatch = databaseService.getInventoryItemByBarcode(clean);
    if (invMatch && invMatch.id !== regEditingId) {
      Alert.alert(
        'Produto já cadastrado',
        `"${invMatch.name}" (EAN ${clean}) já está salvo no seu estoque (${invMatch.stockQty ?? 1} un. • R$ ${Number(invMatch.price || 0).toFixed(2).replace('.', ',')}).\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
        [
          { text: 'Manter como está', style: 'cancel' },
          {
            text: 'Abrir para Editar',
            onPress: () => openRegisterModalWithExisting(invMatch),
          },
        ]
      );
      return;
    }
    setRegAutofilling(true);
    try {
      const localProd = databaseService.findProductByBarcode(clean)?.product || null;
      const online = await lookupBarcodeMultiSource(clean, databaseService.getUserLocation(), {
        localCatalogName: localProd?.name || '',
      });
      if (online?.ok || localProd) {
        setRegBarcode(clean);
        if (regEditingId) {
          if (!regName.trim() && (online?.name || localProd?.name)) {
            setRegName(online?.name || localProd?.name);
          }
          if (!regBrand.trim() && (online?.brand || localProd?.brand)) {
            setRegBrand(online?.brand || localProd?.brand);
          }
          if (!regQty.trim() && online?.quantity) {
            setRegQty(online.quantity);
          }
          if (!regCategory.trim() && online?.categories) {
            setRegCategory(online.categories);
          }
          if (!regPrice.trim() && online?.lowestSefazPrice > 0) {
            setRegPrice(Number(online.lowestSefazPrice).toFixed(2).replace('.', ','));
          }
        } else {
          setRegName(online?.name || localProd?.name || regName);
          setRegBrand(online?.brand || localProd?.brand || regBrand);
          setRegQty(online?.quantity || regQty);
          setRegCategory(online?.categories || regCategory);
          if (online?.lowestSefazPrice > 0 && !regPrice) {
            setRegPrice(Number(online.lowestSefazPrice).toFixed(2).replace('.', ','));
          }
        }
        Alert.alert(
          'Produto Identificado',
          `${online?.name || localProd?.name}${
            online?.lowestSefazPrice
              ? `\nMenor SEFAZ-BA: R$ ${Number(online.lowestSefazPrice).toFixed(2).replace('.', ',')} (${online.bestSefazStore || 'Mercado'})`
              : ''
          }`
        );
      } else {
        Alert.alert('Não encontrado', 'Nenhuma base retornou este EAN. Preencha os campos manualmente.');
      }
    } catch (e) {
      Alert.alert('Erro na consulta', e?.message || 'Não foi possível consultar este código agora.');
    } finally {
      setRegAutofilling(false);
    }
  };

  const handleSaveManualRegister = async () => {
    if (!regName.trim()) {
      Alert.alert('Nome obrigatório', 'Informe pelo menos o nome do produto para cadastrar.');
      return;
    }
    const cleanBar = String(regBarcode || '').replace(/\D/g, '');
    const existingByBar = cleanBar ? databaseService.getInventoryItemByBarcode(cleanBar) : null;
    if (existingByBar && existingByBar.id !== regEditingId) {
      Alert.alert(
        'Produto já cadastrado',
        `"${existingByBar.name}" (EAN ${cleanBar}) já está salvo no seu estoque (${existingByBar.stockQty ?? 1} un. • R$ ${Number(existingByBar.price || 0).toFixed(2).replace('.', ',')}).\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
        [
          { text: 'Manter como está', style: 'cancel' },
          {
            text: 'Abrir para Editar',
            onPress: () => openRegisterModalWithExisting(existingByBar),
          },
        ]
      );
      return;
    }

    const priceClean = String(regPrice || '').replace(/[^\d.,]/g, '').trim();
    const priceNormalized =
      priceClean.includes(',') && priceClean.includes('.')
        ? priceClean.replace(/\./g, '').replace(',', '.')
        : priceClean.replace(',', '.');
    const parsedPrice = priceClean ? Number(priceNormalized) : 0;
    if (priceClean && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      Alert.alert('Preço inválido', 'Informe um valor numérico, como 12,90.');
      return;
    }
    const parsedStock = Math.max(0, parseInt(regStock || '1', 10) || 1);

    const commitManualSave = async (priceToSave, overrideId = null) => {
      const targetId = overrideId || regEditingId || undefined;
      const saved = await databaseService.saveInventoryItem({
        id: targetId,
        barcode: cleanBar,
        name: regName.trim(),
        sourceName: regName.trim(),
        nameEditedByUser: true,
        nameSource: 'user_manual',
        needsNameReview: false,
        brand: regBrand.trim(),
        quantity: regQty.trim(),
        categories: regCategory.trim() || 'Mercearia',
        price: priceToSave,
        stockQty: parsedStock,
        notes: regNotes.trim(),
      });

      if (saved?.duplicate && saved.existing) {
        Alert.alert(
          'Produto já cadastrado',
          `"${saved.existing.name}" (EAN ${cleanBar}) já está salvo no seu estoque.\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
          [
            { text: 'Manter como está', style: 'cancel' },
            {
              text: 'Abrir para Editar',
              onPress: () => openRegisterModalWithExisting(saved.existing),
            },
          ]
        );
        return;
      }

      const stores = databaseService.getStores();
      let catalogProdId = null;
      if (cleanBar) {
        const existing = databaseService.findProductByBarcode(cleanBar);
        catalogProdId = existing?.product?.id || null;
        if (catalogProdId) {
          await databaseService.recordScanHistory(catalogProdId, cleanBar);
        }
      } else if (!targetId) {
        const created = await databaseService.addCustomProduct({
          name: regName.trim(),
          barcode: '',
          categoryId: 75,
          initialPrice: priceToSave > 0 ? priceToSave : null,
          storeId: stores[0]?.id || 1,
        });
        catalogProdId = created?.id || null;
      }

      setRegisterModalVisible(false);
      setRegEditingId(null);
      setScannedLock(false);
      Alert.alert(
        saved.updated ? 'Produto Atualizado' : 'Produto Cadastrado',
        `"${saved.record.name}" salvo no Estoque e disponível na Busca (${saved.record.stockQty} un.).`,
        [
          { text: 'Continuar' },
          { text: 'Ver no Estoque', onPress: () => navigation.navigate('EstoqueTab') },
        ]
      );
    };

    const runWithPriceCheck = (overrideId = null) => {
      if (!parsedPrice || parsedPrice <= 0) {
        Alert.alert(
          'Preço zerado (R$ 0,00)',
          'Deseja informar o preço do produto antes de salvar ou gravar como R$ 0,00?',
          [
            { text: 'Informar Preço', style: 'cancel' },
            {
              text: 'Salvar R$ 0,00',
              style: 'destructive',
              onPress: () => commitManualSave(0, overrideId),
            },
          ]
        );
        return;
      }
      commitManualSave(parsedPrice, overrideId);
    };

    if (!regEditingId) {
      const unbarcodedMatch = databaseService.findUnbarcodedInventoryMatch(regName.trim());
      if (unbarcodedMatch) {
        Alert.alert(
          'Item sem código de barras encontrado',
          `"${unbarcodedMatch.name}" já está no seu estoque sem EAN.\n\nDeseja vincular/atualizar esse item existente em vez de criar um duplicado?`,
          [
            { text: 'Criar Novo', onPress: () => runWithPriceCheck(null) },
            {
              text: 'Vincular e Editar',
              onPress: () =>
                openRegisterModalWithExisting({
                  ...unbarcodedMatch,
                  barcode: cleanBar || unbarcodedMatch.barcode || '',
                }),
            },
          ]
        );
        return;
      }
    }

    runWithPriceCheck(null);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Leitor & Busca BoaLista</Text>
        <Text style={styles.headerSub}>
          Leitura de código de barras + preços na SEFAZ-BA
        </Text>
        <View style={styles.segBar}>
          {[
            { key: 'camera', label: 'Câmera', icon: 'barcode' },
            { key: 'type', label: 'Digitar EAN', icon: 'keypad' },
            { key: 'search', label: 'Buscar', icon: 'search' },
            { key: 'history', label: 'Histórico', icon: 'time' },
          ].map((t) => {
            const active = activeTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.segBtn, active && styles.segBtnActive]}
                onPress={() => {
                  setScannedLock(false);
                  setActiveTab(t.key);
                }}
              >
                <Ionicons
                  name={t.icon}
                  size={15}
                  color={active ? colors.primaryDark : colors.white}
                />
                <Text style={[styles.segText, active && styles.segTextActive]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ABA 1: CÂMERA AO VIVO */}
      {activeTab === 'camera' && (
        <View style={styles.cameraWrap}>
          {!permission ? (
            <View style={styles.centerCard}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.permText}>Verificando câmera...</Text>
            </View>
          ) : !permission.granted ? (
            <View style={styles.centerCard}>
              <Ionicons name="camera-outline" size={48} color={colors.primary} />
              <Text style={styles.permTitle}>Permissão de Câmera</Text>
              <Text style={styles.permText}>
                Autorize a câmera para ler códigos de barras EAN-13, ou use a aba "Digitar EAN" com os atalhos de teste.
              </Text>
              <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                <Text style={styles.permBtnText}>Permitir Câmera</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.altBtn}
                onPress={() => setActiveTab('type')}
              >
                <Text style={styles.altBtnText}>Ir para Digitar Código / Atalhos</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.cameraBox}>
              {isFocused && activeTab === 'camera' && !registerModalVisible && !notFoundCode ? (
                <CameraView
                  style={StyleSheet.absoluteFillObject}
                  facing="back"
                  enableTorch={torch && isFocused}
                  active={isFocused && !scannedLock}
                  barcodeScannerSettings={{
                    barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'],
                  }}
                  onBarcodeScanned={scannedLock ? undefined : handleBarCodeScanned}
                />
              ) : null}
              <View style={styles.scanOverlay}>
                <View style={styles.reticle}>
                  <View style={styles.laserLine} />
                </View>
                <Text style={styles.scanHint}>Aponte para o código de barras do produto</Text>
                <View style={styles.camControls}>
                  <TouchableOpacity
                    style={styles.camActionBtn}
                    onPress={() => setTorch((v) => !v)}
                  >
                    <Ionicons name={torch ? 'flash' : 'flash-off'} size={20} color={colors.white} />
                    <Text style={styles.camActionText}>{torch ? 'Flash ON' : 'Flash OFF'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.camActionBtn}
                    onPress={() => setActiveTab('type')}
                  >
                    <Ionicons name="keypad" size={20} color={colors.white} />
                    <Text style={styles.camActionText}>Digitar EAN</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
        </View>
      )}

      {/* ABA 2: DIGITAR CÓDIGO DE BARRAS + ATALHOS HMAC-MD5 */}
      {activeTab === 'type' && (
        <ScrollView contentContainerStyle={styles.typeContent}>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Digitar Código de Barras (EAN-13 / EAN-8)</Text>
            <View style={styles.eanInputRow}>
              <TextInput
                style={styles.eanInput}
                keyboardType="number-pad"
                maxLength={14}
                value={typedCode}
                onChangeText={setTypedCode}
                placeholder="Ex: 7894900011517"
                placeholderTextColor={colors.textTertiary}
              />
              {typedCode.length > 0 && (
                <TouchableOpacity onPress={() => setTypedCode('')}>
                  <Ionicons name="backspace-outline" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.eanCheckRow}>
              <Ionicons
                name={eanCheck.valid ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={eanCheck.valid ? colors.lowestPrice : colors.orange}
              />
              <Text style={styles.eanCheckText}>
                {eanCheck.format} {eanCheck.valid ? '• Dígito verificador válido' : '• Digite 8, 12 ou 13 dígitos'}
              </Text>
            </View>

            {typedCode.length >= 8 && (
              <View style={{ alignItems: 'center', marginVertical: 10 }}>
                <BarcodeGraphic code={typedCode} height={54} barWidth={2} />
              </View>
            )}

            <TouchableOpacity
              style={styles.lookupBtn}
              onPress={() => processBarcode(typedCode)}
            >
              <Ionicons name="search" size={18} color={colors.white} />
              <Text style={styles.lookupBtnText}>Consultar no Banco Local</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Atalhos de Busca Rápida</Text>
            <Text style={styles.presetSub}>
              Toque em qualquer item abaixo para consultar preços e disponibilidade nos mercados:
            </Text>
            <View style={styles.presetGrid}>
              {QUICK_SCAN_PRESETS.map((p) => (
                <TouchableOpacity
                  key={p.barcode}
                  style={styles.presetChip}
                  onPress={() => {
                    setTypedCode(p.barcode);
                    processBarcode(p.barcode);
                  }}
                >
                  <Text style={styles.presetLabel}>{p.label}</Text>
                  <Text style={styles.presetCode}>{p.barcode}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </ScrollView>
      )}

      {/* ABA 3: BUSCAR PRODUTOS OU SEFAZ-BA */}
      {activeTab === 'search' && (
        <View style={{ flex: 1 }}>
          <View style={styles.searchBarBox}>
            <Ionicons name="search" size={18} color={colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar produto por nome ou código de barras EAN..."
              placeholderTextColor={colors.textTertiary}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
          {searchQuery.trim().length >= 3 && (
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: '#047857',
                marginHorizontal: 14,
                marginBottom: 8,
                paddingVertical: 10,
                borderRadius: radius.md,
              }}
              disabled={searchScraping}
              onPress={async () => {
                setSearchScraping(true);
                const res = await scrapeRetailPricesForProduct({
                  query: searchQuery.trim(),
                  userLocation: databaseService.getUserLocation(),
                });
                setSearchScraping(false);
                if (res.ok && res.resolvedQuery && res.resolvedQuery !== searchQuery.trim()) {
                  setSearchQuery(res.resolvedQuery);
                }
                Alert.alert(
                  res.ok ? 'SEFAZ-BA & Varejo Atualizados' : 'Consulta Online',
                  res.ok
                    ? `${res.totalSaved} cotações salvas offline para "${res.resolvedQuery || searchQuery.trim()}"!`
                    : `Sem novas cotações agora:\n${res.logs?.slice(0, 3).join('\n') || 'Tente novamente'}`
                );
              }}
            >
              {searchScraping ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <>
                  <Ionicons name="shield-checkmark" size={16} color={colors.white} />
                  <Text style={{ color: colors.white, fontWeight: '800', fontSize: 12 }}>
                    Buscar na SEFAZ-BA (Preço da Hora) & Cosmos
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
          <FlatList
            data={searchResults.items}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 100 }}
            ListHeaderComponent={
              <Text style={styles.countHeader}>
                {searchResults.total.toLocaleString('pt-BR')} produtos encontrados
              </Text>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.searchRow}
                onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
              >
                <ProductIcon topCategoryId={item.topCategoryId} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.srName} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={styles.srCat}>
                    {item.topCategoryName} › {item.categoryName}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {item.priceStats.minPrice !== null ? (
                    <>
                      <Text style={styles.srPrice}>{formatCurrencyBRL(item.priceStats.minPrice)}</Text>
                      <Text style={styles.srCount}>{item.priceStats.count} lojas</Text>
                    </>
                  ) : (
                    <Text style={styles.srNoPrice}>Sem preço</Text>
                  )}
                </View>
              </TouchableOpacity>
            )}
          />
        </View>
      )}

      {/* ABA 4: HISTÓRICO DE SCAN */}
      {activeTab === 'history' && (
        <FlatList
          data={history}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 14, paddingBottom: 100 }}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.searchRow}
              onPress={() =>
                item.product &&
                navigation.navigate('ProductDetail', {
                  productId: item.product.id,
                  barcode: item.barcode,
                })
              }
            >
              <ProductIcon topCategoryId={item.product?.topCategoryId || 75} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={styles.srName} numberOfLines={2}>
                  {item.product?.name || `Código ${item.barcode}`}
                </Text>
                <Text style={styles.srCat}>
                  EAN {item.barcode} • {formatRelativeTime(item.scannedAt)}
                </Text>
              </View>
              {item.minPrice !== null && (
                <Text style={styles.srPrice}>{formatCurrencyBRL(item.minPrice)}</Text>
              )}
            </TouchableOpacity>
          )}
        />
      )}

      {/* Botão Flutuante + para Cadastro Manual Rápido em qualquer sub-aba */}
      <TouchableOpacity
        style={styles.fabButton}
        activeOpacity={0.88}
        accessibilityLabel="Cadastrar novo produto manualmente"
        onPress={openRegisterModal}
      >
        <Ionicons name="add" size={28} color={colors.white} />
      </TouchableOpacity>

      {/* Modal Cadastro Manual de Produto */}
      <Modal
        visible={registerModalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeRegisterModal}
      >
        <View style={styles.regModalOverlay}>
          <View style={styles.regModalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {regEditingId ? 'Editar Produto no Estoque' : 'Cadastrar Produto'}
              </Text>
              <TouchableOpacity onPress={closeRegisterModal}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.regFieldLabel}>Código de Barras EAN / UPC (opcional):</Text>
              <View style={styles.regEanRow}>
                <TextInput
                  style={[styles.modalInput, { flex: 1, marginBottom: 0 }]}
                  placeholder="789..."
                  placeholderTextColor={colors.textTertiary}
                  keyboardType="number-pad"
                  value={regBarcode}
                  onChangeText={setRegBarcode}
                />
                <TouchableOpacity
                  style={styles.regAutofillBtn}
                  disabled={regAutofilling}
                  onPress={handleRegAutofillByEan}
                >
                  {regAutofilling ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="flash" size={14} color={colors.white} />
                      <Text style={styles.regAutofillText}>Buscar EAN</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              <Text style={styles.regFieldLabel}>Nome do Produto *:</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Ex: Café Pilão Tradicional 500g"
                placeholderTextColor={colors.textTertiary}
                value={regName}
                onChangeText={setRegName}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.regFieldLabel}>Marca:</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Ex: Pilão"
                    placeholderTextColor={colors.textTertiary}
                    value={regBrand}
                    onChangeText={setRegBrand}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.regFieldLabel}>Peso / Embalagem:</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="500g, 2L..."
                    placeholderTextColor={colors.textTertiary}
                    value={regQty}
                    onChangeText={setRegQty}
                  />
                </View>
              </View>

              <Text style={styles.regFieldLabel}>Categoria:</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Mercearia, Bebidas, Higiene..."
                placeholderTextColor={colors.textTertiary}
                value={regCategory}
                onChangeText={setRegCategory}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.regFieldLabel}>Preço Unitário (R$):</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Ex: 12,90"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    value={regPrice}
                    onChangeText={setRegPrice}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.regFieldLabel}>Qtd em Estoque:</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="1"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="number-pad"
                    value={regStock}
                    onChangeText={setRegStock}
                  />
                </View>
              </View>

              <Text style={styles.regFieldLabel}>Observações (opcional):</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Validade, corredor, loja..."
                placeholderTextColor={colors.textTertiary}
                value={regNotes}
                onChangeText={setRegNotes}
              />
            </ScrollView>

            <TouchableOpacity style={styles.saveOfflineBtn} onPress={handleSaveManualRegister}>
              <Text style={styles.saveOfflineText}>Salvar Produto</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal Produto Não Encontrado no Banco Offline */}
      <Modal visible={Boolean(notFoundCode)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Código Não Encontrado</Text>
              <TouchableOpacity
                onPress={() => {
                  setNotFoundCode(null);
                  setScannedLock(false);
                }}
              >
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalDesc}>
              O EAN <Text style={{ fontWeight: '800' }}>{notFoundCode}</Text> não foi encontrado no banco local. Você pode consultar online ou cadastrar manualmente:
            </Text>

            <TouchableOpacity
              style={styles.onlineScrapeBtn}
              disabled={onlineLoading}
              onPress={handleOnlineLookupAndScrape}
            >
              {onlineLoading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="globe-outline" size={18} color={colors.white} />
                  <Text style={styles.onlineScrapeText}>Buscar na SEFAZ-BA + Cosmos + Varejo</Text>
                </>
              )}
            </TouchableOpacity>

            <Text style={styles.orDivider}>OU CADASTRE OFFLINE AGORA:</Text>

            <TextInput
              style={styles.modalInput}
              placeholder="Nome do produto (ex: Sabonete Dove 90g)"
              placeholderTextColor={colors.textTertiary}
              value={newProdName}
              onChangeText={setNewProdName}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Preço inicial R$ (opcional, ex: 4.50)"
              placeholderTextColor={colors.textTertiary}
              keyboardType="decimal-pad"
              value={newProdPrice}
              onChangeText={setNewProdPrice}
            />
            <TouchableOpacity style={styles.saveOfflineBtn} onPress={handleSaveOfflineCustom}>
              <Text style={styles.saveOfflineText}>Salvar no Banco Local</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
  headerTitle: { fontSize: 20, fontWeight: '900', color: colors.white },
  headerSub: { fontSize: 11, color: colors.primarySoft, marginBottom: 10 },
  segBar: {
    flexDirection: 'row',
    backgroundColor: colors.primaryDark,
    borderRadius: radius.md,
    padding: 3,
    gap: 3,
  },
  segBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  segBtnActive: { backgroundColor: colors.white },
  segText: { fontSize: 11, fontWeight: '700', color: colors.white },
  segTextActive: { color: colors.primaryDark },
  cameraWrap: { flex: 1, padding: 14 },
  cameraBox: {
    flex: 1,
    borderRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.black,
  },
  scanOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    padding: 20,
  },
  reticle: {
    width: 260,
    height: 150,
    borderWidth: 2,
    borderColor: colors.primaryLight,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  laserLine: {
    height: 2,
    backgroundColor: colors.red,
    marginHorizontal: 12,
  },
  scanHint: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 14,
    marginTop: 14,
    textAlign: 'center',
  },
  camControls: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 22,
  },
  camActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.full,
  },
  camActionText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  centerCard: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  permTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  permText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center' },
  permBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: radius.full,
    marginTop: 6,
  },
  permBtnText: { color: colors.white, fontWeight: '800', fontSize: 14 },
  altBtn: { paddingVertical: 10 },
  altBtnText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  typeContent: { padding: 14, paddingBottom: 100 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, marginBottom: 10 },
  eanInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  eanInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 1.8,
    color: colors.textPrimary,
    padding: 0,
  },
  eanCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  eanCheckText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
  lookupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
    marginTop: 10,
  },
  lookupBtnText: { color: colors.white, fontWeight: '800', fontSize: 15 },
  presetSub: { fontSize: 12, color: colors.textSecondary, marginBottom: 10 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: {
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: 11,
    paddingVertical: 8,
    width: '48%',
  },
  presetLabel: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  presetCode: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  searchBarBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    margin: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.textPrimary, padding: 0 },
  countHeader: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 8 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  srName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  srCat: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  srPrice: { fontSize: 15, fontWeight: '900', color: colors.lowestPrice },
  srCount: { fontSize: 11, color: colors.textSecondary },
  srNoPrice: { fontSize: 11, color: colors.textTertiary, fontStyle: 'italic' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  modalDesc: { fontSize: 13, color: colors.textSecondary, marginBottom: 14, lineHeight: 19 },
  onlineScrapeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.blue,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  onlineScrapeText: { color: colors.white, fontWeight: '800', fontSize: 14 },
  orDivider: {
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '800',
    color: colors.textTertiary,
    marginVertical: 12,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 10,
  },
  saveOfflineBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  saveOfflineText: { color: colors.white, fontWeight: '800', fontSize: 14 },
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
    zIndex: 20,
    elevation: 6,
    ...shadows.large,
  },
  regModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  regModalCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 20,
    maxHeight: '88%',
    gap: 6,
  },
  regFieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 4,
    marginTop: 2,
  },
  regEanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  regAutofillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  regAutofillText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
});
