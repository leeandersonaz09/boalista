import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows } from '../theme/colors';

import DealsScreen from '../screens/DealsScreen';
import ShopListsScreen from '../screens/ShopListsScreen';
import ShopListDetailScreen from '../screens/ShopListDetailScreen';
import ScannerScreen from '../screens/ScannerScreen';
import PurchasesScreen from '../screens/PurchasesScreen';
import PurchaseDetailScreen from '../screens/PurchaseDetailScreen';
import SelectStoreScreen from '../screens/SelectStoreScreen';
import ProductDetailScreen from '../screens/ProductDetailScreen';
import MoreScreen from '../screens/MoreScreen';
import InvoicesScreen from '../screens/InvoicesScreen';
import InventoryScreen from '../screens/InventoryScreen';
import CatalogBrowserScreen from '../screens/CatalogBrowserScreen';
import LegalViewerScreen from '../screens/LegalViewerScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function CustomTabBar({ state, descriptors, navigation }) {
  return (
    <View style={styles.tabContainer}>
      {state.routes.map((route, index) => {
        const isFocused = state.index === index;
        const isScan = route.name === 'ScanTab';

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name);
          }
        };

        if (isScan) {
          return (
            <TouchableOpacity
              key={route.key}
              accessibilityRole="button"
              onPress={onPress}
              activeOpacity={0.85}
              style={styles.scanSlot}
            >
              <View style={[styles.scanOuterRing, isFocused && styles.scanOuterRingActive]}>
                <View style={styles.scanInnerCircle}>
                  <Ionicons name="barcode-outline" size={26} color={colors.white} />
                </View>
              </View>
              <Text style={[styles.tabLabel, styles.scanLabel]}>SCAN</Text>
            </TouchableOpacity>
          );
        }

        const iconMap = {
          OfertasTab: isFocused ? 'cash' : 'cash-outline',
          ListasTab: isFocused ? 'document-text' : 'document-text-outline',
          EstoqueTab: isFocused ? 'cube' : 'cube-outline',
          NotasTab: isFocused ? 'receipt' : 'receipt-outline',
          ComprasTab: isFocused ? 'cart' : 'cart-outline',
          MaisTab: isFocused ? 'settings' : 'settings-outline',
        };
        const labelMap = {
          OfertasTab: 'Ofertas',
          ListasTab: 'Listas',
          EstoqueTab: 'Estoque',
          NotasTab: 'Notas',
          ComprasTab: 'Compras',
          MaisTab: 'Sobre',
        };

        return (
          <TouchableOpacity
            key={route.key}
            accessibilityRole="button"
            onPress={onPress}
            activeOpacity={0.8}
            style={[styles.tabBtn, isFocused && styles.tabBtnActive]}
          >
            <Ionicons
              name={iconMap[route.name] || 'ellipse'}
              size={21}
              color={isFocused ? colors.white : colors.tabInactive}
            />
            <Text style={[styles.tabLabel, isFocused && styles.tabLabelActive]}>
              {labelMap[route.name]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function MainTabs() {
  return (
    <Tab.Navigator
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen name="OfertasTab" component={DealsScreen} />
      <Tab.Screen name="ListasTab" component={ShopListsScreen} />
      <Tab.Screen name="EstoqueTab" component={InventoryScreen} />
      <Tab.Screen name="ScanTab" component={ScannerScreen} />
      <Tab.Screen name="NotasTab" component={InvoicesScreen} />
      <Tab.Screen name="ComprasTab" component={PurchasesScreen} />
      <Tab.Screen name="MaisTab" component={MoreScreen} />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="MainTabs" component={MainTabs} />
        <Stack.Screen name="ProductDetail" component={ProductDetailScreen} />
        <Stack.Screen name="ShopListDetail" component={ShopListDetailScreen} />
        <Stack.Screen name="PurchaseDetail" component={PurchaseDetailScreen} />
        <Stack.Screen name="SelectStore" component={SelectStoreScreen} />
        <Stack.Screen name="CatalogBrowser" component={CatalogBrowserScreen} />
        <Stack.Screen name="LegalViewer" component={LegalViewerScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: colors.tabBarBg,
    height: Platform.OS === 'ios' ? 76 : 64,
    paddingBottom: Platform.OS === 'ios' ? 14 : 6,
    paddingTop: 4,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: colors.primaryDark,
    ...shadows.large,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    paddingHorizontal: 1,
    borderRadius: 10,
    gap: 2,
  },
  tabBtnActive: {
    backgroundColor: colors.primaryDark,
  },
  tabLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.tabInactive,
  },
  tabLabelActive: {
    color: colors.white,
    fontWeight: '800',
  },
  scanSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -18,
    paddingHorizontal: 2,
  },
  scanOuterRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.primaryDark,
    ...shadows.medium,
  },
  scanOuterRingActive: {
    borderColor: colors.accent,
    transform: [{ scale: 1.05 }],
  },
  scanInnerCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.scanButtonCore,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanLabel: {
    color: colors.white,
    fontWeight: '900',
    marginTop: 2,
    fontSize: 9.5,
  },
});
