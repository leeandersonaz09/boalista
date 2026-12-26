import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import { useAppDatabase } from '../hooks/useAppDatabase';

export default function PurchaseDetailScreen({ route, navigation }) {
  useAppDatabase();
  const { purchaseId } = route.params;
  const purchase = databaseService.getPurchaseById(purchaseId);

  const [editItem, setEditItem] = useState(null);
  const [priceText, setPriceText] = useState('');
  const [addVisible, setAddVisible] = useState(false);
  const [addQuery, setAddQuery] = useState('');

  const addResults = useMemo(() => {
    if (!addVisible) return [];
    return databaseService.searchProducts({ query: addQuery, limit: 35 }).items;
  }, [addVisible, addQuery]);

  if (!purchase) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={{ padding: 20 }}>Compra não encontrada.</Text>
      </SafeAreaView>
    );
  }

  const isFinalized = Boolean(purchase.finalizedAt);

  const handleFinalize = () => {
    Alert.alert(
      'Finalizar Compra',
      `Deseja encerrar a compra no valor de ${formatCurrencyBRL(
        purchase.checkedTotal
      )}? Os preços pagos serão salvos automaticamente para futuras comparações offline.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Finalizar',
          onPress: async () => {
            await databaseService.finalizePurchase(purchase.id);
            Alert.alert('Compra Finalizada', 'Total salvo e cotações da loja atualizadas!');
          },
        },
      ]
    );
  };

  const handleDeletePurchase = () => {
    Alert.alert(
      'Apagar Compra',
      `Deseja remover "${purchase.name}" do histórico de compras?\n\nEssa ação não pode ser desfeita.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar',
          style: 'destructive',
          onPress: async () => {
            await databaseService.deletePurchase(purchase.id);
            navigation.goBack();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {purchase.name}
          </Text>
          <Text style={styles.headerSub}>
            {purchase.store?.fullName} • {isFinalized ? 'Finalizada' : 'No supermercado'}
          </Text>
        </View>
        {!isFinalized && (
          <TouchableOpacity style={styles.addHeaderBtn} onPress={() => setAddVisible(true)}>
            <Ionicons name="add" size={22} color={colors.primaryDark} />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.addHeaderBtn, { backgroundColor: '#FEE2E2' }]}
          onPress={handleDeletePurchase}
        >
          <Ionicons name="trash-outline" size={19} color={colors.red} />
        </TouchableOpacity>
      </View>

      {/* Barra Resumo do Carrinho */}
      <View style={styles.summaryStrip}>
        <View>
          <Text style={styles.sumLabel}>No Carrinho ({purchase.checkedCount}/{purchase.totalItems})</Text>
          <Text style={styles.sumVal}>{formatCurrencyBRL(purchase.checkedTotal)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.sumLabel}>Total Previsto</Text>
          <Text style={styles.sumPrev}>{formatCurrencyBRL(purchase.fullTotal)}</Text>
        </View>
      </View>

      <FlatList
        data={purchase.items}
        keyExtractor={(it) => String(it.id)}
        contentContainerStyle={{ padding: 12, paddingBottom: 100 }}
        renderItem={({ item }) => (
          <View style={[styles.itemCard, item.checked && styles.itemChecked]}>
            <TouchableOpacity
              disabled={isFinalized}
              onPress={() =>
                databaseService.updatePurchaseItem(purchase.id, item.id, {
                  checked: !item.checked,
                })
              }
            >
              <Ionicons
                name={item.checked ? 'checkbox' : 'square-outline'}
                size={26}
                color={item.checked ? colors.primary : colors.gray}
              />
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <Text
                style={[styles.itemName, item.checked && styles.itemNameChecked]}
                numberOfLines={2}
              >
                {item.name}
              </Text>
              <TouchableOpacity
                disabled={isFinalized}
                onPress={() => {
                  setEditItem(item);
                  setPriceText(item.price ? String(item.price).replace('.', ',') : '');
                }}
              >
                <Text style={styles.priceTap}>
                  Unitário: {item.price > 0 ? formatCurrencyBRL(item.price) : 'Toque p/ informar R$'}{' '}
                  • Subtotal: {formatCurrencyBRL((item.price || 0) * item.quantity)}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.qtyControls}>
              <TouchableOpacity
                disabled={isFinalized}
                style={styles.qtyBtn}
                onPress={() =>
                  item.quantity > 1
                    ? databaseService.updatePurchaseItem(purchase.id, item.id, {
                        quantity: item.quantity - 1,
                      })
                    : databaseService.removePurchaseItem(purchase.id, item.id)
                }
              >
                <Ionicons name="remove" size={16} color={colors.red} />
              </TouchableOpacity>
              <Text style={styles.qtyVal}>{item.quantity}</Text>
              <TouchableOpacity
                disabled={isFinalized}
                style={styles.qtyBtn}
                onPress={() =>
                  databaseService.updatePurchaseItem(purchase.id, item.id, {
                    quantity: item.quantity + 1,
                  })
                }
              >
                <Ionicons name="add" size={16} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      />

      {!isFinalized && (
        <View style={styles.bottomBar}>
          <TouchableOpacity style={styles.finalizeBtn} onPress={handleFinalize}>
            <Ionicons name="checkmark-done-circle" size={22} color={colors.white} />
            <Text style={styles.finalizeText}>
              Finalizar Compra ({formatCurrencyBRL(purchase.checkedTotal)})
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Modal Editar Preço na Gôndola */}
      <Modal visible={Boolean(editItem)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Preço na Gôndola</Text>
            <Text style={styles.modalSub}>{editItem?.name}</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 9,49"
              keyboardType="decimal-pad"
              value={priceText}
              onChangeText={setPriceText}
              autoFocus
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditItem(null)}>
                <Text style={styles.cancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveBtn}
                onPress={async () => {
                  const val = parseFloat(priceText.replace(',', '.')) || 0;
                  await databaseService.updatePurchaseItem(purchase.id, editItem.id, {
                    price: val,
                    checked: true,
                  });
                  setEditItem(null);
                }}
              >
                <Text style={styles.saveText}>Salvar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Adicionar Item Avulso ao Carrinho */}
      <Modal visible={addVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '80%' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
              <Text style={styles.modalTitle}>Adicionar ao Carrinho</Text>
              <TouchableOpacity onPress={() => setAddVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Buscar produto..."
              value={addQuery}
              onChangeText={setAddQuery}
              autoFocus
            />
            <FlatList
              data={addResults}
              keyExtractor={(p) => String(p.id)}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.searchPickRow}
                  onPress={async () => {
                    await databaseService.addPurchaseItem(purchase.id, {
                      productId: item.id,
                      name: item.name,
                      quantity: 1,
                    });
                    setAddVisible(false);
                  }}
                >
                  <Text style={styles.pickName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Ionicons name="add-circle" size={22} color={colors.primary} />
                </TouchableOpacity>
              )}
            />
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
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 16, fontWeight: '900', color: colors.white },
  headerSub: { fontSize: 12, color: colors.primarySoft },
  addHeaderBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.white,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.cardBorder,
  },
  sumLabel: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  sumVal: { fontSize: 22, fontWeight: '900', color: colors.lowestPrice },
  sumPrev: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  itemCard: {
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
  itemChecked: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primarySoft,
  },
  itemName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  itemNameChecked: { color: colors.primaryDark },
  priceTap: { fontSize: 12, fontWeight: '700', color: colors.primary, marginTop: 3 },
  qtyControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.grayBackground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyVal: { fontSize: 14, fontWeight: '800', minWidth: 20, textAlign: 'center' },
  bottomBar: { position: 'absolute', bottom: 14, left: 16, right: 16 },
  finalizeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primaryDark,
    paddingVertical: 14,
    borderRadius: radius.full,
    ...shadows.medium,
  },
  finalizeText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: colors.white, borderRadius: radius.xl, padding: 20 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.textPrimary, marginBottom: 4 },
  modalSub: { fontSize: 13, color: colors.textSecondary, marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    marginBottom: 12,
  },
  modalBtns: { flexDirection: 'row', gap: 10 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: radius.md,
    backgroundColor: colors.grayBackground,
    alignItems: 'center',
  },
  cancelText: { fontWeight: '700', color: colors.textPrimary },
  saveBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
  },
  saveText: { fontWeight: '800', color: colors.white },
  searchPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  pickName: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary, marginRight: 8 },
});
