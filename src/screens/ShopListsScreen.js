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
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL, formatRelativeTime } from '../services/catalogEngine';
import { useAppDatabase } from '../hooks/useAppDatabase';

const ICON_MAP = {
  1: 'list',
  2: 'calendar',
  3: 'calendar-outline',
  4: 'cart',
  5: 'leaf',
  6: 'medkit',
  7: 'sparkles',
  8: 'gift',
  13: 'game-controller',
  15: 'star',
  22: 'pricetag',
};

export default function ShopListsScreen({ navigation }) {
  useAppDatabase(['shoplists', 'prices', 'stores', 'settings']);
  const [createVisible, setCreateVisible] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedIcon, setSelectedIcon] = useState({ id: 4, name: 'Mensal' });

  const lists = databaseService.getShopLists();
  const meta = useMemo(() => databaseService.getCatalogMeta(), []);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    const created = await databaseService.createShopList({
      name: newName.trim(),
      iconId: selectedIcon.id,
      iconName: selectedIcon.name,
    });
    setNewName('');
    setCreateVisible(false);
    navigation.navigate('ShopListDetail', { listId: created.id });
  };

  const handleDelete = (list) => {
    Alert.alert('Excluir Lista', `Deseja remover "${list.name}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () => databaseService.deleteShopList(list.id),
      },
    ]);
  };

  const renderListCard = ({ item }) => (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() => navigation.navigate('ShopListDetail', { listId: item.id })}
    >
      <View style={styles.iconCircle}>
        <Ionicons
          name={ICON_MAP[item.iconId] || 'list'}
          size={24}
          color={colors.primary}
        />
      </View>
      <View style={styles.cardInfo}>
        <Text style={styles.listTitle}>{item.name}</Text>
        <Text style={styles.listSub}>
          {item.items.length} produtos ({item.totalUnits} un.) • {item.iconName}
        </Text>
        <Text style={styles.listTime}>
          Atualizada {formatRelativeTime(item.updatedAt || item.createdAt)}
        </Text>
      </View>
      <View style={styles.rightCol}>
        <Text style={styles.estLabel}>Menor cesta</Text>
        <Text style={styles.estVal}>
          {item.minEstimatedTotal > 0 ? formatCurrencyBRL(item.minEstimatedTotal) : '--'}
        </Text>
        <TouchableOpacity
          style={styles.deleteBtn}
          onPress={() => handleDelete(item)}
        >
          <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Minhas Listas</Text>
          <Text style={styles.headerSub}>
            Compare o valor da lista inteira entre supermercados
          </Text>
        </View>
        <TouchableOpacity
          style={styles.newBtn}
          onPress={() => setCreateVisible(true)}
        >
          <Ionicons name="add" size={20} color={colors.primaryDark} />
          <Text style={styles.newBtnText}>Nova</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={lists}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderListCard}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={48} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>Nenhuma lista criada</Text>
            <Text style={styles.emptySub}>
              Toque em "Nova" para montar sua primeira lista de supermercado.
            </Text>
          </View>
        }
      />

      <Modal visible={createVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Nova Lista de Compras</Text>
              <TouchableOpacity onPress={() => setCreateVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Ex: Compras do Mês, Churrasco..."
              placeholderTextColor={colors.textTertiary}
              value={newName}
              onChangeText={setNewName}
              autoFocus
            />
            <Text style={styles.iconLabel}>Tipo / Ícone da Lista (25 temas originais):</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
              {meta.shoplistIcons.map((ic) => {
                const active = selectedIcon.id === ic.id;
                return (
                  <TouchableOpacity
                    key={ic.id}
                    style={[styles.iconChip, active && styles.iconChipActive]}
                    onPress={() => setSelectedIcon({ id: ic.id, name: ic.name })}
                  >
                    <Text style={[styles.iconChipText, active && styles.iconChipTextActive]}>
                      {ic.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity
              style={[styles.createBtn, !newName.trim() && { opacity: 0.45 }]}
              disabled={!newName.trim()}
              onPress={handleCreate}
            >
              <Text style={styles.createBtnText}>Criar Lista</Text>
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
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadows.medium,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.white,
  },
  headerSub: {
    fontSize: 12,
    color: colors.primarySoft,
    marginTop: 2,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  newBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  listContent: {
    padding: 14,
    paddingBottom: 100,
  },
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
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: { flex: 1 },
  listTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  listSub: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.grayDark,
    marginTop: 2,
  },
  listTime: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  rightCol: {
    alignItems: 'flex-end',
  },
  estLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  estVal: {
    fontSize: 16,
    fontWeight: '900',
    color: colors.lowestPrice,
  },
  deleteBtn: {
    marginTop: 4,
    padding: 4,
  },
  emptyBox: {
    alignItems: 'center',
    padding: 40,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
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
    ...shadows.large,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: 14,
  },
  iconLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 8,
  },
  iconChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  iconChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  iconChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  iconChipTextActive: {
    color: colors.white,
  },
  createBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  createBtnText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
});
