import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../theme/colors';

const DOCS = {
  disclaimer: {
    title: 'Termos de Uso — BoaLista',
    paragraphs: [
      'Bem-vindo ao BoaLista! O aplicativo ajuda você a comparar preços de supermercados, gerenciar listas de compras, controlar seu estoque e guardar notas fiscais.',
      'Seus dados (listas, estoque, compras, mercados favoritos e notas fiscais) são salvos com segurança no próprio aparelho, sem necessidade de cadastro ou login.',
      'Os preços exibidos podem variar conforme a disponibilidade e atualizações dos supermercados e portais públicos consultados.',
    ],
  },
  privacy: {
    title: 'Política de Privacidade — BoaLista',
    paragraphs: [
      'O BoaLista funciona diretamente no seu dispositivo sem exigir conta de usuário ou compartilhamento automático de dados pessoais.',
      'Câmera: usada apenas quando você abre o leitor para escanear códigos de barras ou QR Codes de notas fiscais.',
      'Localização (opcional): usada exclusivamente para identificar sua cidade e calcular a distância até os mercados próximos.',
      'Consultas Online: ocorrem somente sob sua ação ao buscar ofertas ou consultar notas fiscais.',
    ],
  },
};

export default function LegalViewerScreen({ route, navigation }) {
  const docKey = route?.params?.doc === 'privacy' ? 'privacy' : 'disclaimer';
  const doc = DOCS[docKey];

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color={colors.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {doc.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.title}>{doc.title}</Text>
          {doc.paragraphs.map((p, idx) => (
            <Text key={idx} style={styles.paragraph}>
              {p}
            </Text>
          ))}
        </View>
      </ScrollView>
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
  headerTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.white },
  content: { padding: 14 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  title: { fontSize: 18, fontWeight: '900', color: colors.primaryDark, marginBottom: 14 },
  paragraph: { fontSize: 14, lineHeight: 22, color: colors.grayDark, marginBottom: 12 },
});
