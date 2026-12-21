import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL, formatRelativeTime } from '../services/catalogEngine';
import { useAppDatabase } from '../hooks/useAppDatabase';
import StoreBadge from '../components/StoreBadge';

export default function PurchasesScreen({ navigation }) {
  useAppDatabase();
  const purchases = databaseService.getPurchases();

  const renderPurchase = ({ item }) => {
    const isActive = !item.finalizedAt;
    return (
      <TouchableOpacity
        style={[styles.card, isActive && styles.activeCard]}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('PurchaseDetail', { purchaseId: item.id })}
      >
        <StoreBadge groupId={item.store?.groupId || 'outras'} size={46} />
        <View style={styles.cardBody}>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.statusPill,
                { backgroundColor: isActive ? colors.primarySoft : colors.grayBackground },
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  { color: isActive ? colors.primaryDark : colors.textSecondary },
                ]}
              >
                {isActive ? 'EM ANDAMENTO' : 'FINALIZADA'}
              </Text>
            </View>
            <Text style={styles.timeText}>
              {formatRelativeTime(item.finalizedAt || item.createdAt)}
            </Text>
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.meta}>
            {item.checkedCount}/{item.totalItems} itens no carrinho • {item.store?.fullName}
          </Text>
        </View>
        <View style={styles.rightCol}>
          <Text style={styles.totalLabel}>Carrinho</Text>
          <Text style={styles.totalVal}>{formatCurrencyBRL(item.checkedTotal)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Compras</Text>
          <Text style={styles.headerSub}>
            Carrinho em tempo real no supermercado e histórico de gastos
          </Text>
        </View>
        <TouchableOpacity
          style={styles.newBtn}
          onPress={() => navigation.navigate('SelectStore', {})}
        >
          <Ionicons name="add" size={20} color={colors.primaryDark} />
          <Text style={styles.newBtnText}>Nova Compra</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={purchases}
        keyExtractor={(p) => String(p.id)}
        renderItem={renderPurchase}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="cart-outline" size={48} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>Nenhuma compra iniciada</Text>
            <Text style={styles.emptySub}>
              Toque em "Nova Compra" para escolher o supermercado e controlar o carrinho.
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.grayBackground },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadows.medium,
  },
  headerTitle: { fontSize: 22, fontWeight: '900', color: colors.white },
  headerSub: { fontSize: 12, color: colors.primarySoft, marginTop: 2, maxWidth: 220 },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.full,
  },
  newBtnText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  listContent: { padding: 14, paddingBottom: 100 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  activeCard: {
    borderColor: colors.primaryLight,
    borderWidth: 1.5,
  },
  cardBody: { flex: 1, gap: 3 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  statusText: { fontSize: 10, fontWeight: '800' },
  timeText: { fontSize: 11, color: colors.textSecondary },
  title: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  meta: { fontSize: 12, color: colors.textSecondary },
  rightCol: { alignItems: 'flex-end' },
  totalLabel: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },
  totalVal: { fontSize: 17, fontWeight: '900', color: colors.lowestPrice },
  emptyBox: { alignItems: 'center', padding: 40, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
});
