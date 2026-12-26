import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  Share,
  Linking,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import {
  FLYER_RETAILERS,
  getProvidersForLocation,
  scrapeCustomRetailUrl,
  scrapeRegionalDealsBatch,
  scrapeRetailPricesForProduct,
} from '../services/scraperService';
import { LocalCacheManager } from '../services/sefazBaService';
import {
  detectUserLocationGPS,
  discoverNearbySupermarkets,
  lookupLocationByCEP,
} from '../services/locationService';
import { STORE_GROUPS } from '../data/seedData';
import { exportBackupJsonFile } from '../services/excelExportService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import ScrapeProgressCard from '../components/ScrapeProgressCard';

export default function MoreScreen({ navigation }) {
  const { state } = useAppDatabase();
  const insets = useSafeAreaInsets();
  const modalBottomPad = Math.max(20, insets.bottom + 12);
  const stats = databaseService.getStorageStats();
  const stores = databaseService.getStores();
  const userLoc = state.settings?.userLocation || null;

  const [scraperVisible, setScraperVisible] = useState(false);
  const [scrapeMode, setScrapeMode] = useState('query'); // 'query' | 'url'
  const [scrapeInput, setScrapeInput] = useState('Coca-Cola 2L');
  const [scrapeUrl, setScrapeUrl] = useState('https://www.atacadao.com.br/');
  const [scraping, setScraping] = useState(false);
  const [scrapeLog, setScrapeLog] = useState('');
  const [scrapeProgress, setScrapeProgress] = useState(null);

  const [cepText, setCepText] = useState(userLoc?.postalCode || '');
  const [locLoading, setLocLoading] = useState(false);

  const [newStoreVisible, setNewStoreVisible] = useState(false);
  const [restoreVisible, setRestoreVisible] = useState(false);
  const [restoreJsonText, setRestoreJsonText] = useState('');
  const [invImportVisible, setInvImportVisible] = useState(false);
  const [invImportText, setInvImportText] = useState('');
  const [invImportFileName, setInvImportFileName] = useState('');
  const [invImportBusy, setInvImportBusy] = useState(false);
  const [storeGroup, setStoreGroup] = useState('atakarejo');
  const [branchName, setBranchName] = useState('');
  const [street, setStreet] = useState('');
  const [city, setCity] = useState(userLoc?.city || 'Salvador');
  const [stateUF, setStateUF] = useState(userLoc?.state || 'BA');

  const regionalActive = useMemo(
    () => getProvidersForLocation(userLoc?.state, 6),
    [userLoc?.state]
  );

  const handleGPSDetect = async () => {
    setLocLoading(true);
    const res = await detectUserLocationGPS();
    if (res.ok && res.location) {
      await databaseService.updateUserLocation(res.location);
      const disc = await discoverNearbySupermarkets(res.location);
      let added = 0;
      if (disc.ok) added = await databaseService.upsertDiscoveredStores(disc.stores);
      Alert.alert(
        'Localização Atualizada',
        `${res.location.city} - ${res.location.state}${
          added > 0 ? `\n+${added} mercados locais adicionados!` : ''
        }`
      );
    } else {
      Alert.alert('GPS', res.error || 'Não foi possível obter GPS. Informe seu CEP abaixo.');
    }
    setLocLoading(false);
  };

  const handleCEPSave = async () => {
    setLocLoading(true);
    const res = await lookupLocationByCEP(cepText);
    if (res.ok && res.location) {
      await databaseService.updateUserLocation(res.location);
      const disc = await discoverNearbySupermarkets(res.location);
      let added = 0;
      if (disc.ok) added = await databaseService.upsertDiscoveredStores(disc.stores);
      Alert.alert(
        'CEP Localizado',
        `${res.location.city} - ${res.location.state}${
          added > 0 ? `\n+${added} mercados locais adicionados!` : ''
        }`
      );
    } else {
      Alert.alert('CEP', res.error || 'CEP não encontrado.');
    }
    setLocLoading(false);
  };

  const handleRunScrape = async () => {
    setScraping(true);
    setScrapeLog('');
    setScrapeProgress(null);
    if (scrapeMode === 'query') {
      const res = await scrapeRetailPricesForProduct({
        query: scrapeInput,
        userLocation: userLoc,
        onProgress: setScrapeProgress,
      });
      if (res.ok) {
        setScrapeLog(
          `Raspagem Site-a-Site OK (${res.locationLabel})! ${res.totalSaved} preços${res.totalCouponsSaved ? ` e ${res.totalCouponsSaved} encartes` : ''} salvos offline:\n• ${res.logs.join('\n• ')}`
        );
      } else {
        setScrapeLog(
          `Sem resposta online agora:\n• ${res.logs.join('\n• ')}`
        );
      }
    } else {
      const res = await scrapeCustomRetailUrl(scrapeUrl, null, stores[0]?.id || 1);
      if (res.ok) {
        setScrapeLog(
          `Extraído de ${scrapeUrl}:\n• Produto: ${res.extracted.title}\n• Preço: R$ ${res.extracted.price.toFixed(2)}\n• Parser: ${res.extracted.parser}`
        );
      } else {
        setScrapeLog(res.error || 'Erro ao raspar URL.');
      }
    }
    setScraping(false);
  };

  const handleBatchRegional = async () => {
    setScraping(true);
    setScrapeLog('');
    setScrapeProgress(null);
    const res = await scrapeRegionalDealsBatch({
      userLocation: userLoc,
      onProgress: setScrapeProgress,
    });
    if (res.ok) {
      setScrapeLog(
        `Promoções & Cupons salvos (${res.locationLabel})! ${res.totalSaved} preços + ${res.totalCouponsSaved || 0} cupons/encartes:\n• ${res.logs.join('\n• ')}`
      );
    } else {
      setScrapeLog(`Sem conexão agora. Redes configuradas: ${res.providersUsed.join(', ')}`);
    }
    setScraping(false);
  };

  const handleCreateStore = async () => {
    if (!branchName.trim()) {
      Alert.alert('Informe a filial', 'Digite o nome do bairro ou filial da loja.');
      return;
    }
    await databaseService.addStore({
      groupId: storeGroup,
      branchName,
      street,
      city,
      state: stateUF,
      distanceMeters: 450,
    });
    setBranchName('');
    setStreet('');
    setNewStoreVisible(false);
    Alert.alert('Loja Cadastrada', 'Supermercado salvo no banco offline!');
  };

  const handleExportBackup = async () => {
    const json = databaseService.exportBackupJSON();
    try {
      const res = await exportBackupJsonFile(json);
      if (res?.ok) {
        Alert.alert('Backup Exportado', `Arquivo "${res.filename}" gerado com todos os seus dados!`);
        return;
      }
    } catch (e) {}
    try {
      await Clipboard.setStringAsync(json);
    } catch (e) {}
    Alert.alert('Backup Copiado', 'JSON completo do banco offline copiado para a área de transferência.');
  };

  const handleResetSeed = () => {
    Alert.alert(
      'Restaurar Dados de Exemplo',
      'Isso restaura lojas, ofertas e listas de exemplo no aplicativo. Continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Restaurar',
          style: 'destructive',
          onPress: () => databaseService.resetToDefaultSeed(),
        },
      ]
    );
  };

  const handleImportBackup = async () => {
    if (!restoreJsonText.trim()) {
      Alert.alert('Cole o JSON', 'Cole o conteúdo do backup JSON exportado anteriormente.');
      return;
    }
    const res = await databaseService.importBackupJSON(restoreJsonText.trim());
    if (res.ok) {
      setRestoreVisible(false);
      setRestoreJsonText('');
      Alert.alert(
        'Backup Restaurado',
        `Dados importados: ${res.counts.inventory} itens no estoque, ${res.counts.invoices} notas e ${res.counts.prices} preços.`
      );
    } else {
      Alert.alert('Backup Inválido', res.error || 'Não foi possível restaurar.');
    }
  };

  const applySmartInventoryJson = async (rawContent, sourceLabel = '') => {
    const trimmed = String(rawContent || '').trim();
    if (!trimmed) {
      Alert.alert('JSON vazio', 'Escolha um arquivo .json ou cole o conteúdo do estoque.');
      return;
    }
    setInvImportBusy(true);
    try {
      const res = await databaseService.importInventoryJsonSmart(trimmed);
      if (!res.ok) {
        Alert.alert('JSON Inválido', res.error || 'Não foi possível ler os produtos do JSON.');
        return;
      }
      setInvImportVisible(false);
      setInvImportText('');
      setInvImportFileName('');
      const lines = [];
      if (sourceLabel) lines.push(`Arquivo: ${sourceLabel}`);
      lines.push(`• ${res.added} produto(s) novo(s) adicionado(s)`);
      lines.push(`• ${res.updated} produto(s) existente(s) atualizado(s) (valores e descrição)`);
      if (res.unchanged > 0) {
        lines.push(`• ${res.unchanged} já estava(m) igual(is) (sem duplicar)`);
      }
      lines.push(`\nTotal atual no estoque: ${res.total} produto(s).`);
      Alert.alert('Estoque Importado', lines.join('\n'));
    } catch (e) {
      Alert.alert('Erro na Importação', e?.message || 'Não foi possível importar o JSON do estoque.');
    } finally {
      setInvImportBusy(false);
    }
  };

  const handlePickInventoryJsonFile = async () => {
    setInvImportBusy(true);
    try {
      const DocumentPicker = require('expo-document-picker');
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked?.canceled || !picked?.assets?.length) return;
      const asset = picked.assets[0];
      let content = '';
      if (Platform.OS === 'web') {
        if (asset.file && typeof asset.file.text === 'function') {
          content = await asset.file.text();
        } else if (asset.uri) {
          const resp = await fetch(asset.uri);
          content = await resp.text();
        }
      } else {
        const FileSystem = require('expo-file-system');
        content = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType?.UTF8 || 'utf8',
        });
      }
      if (!content || !content.trim()) {
        Alert.alert('Arquivo vazio', 'O arquivo selecionado não possui conteúdo.');
        return;
      }
      setInvImportFileName(asset.name || 'estoque.json');
      setInvImportText(content);
      await applySmartInventoryJson(content, asset.name || 'estoque.json');
    } catch (e) {
      Alert.alert(
        'Não foi possível abrir o arquivo',
        e?.message || 'Tente colar o conteúdo JSON diretamente no campo abaixo.'
      );
    } finally {
      setInvImportBusy(false);
    }
  };

  const handlePasteInventoryClipboard = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      if (!clip || !clip.trim()) {
        Alert.alert('Área de transferência vazia', 'Copie um JSON de estoque antes de colar.');
        return;
      }
      setInvImportText(clip);
      setInvImportFileName('');
    } catch (e) {
      Alert.alert('Erro ao colar', 'Não foi possível ler a área de transferência.');
    }
  };

  const handleClearSefazCache = async () => {
    await LocalCacheManager.clearAll();
    Alert.alert('Preços Atualizados', 'Cache de preços limpo. Novas buscas consultarão os valores mais recentes.');
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Configurações & Sobre</Text>
        <Text style={styles.headerSub}>
          BoaLista v2.6.10 • {userLoc?.city ? `${userLoc.city} - ${userLoc.state}` : 'Comparador Regional'}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Cartão de Localização Real do Usuário */}
        <View style={styles.statsCard}>
          <View style={styles.statsHeader}>
            <Ionicons name="location" size={20} color={colors.primary} />
            <Text style={styles.statsTitle}>Minha Localização (GPS / CEP)</Text>
          </View>
          <Text style={styles.locSummary}>
            {userLoc?.city
              ? `${userLoc.city} - ${userLoc.state}${
                  userLoc.neighborhood ? ` (${userLoc.neighborhood})` : ''
                }${userLoc.postalCode ? ` • CEP ${userLoc.postalCode}` : ''}`
              : 'Defina sua cidade para ver ofertas e mercados próximos'}
          </Text>

          <TouchableOpacity
            style={styles.gpsActionBtn}
            disabled={locLoading}
            onPress={handleGPSDetect}
          >
            {locLoading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <>
                <Ionicons name="locate" size={16} color={colors.white} />
                <Text style={styles.gpsActionText}>Detectar Cidade & Mercados pelo GPS</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={styles.cepRow}>
            <TextInput
              style={styles.cepInput}
              placeholder="Ou digite seu CEP (8 dígitos)"
              keyboardType="number-pad"
              maxLength={9}
              value={cepText}
              onChangeText={setCepText}
            />
            <TouchableOpacity style={styles.cepBtn} disabled={locLoading} onPress={handleCEPSave}>
              <Text style={styles.cepBtnText}>Aplicar CEP</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Resumo Pessoal do Usuário */}
        <View style={styles.statsCard}>
          <View style={styles.statsHeader}>
            <Ionicons name="bar-chart" size={20} color={colors.primary} />
            <Text style={styles.statsTitle}>Meus Dados no App</Text>
          </View>

          <View style={styles.statsGrid}>
            <TouchableOpacity style={styles.statBox} onPress={() => navigation.navigate('EstoqueTab')}>
              <Text style={styles.statNum}>{stats.inventoryCount || 0}</Text>
              <Text style={styles.statLabel}>Estoque</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.statBox} onPress={() => navigation.navigate('NotasTab')}>
              <Text style={styles.statNum}>{stats.invoicesCount || 0}</Text>
              <Text style={styles.statLabel}>Notas</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.statBox} onPress={() => navigation.navigate('SelectStore', {})}>
              <Text style={styles.statNum}>{stats.storesCount}</Text>
              <Text style={styles.statLabel}>Mercados</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.statBox} onPress={() => navigation.navigate('OfertasTab')}>
              <Text style={styles.statNum}>{stats.pricesCount}</Text>
              <Text style={styles.statLabel}>Ofertas</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Encartes & Supermercados */}
        <View style={styles.statsCard}>
          <View style={styles.statsHeader}>
            <Ionicons name="storefront" size={20} color={colors.blue} />
            <Text style={styles.statsTitle}>Supermercados & Encartes</Text>
          </View>
          <Text style={styles.retailSub}>
            Principais redes na sua região ({userLoc?.city || 'Salvador'} - {userLoc?.state || 'BA'}): Assaí, Atakarejo, Atacadão, Total Atacado, GBarbosa, Hiperideal e mercados locais.
          </Text>
          <View style={styles.flyerWrap}>
            {FLYER_RETAILERS.map((fl) => (
              <TouchableOpacity
                key={fl.id}
                style={styles.flyerPill}
                onPress={() => Linking.openURL(fl.url).catch(() => {})}
              >
                <Text style={styles.flyerPillText}>Encarte {fl.name}</Text>
                <Ionicons name="open-outline" size={12} color={colors.primaryDark} />
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Menu Principal */}
        <View style={styles.menuCard}>
          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate('EstoqueTab')}
          >
            <View style={[styles.menuIcon, { backgroundColor: '#D1FAE5' }]}>
              <Ionicons name="cube" size={20} color="#047857" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>
                Meu Estoque ({stats.inventoryCount || 0})
              </Text>
              <Text style={styles.menuSub}>
                Gerenciar itens, leitor de código de barras e exportação
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate('NotasTab')}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="receipt" size={20} color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>
                Minhas Notas Fiscais ({stats.invoicesCount || 0})
              </Text>
              <Text style={styles.menuSub}>
                Leitor QR Code/barras e planilhas em Excel (.xlsx)
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate('CatalogBrowser')}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="grid" size={20} color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Catálogo de Produtos</Text>
              <Text style={styles.menuSub}>
                Pesquisar itens por categoria e comparar preços
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => setScraperVisible(true)}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.blueLight }]}>
              <Ionicons name="cloud-download" size={20} color={colors.blue} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Atualizar Preços da Região</Text>
              <Text style={styles.menuSub}>
                Buscar ofertas atualizadas dos mercados próximos
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => setNewStoreVisible(true)}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.accentLight }]}>
              <Ionicons name="storefront" size={20} color={colors.accentDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Cadastrar Supermercado</Text>
              <Text style={styles.menuSub}>
                Adicione um mercado ou mercadinho do seu bairro
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
            onPress={() => navigation.navigate('SelectStore', {})}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="location" size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Mercados Próximos ({stores.length})</Text>
              <Text style={styles.menuSub}>
                Ver endereços, distâncias e rotas no Waze / Maps
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>

        {/* Configurações, Backup & Sobre */}
        <View style={styles.menuCard}>
          <TouchableOpacity style={styles.menuRow} onPress={handleExportBackup}>
            <View style={[styles.menuIcon, { backgroundColor: colors.grayBackground }]}>
              <Ionicons name="download-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Exportar Backup dos Dados</Text>
              <Text style={styles.menuSub}>Salvar cópia de estoque, notas e listas</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => {
              setInvImportFileName('');
              setInvImportVisible(true);
            }}
          >
            <View style={[styles.menuIcon, { backgroundColor: '#EDE9FE' }]}>
              <Ionicons name="code-slash-outline" size={20} color="#6D28D9" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Importar Estoque em JSON</Text>
              <Text style={styles.menuSub}>
                Compara com a lista atual: atualiza valores e descrição sem duplicar
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuRow} onPress={() => setRestoreVisible(true)}>
            <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="cloud-upload-outline" size={20} color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Restaurar Backup</Text>
              <Text style={styles.menuSub}>Recuperar cópia salva anteriormente</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuRow} onPress={handleClearSefazCache}>
            <View style={[styles.menuIcon, { backgroundColor: '#D1FAE5' }]}>
              <Ionicons name="refresh-circle-outline" size={20} color="#047857" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Atualizar Cache de Preços</Text>
              <Text style={styles.menuSub}>Limpa consultas antigas para buscar preços novos</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate('LegalViewer', { doc: 'disclaimer' })}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.grayBackground }]}>
              <Ionicons name="document-text-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Termos de Uso</Text>
              <Text style={styles.menuSub}>Informações sobre o uso do aplicativo</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuRow}
            onPress={() => navigation.navigate('LegalViewer', { doc: 'privacy' })}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.grayBackground }]}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Política de Privacidade</Text>
              <Text style={styles.menuSub}>Como câmera e localização são usadas no aparelho</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </TouchableOpacity>

          <TouchableOpacity style={[styles.menuRow, { borderBottomWidth: 0 }]} onPress={handleResetSeed}>
            <View style={[styles.menuIcon, { backgroundColor: colors.redLight }]}>
              <Ionicons name="refresh" size={20} color={colors.red} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: colors.red }]}>Restaurar Dados de Exemplo</Text>
              <Text style={styles.menuSub}>Reinicia ofertas, listas e compras de exemplo</Text>
            </View>
          </TouchableOpacity>
        </View>

        <View style={styles.aboutFooterCard}>
          <Text style={styles.aboutFooterTitle}>Sobre o BoaLista v2.6.10</Text>
          <Text style={styles.aboutFooterText}>
            Comparador regional de preços de supermercados, listas de compras, estoque e leitura de notas fiscais direto no seu aparelho, sem necessidade de login.
          </Text>
        </View>
      </ScrollView>

      {/* Modal Central de Raspagem */}
      <Modal visible={scraperVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Raspagem Varejista</Text>
              <TouchableOpacity onPress={() => setScraperVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.modeTabs}>
              <TouchableOpacity
                style={[styles.modeTab, scrapeMode === 'query' && styles.modeTabActive]}
                onPress={() => setScrapeMode('query')}
              >
                <Text style={[styles.modeText, scrapeMode === 'query' && { color: colors.white }]}>
                  Por Produto
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeTab, scrapeMode === 'url' && styles.modeTabActive]}
                onPress={() => setScrapeMode('url')}
              >
                <Text style={[styles.modeText, scrapeMode === 'url' && { color: colors.white }]}>
                  Por URL Direta
                </Text>
              </TouchableOpacity>
            </View>

            {scrapeMode === 'query' ? (
              <>
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: colors.primaryDark, marginBottom: 12 }]}
                  disabled={scraping}
                  onPress={handleBatchRegional}
                >
                  <Text style={styles.primaryBtnText}>
                    Raspar Cesta Básica ({userLoc?.city || 'Regional'})
                  </Text>
                </TouchableOpacity>

                <Text style={styles.fieldLabel}>Ou consultar produto específico:</Text>
                <TextInput
                  style={styles.input}
                  value={scrapeInput}
                  onChangeText={setScrapeInput}
                  placeholder="Ex: Café Pilão 500g"
                />
                <Text style={styles.retailersNote}>
                  Redes prioritárias: {regionalActive.map((r) => r.name).join(', ')}.
                </Text>
              </>
            ) : (
              <>
                <Text style={styles.fieldLabel}>Cole a URL da página do produto (JSON-LD / VTEX / OG):</Text>
                <TextInput
                  style={styles.input}
                  value={scrapeUrl}
                  onChangeText={setScrapeUrl}
                  autoCapitalize="none"
                  placeholder="https://www.atacadao.com.br/..."
                />
              </>
            )}

            <TouchableOpacity
              style={styles.primaryBtn}
              disabled={scraping}
              onPress={handleRunScrape}
            >
              {scraping ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.primaryBtnText}>Executar Raspagem Site-a-Site</Text>
              )}
            </TouchableOpacity>

            {scrapeProgress && <ScrapeProgressCard progress={scrapeProgress} maxHeight={180} />}

            {scrapeLog ? (
              <ScrollView style={styles.logBox}>
                <Text style={styles.logText}>{scrapeLog}</Text>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Modal Cadastrar Nova Loja */}
      <Modal visible={newStoreVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Cadastrar Supermercado</Text>
              <TouchableOpacity onPress={() => setNewStoreVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {Object.values(STORE_GROUPS).map((g) => (
                <TouchableOpacity
                  key={g.id}
                  style={[styles.groupChip, storeGroup === g.id && styles.groupChipActive]}
                  onPress={() => setStoreGroup(g.id)}
                >
                  <Text style={[styles.groupChipText, storeGroup === g.id && { color: colors.white }]}>
                    {g.shortName}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TextInput
              style={styles.input}
              placeholder="Filial / Bairro (ex: Iguatemi, Centro)"
              value={branchName}
              onChangeText={setBranchName}
            />
            <TextInput
              style={styles.input}
              placeholder="Endereço (opcional)"
              value={street}
              onChangeText={setStreet}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 2 }]}
                placeholder="Cidade"
                value={city}
                onChangeText={setCity}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="UF"
                maxLength={2}
                value={stateUF}
                onChangeText={setStateUF}
              />
            </View>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleCreateStore}>
              <Text style={styles.primaryBtnText}>Salvar Supermercado</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal Importar Estoque em JSON (compara e atualiza sem duplicar) */}
      <Modal
        visible={invImportVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setInvImportVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { paddingBottom: modalBottomPad }]}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Importar Estoque (JSON)</Text>
              <TouchableOpacity onPress={() => setInvImportVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.importInfoBox}>
                <Ionicons name="git-compare-outline" size={18} color={colors.primaryDark} />
                <Text style={styles.importInfoText}>
                  Se o estoque já tiver itens, o app compara por código de barras (EAN) ou nome: produtos existentes têm apenas os valores e descrição atualizados (sem repetir itens), e produtos novos são adicionados.
                </Text>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { flexDirection: 'row', justifyContent: 'center', gap: 8 }]}
                disabled={invImportBusy}
                onPress={handlePickInventoryJsonFile}
              >
                {invImportBusy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="document-attach-outline" size={18} color={colors.white} />
                    <Text style={styles.primaryBtnText}>Escolher Arquivo .json</Text>
                  </>
                )}
              </TouchableOpacity>

              <View style={styles.orDividerRow}>
                <View style={styles.orDividerLine} />
                <Text style={styles.orDividerText}>ou cole o JSON abaixo</Text>
                <View style={styles.orDividerLine} />
              </View>

              <TouchableOpacity
                style={styles.secondaryOutlineBtn}
                disabled={invImportBusy}
                onPress={handlePasteInventoryClipboard}
              >
                <Ionicons name="clipboard-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.secondaryOutlineBtnText}>Colar da Área de Transferência</Text>
              </TouchableOpacity>

              {invImportFileName ? (
                <Text style={styles.selectedFileHint}>Arquivo carregado: {invImportFileName}</Text>
              ) : null}

              <TextInput
                style={[styles.input, { height: 120, textAlignVertical: 'top' }]}
                multiline
                placeholder='{"schema":"boalista.inventory.v1","items":[...]}'
                placeholderTextColor={colors.textTertiary}
                value={invImportText}
                onChangeText={setInvImportText}
              />

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.primaryDark },
                  (!invImportText.trim() || invImportBusy) && { opacity: 0.55 },
                ]}
                disabled={!invImportText.trim() || invImportBusy}
                onPress={() => applySmartInventoryJson(invImportText, invImportFileName)}
              >
                <Text style={styles.primaryBtnText}>Comparar e Importar Estoque</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal Restaurar Backup JSON */}
      <Modal visible={restoreVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Restaurar Backup JSON</Text>
              <TouchableOpacity onPress={() => setRestoreVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.retailersNote}>
              Cole aqui o texto JSON gerado anteriormente por "Exportar Backup JSON Local":
            </Text>
            <TextInput
              style={[styles.input, { height: 120, textAlignVertical: 'top' }]}
              multiline
              placeholder='{"version":2,"stores":[...]}'
              value={restoreJsonText}
              onChangeText={setRestoreJsonText}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleImportBackup}>
              <Text style={styles.primaryBtnText}>Restaurar Dados Agora</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.grayBackground },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    ...shadows.medium,
  },
  headerTitle: { fontSize: 22, fontWeight: '900', color: colors.white },
  headerSub: { fontSize: 12, color: colors.primarySoft, marginTop: 2 },
  scroll: { padding: 14, paddingBottom: 100 },
  statsCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  statsHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  statsTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary },
  locSummary: { fontSize: 13, fontWeight: '700', color: colors.primaryDark, marginBottom: 10 },
  gpsActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 11,
    borderRadius: radius.md,
    marginBottom: 8,
  },
  gpsActionText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  cepRow: { flexDirection: 'row', gap: 8 },
  cepInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: colors.textPrimary,
  },
  cepBtn: {
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  cepBtnText: { color: colors.white, fontWeight: '800', fontSize: 12 },
  engineBadge: { fontSize: 12, fontWeight: '700', color: colors.primary, marginBottom: 12 },
  statsGrid: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    backgroundColor: colors.primaryTint,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  statNum: { fontSize: 16, fontWeight: '900', color: colors.primaryDark },
  statLabel: { fontSize: 10, fontWeight: '700', color: colors.textSecondary, marginTop: 2 },
  retailSub: { fontSize: 12, color: colors.textSecondary, marginBottom: 10, lineHeight: 18 },
  flyerWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  flyerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  flyerPillText: { fontSize: 11, fontWeight: '800', color: colors.primaryDark },
  menuCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    paddingHorizontal: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  menuSub: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: colors.white, borderRadius: radius.xl, padding: 20, maxHeight: '85%' },
  modalHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: colors.grayBackground,
    borderRadius: radius.md,
    padding: 3,
    marginBottom: 12,
  },
  modeTab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: radius.sm },
  modeTabActive: { backgroundColor: colors.primary },
  modeText: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 10,
    color: colors.textPrimary,
  },
  retailersNote: { fontSize: 11, color: colors.textSecondary, marginBottom: 12, lineHeight: 16 },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  logBox: {
    marginTop: 12,
    maxHeight: 140,
    backgroundColor: colors.primaryTint,
    padding: 12,
    borderRadius: radius.md,
  },
  logText: { fontSize: 12, color: colors.primaryDark, lineHeight: 18 },
  groupChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
    marginRight: 6,
  },
  groupChipActive: { backgroundColor: colors.primary },
  groupChipText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  aboutFooterCard: {
    backgroundColor: colors.primaryTint,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  aboutFooterTitle: { fontSize: 14, fontWeight: '800', color: colors.primaryDark, marginBottom: 4 },
  aboutFooterText: { fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
  importInfoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.primaryTint,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 12,
  },
  importInfoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.primaryDark,
    fontWeight: '600',
  },
  orDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 12,
  },
  orDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.divider,
  },
  orDividerText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  secondaryOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
    paddingVertical: 9,
    borderRadius: radius.md,
    marginBottom: 10,
  },
  secondaryOutlineBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  selectedFileHint: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.primaryDark,
    marginBottom: 6,
  },
});
