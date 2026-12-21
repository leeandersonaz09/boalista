import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { colors, radius, shadows } from '../theme/colors';
import { formatCurrencyBRL } from '../services/catalogEngine';
import {
  formatStoreFullAddress,
  openStoreInGoogleMaps,
  openStoreInWaze,
} from '../services/locationService';
import StoreBadge from './StoreBadge';
import PriceSourceBadge from './PriceSourceBadge';

export default function StoreAddressModal({
  visible,
  item,
  onClose,
  onOpenComparison,
  comparisonLabel = 'Comparar Preços na Região',
}) {
  if (!visible || !item) return null;

  const fullAddress = formatStoreFullAddress(item);
  const priceNum = Number(item.price);
  const origNum = Number(item.originalValue);
  const cityState = [item.city, item.state && item.state !== 'BR' ? item.state : '']
    .filter(Boolean)
    .join(' - ');

  const handleOpenWaze = async () => {
    const res = await openStoreInWaze(item);
    if (!res.ok) {
      Alert.alert('Waze', res.error || 'Não foi possível abrir o Waze.');
    }
  };

  const handleOpenMaps = async () => {
    const res = await openStoreInGoogleMaps(item);
    if (!res.ok) {
      Alert.alert('Google Maps', res.error || 'Não foi possível abrir o Google Maps.');
    }
  };

  const handleTapAddressBox = () => {
    if (item.isOnline) {
      if (item.productUrl) {
        Linking.openURL(item.productUrl).catch(() => {});
      }
      return;
    }
    Alert.alert(
      'Abrir rota no GPS',
      `${item.storeName || item.branchName || 'Mercado'}\n${fullAddress}`,
      [
        { text: 'Ir com Waze', onPress: handleOpenWaze },
        { text: 'Abrir no Google Maps', onPress: handleOpenMaps },
        { text: 'Cancelar', style: 'cancel' },
      ]
    );
  };

  const handleCopyAddress = async () => {
    if (!fullAddress) return;
    try {
      await Clipboard.setStringAsync(fullAddress);
    } catch (e) {}
    Alert.alert('Endereço Copiado', fullAddress);
  };

  return (
    <Modal visible={Boolean(visible)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdropTap} activeOpacity={1} onPress={onClose} />
        <View style={styles.card}>
          {/* Cabeçalho com logo/bandeira do mercado */}
          <View style={styles.header}>
            <StoreBadge groupId={item.groupId || 'outras'} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={styles.storeName} numberOfLines={2}>
                {item.storeName || item.branchName || 'Mercado'}
              </Text>
              {item.branchName && item.branchName !== item.storeName ? (
                <Text style={styles.branchSub} numberOfLines={1}>
                  {item.branchName}
                </Text>
              ) : null}
              <View style={styles.metaRow}>
                {item.source ? <PriceSourceBadge source={item.source} compact /> : null}
                {item.distanceLabel ? (
                  <Text style={styles.metaText}>{item.distanceLabel}</Text>
                ) : null}
                {item.updatedLabel ? (
                  <Text style={styles.metaText}>• {item.updatedLabel}</Text>
                ) : null}
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Resumo do Produto + Preço encontrado */}
          {(item.productName || priceNum > 0) && (
            <View style={styles.productBanner}>
              <View style={{ flex: 1 }}>
                {item.productName ? (
                  <Text style={styles.productName} numberOfLines={2}>
                    {item.productName}
                  </Text>
                ) : null}
                {item.barcode ? (
                  <Text style={styles.barcodeLabel}>EAN {item.barcode}</Text>
                ) : null}
              </View>
              {priceNum > 0 ? (
                <View style={{ alignItems: 'flex-end' }}>
                  {origNum > priceNum ? (
                    <Text style={styles.origPrice}>{formatCurrencyBRL(origNum)}</Text>
                  ) : null}
                  <Text style={styles.priceVal}>{formatCurrencyBRL(priceNum)}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Caixa clicável com o endereço completo do estabelecimento */}
          <Text style={styles.sectionLabel}>Endereço do Estabelecimento (toque para rota):</Text>
          <TouchableOpacity
            style={styles.addressCard}
            activeOpacity={0.82}
            onPress={handleTapAddressBox}
          >
            <View style={styles.pinIconCircle}>
              <Ionicons
                name={item.isOnline ? 'globe-outline' : 'location'}
                size={22}
                color={colors.primaryDark}
              />
            </View>
            <View style={{ flex: 1 }}>
              {item.loading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={styles.loadingAddrText}>
                    Consultando endereço completo na SEFAZ-BA...
                  </Text>
                </View>
              ) : null}
              <Text style={styles.addressText}>
                {fullAddress || 'Endereço não informado neste registro'}
              </Text>
              {(item.neighborhood || cityState) && !item.isOnline ? (
                <Text style={styles.addressCity}>
                  {[item.neighborhood, cityState].filter(Boolean).join(' • ')}
                </Text>
              ) : null}
              {item.cnpj ? <Text style={styles.extraMeta}>CNPJ: {item.cnpj}</Text> : null}
              {item.phone ? <Text style={styles.extraMeta}>Tel: {item.phone}</Text> : null}
              {!item.isOnline ? (
                <Text style={styles.tapHint}>
                  Toque aqui para escolher Waze ou Google Maps
                </Text>
              ) : null}
            </View>
            <Ionicons name="navigate-circle" size={24} color={colors.primary} />
          </TouchableOpacity>

          {/* Atalhos diretos: Waze, Google Maps e Copiar Endereço */}
          {!item.isOnline ? (
            <View style={styles.navActionsRow}>
              <TouchableOpacity
                style={styles.wazeBtn}
                activeOpacity={0.85}
                onPress={handleOpenWaze}
              >
                <Ionicons name="car-sport" size={18} color="#0F172A" />
                <Text style={styles.wazeBtnText}>Ir com Waze</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.mapsBtn}
                activeOpacity={0.85}
                onPress={handleOpenMaps}
              >
                <Ionicons name="map" size={18} color={colors.white} />
                <Text style={styles.mapsBtnText}>Google Maps</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.footerActions}>
            <TouchableOpacity style={styles.copyBtn} onPress={handleCopyAddress}>
              <Ionicons name="copy-outline" size={15} color={colors.textPrimary} />
              <Text style={styles.copyBtnText}>Copiar Endereço</Text>
            </TouchableOpacity>

            {item.productUrl ? (
              <TouchableOpacity
                style={styles.copyBtn}
                onPress={() => Linking.openURL(item.productUrl).catch(() => {})}
              >
                <Ionicons name="open-outline" size={15} color={colors.blue} />
                <Text style={[styles.copyBtnText, { color: colors.blue }]}>Abrir Site</Text>
              </TouchableOpacity>
            ) : null}

            {onOpenComparison ? (
              <TouchableOpacity
                style={styles.compareBtn}
                onPress={() => {
                  onClose?.();
                  onOpenComparison(item);
                }}
              >
                <Ionicons name="flash" size={15} color={colors.white} />
                <Text style={styles.compareBtnText}>{comparisonLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  backdropTap: { flex: 1 },
  card: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 18,
    paddingBottom: 24,
    ...shadows.medium,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  storeName: { fontSize: 17, fontWeight: '900', color: colors.textPrimary },
  branchSub: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginTop: 1 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    marginTop: 4,
  },
  metaText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.grayBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  productName: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  barcodeLabel: { fontSize: 11, fontWeight: '600', color: colors.textSecondary, marginTop: 2 },
  origPrice: {
    fontSize: 11,
    color: colors.textTertiary,
    textDecorationLine: 'line-through',
  },
  priceVal: { fontSize: 20, fontWeight: '900', color: '#047857' },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    borderRadius: radius.lg,
    padding: 12,
    marginBottom: 12,
  },
  pinIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingAddrText: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  addressText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    lineHeight: 19,
  },
  addressCity: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginTop: 2 },
  extraMeta: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  tapHint: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    marginTop: 5,
  },
  navActionsRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  wazeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#33CCFF',
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  wazeBtnText: { fontSize: 14, fontWeight: '900', color: '#0F172A' },
  mapsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.blue,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  mapsBtnText: { fontSize: 14, fontWeight: '900', color: colors.white },
  footerActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.grayBackground,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  copyBtnText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  compareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#047857',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  compareBtnText: { fontSize: 12, fontWeight: '800', color: colors.white },
});
