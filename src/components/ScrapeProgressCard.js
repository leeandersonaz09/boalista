import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../theme/colors';

/**
 * Painel ao vivo do robô de raspagem site-a-site com progresso incremental e contadores.
 */
export default function ScrapeProgressCard({ progress, maxHeight = 200 }) {
  if (!progress) return null;
  const total = Math.max(1, progress.totalSites || 1);
  const doneCount = Math.min(total, progress.currentIndex || 0);
  const pct = progress.phase === 'complete' ? 100 : Math.round((doneCount / total) * 100);
  const rows = progress.siteStatusList || [];

  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        <Text style={styles.statusLabel} numberOfLines={1}>
          {progress.currentSite || 'Preparando sites...'}
        </Text>
        <Text style={styles.pctText}>{pct}%</Text>
      </View>

      <View style={styles.barBg}>
        <View style={[styles.barFill, { width: `${pct}%` }]} />
      </View>

      <View style={styles.countersRow}>
        <View style={styles.counterPill}>
          <Ionicons name="pricetags" size={12} color={colors.primaryDark} />
          <Text style={styles.counterText}>
            {progress.totalOffersSaved || 0} preços salvos
          </Text>
        </View>
        <View style={[styles.counterPill, { backgroundColor: '#FEF3C7' }]}>
          <Ionicons name="ticket" size={12} color="#B45309" />
          <Text style={[styles.counterText, { color: '#92400E' }]}>
            {progress.totalCouponsSaved || 0} cupons/encartes
          </Text>
        </View>
      </View>

      {rows.length > 0 && (
        <ScrollView style={[styles.list, { maxHeight }]} nestedScrollEnabled>
          {rows.map((s) => (
            <View key={s.id} style={styles.row}>
              <View style={styles.iconSlot}>
                {s.status === 'running' ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : s.status === 'done' ? (
                  <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                ) : s.status === 'empty' ? (
                  <Ionicons name="remove-circle-outline" size={16} color={colors.textTertiary} />
                ) : s.status === 'error' ? (
                  <Ionicons name="alert-circle" size={16} color="#D97706" />
                ) : (
                  <Ionicons name="time-outline" size={15} color={colors.textTertiary} />
                )}
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.siteName} numberOfLines={1}>
                  {s.name}
                </Text>
                {s.status !== 'pending' && (
                  <Text style={styles.siteSample} numberOfLines={1}>
                    {s.savedCount > 0 ? `+${s.savedCount} salvas • ` : ''}
                    {s.sampleText || (s.status === 'running' ? 'Consultando e salvando...' : '')}
                  </Text>
                )}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 10,
    backgroundColor: colors.primaryTint,
    borderRadius: radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  statusLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  pctText: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.primary,
  },
  barBg: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D1FAE5',
    overflow: 'hidden',
    marginBottom: 8,
  },
  barFill: {
    height: 6,
    backgroundColor: colors.primary,
    borderRadius: 3,
  },
  countersRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  counterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  counterText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  list: {
    borderTopWidth: 1,
    borderTopColor: colors.primarySoft,
    paddingTop: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  iconSlot: {
    width: 18,
    alignItems: 'center',
  },
  rowBody: {
    flex: 1,
  },
  siteName: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  siteSample: {
    fontSize: 11,
    color: colors.textSecondary,
  },
});
