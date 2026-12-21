import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import { buildGoogleShoppingUrl, scrapeRetailPricesForProduct } from '../services/scraperService';
import { formatStoreFullAddress } from '../services/locationService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import BarcodeGraphic from '../components/BarcodeGraphic';
import ProductIcon from '../components/ProductIcon';
import StoreBadge from '../components/StoreBadge';
import PriceSourceBadge from '../components/PriceSourceBadge';
import AddToListModal from '../components/AddToListModal';
import ScrapeProgressCard from '../components/ScrapeProgressCard';
import StoreAddressModal from '../components/StoreAddressModal';

export default function ProductDetailScreen({ route, navigation }) {
  useAppDatabase();
  const { productId, barcode: passedBarcode } = route.params;
  const [sortBy, setSortBy] = useState('price'); // 'price' | 'distance' | 'updated'
  const [listModalVisible, setListModalVisible] = useState(false);

  const [priceModalVisible, setPriceModalVisible] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState(1);
  const [priceInput, setPriceInput] = useState('');
  const [origPriceInput, setOrigPriceInput] = useState('');
  const [isDealInput, setIsDealInput] = useState(false);

  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentRating, setCommentRating] = useState(5);

  const [scraping, setScraping] = useState(false);
  const [scrapeProgress, setScrapeProgress] = useState(null);
  const [selectedPriceModal, setSelectedPriceModal] = useState(null);

  const details = useMemo(
    () => databaseService.getProductDetails(productId, sortBy),
    [productId, sortBy, databaseService.getState().prices, databaseService.getState().comments, databaseService.getState().customProducts]
  );

  const stores = useMemo(() => databaseService.getStores(), [databaseService.getState().stores]);

  if (!details) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={{ padding: 20 }}>Produto não encontrado.</Text>
      </SafeAreaView>
    );
  }

  const displayBarcode = passedBarcode || details.barcode;
  const heroImageUrl = details.product.imageUrl || details.prices.find((p) => p.imageUrl)?.imageUrl || null;

  const handleSavePrice = async () => {
    const val = parseFloat(priceInput.replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) {
      Alert.alert('Preço inválido', 'Informe um valor maior que zero (ex: 8,99).');
      return;
    }
    const orig = origPriceInput ? parseFloat(origPriceInput.replace(',', '.')) : null;
    await databaseService.upsertPrice({
      productId: details.product.id,
      storeId: selectedStoreId,
      value: val,
      originalValue: orig && orig > val ? orig : null,
      source: isDealInput ? 'deal' : 'user',
      description: isDealInput ? 'Oferta cadastrada offline' : 'Preço atualizado pelo usuário',
    });
    setPriceInput('');
    setOrigPriceInput('');
    setPriceModalVisible(false);
  };

  const handleSaveComment = async () => {
    if (!commentText.trim()) return;
    await databaseService.addComment(details.product.id, {
      rating: commentRating,
      text: commentText.trim(),
    });
    setCommentText('');
  };

  const handleScrapeOnline = async () => {
    setScraping(true);
    setScrapeProgress(null);
    const userLoc = databaseService.getUserLocation();
    const res = await scrapeRetailPricesForProduct({
      query: details.product.name,
      ean: displayBarcode,
      productId: details.product.id,
      userLocation: userLoc,
      onProgress: setScrapeProgress,
    });
    setScraping(false);
    if (res.ok) {
      Alert.alert(
        'Raspagem Concluída',
        `${res.totalSaved} cotações salvas offline (${res.locationLabel}):\n• ${res.logs.join('\n• ')}`
      );
    } else {
      Alert.alert(
        'Sem resposta online',
        `Não foi possível obter novos preços online agora:\n• ${
          res.logs?.join('\n• ') || 'Dispositivo offline'
        }\n\nVocê pode cadastrar ou editar preços manualmente offline.`
      );
    }
  };

  const getPriceColor = (tone) => {
    if (tone === 'green') return colors.lowestPrice;
    if (tone === 'orange') return colors.midPrice;
    return colors.highPrice;
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Barra Superior */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={2}>
          {details.product.name}
        </Text>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => setListModalVisible(true)}
        >
          <Ionicons name="add" size={22} color={colors.white} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Cartão de Resumo do Produto */}
        <View style={styles.productCard}>
          <View style={styles.productHeaderRow}>
            <ProductIcon topCategoryId={details.product.topCategoryId} size={60} imageUrl={heroImageUrl} />
            <View style={{ flex: 1 }}>
              <Text style={styles.breadcrumb}>{details.categoryBreadcrumb}</Text>
              <Text style={styles.productName}>{details.product.name}</Text>
              <View style={styles.summaryBadges}>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>
                    {details.prices.length} {details.prices.length === 1 ? 'preço' : 'preços'}
                  </Text>
                </View>
                {details.lowestPrice !== null && (
                  <Text style={styles.lowestSummary}>
                    Menor: {formatCurrencyBRL(details.lowestPrice)}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {displayBarcode && (
            <View style={{ marginTop: 12, alignItems: 'center' }}>
              <BarcodeGraphic code={displayBarcode} height={46} barWidth={1.8} />
            </View>
          )}

          {details.prices.length >= 2 && (() => {
            const sortedAsc = [...details.prices].sort((a, b) => a.value - b.value);
            const best = sortedAsc[0];
            const worst = sortedAsc[sortedAsc.length - 1];
            const diff = Number((worst.value - best.value).toFixed(2));
            const pct = worst.value > 0 ? Math.round((diff / worst.value) * 100) : 0;
            if (!(diff > 0)) return null;
            return (
              <View style={styles.sefazHighlightBanner}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="shield-checkmark" size={16} color="#047857" />
                  <Text style={styles.sefazHighlightHeadline} numberOfLines={2}>
                    Menor preço encontrado no {best.store.groupName} ({best.store.branchName})
                  </Text>
                </View>
                <Text style={styles.sefazHighlightSub}>
                  Economize até {formatCurrencyBRL(diff)} (-{pct}%) comparando {details.prices.length} lojas
                </Text>
              </View>
            );
          })()}

          {/* Ações Rápidas */}
          <View style={styles.quickActions}>
            <TouchableOpacity
              style={styles.actionTile}
              onPress={() => setPriceModalVisible(true)}
            >
              <Ionicons name="cash-outline" size={20} color={colors.primaryDark} />
              <Text style={styles.actionTileText}>Cadastrar / Editar Preço</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionTile}
              onPress={() => setCommentsModalVisible(true)}
            >
              <Ionicons name="chatbubbles-outline" size={20} color={colors.accentDark} />
              <Text style={styles.actionTileText}>
                Comentários ({details.comments.length})
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.quickActions}>
            <TouchableOpacity
              style={[styles.actionTile, { backgroundColor: colors.primary }]}
              onPress={() => setListModalVisible(true)}
            >
              <Ionicons name="list" size={18} color={colors.white} />
              <Text style={[styles.actionTileText, { color: colors.white }]}>
                + Adicionar à Lista
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionTile, { backgroundColor: colors.blueLight }]}
              disabled={scraping}
              onPress={handleScrapeOnline}
            >
              {scraping ? (
                <ActivityIndicator size="small" color={colors.blue} />
              ) : (
                <Ionicons name="cloud-download-outline" size={18} color={colors.blue} />
              )}
              <Text style={[styles.actionTileText, { color: colors.blue }]}>
                Raspar Preços Online
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.inventorySaveBtn}
            onPress={async () => {
              const existing = displayBarcode
                ? databaseService.getInventoryItemByBarcode(displayBarcode)
                : null;
              if (existing) {
                Alert.alert(
                  'Produto já cadastrado',
                  `"${existing.name}" já está salvo no seu estoque (${existing.stockQty ?? 1} un. • ${formatCurrencyBRL(existing.price)}).\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
                  [
                    { text: 'Manter como está', style: 'cancel' },
                    {
                      text: 'Abrir para Editar',
                      onPress: () =>
                        navigation.navigate('MainTabs', {
                          screen: 'EstoqueTab',
                          params: { editItemId: existing.id },
                        }),
                    },
                  ]
                );
                return;
              }
              const bestStore = details.prices[0]?.store;
              const saved = await databaseService.saveInventoryItem({
                barcode: displayBarcode || '',
                name: details.product.name,
                brand: details.product.brand || '',
                categories: details.category?.name || 'Mercearia',
                imageUrl: heroImageUrl,
                price: details.lowestPrice || 0,
                stockQty: 1,
                lowestSefazPrice: details.lowestPrice || null,
                bestSefazStore: bestStore ? bestStore.groupName : null,
              });
              if (saved?.duplicate && saved.existing) {
                Alert.alert(
                  'Produto já cadastrado',
                  `"${saved.existing.name}" já está salvo no seu estoque.\n\nOs dados salvos foram mantidos. Deseja abrir para editar?`,
                  [
                    { text: 'Manter como está', style: 'cancel' },
                    {
                      text: 'Abrir para Editar',
                      onPress: () =>
                        navigation.navigate('MainTabs', {
                          screen: 'EstoqueTab',
                          params: { editItemId: saved.existing.id },
                        }),
                    },
                  ]
                );
                return;
              }
              Alert.alert('Salvo no Estoque', `"${details.product.name}" foi adicionado à aba Estoque.`);
            }}
          >
            <Ionicons name="cube-outline" size={16} color="#047857" />
            <Text style={styles.inventorySaveBtnText}>Salvar no Meu Estoque (EAN)</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.googleShopBtn}
            onPress={() =>
              Linking.openURL(
                buildGoogleShoppingUrl(details.product.name, databaseService.getUserLocation()?.city)
              ).catch(() => {})
            }
          >
            <Ionicons name="logo-google" size={16} color={colors.primaryDark} />
            <Text style={styles.googleShopBtnText}>Ver no Google Shopping</Text>
            <Ionicons name="open-outline" size={14} color={colors.primaryDark} />
          </TouchableOpacity>

          {scrapeProgress && <ScrapeProgressCard progress={scrapeProgress} maxHeight={170} />}
        </View>

        {/* Seção Lojas / Comparativo (Screenshot 4 direita) */}
        <View style={styles.storesSectionHeader}>
          <Text style={styles.storesTitle}>Lojas ({details.prices.length})</Text>
        </View>

        {/* Abas de Ordenação: Menor Preço | Distância | Atualização */}
        <View style={styles.sortTabs}>
          {[
            { key: 'price', label: 'Menor Preço' },
            { key: 'distance', label: 'Distância' },
            { key: 'updated', label: 'Atualização' },
          ].map((tab) => {
            const active = sortBy === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.sortTab, active && styles.sortTabActive]}
                onPress={() => setSortBy(tab.key)}
              >
                <Text style={[styles.sortTabText, active && styles.sortTabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Legenda de Origem dos Preços */}
        <View style={styles.legendBar}>
          <Text style={styles.legendLabel}>Origem:</Text>
          <PriceSourceBadge source="sefaz_ba" />
          <PriceSourceBadge source="deal" />
          <PriceSourceBadge source="store" />
          <PriceSourceBadge source="user" />
        </View>

        {/* Lista de Preços nas Lojas */}
        {details.prices.length === 0 ? (
          <View style={styles.emptyPrices}>
            <Ionicons name="pricetag-outline" size={40} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>Nenhum preço registrado ainda</Text>
            <Text style={styles.emptySub}>
              Toque em "Cadastrar / Editar Preço" ou "Raspar Preços Online" para adicionar a primeira cotação.
            </Text>
          </View>
        ) : (
          details.prices.map((pr) => {
            const addrText =
              pr.storeAddress ||
              pr.store.formattedAddress ||
              formatStoreFullAddress(pr.store);
            return (
              <TouchableOpacity
                key={pr.id}
                style={styles.priceCard}
                activeOpacity={0.85}
                onPress={() =>
                  setSelectedPriceModal({
                    productName: details.product.name,
                    barcode: details.product.barcode,
                    price: pr.value,
                    originalValue: pr.originalValue,
                    storeName: pr.store.groupName,
                    branchName: pr.store.branchName,
                    groupId: pr.store.groupId,
                    address: addrText,
                    neighborhood: pr.store.neighborhood,
                    city: pr.store.city,
                    state: pr.store.state,
                    phone: pr.store.phone,
                    distanceLabel: pr.store.distanceLabel,
                    updatedLabel: pr.updatedLabel,
                    source: pr.source,
                    latitude: pr.store.latitude,
                    longitude: pr.store.longitude,
                    isOnline: pr.store.isOnline,
                    productUrl: pr.productUrl,
                  })
                }
              >
                <StoreBadge groupId={pr.store.groupId} size={46} />
                <View style={styles.priceStoreInfo}>
                  <Text style={styles.storeGroup}>{pr.store.groupName}</Text>
                  <Text style={styles.storeBranch} numberOfLines={1}>
                    {pr.store.branchName}
                  </Text>
                  <Text style={styles.storeDist}>
                    {pr.store.isOnline ? 'Loja Online' : `Distância: ${pr.store.distanceLabel}`}
                  </Text>
                  {addrText ? (
                    <View style={styles.storeAddrRow}>
                      <Ionicons
                        name={pr.store.isOnline ? 'globe-outline' : 'location'}
                        size={12}
                        color={colors.primaryDark}
                      />
                      <Text style={styles.storeAddrText} numberOfLines={2}>
                        {addrText}
                        {!pr.store.isOnline ? ' • Waze/Maps' : ''}
                      </Text>
                    </View>
                  ) : null}
                  <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <PriceSourceBadge source={pr.source} compact />
                    {pr.promoTag ? (
                      <View style={styles.promoTagPill}>
                        <Text style={styles.promoTagText}>{pr.promoTag}</Text>
                      </View>
                    ) : null}
                    {pr.description ? (
                      <Text style={styles.priceDesc} numberOfLines={1}>
                        {pr.description}
                      </Text>
                    ) : null}
                  </View>
                  {(pr.validUntil || pr.productUrl) && (
                    <View style={{ marginTop: 5, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {pr.validUntil ? (
                        <Text style={styles.validText}>Até {pr.validUntil}</Text>
                      ) : null}
                      {pr.productUrl ? (
                        <TouchableOpacity
                          style={styles.openSiteChip}
                          onPress={() => Linking.openURL(pr.productUrl).catch(() => {})}
                        >
                          <Ionicons name="open-outline" size={11} color={colors.blue} />
                          <Text style={styles.openSiteChipText}>Abrir Oferta</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  )}
                </View>

                <View style={styles.priceValueCol}>
                  {pr.originalValue && pr.originalValue > pr.value && (
                    <Text style={styles.origStrike}>{formatCurrencyBRL(pr.originalValue)}</Text>
                  )}
                  <Text style={[styles.bigPrice, { color: getPriceColor(pr.colorTone) }]}>
                    {formatCurrencyBRL(pr.value)}
                  </Text>
                  <Text style={styles.updatedTime}>({pr.updatedLabel})</Text>
                  <Text
                    style={[
                      styles.diffLabel,
                      { color: getPriceColor(pr.colorTone) },
                    ]}
                  >
                    {pr.isLowest
                      ? 'menor preço'
                      : `(+ ${pr.diffPercent.toFixed(2).replace('.', ',')}%)`}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Modal Cadastrar / Editar Preço */}
      <Modal visible={priceModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Cadastrar / Editar Preço</Text>
              <TouchableOpacity onPress={() => setPriceModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Selecione o Supermercado:</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ maxHeight: 54, marginBottom: 12 }}
            >
              {stores.map((s) => {
                const active = selectedStoreId === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.storePickChip, active && styles.storePickChipActive]}
                    onPress={() => setSelectedStoreId(s.id)}
                  >
                    <Text
                      style={[
                        styles.storePickText,
                        active && { color: colors.white },
                      ]}
                    >
                      {s.groupName} ({s.branchName})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={styles.fieldLabel}>Preço Atual (R$):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 8,99"
              keyboardType="decimal-pad"
              value={priceInput}
              onChangeText={setPriceInput}
            />

            <TouchableOpacity
              style={styles.dealCheckRow}
              onPress={() => setIsDealInput((v) => !v)}
            >
              <Ionicons
                name={isDealInput ? 'checkbox' : 'square-outline'}
                size={22}
                color={colors.primary}
              />
              <Text style={styles.dealCheckText}>Este preço é uma Oferta / Promoção</Text>
            </TouchableOpacity>

            {isDealInput && (
              <TextInput
                style={styles.input}
                placeholder="Preço antigo sem desconto R$ (opcional)"
                keyboardType="decimal-pad"
                value={origPriceInput}
                onChangeText={setOrigPriceInput}
              />
            )}

            <TouchableOpacity style={styles.saveBtn} onPress={handleSavePrice}>
              <Text style={styles.saveBtnText}>Salvar Preço Offline</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal Comentários */}
      <Modal visible={commentsModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Comentários & Avaliação</Text>
              <TouchableOpacity onPress={() => setCommentsModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((st) => (
                <TouchableOpacity key={st} onPress={() => setCommentRating(st)}>
                  <Ionicons
                    name={st <= commentRating ? 'star' : 'star-outline'}
                    size={28}
                    color={colors.accent}
                  />
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.commentForm}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                placeholder="Escreva uma dica sobre este produto..."
                value={commentText}
                onChangeText={setCommentText}
              />
              <TouchableOpacity style={styles.sendCommentBtn} onPress={handleSaveComment}>
                <Ionicons name="send" size={18} color={colors.white} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ marginTop: 12 }}>
              {details.comments.length === 0 ? (
                <Text style={styles.noComments}>
                  Seja o primeiro a comentar este produto!
                </Text>
              ) : (
                details.comments.map((c) => (
                  <View key={c.id} style={styles.commentCard}>
                    <View style={styles.commentHead}>
                      <Text style={styles.commentAuthor}>{c.author}</Text>
                      <Text style={styles.commentDate}>
                        {'★'.repeat(c.rating)} • {c.dateLabel}
                      </Text>
                    </View>
                    <Text style={styles.commentBody}>{c.text}</Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <AddToListModal
        visible={listModalVisible}
        product={details.product}
        onClose={() => setListModalVisible(false)}
        onAdded={(listName, q) =>
          Alert.alert('Adicionado!', `${q}x ${details.product.name} salvo em "${listName}".`)
        }
      />

      <StoreAddressModal
        visible={Boolean(selectedPriceModal)}
        item={selectedPriceModal}
        onClose={() => setSelectedPriceModal(null)}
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
  headerTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.white },
  scrollContent: { padding: 14, paddingBottom: 60 },
  productCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
    marginBottom: 14,
  },
  productHeaderRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  breadcrumb: { fontSize: 11, fontWeight: '700', color: colors.primary, marginBottom: 2 },
  productName: { fontSize: 17, fontWeight: '800', color: colors.textPrimary },
  summaryBadges: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  countBadge: {
    backgroundColor: colors.grayBackground,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  countBadgeText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  lowestSummary: { fontSize: 15, fontWeight: '900', color: colors.lowestPrice },
  quickActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  actionTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primaryTint,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radius.md,
  },
  actionTileText: { fontSize: 12, fontWeight: '800', color: colors.primaryDark },
  storesSectionHeader: { marginBottom: 8 },
  storesTitle: { fontSize: 17, fontWeight: '900', color: colors.textPrimary },
  sortTabs: {
    flexDirection: 'row',
    backgroundColor: colors.primaryDark,
    borderRadius: radius.md,
    padding: 3,
    marginBottom: 10,
  },
  sortTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: radius.sm,
  },
  sortTabActive: { backgroundColor: colors.white },
  sortTabText: { fontSize: 13, fontWeight: '700', color: colors.white },
  sortTabTextActive: { color: colors.primaryDark },
  legendBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    flexWrap: 'wrap',
  },
  legendLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  priceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    padding: 14,
    borderRadius: radius.lg,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  priceStoreInfo: { flex: 1 },
  storeGroup: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  storeBranch: { fontSize: 13, fontWeight: '600', color: colors.grayDark },
  storeDist: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  priceDesc: { fontSize: 11, color: colors.textSecondary, flex: 1 },
  priceValueCol: { alignItems: 'flex-end', minWidth: 94 },
  origStrike: {
    fontSize: 11,
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  bigPrice: { fontSize: 22, fontWeight: '900' },
  updatedTime: { fontSize: 11, color: colors.textSecondary },
  diffLabel: { fontSize: 12, fontWeight: '800', marginTop: 1 },
  emptyPrices: {
    backgroundColor: colors.white,
    padding: 28,
    borderRadius: radius.lg,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 },
  storePickChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.grayBackground,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  storePickChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  storePickText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  input: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: 12,
  },
  dealCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  dealCheckText: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  saveBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  saveBtnText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  starsRow: { flexDirection: 'row', gap: 8, justifyContent: 'center', marginBottom: 12 },
  commentForm: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  sendCommentBtn: {
    backgroundColor: colors.primary,
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noComments: { textAlign: 'center', color: colors.textSecondary, paddingVertical: 20 },
  commentCard: {
    backgroundColor: colors.grayBackground,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
  },
  commentHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  commentAuthor: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  commentDate: { fontSize: 12, color: colors.accentDark, fontWeight: '700' },
  commentBody: { fontSize: 14, color: colors.grayDark },
  promoTagPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  promoTagText: { fontSize: 10, fontWeight: '800', color: '#B45309' },
  validText: { fontSize: 11, color: '#B45309', fontWeight: '600' },
  openSiteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.blueLight,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  openSiteChipText: { fontSize: 11, fontWeight: '700', color: colors.blue },
  googleShopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
  },
  googleShopBtnText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  sefazHighlightBanner: {
    marginTop: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#34D399',
    borderRadius: radius.md,
    padding: 10,
    gap: 3,
  },
  sefazHighlightHeadline: { flex: 1, fontSize: 13, fontWeight: '900', color: '#065F46' },
  sefazHighlightSub: { fontSize: 11, fontWeight: '700', color: '#047857' },
  inventorySaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
  },
  inventorySaveBtnText: { fontSize: 13, fontWeight: '800', color: '#047857' },
  storeAddrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  storeAddrText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    flexShrink: 1,
  },
});
