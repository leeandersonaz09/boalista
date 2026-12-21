import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { STORE_GROUPS } from '../data/seedData';

export default function StoreBadge({ groupId, group, size = 44 }) {
  const g = group || STORE_GROUPS[groupId] || STORE_GROUPS.outras;
  return (
    <View
      style={[
        styles.box,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.24),
          backgroundColor: g.bgColor,
          borderColor: g.color + '33',
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          {
            color: g.color,
            fontSize: g.badge.length > 2 ? Math.round(size * 0.27) : Math.round(size * 0.34),
          },
        ]}
        numberOfLines={1}
      >
        {g.badge}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.2,
  },
  label: {
    fontWeight: '800',
    letterSpacing: -0.3,
  },
});
