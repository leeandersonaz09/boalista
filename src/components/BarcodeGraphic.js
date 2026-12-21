import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { generateVisualBarcodePattern } from '../utils/barcodeCrypto';
import { colors } from '../theme/colors';

export default function BarcodeGraphic({ code, height = 56, barWidth = 1.9, showDigits = true }) {
  const pattern = useMemo(() => generateVisualBarcodePattern(code), [code]);
  if (!code) return null;

  return (
    <View style={styles.wrapper}>
      <View style={[styles.barsRow, { height }]}>
        {pattern.bits.split('').map((bit, idx) => (
          <View
            key={idx}
            style={{
              width: barWidth,
              height: '100%',
              backgroundColor: bit === '1' ? colors.black : 'transparent',
            }}
          />
        ))}
      </View>
      {showDigits && <Text style={styles.digits}>{pattern.displayCode}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  digits: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2.2,
    color: colors.textPrimary,
  },
});
