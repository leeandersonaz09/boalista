import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import ProductIcon from '../components/ProductIcon';

export default function CatalogBrowserScreen({ navigation }) {
  const [query, setQuery] = useState('');
  const [selectedTopCat, setSelectedTopCat] = useState(null);
  const [selectedSubCat, setSelectedSubCat] = useState(null);

  const meta = useMemo(() => databaseService.getCatalogMeta(), []);
  const subCategories = useMemo(
    () => (selectedTopCat ? meta.childCategoriesMap.get(selectedTopCat) || [] : []),
    [selectedTopCat, meta]
  );

  const activeCategoryId = selectedSubCat || selectedTopCat;

  const results = useMemo(
    () =>
      databaseService.searchProducts({
        query,
        categoryId: activeCategoryId,
        limit: 80,
      }),
    [query, activeCategoryId]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Catálogo de Produtos</Text>
          <Text style={styles.headerSub}>
            Explore por departamento e compare nos mercados
          </Text>
        </View>
      </View>

      <View style={styles.searchBar}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Buscar por nome ou marca..."
          placeholderTextColor={colors.textTertiary}
          value={query}
          onChangeText={setQuery}
        />
      </View>

      {/* Departamentos Principais */}
      <View style={{ flexShrink: 0 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsRow}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 6, gap: 8, alignItems: 'center' }}
        >
          <TouchableOpacity
            style={[styles.chip, !selectedTopCat && styles.chipActive]}
            onPress={() => {
              setSelectedTopCat(null);
              setSelectedSubCat(null);
            }}
          >
            <Text style={[styles.chipText, !selectedTopCat && styles.chipTextActive]}>
              Todos
            </Text>
          </TouchableOpacity>
          {meta.topCategories.map((c) => {
            const active = selectedTopCat === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => {
                  setSelectedTopCat(active ? null : c.id);
                  setSelectedSubCat(null);
                }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Subcategorias quando departamento selecionado */}
      {subCategories.length > 0 && (
        <View style={{ flexShrink: 0 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.chipsRow, { marginTop: 2 }]}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 5, gap: 6, alignItems: 'center' }}
          >
            {subCategories.map((sc) => {
              const active = selectedSubCat === sc.id;
              return (
                <TouchableOpacity
                  key={sc.id}
                  style={[styles.subChip, active && styles.subChipActive]}
                  onPress={() => setSelectedSubCat(active ? null : sc.id)}
                >
                  <Text style={[styles.subChipText, active && { color: colors.white }]}>
                    {sc.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      <FlatList
        data={results.items}
        keyExtractor={(p) => String(p.id)}
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        ListHeaderComponent={
          <Text style={styles.countText}>
            Exibindo {results.items.length} de {results.total.toLocaleString('pt-BR')} itens
          </Text>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('ProductDetail', { productId: item.id })}
          >
            <ProductIcon topCategoryId={item.topCategoryId} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={2}>
                {item.name}
              </Text>
              <Text style={styles.cat}>
                {item.topCategoryName} › {item.categoryName} {item.type === 1 ? '• Genérico' : ''}
              </Text>
            </View>
            {item.priceStats.minPrice !== null ? (
              <Text style={styles.price}>{formatCurrencyBRL(item.priceStats.minPrice)}</Text>
            ) : (
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            )}
          </TouchableOpacity>
        )}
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
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '900', color: colors.white },
  headerSub: { fontSize: 12, color: colors.primarySoft },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    margin: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.textPrimary, padding: 0 },
  chipsRow: { flexGrow: 0, flexShrink: 0 },
  chip: {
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
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  chipTextActive: { color: colors.white },
  subChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
  },
  subChipActive: { backgroundColor: colors.primaryDark },
  subChipText: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  countText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 8 },
  row: {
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
  name: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  cat: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  price: { fontSize: 15, fontWeight: '900', color: colors.lowestPrice },
});
