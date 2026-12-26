import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL, formatRelativeTime } from '../services/catalogEngine';
import { useAppDatabase } from '../hooks/useAppDatabase';
import StoreBadge from '../components/StoreBadge';

export default function PurchasesScreen({ navigation }) {
  useAppDatabase(['purchases', 'stores']);
  const insets = useSafeAreaInsets();
  const purchases = databaseService.getPurchases();

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const allIds = useMemo(() => purchases.map((p) => String(p.id)), [purchases]);
  const selectedCount = selectedIds.size;
  const allSelected = allIds.length > 0 && allIds.every((id) => selectedIds.has(id));

  useEffect(() => {
    if (!selectionMode) return;
    if (purchases.length === 0) {
      setSelectionMode(false);
      setSelectedIds(new Set());
      return;
    }
    const existing = new Set(allIds);
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set();
      prev.forEach((id) => {
        if (existing.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [allIds, purchases.length, selectionMode]);

  const enterSelectionMode = (initialId = null) => {
    setSelectionMode(true);
    if (initialId !== null && initialId !== undefined) {
      setSelectedIds(new Set([String(initialId)]));
    } else {
      setSelectedIds(new Set());
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id) => {
    const key = String(id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allIds.length === 0) return;
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allIds));
    }
  };

  const handleDeleteSingle = (item) => {
    Alert.alert(
      'Apagar Compra',
      `Deseja remover "${item.name}" do histórico de compras?\n\nEssa ação não pode ser desfeita.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar',
          style: 'destructive',
          onPress: async () => {
            await databaseService.deletePurchase(item.id);
          },
        },
      ]
    );
  };

  const handleDeleteSelected = () => {
    const ids = Array.from(selectedIds);
    const count = ids.length;
    if (count === 0) return;
    const isAll = count >= purchases.length;
    Alert.alert(
      isAll ? 'Apagar Todas as Compras?' : `Apagar ${count} Compra(s)?`,
      isAll
        ? `Você selecionou todas as ${count} compra(s).\n\nEssa ação não pode ser desfeita.`
        : `Deseja remover as ${count} compra(s) selecionada(s)?\n\nEssa ação não pode ser desfeita.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: isAll ? `Apagar Tudo (${count})` : `Apagar (${count})`,
          style: 'destructive',
          onPress: async () => {
            await databaseService.deletePurchases(ids);
            exitSelectionMode();
          },
        },
      ]
    );
  };

  const renderPurchase = ({ item }) => {
    const isActive = !item.finalizedAt;
    const isSelected = selectionMode && selectedIds.has(String(item.id));
    return (
      <TouchableOpacity
        style={[
          styles.card,
          isActive && styles.activeCard,
          isSelected && styles.cardSelected,
        ]}
        activeOpacity={0.85}
        onPress={() => {
          if (selectionMode) {
            toggleSelect(item.id);
          } else {
            navigation.navigate('PurchaseDetail', { purchaseId: item.id });
          }
        }}
        onLongPress={() => {
          if (!selectionMode) enterSelectionMode(item.id);
          else toggleSelect(item.id);
        }}
      >
        {selectionMode && (
          <TouchableOpacity
            onPress={() => toggleSelect(item.id)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons
              name={isSelected ? 'checkbox' : 'square-outline'}
              size={24}
              color={isSelected ? colors.red : colors.textTertiary}
            />
          </TouchableOpacity>
        )}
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
          <Text style={styles.meta} numberOfLines={2}>
            {item.checkedCount}/{item.totalItems} itens no carrinho • {item.store?.fullName}
          </Text>
        </View>
        <View style={styles.rightCol}>
          {!selectionMode && (
            <TouchableOpacity
              style={styles.deleteIconBtn}
              onPress={() => handleDeleteSingle(item)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="trash-outline" size={17} color={colors.red} />
            </TouchableOpacity>
          )}
          <Text style={styles.totalLabel}>Carrinho</Text>
          <Text style={styles.totalVal}>{formatCurrencyBRL(item.checkedTotal)}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={styles.headerTitle}>Compras</Text>
          <Text style={styles.headerSub} numberOfLines={2}>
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

      {/* Barra de seleção / exclusão em lote */}
      {purchases.length > 0 && (
        selectionMode ? (
          <View style={styles.selectionToolbar}>
            <View style={styles.selectionToolbarLeft}>
              <Ionicons name="checkbox" size={17} color={colors.red} />
              <Text style={styles.selectionCountText} numberOfLines={1}>
                {selectedCount} selecionada(s)
              </Text>
            </View>
            <View style={styles.selectionToolbarActions}>
              <TouchableOpacity
                style={[styles.selectionToolBtn, allSelected && styles.selectionToolBtnActive]}
                onPress={toggleSelectAll}
              >
                <Ionicons
                  name={allSelected ? 'checkbox' : 'square-outline'}
                  size={15}
                  color={allSelected ? colors.white : colors.primaryDark}
                />
                <Text
                  style={[
                    styles.selectionToolBtnText,
                    allSelected && { color: colors.white },
                  ]}
                >
                  {allSelected ? 'Desmarcar' : `Todas (${allIds.length})`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.selectionCancelBtn} onPress={exitSelectionMode}>
                <Text style={styles.selectionCancelBtnText}>Cancelar</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.listToolbarRow}>
            <Text style={styles.listToolbarCount}>
              {purchases.length} compra(s) registrada(s)
            </Text>
            <TouchableOpacity style={styles.enterSelectBtn} onPress={() => enterSelectionMode()}>
              <Ionicons name="checkbox-outline" size={15} color={colors.red} />
              <Text style={styles.enterSelectBtnText}>Selecionar</Text>
            </TouchableOpacity>
          </View>
        )
      )}

      <FlatList
        data={purchases}
        keyExtractor={(p) => String(p.id)}
        extraData={{ selectionMode, selectedIds }}
        renderItem={renderPurchase}
        contentContainerStyle={[
          styles.listContent,
          selectionMode && { paddingBottom: Math.max(96, insets.bottom + 84) },
        ]}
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

      {selectionMode && (
        <View style={[styles.bulkDeleteBar, { paddingBottom: Math.max(12, insets.bottom + 8) }]}>
          <TouchableOpacity
            style={[
              styles.bulkDeleteBtn,
              selectedCount === 0 && styles.bulkDeleteBtnDisabled,
            ]}
            disabled={selectedCount === 0}
            activeOpacity={0.85}
            onPress={handleDeleteSelected}
          >
            <Ionicons name="trash" size={18} color={colors.white} />
            <Text style={styles.bulkDeleteBtnText}>
              {selectedCount === 0
                ? 'Selecione compras para apagar'
                : selectedCount >= purchases.length
                  ? `Apagar Todas as Compras (${selectedCount})`
                  : `Apagar Selecionadas (${selectedCount})`}
            </Text>
          </TouchableOpacity>
        </View>
      )}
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
  headerSub: { fontSize: 12, color: colors.primarySoft, marginTop: 2 },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.full,
    flexShrink: 0,
  },
  newBtnText: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  listToolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 2,
    gap: 8,
  },
  listToolbarCount: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  enterSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  enterSelectBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.red,
  },
  selectionToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 2,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 8,
  },
  selectionToolbarLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  selectionCountText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.redDark,
  },
  selectionToolbarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  selectionToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  selectionToolBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  selectionToolBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  selectionCancelBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  selectionCancelBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  listContent: { padding: 14, paddingBottom: 100 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  cardSelected: {
    borderColor: colors.red,
    borderWidth: 1.5,
    backgroundColor: '#FFF5F5',
  },
  cardBody: { flex: 1, gap: 3, minWidth: 0 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  statusText: { fontSize: 10, fontWeight: '800' },
  timeText: { fontSize: 11, color: colors.textSecondary },
  title: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  meta: { fontSize: 12, color: colors.textSecondary },
  rightCol: { alignItems: 'flex-end', gap: 2 },
  deleteIconBtn: {
    padding: 4,
    borderRadius: radius.sm,
    backgroundColor: '#FEF2F2',
    marginBottom: 2,
  },
  totalLabel: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },
  totalVal: { fontSize: 16, fontWeight: '900', color: colors.lowestPrice },
  emptyBox: { alignItems: 'center', padding: 40, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  bulkDeleteBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.cardBorder,
    zIndex: 25,
    elevation: 10,
    ...shadows.large,
  },
  bulkDeleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.red,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  bulkDeleteBtnDisabled: {
    backgroundColor: '#FCA5A5',
  },
  bulkDeleteBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.white,
  },
});
