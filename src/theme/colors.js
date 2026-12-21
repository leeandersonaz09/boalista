// Paleta de cores "BoaLista Emerald" — identidade verde clássica modernizada
export const colors = {
  // Verde Esmeralda Principal
  primary: '#15803D',
  primaryDark: '#0F5328',
  primaryMid: '#16A34A',
  primaryLight: '#22C55E',
  primarySoft: '#DCFCE7',
  primaryTint: '#F0FDF4',

  // Acentos
  accent: '#F59E0B',
  accentDark: '#B45309',
  accentLight: '#FEF3C7',

  // Comparação de Preços (Screenshot 4)
  lowestPrice: '#16A34A',
  midPrice: '#D97706',
  highPrice: '#DC2626',

  // Origem dos Preços (Screenshot 4)
  sourceDeal: '#DC2626',
  sourceDealBg: '#FEE2E2',
  sourceStore: '#16A34A',
  sourceStoreBg: '#DCFCE7',
  sourceUser: '#B45309',
  sourceUserBg: '#FEF3C7',

  // Semânticas
  green: '#16A34A',
  greenDark: '#15803D',
  greenLight: '#DCFCE7',
  red: '#DC2626',
  redDark: '#991B1B',
  redLight: '#FEE2E2',
  orange: '#D97706',
  orangeLight: '#FEF3C7',
  yellow: '#EAB308',
  yellowBannerText: '#FDE047',
  yellowLight: '#FEF9C3',
  blue: '#2563EB',
  blueLight: '#DBEAFE',

  // Neutros & Superfícies
  white: '#FFFFFF',
  black: '#0F172A',
  gray: '#64748B',
  grayLight: '#E2E8F0',
  grayBackground: '#F4F7F5',
  grayDark: '#334155',
  grayText: '#475569',

  // Texto
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textTertiary: '#94A3B8',

  // Cartões & Bordas
  card: '#FFFFFF',
  cardBorder: '#E2E8F0',
  divider: '#EEF2EF',
  shadow: 'rgba(15, 83, 40, 0.12)',

  // Barra de Abas Inferior
  tabBarBg: '#15803D',
  tabBarDark: '#0F5328',
  tabActive: '#FFFFFF',
  tabInactive: '#BBF7D0',
  scanButtonBorder: '#FFFFFF',
  scanButtonCore: '#22C55E',

  // Promoção
  promo: '#DC2626',
  promoBadge: '#DC2626',
  priceOld: '#94A3B8',
  priceNew: '#16A34A',

  // Status
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  info: '#2563EB',
};

export const gradients = {
  primary: ['#16A34A', '#15803D', '#0F5328'],
  header: ['#16A34A', '#0F5328'],
  scanButton: ['#4ADE80', '#16A34A', '#15803D'],
  promo: ['#EF4444', '#DC2626'],
  gold: ['#FBBF24', '#D97706'],
};

export const shadows = {
  small: {
    shadowColor: '#0F5328',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  medium: {
    shadowColor: '#0F5328',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 5,
  },
  large: {
    shadowColor: '#0F5328',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 10,
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  full: 999,
};

export const typography = {
  display: { fontSize: 32, fontWeight: '800', letterSpacing: -0.5 },
  title1: { fontSize: 26, fontWeight: '800', letterSpacing: -0.3 },
  title2: { fontSize: 21, fontWeight: '700', letterSpacing: -0.2 },
  title3: { fontSize: 18, fontWeight: '700' },
  body: { fontSize: 16, fontWeight: '400' },
  bodySemi: { fontSize: 16, fontWeight: '600' },
  callout: { fontSize: 15, fontWeight: '500' },
  subhead: { fontSize: 14, fontWeight: '500' },
  footnote: { fontSize: 13, fontWeight: '400' },
  caption1: { fontSize: 12, fontWeight: '600' },
  caption2: { fontSize: 11, fontWeight: '500' },
  price: { fontSize: 20, fontWeight: '800' },
  priceLarge: { fontSize: 26, fontWeight: '800' },
};

export default { colors, gradients, shadows, spacing, radius, typography };
