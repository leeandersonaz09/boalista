import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';

const CONFIG = {
  sefaz_ba: {
    label: 'SEFAZ Nota Fiscal',
    icon: 'shield-checkmark',
    fg: '#047857',
    bg: '#D1FAE5',
  },
  deal: {
    label: 'Oferta',
    icon: 'pricetag',
    fg: colors.sourceDeal,
    bg: colors.sourceDealBg,
  },
  store: {
    label: 'Lojas / Sites',
    icon: 'storefront',
    fg: colors.sourceStore,
    bg: colors.sourceStoreBg,
  },
  user: {
    label: 'Usuário',
    icon: 'person',
    fg: colors.sourceUser,
    bg: colors.sourceUserBg,
  },
};

export default function PriceSourceBadge({ source = 'user', compact = false }) {
  const cfg = CONFIG[source] || CONFIG.user;
  return (
    <View style={[styles.pill, { backgroundColor: cfg.bg }]}>
      <Ionicons name={cfg.icon} size={compact ? 11 : 13} color={cfg.fg} />
      {!compact && <Text style={[styles.text, { color: cfg.fg }]}>{cfg.label}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
});
