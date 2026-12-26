import React, { useEffect, useMemo, useState } from 'react';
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
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import {
  buildGoogleShoppingUrl,
  getFlyersForLocation,
  getProvidersForLocation,
  scrapeRegionalDealsBatch,
  scrapeRetailPricesForProduct,
  syncLocalRetailCatalogOffline,
} from '../services/scraperService';
import {
  detectUserLocationGPS,
  discoverNearbySupermarkets,
  formatStoreFullAddress,
  lookupLocationByCEP,
} from '../services/locationService';
import { STORE_GROUPS } from '../data/seedData';
import { useAppDatabase } from '../hooks/useAppDatabase';
import StoreBadge from '../components/StoreBadge';
import ProductIcon from '../components/ProductIcon';
import PriceSourceBadge from '../components/PriceSourceBadge';
import AddToListModal from '../components/AddToListModal';
import ScrapeProgressCard from '../components/ScrapeProgressCard';
import StoreAddressModal from '../components/StoreAddressModal';

export default function DealsScreen({ navigation }) {
  const { state } = useAppDatabase(['prices', 'stores', 'coupons', 'customProducts', 'settings']);
  const userLoc = state.settings?.userLocation || null;
  const savedCity = state.settings?.selectedCity || 'Todas';
  const [selectedDealModal, setSelectedDealModal] = useState(null);

  const [city, setCity] = useState(savedCity);
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState('all'); // 'all' | 'group' | 'category'
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [onlyPromos, setOnlyPromos] = useState(false);

  const [cityModalVisible, setCityModalVisible] = useState(false);
  const [cepInput, setCepInput] = useState(userLoc?.postalCode || '');
  const [locLoading, setLocLoading] = useState(false);
  const [locMsg, setLocMsg] = useState('');

  const [scrapeModalVisible, setScrapeModalVisible] = useState(false);
  const [scrapeQuery, setScrapeQuery] = useState('Coca-Cola 2L');
  const [scraping, setScraping] = useState(false);
  const [scrapeStatus, setScrapeStatus] = useState(null);
  const [scrapeProgress, setScrapeProgress] = useState(null);
  const [listModalProduct, setListModalProduct] = useState(null);

  // Sincroniza quando GPS em background termina na abertura do app
  useEffect(() => {
    if (savedCity && savedCity !== 'Todas' && city === 'Todas') {
      setCity(savedCity);
    }
  }, [savedCity]);

  const meta = useMemo(() => databaseService.getCatalogMeta(), []);
  const availableCities = useMemo(
    () => ['Todas', ...databaseService.getAvailableCities()],
    [state.stores, userLoc]
  );

  const regionalProviders = useMemo(
    () => getProvidersForLocation(userLoc?.state, 6),
    [userLoc?.state]
  );
  const regionalFlyers = useMemo(
    () => getFlyersForLocation(userLoc?.state),
    [userLoc?.state]
  );

  const deals = useMemo(
    () =>
      databaseService.getDeals({
        city,
        storeGroupId: selectedGroup,
        categoryId: selectedCategory,
        query,
        onlyPromos,
      }),
    [city, selectedGroup, selectedCategory, query, onlyPromos, state.prices, state.stores, state.customProducts]
  );

  const dealsSavingsSummary = useMemo(() => {
    if (query.trim().length < 2 || deals.length < 2) return null;
    let minItem = deals[0];
    let maxItem = deals[0];
    for (const d of deals) {
      if (d.value < minItem.value) minItem = d;
      if (d.value > maxItem.value) maxItem = d;
    }
    const diff = Number((maxItem.value - minItem.value).toFixed(2));
    const pct = maxItem.value > 0 ? Math.round((diff / maxItem.value) * 100) : 0;
    return {
      minPrice: minItem.value,
      bestStore: minItem.store?.groupName || 'Mercado',
      maxPrice: maxItem.value,
      savings: diff,
      pct,
    };
  }, [deals, query]);

  const coupons = useMemo(
    () =>
      databaseService.getCoupons({
        city,
        stateFilter: userLoc?.state,
        storeGroupId: selectedGroup,
        query,
      }),
    [city, userLoc?.state, selectedGroup, query, state.coupons]
  );

  const handleDetectGPS = async () => {
    setLocLoading(true);
    setLocMsg('');
    const res = await detectUserLocationGPS();
    if (res.ok && res.location) {
      await databaseService.updateUserLocation(res.location);
      const label = `${res.location.city}${res.location.state ? ' - ' + res.location.state : ''}`;
      setCity(label);
      const disc = await discoverNearbySupermarkets(res.location);
      if (disc.ok && disc.stores.length > 0) {
        const added = await databaseService.upsertDiscoveredStores(disc.stores);
        setLocMsg(`GPS: ${label} • ${added} novos mercados encontrados na sua região!`);
      } else {
        setLocMsg(`Localização definida por GPS: ${label}`);
      }
    } else {
      setLocMsg(res.error || 'Não foi possível detectar o GPS.');
    }
    setLocLoading(false);
  };

  const handleLookupCEP = async () => {
    setLocLoading(true);
    setLocMsg('');
    const res = await lookupLocationByCEP(cepInput);
    if (res.ok && res.location) {
      await databaseService.updateUserLocation(res.location);
      const label = `${res.location.city}${res.location.state ? ' - ' + res.location.state : ''}`;
      setCity(label);
      const disc = await discoverNearbySupermarkets(res.location);
      let added = 0;
      if (disc.ok && disc.stores.length > 0) {
        added = await databaseService.upsertDiscoveredStores(disc.stores);
      }
      setLocMsg(
        `CEP ${res.location.postalCode}: ${label}${added > 0 ? ` • +${added} mercados descobertos` : ''}`
      );
    } else {
      setLocMsg(res.error || 'CEP inválido.');
    }
    setLocLoading(false);
  };

  const handleRunProductScrape = async (overrideQuery = null) => {
    const term = (typeof overrideQuery === 'string' ? overrideQuery : scrapeQuery).trim() || 'arroz';
    setScraping(true);
    setScrapeStatus(null);
    setScrapeProgress(null);
    const res = await scrapeRetailPricesForProduct({
      query: term,
      userLocation: userLoc,
      onProgress: setScrapeProgress,
    });
    if (res.ok) {
      setScrapeStatus(
        `Raspagem site-a-site concluída! ${res.totalSaved} preços${res.totalCouponsSaved ? ` e ${res.totalCouponsSaved} cupons/encartes` : ''} salvos offline para ${res.locationLabel}.`
      );
    } else {
      const syncRes = await syncLocalRetailCatalogOffline();
      setScrapeStatus(
        `Alguns sites não retornaram ofertas para "${term}" agora. Base offline com ${syncRes.savedCount} preços disponíveis.`
      );
    }
    setScraping(false);
  };

  const handleRunCityDealsBatch = async () => {
    setScraping(true);
    setScrapeStatus(null);
    setScrapeProgress(null);
    let currentLoc = userLoc;
    if (!currentLoc) {
      const gps = await detectUserLocationGPS();
      if (gps.ok) {
        currentLoc = await databaseService.updateUserLocation(gps.location);
        setCity(`${currentLoc.city}${currentLoc.state ? ' - ' + currentLoc.state : ''}`);
      }
    }
    const batch = await scrapeRegionalDealsBatch({
      userLocation: currentLoc,
      onProgress: setScrapeProgress,
    });
    if (batch.ok) {
      setScrapeStatus(
        `Caça de Promoções & Cupons concluída (${batch.locationLabel})! ${batch.totalSaved} preços e ${batch.totalCouponsSaved || 0} cupons/encartes salvos no SQLite.`
      );
    } else {
      setScrapeStatus(
        `Não foi possível consultar os sites agora (offline ou bloqueio CORS).\nRedes configuradas: ${batch.providersUsed.join(', ')}.`
      );
    }
    setScraping(false);
  };

  const renderCouponCard = ({ item }) => (
    <View style={styles.couponCard}>
      <View style={styles.couponTop}>
        <StoreBadge groupId={item.groupId} size={42} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.couponMetaRow}>
            <Text style={styles.couponStore}>{item.storeName}</Text>
            <View style={styles.couponBadge}>
              <Text style={styles.couponBadgeText}>{item.discountLabel}</Text>
            </View>
          </View>
          <Text style={styles.couponTitle} numberOfLines={2}>
            {item.title}
          </Text>
          {item.description ? (
            <Text style={styles.couponDesc} numberOfLines={2}>
              {item.description}
            </Text>
          ) : null}
          <Text style={styles.couponSource}>
            {item.sourceName}
            {item.validUntil ? ` • Válido até ${item.validUntil}` : ''}
          </Text>
        </View>
      </View>

      <View style={styles.couponActions}>
        {item.code ? (
          <TouchableOpacity
            style={styles.copyCodeBtn}
            onPress={async () => {
              try {
                await Clipboard.setStringAsync(item.code);
              } catch (e) {}
              Alert.alert('Cupom Copiado', `Código "${item.code}" copiado para usar no caixa ou app!`);
            }}
          >
            <Ionicons name="copy-outline" size={14} color={colors.white} />
            <Text style={styles.copyCodeText}>Copiar {item.code}</Text>
          </TouchableOpacity>
        ) : null}
        {item.url ? (
          <TouchableOpacity
            style={styles.openCouponBtn}
            onPress={() => Linking.openURL(item.url).catch(() => {})}
          >
            <Ionicons name="open-outline" size={14} color={colors.primaryDark} />
            <Text style={styles.openCouponText}>Abrir Oferta / Site</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  const openDealStoreAddress = (item) => {
    const addrText =
      item.storeAddress ||
      item.store.formattedAddress ||
      formatStoreFullAddress(item.store);
    setSelectedDealModal({
      productId: item.product.id,
      productName: item.product.name,
      barcode: item.product.barcode || '',
      price: item.value,
      originalValue: item.originalValue,
      storeName: item.store.groupName,
      branchName: item.store.branchName,
      groupId: item.store.groupId,
      address: addrText,
      neighborhood: item.store.neighborhood,
      city: item.store.city,
      state: item.store.state,
      phone: item.store.phone,
      distanceLabel: item.store.distanceLabel,
      updatedLabel: item.updatedLabel,
      source: item.source,
      latitude: item.store.latitude,
      longitude: item.store.longitude,
      isOnline: item.store.isOnline,
      productUrl: item.productUrl,
    });
  };

  const renderDealCard = ({ item }) => {
    const addrText =
      item.storeAddress ||
      item.store.formattedAddress ||
      formatStoreFullAddress(item.store);
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.85}
        onPress={() => openDealStoreAddress(item)}
      >
        <View style={styles.cardTop}>
          <ProductIcon topCategoryId={item.product.topCategoryId} size={52} imageUrl={item.imageUrl} />
          <View style={styles.cardBody}>
            <Text style={styles.productTitle} numberOfLines={2}>
              {item.product.name}
            </Text>
            {item.promoTag ? (
              <View style={styles.promoTagPill}>
                <Ionicons name="sparkles" size={11} color="#B45309" />
                <Text style={styles.promoTagText} numberOfLines={1}>
                  {item.promoTag}
                </Text>
              </View>
            ) : null}
            <View style={styles.storeLine}>
              <StoreBadge groupId={item.store.groupId} size={22} />
              <Text style={styles.storeName} numberOfLines={1}>
                {item.store.groupName} • {item.store.branchName}
              </Text>
            </View>
            {addrText ? (
              <TouchableOpacity
                style={styles.dealAddressChip}
                activeOpacity={0.8}
                onPress={() => openDealStoreAddress(item)}
              >
                <Ionicons
                  name={item.store.isOnline ? 'globe-outline' : 'location'}
                  size={12}
                  color={colors.primaryDark}
                />
                <Text style={styles.dealAddressText} numberOfLines={1}>
                  {addrText}
                </Text>
                {!item.store.isOnline ? (
                  <Ionicons name="navigate-outline" size={12} color={colors.primary} />
                ) : null}
              </TouchableOpacity>
            ) : null}
            <View style={styles.metaLine}>
              <PriceSourceBadge source={item.source} compact />
              <Text style={styles.metaText}>{item.store.distanceLabel}</Text>
              <Text style={styles.metaDot}>•</Text>
              <Text style={styles.metaText}>{item.updatedLabel}</Text>
            </View>
          </View>
          <View style={styles.priceCol}>
            {item.discountPercent > 0 && (
              <View style={styles.discountBadge}>
                <Text style={styles.discountText}>-{item.discountPercent}%</Text>
              </View>
            )}
            {item.originalValue && item.originalValue > item.value && (
              <Text style={styles.oldPrice}>{formatCurrencyBRL(item.originalValue)}</Text>
            )}
            <Text style={styles.newPrice}>{formatCurrencyBRL(item.value)}</Text>
            <TouchableOpacity
              style={styles.addListChip}
              onPress={() => setListModalProduct(item.product)}
            >
              <Ionicons name="add" size={14} color={colors.primary} />
              <Text style={styles.addListChipText}>Lista</Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header Verde Modernizado */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={styles.headerBrand} numberOfLines={1}>
            BoaLista
          </Text>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.scrapeBtn}
              onPress={() => setScrapeModalVisible(true)}
            >
              <Ionicons name="cloud-download-outline" size={15} color={colors.white} />
              <Text style={styles.scrapeBtnText} numberOfLines={1}>
                Raspar
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cityPill}
              onPress={() => setCityModalVisible(true)}
            >
              <Ionicons name="location" size={14} color={colors.primaryDark} />
              <Text style={styles.cityPillText} numberOfLines={1} ellipsizeMode="tail">
                {city === 'Todas' ? 'Localizar' : city}
              </Text>
              <Ionicons name="chevron-down" size={14} color={colors.primaryDark} />
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.headerSub} numberOfLines={1} ellipsizeMode="tail">
          {userLoc?.city
            ? `${userLoc.city} - ${userLoc.state} • OFFLINE + RASPAGEM`
            : 'OFERTAS • 100% OFFLINE'}
        </Text>

        <View style={styles.searchWrap}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar ofertas, produtos, mercados ou código EAN..."
            placeholderTextColor={colors.textTertiary}
            value={query}
            onChangeText={setQuery}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Modos de Navegação */}
      <View style={styles.modeTabs}>
        {[
          { key: 'all', label: 'Todas' },
          { key: 'group', label: 'Por Rede' },
          { key: 'category', label: 'Categoria' },
          { key: 'coupons', label: `Cupons (${coupons.length})` },
        ].map((t) => {
          const active = viewMode === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={[styles.modeTab, active && styles.modeTabActive]}
              onPress={() => {
                setViewMode(t.key);
                if (t.key === 'all' || t.key === 'coupons') {
                  setSelectedGroup(null);
                  setSelectedCategory(null);
                }
              }}
            >
              <Text style={[styles.modeTabText, active && styles.modeTabTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
        {viewMode !== 'coupons' && (
          <TouchableOpacity
            style={[styles.promoToggle, onlyPromos && styles.promoToggleActive]}
            onPress={() => setOnlyPromos((v) => !v)}
          >
            <Ionicons
              name="pricetag"
              size={13}
              color={onlyPromos ? colors.white : colors.sourceDeal}
            />
            <Text style={[styles.promoToggleText, onlyPromos && { color: colors.white }]}>
              Ofertas
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Subfiltros */}
      {viewMode === 'group' && (
        <View style={{ flexShrink: 0 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterStrip}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 6, gap: 8, alignItems: 'center' }}
          >
            <TouchableOpacity
              style={[styles.filterChip, !selectedGroup && styles.filterChipActive]}
              onPress={() => setSelectedGroup(null)}
            >
              <Text style={[styles.filterChipText, !selectedGroup && styles.filterChipTextActive]}>
                Todas as Redes
              </Text>
            </TouchableOpacity>
            {Object.values(STORE_GROUPS).map((g) => {
              const active = selectedGroup === g.id;
              return (
                <TouchableOpacity
                  key={g.id}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setSelectedGroup(active ? null : g.id)}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {g.shortName}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {viewMode === 'category' && (
        <View style={{ flexShrink: 0 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterStrip}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 6, gap: 8, alignItems: 'center' }}
          >
            <TouchableOpacity
              style={[styles.filterChip, !selectedCategory && styles.filterChipActive]}
              onPress={() => setSelectedCategory(null)}
            >
              <Text style={[styles.filterChipText, !selectedCategory && styles.filterChipTextActive]}>
                Todas
              </Text>
            </TouchableOpacity>
            {meta.topCategories.map((c) => {
              const active = selectedCategory === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setSelectedCategory(active ? null : c.id)}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {c.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Lista de Ofertas / Cupons + Faixa de Encartes Regionais */}
      {viewMode === 'coupons' ? (
        <FlatList
          data={coupons}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderCouponCard}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <View style={styles.summaryBar}>
              <Text style={styles.summaryText}>
                {coupons.length} cupons, folhetos & clubes ({city})
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setScrapeModalVisible(true);
                  handleRunCityDealsBatch();
                }}
              >
                <Text style={styles.catalogLink}>Atualizar Cupons ›</Text>
              </TouchableOpacity>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="ticket-outline" size={44} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>Nenhum cupom para "{query || city}"</Text>
              <TouchableOpacity
                style={styles.emptyScrapeBtn}
                onPress={() => {
                  setScrapeModalVisible(true);
                  handleRunCityDealsBatch();
                }}
              >
                <Text style={styles.emptyScrapeText}>Caçar Promoções + Cupons Online</Text>
              </TouchableOpacity>
            </View>
          }
        />
      ) : (
        <FlatList
          data={deals}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderDealCard}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <View>
              {query.trim().length >= 3 && (
                <View style={styles.quickScrapeRow}>
                  <TouchableOpacity
                    style={styles.quickWebScrapeBanner}
                    onPress={() => {
                      setScrapeQuery(query.trim());
                      setScrapeModalVisible(true);
                      handleRunProductScrape(query.trim());
                    }}
                  >
                    <Ionicons name="globe-outline" size={16} color={colors.white} />
                    <Text style={styles.quickWebScrapeText} numberOfLines={1}>
                      Raspar "{query.trim()}" ao vivo
                    </Text>
                    <Ionicons name="flash" size={15} color="#FDE047" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.googleShopPill}
                    onPress={() =>
                      Linking.openURL(buildGoogleShoppingUrl(query.trim(), userLoc?.city)).catch(() => {})
                    }
                  >
                    <Ionicons name="logo-google" size={14} color={colors.primaryDark} />
                    <Text style={styles.googleShopPillText}>Shopping</Text>
                  </TouchableOpacity>
                </View>
              )}
              {dealsSavingsSummary && dealsSavingsSummary.savings > 0 && (
                <View style={styles.savingsBanner}>
                  <Ionicons name="shield-checkmark" size={16} color="#047857" />
                  <Text style={styles.savingsBannerText}>
                    Menor preço: {formatCurrencyBRL(dealsSavingsSummary.minPrice)} ({dealsSavingsSummary.bestStore}) • Economize até {formatCurrencyBRL(dealsSavingsSummary.savings)} (-{dealsSavingsSummary.pct}%)
                  </Text>
                </View>
              )}

              {/* Encartes Oficiais Regionais (Total Atacado, Atakarejo, Assaí, Atacadão, RedeMix...) */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 10 }}
                contentContainerStyle={{ gap: 8 }}
              >
                {regionalFlyers.map((fl) => (
                  <TouchableOpacity
                    key={fl.id}
                    style={styles.flyerCard}
                    onPress={() => Linking.openURL(fl.url).catch(() => {})}
                  >
                    <StoreBadge groupId={fl.groupId} size={28} />
                    <View>
                      <Text style={styles.flyerTitle}>Encarte {fl.name}</Text>
                      <Text style={styles.flyerSub}>{fl.subtitle}</Text>
                    </View>
                    <Ionicons name="open-outline" size={14} color={colors.primary} />
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <View style={styles.summaryBar}>
                <Text style={styles.summaryText}>
                  {deals.length} {deals.length === 1 ? 'preço encontrado' : 'preços & ofertas'} ({city})
                </Text>
                <TouchableOpacity onPress={() => navigation.navigate('CatalogBrowser')}>
                  <Text style={styles.catalogLink}>Catálogo completo ›</Text>
                </TouchableOpacity>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="pricetags-outline" size={44} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>Nenhuma oferta local ainda em {city}</Text>
              <Text style={styles.emptySub}>
                Toque abaixo para raspar os supermercados online da sua região e salvar tudo no banco local.
              </Text>
              <TouchableOpacity
                style={styles.emptyScrapeBtn}
                onPress={() => {
                  if (query.trim().length >= 2) setScrapeQuery(query.trim());
                  setScrapeModalVisible(true);
                }}
              >
                <Text style={styles.emptyScrapeText}>Raspar Ofertas da Minha Cidade</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}

      {/* Modal Localização GPS + CEP + Cidades */}
      <Modal visible={cityModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Localização do Usuário</Text>
              <TouchableOpacity onPress={() => setCityModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.gpsBtn}
              disabled={locLoading}
              onPress={handleDetectGPS}
            >
              {locLoading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="locate" size={18} color={colors.white} />
                  <Text style={styles.gpsBtnText}>Detectar Minha Cidade (GPS)</Text>
                </>
              )}
            </TouchableOpacity>

            <View style={styles.cepRow}>
              <TextInput
                style={styles.cepInput}
                placeholder="Ou digite seu CEP (ex: 40015970)"
                placeholderTextColor={colors.textTertiary}
                keyboardType="number-pad"
                maxLength={9}
                value={cepInput}
                onChangeText={setCepInput}
              />
              <TouchableOpacity
                style={styles.cepBtn}
                disabled={locLoading}
                onPress={handleLookupCEP}
              >
                <Text style={styles.cepBtnText}>Buscar CEP</Text>
              </TouchableOpacity>
            </View>

            {locMsg ? <Text style={styles.locFeedback}>{locMsg}</Text> : null}

            <Text style={styles.listSectionLabel}>Cidades disponíveis no banco local:</Text>
            <ScrollView style={{ maxHeight: 210 }}>
              {availableCities.map((c) => (
                <TouchableOpacity
                  key={c}
                  style={[styles.cityOption, city === c && styles.cityOptionActive]}
                  onPress={async () => {
                    setCity(c);
                    await databaseService.updateSettings({ selectedCity: c });
                    setCityModalVisible(false);
                  }}
                >
                  <Ionicons
                    name={city === c ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={city === c ? colors.primary : colors.gray}
                  />
                  <Text style={styles.cityOptionText}>
                    {c === 'Todas' ? 'Todas as Cidades do Brasil' : c}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal Robô de Raspagem Site-a-Site */}
      <Modal visible={scrapeModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Robô de Raspagem Site-a-Site</Text>
              <TouchableOpacity onPress={() => setScrapeModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalDesc}>
              Região atual:{' '}
              <Text style={{ fontWeight: '800', color: colors.primaryDark }}>
                {userLoc?.city ? `${userLoc.city} - ${userLoc.state}` : 'Salvador - BA'}
                {userLoc?.postalCode ? ` (CEP ${userLoc.postalCode})` : ''}
              </Text>
              {'\n'}Prioridade #1: SEFAZ-BA Preço da Hora (Notas Fiscais ao Vivo) + Cosmos + Buscapé/Zoom + GPA + VTEX ({regionalProviders.slice(0, 4).map((p) => p.name).join(', ')}), Encartes Tiendeo e Cuponomia.
            </Text>

            <TouchableOpacity
              style={[styles.runScrapeBtn, { backgroundColor: colors.primaryDark, marginBottom: 12 }]}
              disabled={scraping}
              onPress={handleRunCityDealsBatch}
            >
              {scraping ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="pricetags" size={18} color={colors.white} />
                  <Text style={styles.runScrapeText}>Caçar Promoções + Cupons ({userLoc?.city || 'Salvador'})</Text>
                </>
              )}
            </TouchableOpacity>

            <Text style={styles.listSectionLabel}>Ou pesquise por nome OU código de barras EAN:</Text>
            <TextInput
              style={styles.scrapeInput}
              value={scrapeQuery}
              onChangeText={setScrapeQuery}
              placeholder="Ex: Café Pilão 500g ou EAN 7891000100103"
              placeholderTextColor={colors.textTertiary}
            />
            <TouchableOpacity
              style={styles.runScrapeBtn}
              disabled={scraping}
              onPress={() => handleRunProductScrape()}
            >
              {scraping ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="flash" size={18} color={colors.white} />
                  <Text style={styles.runScrapeText}>Raspar Produto Site-a-Site</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.googleShopModalBtn}
              onPress={() =>
                Linking.openURL(buildGoogleShoppingUrl(scrapeQuery, userLoc?.city)).catch(() => {})
              }
            >
              <Ionicons name="logo-google" size={16} color={colors.primaryDark} />
              <Text style={styles.googleShopModalText}>Abrir no Google Shopping (Navegador)</Text>
            </TouchableOpacity>

            {scrapeProgress && <ScrapeProgressCard progress={scrapeProgress} maxHeight={185} />}

            {scrapeStatus && (
              <ScrollView style={styles.scrapeResultBox}>
                <Text style={styles.scrapeResultText}>{scrapeStatus}</Text>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <AddToListModal
        visible={Boolean(listModalProduct)}
        product={listModalProduct}
        onClose={() => setListModalProduct(null)}
        onAdded={(listName, q) =>
          Alert.alert('Adicionado à Lista', `${q}x ${listModalProduct?.name} salvo em "${listName}".`)
        }
      />

      <StoreAddressModal
        visible={Boolean(selectedDealModal)}
        item={selectedDealModal}
        onClose={() => setSelectedDealModal(null)}
        comparisonLabel="Ver Todos os Mercados"
        onOpenComparison={(modalItem) => {
          if (modalItem?.productId) {
            navigation.navigate('ProductDetail', { productId: modalItem.productId });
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
    paddingHorizontal: 16,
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
    gap: 8,
    marginBottom: 4,
  },
  headerBrand: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.white,
    letterSpacing: -0.4,
    flexShrink: 0,
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primarySoft,
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  headerActions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    minWidth: 0,
  },
  scrapeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: radius.full,
    flexShrink: 0,
  },
  scrapeBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  cityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.white,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: radius.full,
    flexShrink: 1,
    minWidth: 0,
    maxWidth: 155,
  },
  cityPillText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    padding: 0,
  },
  modeTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  modeTab: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  modeTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeTabTextActive: {
    color: colors.white,
  },
  promoToggle: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.sourceDealBg,
  },
  promoToggleActive: {
    backgroundColor: colors.sourceDeal,
  },
  promoToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.sourceDeal,
  },
  filterStrip: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 6,
  },
  filterChip: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  filterChipTextActive: {
    color: colors.white,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 100,
  },
  flyerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  flyerTitle: { fontSize: 12, fontWeight: '800', color: colors.textPrimary },
  flyerSub: { fontSize: 10, color: colors.textSecondary },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 2,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  catalogLink: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardBody: {
    flex: 1,
    gap: 4,
  },
  productTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  storeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  storeName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.grayDark,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  metaText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  metaDot: {
    fontSize: 11,
    color: colors.textTertiary,
  },
  priceCol: {
    alignItems: 'flex-end',
    minWidth: 84,
  },
  discountBadge: {
    backgroundColor: colors.sourceDeal,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 2,
  },
  discountText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '800',
  },
  oldPrice: {
    fontSize: 11,
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  newPrice: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.lowestPrice,
  },
  addListChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  addListChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  emptyBox: {
    alignItems: 'center',
    padding: 36,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  emptyScrapeBtn: {
    marginTop: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radius.full,
  },
  emptyScrapeText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 20,
    maxHeight: '88%',
    ...shadows.large,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  modalDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 12,
    lineHeight: 18,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.md,
    marginBottom: 10,
  },
  gpsBtnText: { color: colors.white, fontWeight: '800', fontSize: 14 },
  cepRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  cepInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: colors.textPrimary,
  },
  cepBtn: {
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  cepBtnText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  locFeedback: {
    fontSize: 12,
    color: colors.primaryDark,
    backgroundColor: colors.primarySoft,
    padding: 8,
    borderRadius: radius.sm,
    marginBottom: 8,
    fontWeight: '600',
  },
  listSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  cityOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  cityOptionActive: {
    backgroundColor: colors.primaryTint,
    borderRadius: radius.sm,
    paddingHorizontal: 8,
  },
  cityOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  scrapeInput: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 10,
  },
  runScrapeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  runScrapeText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  scrapeResultBox: {
    marginTop: 12,
    maxHeight: 150,
    backgroundColor: colors.primaryTint,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  scrapeResultText: {
    fontSize: 12,
    color: colors.primaryDark,
    lineHeight: 18,
  },
  quickWebScrapeBanner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  quickWebScrapeText: {
    flex: 1,
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  promoTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  promoTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  couponCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  couponTop: {
    flexDirection: 'row',
    gap: 12,
  },
  couponMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  couponStore: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  couponBadge: {
    backgroundColor: colors.sourceDeal,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  couponBadgeText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '800',
  },
  couponTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  couponDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  couponSource: {
    fontSize: 11,
    color: colors.primaryDark,
    fontWeight: '600',
    marginTop: 2,
  },
  couponActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  copyCodeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  copyCodeText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
  openCouponBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  openCouponText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '800',
  },
  quickScrapeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
    alignItems: 'center',
  },
  googleShopPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  googleShopPillText: {
    color: colors.primaryDark,
    fontSize: 12,
    fontWeight: '800',
  },
  googleShopModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 8,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
  },
  googleShopModalText: {
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '800',
  },
  savingsBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#34D399',
    borderRadius: radius.md,
    paddingHorizontal: 11,
    paddingVertical: 9,
    marginBottom: 10,
  },
  savingsBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: '#065F46',
    lineHeight: 17,
  },
  dealAddressChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  dealAddressText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    flexShrink: 1,
  },
});
