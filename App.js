import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Font from 'expo-font';
import { databaseService } from './src/services/databaseService';
import { detectUserLocationGPS } from './src/services/locationService';
import AppNavigator from './src/navigation/AppNavigator';
import { colors } from './src/theme/colors';

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      try {
        await Font.loadAsync({
          'Roboto-Regular': require('./assets/fonts/Roboto-Regular.ttf'),
          'Roboto-Bold': require('./assets/fonts/Roboto-Bold.ttf'),
          'EAN-13': require('./assets/fonts/EAN-13.ttf'),
        });
      } catch (e) {
        // segue com fonte do sistema se alguma fonte falhar
      }
      await databaseService.init();
      if (mounted) setReady(true);

      // Detecta localização real em segundo plano se ainda não configurada
      if (!databaseService.getUserLocation()) {
        detectUserLocationGPS()
          .then((res) => {
            if (res.ok && res.location) {
              return databaseService.updateUserLocation(res.location);
            }
            return null;
          })
          .catch(() => {});
      }
    }
    bootstrap();
    return () => {
      mounted = false;
    };
  }, []);

  if (!ready) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={colors.white} />
        <Text style={styles.splashBrand}>BoaLista</Text>
        <Text style={styles.splashSub}>Carregando 28.231 produtos offline...</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" backgroundColor={colors.primaryDark} />
      <AppNavigator />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  splashBrand: {
    fontSize: 32,
    fontWeight: '900',
    color: colors.white,
    letterSpacing: -0.5,
  },
  splashSub: {
    fontSize: 13,
    color: colors.primarySoft,
    fontWeight: '600',
  },
});
