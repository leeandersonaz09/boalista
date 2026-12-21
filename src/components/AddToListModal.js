import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';

export default function AddToListModal({ visible, product, onClose, onAdded }) {
  const [qty, setQty] = useState(1);
  const [newListName, setNewListName] = useState('');
  const lists = databaseService.getShopLists();

  if (!visible || !product) return null;

  const handleSelect = async (list) => {
    await databaseService.addShopListItem(list.id, {
      productId: product.id,
      name: product.name,
      quantity: qty,
      unit: product.unitAbbr || 'un',
    });
    setQty(1);
    onAdded && onAdded(list.name, qty);
    onClose();
  };

  const handleCreateAndAdd = async () => {
    if (!newListName.trim()) return;
    const created = await databaseService.createShopList({
      name: newListName.trim(),
      iconId: 1,
      iconName: 'Genérica',
    });
    setNewListName('');
    await handleSelect(created);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Adicionar à Lista</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.productName} numberOfLines={2}>
            {product.name}
          </Text>

          <View style={styles.qtyRow}>
            <Text style={styles.qtyLabel}>Quantidade:</Text>
            <View style={styles.stepper}>
              <TouchableOpacity
                style={[styles.stepBtn, { backgroundColor: colors.redLight }]}
                onPress={() => setQty((q) => Math.max(1, q - 1))}
              >
                <Ionicons name="remove" size={18} color={colors.red} />
              </TouchableOpacity>
              <Text style={styles.qtyVal}>{qty}</Text>
              <TouchableOpacity
                style={[styles.stepBtn, { backgroundColor: colors.primarySoft }]}
                onPress={() => setQty((q) => q + 1)}
              >
                <Ionicons name="add" size={18} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>

          <Text style={styles.sectionLabel}>Escolha uma lista existente:</Text>
          <ScrollView style={styles.listScroll}>
            {lists.map((l) => (
              <TouchableOpacity
                key={l.id}
                style={styles.listRow}
                onPress={() => handleSelect(l)}
              >
                <View style={styles.listIconWrap}>
                  <Ionicons name="list" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.listName}>{l.name}</Text>
                  <Text style={styles.listMeta}>{l.items.length} itens • {l.iconName}</Text>
                </View>
                <Ionicons name="add-circle" size={24} color={colors.primary} />
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.newBox}>
            <TextInput
              style={styles.input}
              placeholder="Ou criar nova lista..."
              placeholderTextColor={colors.textTertiary}
              value={newListName}
              onChangeText={setNewListName}
            />
            <TouchableOpacity
              style={[styles.createBtn, !newListName.trim() && { opacity: 0.45 }]}
              disabled={!newListName.trim()}
              onPress={handleCreateAndAdd}
            >
              <Text style={styles.createBtnText}>Criar +</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 20,
    maxHeight: '82%',
    ...shadows.large,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  closeBtn: {
    padding: 4,
  },
  productName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.primaryDark,
    backgroundColor: colors.primaryTint,
    padding: 10,
    borderRadius: radius.md,
    marginBottom: 14,
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  qtyLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyVal: {
    fontSize: 18,
    fontWeight: '800',
    minWidth: 28,
    textAlign: 'center',
    color: colors.textPrimary,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  listScroll: {
    maxHeight: 220,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  listIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  listMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  newBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.textPrimary,
  },
  createBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  createBtnText: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 14,
  },
});
