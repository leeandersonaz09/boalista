import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  Share,
  Alert,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import {
  exportShopListToExcelFile,
  exportShopListToCsvFile,
  exportShopListToHtmlFile,
} from '../services/excelExportService';
import { formatStoreFullAddress } from '../services/locationService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import ProductIcon from '../components/ProductIcon';
import StoreBadge from '../components/StoreBadge';
import StoreAddressModal from '../components/StoreAddressModal';

export default function ShopListDetailScreen({ route, navigation }) {
  useAppDatabase();
  const { listId } = route.params;
  const list = databaseService.getShopListById(listId);

  const [compareVisible, setCompareVisible] = useState(false);
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState(null);
  const [selectedStoreModal, setSelectedStoreModal] = useState(null);
  const [resumeCompare, setResumeCompare] = useState(false);

  const meta = useMemo(() => databaseService.getCatalogMeta(), []);

  const comparison = useMemo(
    () => (list ? databaseService.compareShopListAcrossStores(listId) : null),
    [listId, list, databaseService.getState().prices]
  );

  const searchResults = useMemo(() => {
    if (!addModalVisible) return { total: 0, items: [] };
    return databaseService.searchProducts({
      query: searchQuery,
      categoryId: selectedCat,
      limit: 50,
    });
  }, [addModalVisible, searchQuery, selectedCat]);

  if (!list) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={{ padding: 20 }}>Lista não encontrada.</Text>
      </SafeAreaView>
    );
  }

  const totalUnits = list.items.reduce((acc, it) => acc + (it.quantity || 1), 0);

  const handleShareText = async () => {
    setExportModalVisible(false);
    await new Promise((r) => setTimeout(r, 180));
    const lines = list.items.map((it) => {
      const qty = Math.max(1, Number(it.quantity ?? 1));
      const unitStr = it.minPrice ? `${formatCurrencyBRL(it.minPrice)}/un` : 'sem preço';
      const subStr = it.minPrice ? ` = ${formatCurrencyBRL(it.minPrice * qty)}` : '';
      const storeStr = it.bestStore?.groupName ? ` [${it.bestStore.groupName}]` : '';
      return `• ${qty}x ${it.name} (${unitStr}${subStr})${storeStr}`;
    });
    const estimatedTotal = list.items.reduce(
      (acc, it) => acc + (Number(it.minPrice) || 0) * Math.max(1, Number(it.quantity ?? 1)),
      0
    );
    const totalLine = estimatedTotal > 0 ? `\n\nTotal estimado: ${formatCurrencyBRL(estimatedTotal)}` : '';
    const msg = `Lista BoaLista: ${list.name} (${totalUnits} un. / ${list.items.length} produto(s))\n\n${lines.join('\n')}${totalLine}`;
    try {
      await Share.share({ message: msg, title: `Lista ${list.name}` });
    } catch (e) {
      // ignora cancelamento
    }
  };

  const handleExportList = async (kind) => {
    setExportModalVisible(false);
    setExporting(true);
    await new Promise((r) => setTimeout(r, 180));
    try {
      const safeName = `lista_${String(list.name || 'compras').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      const res =
        kind === 'csv'
          ? await exportShopListToCsvFile(list, safeName)
          : kind === 'html'
            ? await exportShopListToHtmlFile(list, safeName)
            : await exportShopListToExcelFile(list, safeName);
      if (!res.ok) {
        Alert.alert('Lista vazia', res.error || 'Não foi possível exportar a lista.');
      } else if (Platform.OS === 'web') {
        Alert.alert('Exportado', `Arquivo ${res.filename} gerado com ${res.totalItems} produto(s)!`);
      }
    } catch (e) {
      Alert.alert('Erro ao exportar', e?.message || 'Não foi possível gerar o arquivo.');
    } finally {
      setExporting(false);
    }
  };

  const openStoreAddressModal = (storeObj, extra = {}, fromCompare = false) => {
    if (!storeObj) return;
    if (fromCompare) {
      setCompareVisible(false);
      setResumeCompare(true);
    } else {
      setResumeCompare(false);
    }
    setSelectedStoreModal({
      productName: extra.productName || '',
      price: extra.price || 0,
      storeName: storeObj.groupName || storeObj.fullName || 'Mercado',
      branchName: storeObj.branchName || '',
      groupId: storeObj.groupId || 'outras',
      address: extra.address || storeObj.formattedAddress || formatStoreFullAddress(storeObj),
      neighborhood: storeObj.neighborhood || '',
      city: storeObj.city || '',
      state: storeObj.state || '',
      phone: storeObj.phone || '',
      distanceLabel: storeObj.distanceLabel || '',
      latitude: storeObj.latitude ?? null,
      longitude: storeObj.longitude ?? null,
      isOnline: Boolean(storeObj.isOnline),
    });
  };

  const renderItem = ({ item }) => (
    <TouchableOpacity
      style={styles.itemRow}
      activeOpacity={0.85}
      onPress={() => {
        if (item.productId) {
          navigation.navigate('ProductDetail', { productId: item.productId });
        } else {
          setSearchQuery(item.name || '');
          setAddModalVisible(true);
        }
      }}
    >
      <ProductIcon topCategoryId={item.product?.topCategoryId || 75} size={42} />
      <View style={styles.itemBody}>
        <Text style={styles.itemName} numberOfLines={2}>
          {item.name}
        </Text>
        <View style={styles.itemMetaRow}>
          <Text style={styles.itemCategory}>{item.categoryName}</Text>
          {item.minPrice !== null && (
            <Text style={styles.itemMinPrice}>
              • Menor: {formatCurrencyBRL(item.minPrice)}
            </Text>
          )}
        </View>
        {(item.bestStore || item.bestStoreAddress) ? (
          <TouchableOpacity
            style={styles.itemStoreAddrChip}
            activeOpacity={0.8}
            onPress={() =>
              openStoreAddressModal(
                item.bestStore || { groupName: 'Menor Preço', city: '', state: '' },
                {
                  productName: item.name,
                  price: item.minPrice || 0,
                  address: item.bestStoreAddress,
                },
                false
              )
            }
          >
            <Ionicons name="location" size={11} color={colors.primaryDark} />
            <Text style={styles.itemStoreAddrText} numberOfLines={1}>
              {item.bestStore?.groupName ? `${item.bestStore.groupName}: ` : ''}
              {item.bestStoreAddress || 'Ver endereço (Waze/Maps)'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Controles [-] [Qtd] [+] fiéis à Screenshot 2 */}
      <View style={styles.stepperRow}>
        <TouchableOpacity
          style={styles.minusBtn}
          onPress={() => databaseService.updateShopListItemQty(list.id, item.id, -1)}
        >
          <Ionicons name="remove" size={16} color={colors.white} />
        </TouchableOpacity>
        <View style={styles.qtyPill}>
          <Text style={styles.qtyText}>{item.quantity}</Text>
        </View>
        <TouchableOpacity
          style={styles.plusBtn}
          onPress={() => databaseService.updateShopListItemQty(list.id, item.id, 1)}
        >
          <Ionicons name="add" size={16} color={colors.white} />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Top Bar */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Gerenciamento de Itens</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {list.name} — {totalUnits} itens ({list.items.length} produtos)
          </Text>
        </View>
        <TouchableOpacity style={styles.iconAction} onPress={() => setExportModalVisible(true)}>
          <Ionicons name="share-social-outline" size={20} color={colors.white} />
        </TouchableOpacity>
      </View>

      {/* Banner Comparar Preços e Iniciar Compra */}
      <View style={styles.actionBanner}>
        <TouchableOpacity
          style={styles.compareBtn}
          onPress={() => setCompareVisible(true)}
        >
          <Ionicons name="analytics" size={18} color={colors.white} />
          <View>
            <Text style={styles.compareBtnTitle}>Comparar Lista nos Mercados</Text>
            <Text style={styles.compareBtnSub}>
              {comparison?.storeRankings?.[0]
                ? `Mais barato: ${comparison.storeRankings[0].store.groupName} (${formatCurrencyBRL(
                    comparison.storeRankings[0].quotedTotal
                  )})`
                : 'Veja onde a cesta sai mais barata'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.buyBtn}
          onPress={() => navigation.navigate('SelectStore', { shopListId: list.id })}
        >
          <Ionicons name="cart" size={18} color={colors.primaryDark} />
          <Text style={styles.buyBtnText}>Comprar</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={list.items}
        keyExtractor={(it) => String(it.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="basket-outline" size={44} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>Lista vazia</Text>
            <Text style={styles.emptySub}>Toque no botão + abaixo para buscar e adicionar produtos.</Text>
          </View>
        }
      />

      {/* Botão Flutuante + Adicionar Item */}
      <View style={styles.bottomBar}>
        <TouchableOpacity
          style={styles.addFab}
          onPress={() => setAddModalVisible(true)}
        >
          <Ionicons name="add-circle" size={22} color={colors.white} />
          <Text style={styles.addFabText}>Adicionar Produto à Lista</Text>
        </TouchableOpacity>
      </View>

      {/* Modal Comparativo de Mercados */}
      <Modal visible={compareVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Comparativo da Lista</Text>
              <TouchableOpacity onPress={() => setCompareVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: '85%' }}>
              {comparison?.splitBasket && comparison.splitBasket.quotedCount > 0 && (
                <View style={styles.splitCard}>
                  <View style={styles.splitHeader}>
                    <Ionicons name="sparkles" size={18} color={colors.primaryDark} />
                    <Text style={styles.splitTitle}>Compra Dividida (Economia Máxima)</Text>
                  </View>
                  <Text style={styles.splitTotal}>
                    {formatCurrencyBRL(comparison.splitBasket.total)}
                  </Text>
                  <Text style={styles.splitSub}>
                    {comparison.splitBasket.quotedCount} de {comparison.totalItems} produtos cotados
                    {comparison.splitBasket.estimatedSavings > 0
                      ? ` • Economia de até ${formatCurrencyBRL(comparison.splitBasket.estimatedSavings)}`
                      : ''}
                  </Text>
                  {comparison.splitBasket.stores.map((st) => (
                    <TouchableOpacity
                      key={st.store?.id}
                      style={styles.splitStoreTapRow}
                      activeOpacity={0.8}
                      onPress={() =>
                        openStoreAddressModal(st.store, { price: st.subtotal }, true)
                      }
                    >
                      <Ionicons name="location" size={13} color={colors.primaryDark} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.splitStoreLine}>
                          {st.store?.groupName} ({st.store?.branchName}): {st.items.length} itens ={' '}
                          {formatCurrencyBRL(st.subtotal)}
                        </Text>
                        <Text style={styles.splitStoreAddr} numberOfLines={1}>
                          {st.store?.formattedAddress || formatStoreFullAddress(st.store)} • Waze/Maps
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <Text style={styles.rankSectionLabel}>Ranking por Supermercado Único (toque p/ endereço)</Text>
              {(comparison?.storeRankings || []).map((rk, idx) => (
                <TouchableOpacity
                  key={rk.store.id}
                  style={styles.rankCard}
                  activeOpacity={0.85}
                  onPress={() =>
                    openStoreAddressModal(rk.store, { price: rk.quotedTotal }, true)
                  }
                >
                  <View style={styles.rankLeft}>
                    <Text style={styles.rankPos}>#{idx + 1}</Text>
                    <StoreBadge groupId={rk.store.groupId} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rankStoreName}>{rk.store.fullName}</Text>
                      <Text style={styles.rankCoverage}>
                        {rk.quotedItems}/{rk.totalItems} itens cotados ({rk.coveragePercent}%) •{' '}
                        {rk.store.distanceLabel}
                      </Text>
                      <Text style={styles.rankAddrText} numberOfLines={1}>
                        📍 {rk.store.formattedAddress || formatStoreFullAddress(rk.store)}
                      </Text>
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.rankTotal, idx === 0 && { color: colors.lowestPrice }]}>
                      {formatCurrencyBRL(rk.quotedTotal)}
                    </Text>
                    <TouchableOpacity
                      style={styles.goBuyChip}
                      onPress={async () => {
                        const pu = await databaseService.startPurchase({
                          storeId: rk.store.id,
                          shopListId: list.id,
                        });
                        setCompareVisible(false);
                        navigation.navigate('PurchaseDetail', { purchaseId: pu.id });
                      }}
                    >
                      <Text style={styles.goBuyText}>Ir comprar</Text>
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal Adicionar Item do Catálogo */}
      <Modal visible={addModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { height: '86%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Buscar Produtos</Text>
              <TouchableOpacity onPress={() => setAddModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBarModal}>
              <Ionicons name="search" size={18} color={colors.textSecondary} />
              <TextInput
                style={styles.searchModalInput}
                placeholder="Digite o produto (ex: arroz, coca, detergente)..."
                placeholderTextColor={colors.textTertiary}
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoFocus
              />
            </View>

            <View style={{ flexShrink: 0, marginBottom: 8 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, flexShrink: 0 }}
                contentContainerStyle={{ paddingVertical: 4, gap: 6, alignItems: 'center' }}
              >
              <TouchableOpacity
                style={[styles.catChip, !selectedCat && styles.catChipActive]}
                onPress={() => setSelectedCat(null)}
              >
                <Text style={[styles.catChipText, !selectedCat && { color: colors.white }]}>
                  Todas
                </Text>
              </TouchableOpacity>
              {meta.topCategories.map((c) => {
                const active = selectedCat === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.catChip, active && styles.catChipActive]}
                    onPress={() => setSelectedCat(active ? null : c.id)}
                  >
                    <Text style={[styles.catChipText, active && { color: colors.white }]}>
                      {c.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              </ScrollView>
            </View>

            {searchQuery.trim().length > 0 && (
              <TouchableOpacity
                style={styles.freeTextBtn}
                onPress={async () => {
                  await databaseService.addShopListItem(list.id, {
                    productId: null,
                    name: searchQuery.trim(),
                    quantity: 1,
                  });
                  setSearchQuery('');
                  setAddModalVisible(false);
                }}
              >
                <Ionicons name="create-outline" size={18} color={colors.primaryDark} />
                <Text style={styles.freeTextBtnLabel}>
                  Adicionar texto livre: "{searchQuery.trim()}"
                </Text>
              </TouchableOpacity>
            )}

            <Text style={styles.foundCount}>{searchResults.total} resultados encontrados</Text>

            <FlatList
              data={searchResults.items}
              keyExtractor={(p) => String(p.id)}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.searchResultRow}
                  onPress={async () => {
                    await databaseService.addShopListItem(list.id, {
                      productId: item.id,
                      name: item.name,
                      quantity: 1,
                      unit: item.unitAbbr,
                    });
                    setAddModalVisible(false);
                  }}
                >
                  <ProductIcon topCategoryId={item.topCategoryId} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.srName} numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text style={styles.srCat}>
                      {item.categoryName}
                      {item.priceStats.minPrice !== null
                        ? ` • Menor: ${formatCurrencyBRL(item.priceStats.minPrice)}`
                        : ''}
                    </Text>
                  </View>
                  <Ionicons name="add-circle" size={26} color={colors.primary} />
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Modal Exportar / Compartilhar Lista */}
      <Modal
        visible={exportModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setExportModalVisible(false)}
      >
        <View style={styles.centerModalOverlay}>
          <View style={styles.centerModalCard}>
            <View style={[styles.modalHeader, { marginBottom: 4 }]}>
              <Text style={styles.modalTitle}>Exportar / Compartilhar Lista</Text>
              <TouchableOpacity onPress={() => setExportModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.exportSub}>
              {list.name} • {list.items.length} produto(s) ({totalUnits} un.)
            </Text>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => handleExportList('xlsx')}
            >
              <Ionicons name="grid" size={20} color="#15803D" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Planilha Excel (.xlsx)</Text>
                <Text style={styles.exportOptSub}>Lista completa com preços, mercados e total</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => handleExportList('csv')}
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
              onPress={() => handleExportList('html')}
            >
              <Ionicons name="print" size={20} color="#B45309" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Relatório Visual A4 (.html)</Text>
                <Text style={styles.exportOptSub}>Tabela formatada pronta para imprimir/PDF</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={handleShareText}
            >
              <Ionicons name="share-social" size={20} color={colors.primaryDark} />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Compartilhar Texto Completo</Text>
                <Text style={styles.exportOptSub}>Enviar resumo com itens e total estimado</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            {exporting && <ActivityIndicator color={colors.primary} style={{ marginTop: 8 }} />}
          </View>
        </View>
      </Modal>

      <StoreAddressModal
        visible={Boolean(selectedStoreModal)}
        item={selectedStoreModal}
        onClose={() => {
          setSelectedStoreModal(null);
          if (resumeCompare) {
            setResumeCompare(false);
            setCompareVisible(true);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.grayBackground },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    ...shadows.medium,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 13, fontWeight: '700', color: colors.primarySoft },
  headerSub: { fontSize: 17, fontWeight: '900', color: colors.white },
  iconAction: { padding: 8 },
  actionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  compareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  compareBtnTitle: { color: colors.white, fontSize: 13, fontWeight: '800' },
  compareBtnSub: { color: colors.primarySoft, fontSize: 11, fontWeight: '600' },
  buyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  buyBtnText: { color: colors.primaryDark, fontWeight: '800', fontSize: 13 },
  listContent: { padding: 12, paddingBottom: 95 },
  itemRow: {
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
  itemBody: { flex: 1 },
  itemName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  itemMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  itemCategory: { fontSize: 11, color: colors.textSecondary },
  itemMinPrice: { fontSize: 11, fontWeight: '800', color: colors.lowestPrice },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  minusBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyPill: {
    minWidth: 32,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    backgroundColor: colors.grayBackground,
    alignItems: 'center',
  },
  qtyText: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  plusBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 14,
    left: 16,
    right: 16,
  },
  addFab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radius.full,
    ...shadows.medium,
  },
  addFabText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  emptyBox: { alignItems: 'center', padding: 40, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 18,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  splitCard: {
    backgroundColor: colors.primarySoft,
    padding: 14,
    borderRadius: radius.lg,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  splitHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  splitTitle: { fontSize: 14, fontWeight: '800', color: colors.primaryDark },
  splitTotal: { fontSize: 26, fontWeight: '900', color: colors.primaryDark },
  splitSub: { fontSize: 12, fontWeight: '600', color: colors.primary, marginBottom: 8 },
  splitStoreLine: { fontSize: 12, color: colors.textPrimary, marginTop: 2 },
  rankSectionLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  rankCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.grayBackground,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
  },
  rankLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  rankPos: { fontSize: 14, fontWeight: '900', color: colors.textSecondary, width: 24 },
  rankStoreName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  rankCoverage: { fontSize: 11, color: colors.textSecondary },
  rankTotal: { fontSize: 16, fontWeight: '900', color: colors.textPrimary },
  goBuyChip: {
    marginTop: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  goBuyText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  searchBarModal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.grayBackground,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    marginBottom: 10,
  },
  searchModalInput: { flex: 1, fontSize: 15, color: colors.textPrimary, padding: 0 },
  catChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
    marginRight: 6,
  },
  catChipActive: { backgroundColor: colors.primary },
  catChipText: { fontSize: 12, fontWeight: '600', color: colors.textPrimary },
  freeTextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryTint,
    padding: 10,
    borderRadius: radius.md,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  freeTextBtnLabel: { fontSize: 13, fontWeight: '700', color: colors.primaryDark },
  foundCount: { fontSize: 12, color: colors.textSecondary, marginBottom: 6 },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  srName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  srCat: { fontSize: 12, color: colors.textSecondary },
  itemStoreAddrChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 5,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  itemStoreAddrText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    flexShrink: 1,
  },
  splitStoreTapRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 5,
    paddingTop: 5,
    borderTopWidth: 1,
    borderTopColor: 'rgba(21, 128, 61, 0.12)',
  },
  splitStoreAddr: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primaryDark,
    marginTop: 1,
  },
  rankAddrText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primaryDark,
    marginTop: 2,
  },
  centerModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  centerModalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 18,
    gap: 10,
  },
  exportSub: { fontSize: 12, color: colors.textSecondary, marginBottom: 2 },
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
});
