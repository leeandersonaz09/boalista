import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import {
  detectUserLocationGPS,
  discoverNearbySupermarkets,
  formatStoreFullAddress,
  openStoreInGoogleMaps,
  openStoreInWaze,
} from '../services/locationService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import StoreBadge from '../components/StoreBadge';

export default function SelectStoreScreen({ route, navigation }) {
  const { state } = useAppDatabase();
  const shopListId = route?.params?.shopListId || null;
  const userLoc = state.settings?.userLocation || null;

  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState(userLoc?.state || 'Todas');
  const [infoStore, setInfoStore] = useState(null);
  const [discovering, setDiscovering] = useState(false);

  const availableStates = useMemo(() => {
    const ufs = new Set(['Todas']);
    if (userLoc?.state) ufs.add(userLoc.state);
    for (const s of state.stores || []) {
      if (s.state && s.state !== 'BR') ufs.add(s.state);
    }
    return Array.from(ufs);
  }, [state.stores, userLoc?.state]);

  const stores = useMemo(
    () => databaseService.getStores({ query, stateFilter }),
    [query, stateFilter, state.stores]
  );

  const handleDiscoverNearby = async () => {
    setDiscovering(true);
    let loc = userLoc;
    if (!loc) {
      const gps = await detectUserLocationGPS();
      if (gps.ok && gps.location) {
        loc = await databaseService.updateUserLocation(gps.location);
      } else {
        setDiscovering(false);
        Alert.alert('Localização', gps.error || 'Defina sua cidade/CEP na aba Ofertas primeiro.');
        return;
      }
    }
    const disc = await discoverNearbySupermarkets(loc);
    if (disc.ok && disc.stores.length > 0) {
      const added = await databaseService.upsertDiscoveredStores(disc.stores);
      setStateFilter(loc.state || 'Todas');
      Alert.alert(
        'Mercados Encontrados',
        `${disc.stores.length} mercados encontrados em ${loc.city} - ${loc.state} (${added} novos adicionados ao banco offline).`
      );
    } else {
      Alert.alert('Aviso', disc.error || 'Nenhum mercado adicional encontrado agora.');
    }
    setDiscovering(false);
  };

  const handleSelectStore = async (store) => {
    const purchase = await databaseService.startPurchase({
      storeId: store.id,
      shopListId,
    });
    navigation.replace('PurchaseDetail', { purchaseId: purchase.id });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.navBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Selecionar Loja</Text>
        <TouchableOpacity
          style={styles.navBtn}
          onPress={() => setShowSearch((v) => !v)}
        >
          <Ionicons name="search" size={20} color={colors.white} />
        </TouchableOpacity>
      </View>

      <View style={styles.distanceBanner}>
        <Text style={styles.distanceBannerText}>
          {userLoc?.city
            ? `Ordenando mercados próximos a ${userLoc.city} - ${userLoc.state}`
            : 'Buscando lojas sem limite de distância.'}
        </Text>
      </View>

      {/* Botão Descobrir Mercados Próximos (GPS + OpenStreetMap) */}
      <TouchableOpacity
        style={styles.discoverBar}
        disabled={discovering}
        onPress={handleDiscoverNearby}
      >
        {discovering ? (
          <ActivityIndicator size="small" color={colors.primaryDark} />
        ) : (
          <Ionicons name="locate" size={18} color={colors.primaryDark} />
        )}
        <Text style={styles.discoverText}>
          {discovering
            ? 'Buscando mercados na sua cidade...'
            : 'Descobrir Supermercados na Minha Cidade (GPS)'}
        </Text>
      </TouchableOpacity>

      {showSearch && (
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Filtrar supermercado ou bairro..."
            placeholderTextColor={colors.textTertiary}
            value={query}
            onChangeText={setQuery}
            autoFocus
          />
        </View>
      )}

      {/* Filtro dinâmico de Estado */}
      <View style={{ flexShrink: 0 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.stateScroll}
          contentContainerStyle={styles.stateRow}
        >
          {availableStates.map((uf) => {
            const active = stateFilter === uf;
            return (
              <TouchableOpacity
                key={uf}
                style={[styles.stateChip, active && styles.stateChipActive]}
                onPress={() => setStateFilter(uf)}
              >
                <Text style={[styles.stateChipText, active && styles.stateChipTextActive]}>
                  {uf === 'Todas' ? 'Todos Estados' : uf}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <FlatList
        data={stores}
        keyExtractor={(s) => String(s.id)}
        contentContainerStyle={{ paddingBottom: 40 }}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.storeRow}
            activeOpacity={0.8}
            onPress={() => handleSelectStore(item)}
          >
            <StoreBadge groupId={item.groupId} size={46} />
            <View style={styles.storeInfo}>
              <Text style={styles.groupName}>{item.groupName}</Text>
              <Text style={styles.branchName}>
                {item.branchName} • {item.city}/{item.state}
              </Text>
              <Text style={styles.distText}>
                {item.isOnline
                  ? 'Loja Online • Entrega Regional'
                  : `Distância: ${item.distanceLabel}`}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.infoCircleBtn}
              onPress={() => setInfoStore(item)}
            >
              <Text style={styles.infoLetter}>i</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        )}
      />

      <Modal visible={Boolean(infoStore)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <StoreBadge groupId={infoStore?.groupId} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{infoStore?.groupName}</Text>
                <Text style={styles.modalSub}>{infoStore?.branchName}</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  if (infoStore) {
                    databaseService.toggleFavoriteStore(infoStore.id);
                    setInfoStore({ ...infoStore, isFavorite: !infoStore.isFavorite });
                  }
                }}
              >
                <Ionicons
                  name={infoStore?.isFavorite ? 'star' : 'star-outline'}
                  size={26}
                  color={colors.accent}
                />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.addressTapBox}
              activeOpacity={0.85}
              onPress={() => {
                if (!infoStore || infoStore.isOnline) return;
                const fullAddr = formatStoreFullAddress(infoStore);
                Alert.alert(
                  'Abrir rota no GPS',
                  `${infoStore.fullName}\n${fullAddr}`,
                  [
                    { text: 'Ir com Waze', onPress: () => openStoreInWaze(infoStore) },
                    { text: 'Abrir no Google Maps', onPress: () => openStoreInGoogleMaps(infoStore) },
                    { text: 'Cancelar', style: 'cancel' },
                  ]
                );
              }}
            >
              <Ionicons
                name={infoStore?.isOnline ? 'globe-outline' : 'location'}
                size={18}
                color={colors.primaryDark}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.addressTapTitle}>
                  {infoStore ? formatStoreFullAddress(infoStore) : 'Não informado'}
                </Text>
                {!infoStore?.isOnline ? (
                  <Text style={styles.addressTapHint}>
                    Toque para abrir no Waze ou Google Maps
                  </Text>
                ) : null}
              </View>
              <Ionicons name="navigate-circle" size={22} color={colors.primary} />
            </TouchableOpacity>

            <Text style={styles.detailLine}>
              Cidade: {infoStore?.city} - {infoStore?.state}
            </Text>
            <Text style={styles.detailLine}>
              Distância: {infoStore?.distanceLabel}
            </Text>
            {infoStore?.phone ? (
              <Text style={styles.detailLine}>Telefone: {infoStore.phone}</Text>
            ) : null}

            {!infoStore?.isOnline ? (
              <View style={styles.gpsRow}>
                <TouchableOpacity
                  style={styles.wazeMiniBtn}
                  onPress={() => infoStore && openStoreInWaze(infoStore)}
                >
                  <Ionicons name="car-sport" size={16} color="#0F172A" />
                  <Text style={styles.wazeMiniText}>Waze</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.mapsMiniBtn}
                  onPress={() => infoStore && openStoreInGoogleMaps(infoStore)}
                >
                  <Ionicons name="map" size={16} color={colors.white} />
                  <Text style={styles.mapsMiniText}>Google Maps</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setInfoStore(null)}
              >
                <Text style={styles.cancelText}>Fechar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.selectConfirmBtn}
                onPress={() => {
                  const s = infoStore;
                  setInfoStore(null);
                  if (s) handleSelectStore(s);
                }}
              >
                <Text style={styles.selectConfirmText}>Iniciar Compra Aqui</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadows.small,
  },
  navBtn: {
    width: 38,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '900',
    color: colors.white,
  },
  distanceBanner: {
    backgroundColor: '#1E293B',
    paddingVertical: 7,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  distanceBannerText: {
    color: colors.yellowBannerText,
    fontSize: 12,
    fontWeight: '800',
  },
  discoverBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primarySoft,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  discoverText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.grayBackground,
    margin: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.textPrimary, padding: 0 },
  stateScroll: { flexGrow: 0, flexShrink: 0, backgroundColor: colors.grayBackground },
  stateRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignItems: 'center',
  },
  stateChip: {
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
  stateChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  stateChipText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  stateChipTextActive: { color: colors.white },
  storeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  storeInfo: { flex: 1 },
  groupName: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  branchName: { fontSize: 13, fontWeight: '600', color: colors.grayDark, marginTop: 1 },
  distText: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  infoCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.white,
    ...shadows.small,
  },
  infoLetter: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '900',
    fontStyle: 'italic',
  },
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
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.textPrimary },
  modalSub: { fontSize: 14, color: colors.textSecondary },
  detailLine: { fontSize: 14, color: colors.grayDark, marginBottom: 6 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.grayBackground,
    alignItems: 'center',
  },
  cancelText: { fontWeight: '700', color: colors.textPrimary },
  selectConfirmBtn: {
    flex: 2,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  selectConfirmText: { fontWeight: '800', color: colors.white },
  addressTapBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 10,
  },
  addressTapTitle: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  addressTapHint: { fontSize: 11, fontWeight: '700', color: colors.primary, marginTop: 2 },
  gpsRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  wazeMiniBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#33CCFF',
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  wazeMiniText: { fontSize: 13, fontWeight: '900', color: '#0F172A' },
  mapsMiniBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.blue,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  mapsMiniText: { fontSize: 13, fontWeight: '900', color: colors.white },
});
