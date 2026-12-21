import React, { useState } from 'react';
import { View, Image, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const CATEGORY_VISUALS = {
  3: { icon: 'paw', color: '#B45309', bg: '#FEF3C7' }, // Animais
  9: { icon: 'wine', color: '#0284C7', bg: '#E0F2FE' }, // Bebidas
  12: { icon: 'restaurant', color: '#DC2626', bg: '#FEE2E2' }, // Carnes & Peixes
  26: { icon: 'snow', color: '#2563EB', bg: '#DBEAFE' }, // Congelados
  34: { icon: 'ice-cream', color: '#DB2777', bg: '#FCE7F3' }, // Doces & Biscoitos
  41: { icon: 'cafe', color: '#CA8A04', bg: '#FEF9C3' }, // Frios & Laticínios
  47: { icon: 'sparkles', color: '#7C3AED', bg: '#EDE9FE' }, // Higiene & Beleza
  59: { icon: 'leaf', color: '#16A34A', bg: '#DCFCE7' }, // Hortifruti
  68: { icon: 'water', color: '#0891B2', bg: '#CFFAFE' }, // Limpeza
  75: { icon: 'basket', color: '#15803D', bg: '#DCFCE7' }, // Mercearia
  94: { icon: 'nutrition', color: '#D97706', bg: '#FFEDD5' }, // Padaria
  101: { icon: 'home', color: '#475569', bg: '#E2E8F0' }, // Utilidades & Bazar
};

export default function ProductIcon({ topCategoryId = 75, size = 46, imageUrl = null }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const vis = CATEGORY_VISUALS[topCategoryId] || CATEGORY_VISUALS[75];
  const radiusVal = Math.round(size * 0.26);
  const showImage = Boolean(imageUrl && failedUrl !== imageUrl);

  if (showImage) {
    return (
      <View
        style={[
          styles.imageBox,
          {
            width: size,
            height: size,
            borderRadius: radiusVal,
          },
        ]}
      >
        <Image
          source={{ uri: imageUrl }}
          style={{ width: size - 4, height: size - 4, borderRadius: Math.max(4, radiusVal - 2) }}
          resizeMode="contain"
          onError={() => setFailedUrl(imageUrl)}
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.box,
        {
          width: size,
          height: size,
          borderRadius: radiusVal,
          backgroundColor: vis.bg,
        },
      ]}
    >
      <Ionicons name={vis.icon} size={Math.round(size * 0.52)} color={vis.color} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageBox: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
});
