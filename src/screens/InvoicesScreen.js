import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  ScrollView,
  Alert,
  Platform,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { WebView } from 'react-native-webview';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import {
  formatAccessKey,
  fetchAndEnrichInvoice,
  enrichInvoiceWithSefazAndCatalog,
  parseSefazNfceHtml,
} from '../services/invoiceService';
import {
  exportInvoicesToExcelFile,
  exportInvoicesToCsvFile,
  exportInvoicesToHtmlFile,
} from '../services/excelExportService';
import { inferStoreGroupId } from '../services/locationService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import StoreBadge from '../components/StoreBadge';

const CATEGORIES = ['Todas', 'Supermercado', 'Atacarejo', 'Farmácia', 'Combustível', 'Outros'];
const PAYMENTS = ['Pix', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro', 'Vale Alimentação'];
const MODELS = ['NFC-e', 'NF-e', 'CF-e SAT'];

function statusBadgeMeta(status) {
  if (status === 'sefaz_ok') {
    return { label: 'SEFAZ Completa', bg: '#DCFCE7', fg: '#15803D' };
  }
  if (status === 'cnpj_only') {
    return { label: 'CNPJ + SEFAZ', bg: '#DBEAFE', fg: '#1D4ED8' };
  }
  if (status === 'sefaz_captcha') {
    return { label: 'SEFAZ c/ CAPTCHA', bg: '#FEF3C7', fg: '#B45309' };
  }
  if (status === 'manual') {
    return { label: 'Manual', bg: '#F1F5F9', fg: '#475569' };
  }
  return { label: 'Chave + Cotação', bg: '#E0F2FE', fg: '#0369A1' };
}

function emptyDraft(userLoc) {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return {
    id: null,
    accessKey: '',
    model: 'NFC-e',
    number: '',
    series: '1',
    storeName: '',
    cnpj: '',
    groupId: 'outras',
    city: userLoc?.city || 'Salvador',
    state: userLoc?.state || 'BA',
    issueDate: `${dd}/${mm}/${now.getFullYear()}`,
    issueTime: `${hh}:${min}`,
    totalStr: '',
    discountStr: '',
    itemsCountStr: '0',
    paymentMethod: 'Pix',
    category: 'Supermercado',
    items: [],
    qrUrl: '',
    notes: '',
    sourceStatus: 'manual',
  };
}

function draftFromInvoice(inv) {
  return {
    id: inv.id || null,
    accessKey: inv.accessKey || '',
    model: inv.model || 'NFC-e',
    number: inv.number || '',
    series: inv.series || '1',
    storeName: inv.storeName || '',
    cnpj: inv.cnpj || '',
    groupId: inv.groupId || 'outras',
    city: inv.city || '',
    state: inv.state || '',
    issueDate: inv.issueDate || '',
    issueTime: inv.issueTime || '',
    totalStr: inv.totalValue > 0 ? String(Number(inv.totalValue).toFixed(2)).replace('.', ',') : '',
    discountStr: inv.discountValue > 0 ? String(Number(inv.discountValue).toFixed(2)).replace('.', ',') : '',
    itemsCountStr: String(inv.itemsCount || (Array.isArray(inv.items) ? inv.items.length : 0)),
    paymentMethod: inv.paymentMethod || 'Não informado',
    category: inv.category || 'Supermercado',
    items: Array.isArray(inv.items) ? inv.items : [],
    qrUrl: inv.qrUrl || '',
    notes: inv.notes || '',
    sourceStatus: inv.sourceStatus || 'manual',
  };
}

function parseMoneyInput(str) {
  const clean = String(str || '').replace(/[^\d.,]/g, '').trim();
  if (!clean) return 0;
  const normalized = clean.includes(',') && clean.includes('.')
    ? clean.replace(/\./g, '').replace(',', '.')
    : clean.includes(',')
      ? clean.replace(',', '.')
      : clean;
  const n = Number(normalized);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

export default function InvoicesScreen() {
  const { state } = useAppDatabase();
  const userLoc = state.settings?.userLocation || null;

  const [query, setQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('Todas');

  const [scannerVisible, setScannerVisible] = useState(false);
  const [scannerMode, setScannerMode] = useState(Platform.OS === 'web' ? 'paste' : 'camera');
  const [torch, setTorch] = useState(false);
  const [scanLock, setScanLock] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [pastedCode, setPastedCode] = useState('');
  const [permission, requestPermission] = useCameraPermissions();

  const [formVisible, setFormVisible] = useState(false);
  const [draft, setDraft] = useState(() => emptyDraft(userLoc));
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemPrice, setNewItemPrice] = useState('');

  const [detailInvoice, setDetailInvoice] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exportScope, setExportScope] = useState('all'); // 'all' | 'filtered'
  const [refillingDraft, setRefillingDraft] = useState(false);

  // Prioridade para QR Code ao escanear câmera + extrator WebView oculto
  const qrBufferTimerRef = useRef(null);
  const [hiddenWebUrl, setHiddenWebUrl] = useState(null);
  const webExtractResolverRef = useRef(null);
  const hiddenWebTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (qrBufferTimerRef.current) clearTimeout(qrBufferTimerRef.current);
      if (hiddenWebTimerRef.current) clearTimeout(hiddenWebTimerRef.current);
    };
  }, []);

  const allInvoices = Array.isArray(state.invoices) ? state.invoices : [];
  const summary = useMemo(
    () =>
      databaseService.getInvoices({
        query,
        monthFilter,
        categoryFilter,
      }),
    [state.invoices, query, monthFilter, categoryFilter]
  );
  const hasActiveFilter = allInvoices.length > 0 && summary.list.length !== allInvoices.length;

  const extractSefazHtmlViaWebView = (url) => {
    if (!url || Platform.OS === 'web') return Promise.resolve(null);
    return new Promise((resolve) => {
      if (hiddenWebTimerRef.current) clearTimeout(hiddenWebTimerRef.current);
      webExtractResolverRef.current = resolve;
      setHiddenWebUrl(
        url.replace(/^https:\/\/(h?nfe\.sefaz\.ba\.gov\.br)/i, 'http://$1')
      );
      hiddenWebTimerRef.current = setTimeout(() => {
        if (webExtractResolverRef.current) {
          const fn = webExtractResolverRef.current;
          webExtractResolverRef.current = null;
          setHiddenWebUrl(null);
          fn(null);
        }
      }, 5500);
    });
  };

  const openScanner = async () => {
    if (qrBufferTimerRef.current) {
      clearTimeout(qrBufferTimerRef.current);
      qrBufferTimerRef.current = null;
    }
    setScanLock(false);
    setEnriching(false);
    setPastedCode('');
    setScannerMode(Platform.OS === 'web' ? 'paste' : 'camera');
    setScannerVisible(true);
    if (Platform.OS !== 'web' && permission && !permission.granted) {
      await requestPermission().catch(() => {});
    }
  };

  const processScannedOrPasted = async (rawData) => {
    if (!rawData || enriching) return;
    if (qrBufferTimerRef.current) {
      clearTimeout(qrBufferTimerRef.current);
      qrBufferTimerRef.current = null;
    }
    setScanLock(true);
    setEnriching(true);
    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {}

    const res = await fetchAndEnrichInvoice(rawData, userLoc, databaseService.getState());
    if (!res.ok) {
      setEnriching(false);
      setScanLock(false);
      Alert.alert(
        'Código não reconhecido',
        `${res.error}\n\nVocê pode tentar outro QR Code/código de barras de 44 dígitos ou preencher manualmente.`
      );
      return;
    }

    let finalInv = res.invoice;
    // Se há QR URL e o fetch direto não trouxe os itens da SEFAZ no aparelho, usa WebView oculto
    if (res.needsWebViewFallback && finalInv.qrUrl && Platform.OS !== 'web') {
      try {
        const html = await extractSefazHtmlViaWebView(finalInv.qrUrl);
        if (html) {
          const parsedDom = parseSefazNfceHtml(html);
          if (parsedDom.ok && (parsedDom.items?.length > 0 || parsedDom.totalValue > 0)) {
            finalInv = {
              ...finalInv,
              storeName: parsedDom.storeName || finalInv.storeName,
              cnpj: parsedDom.cnpj ? finalInv.cnpj : finalInv.cnpj,
              issueDate: parsedDom.issueDate || finalInv.issueDate,
              issueTime: parsedDom.issueTime || finalInv.issueTime,
              totalValue: parsedDom.totalValue ?? finalInv.totalValue,
              subtotalValue: parsedDom.subtotalValue ?? finalInv.subtotalValue,
              discountValue: parsedDom.discountValue ?? finalInv.discountValue,
              paymentMethod: parsedDom.paymentMethod || finalInv.paymentMethod,
              items: parsedDom.items?.length > 0 ? parsedDom.items : finalInv.items,
              itemsCount:
                parsedDom.items?.length > 0
                  ? parsedDom.items.length
                  : parsedDom.itemsCount || finalInv.itemsCount,
              notes: '',
              sourceStatus: 'sefaz_ok',
            };
          }
        }
      } catch (e) {
        // segue com os dados já enriquecidos
      }
    }

    setEnriching(false);
    setScannerVisible(false);
    setDraft(draftFromInvoice(finalInv));
    setFormVisible(true);
  };

  const handleCameraScanned = ({ type, data }) => {
    if (scanLock || enriching) return;
    const isQrCode =
      type === 'qr' ||
      /^https?:\/\//i.test(String(data)) ||
      String(data).includes('?p=') ||
      String(data).includes('|');
    if (isQrCode) {
      if (qrBufferTimerRef.current) {
        clearTimeout(qrBufferTimerRef.current);
        qrBufferTimerRef.current = null;
      }
      processScannedOrPasted(data);
      return;
    }
    // Se leu primeiro o código de barras 1D de 44 dígitos, aguarda 900ms pelo QR Code antes de travar
    if (!qrBufferTimerRef.current) {
      qrBufferTimerRef.current = setTimeout(() => {
        qrBufferTimerRef.current = null;
        processScannedOrPasted(data);
      }, 900);
    }
  };

  const handleRefillDraftData = async (sourceObj = null) => {
    const cur = sourceObj || draft;
    setRefillingDraft(true);
    try {
      const codeOrUrl = cur.qrUrl || cur.accessKey;
      let nextInv = null;
      if (codeOrUrl) {
        const res = await fetchAndEnrichInvoice(codeOrUrl, userLoc, databaseService.getState());
        if (res.ok) {
          nextInv = res.invoice;
        }
      }
      if (!nextInv) {
        nextInv = await enrichInvoiceWithSefazAndCatalog(
          {
            ...cur,
            totalValue: parseMoneyInput(cur.totalStr),
            discountValue: parseMoneyInput(cur.discountStr),
            itemsCount: parseInt(cur.itemsCountStr, 10) || (cur.items?.length || 0),
          },
          userLoc,
          databaseService.getState()
        );
      }
      setDraft((prev) => ({
        ...draftFromInvoice({
          ...nextInv,
          id: prev.id || cur.id || null,
          storeName: prev.storeName || nextInv.storeName,
        }),
      }));
    } catch (e) {
      Alert.alert('Recarregar', 'Não foi possível atualizar os dados da nota no momento.');
    } finally {
      setRefillingDraft(false);
    }
  };

  const openManualForm = () => {
    setDraft(emptyDraft(userLoc));
    setNewItemName('');
    setNewItemPrice('');
    setFormVisible(true);
  };

  const handleAddDraftItem = () => {
    const name = newItemName.trim();
    if (!name) return;
    const qty = parseMoneyInput(newItemQty) || 1;
    const unitPrice = parseMoneyInput(newItemPrice);
    const total = Number((qty * unitPrice).toFixed(2));
    const nextItems = [
      ...(draft.items || []),
      { name, code: '', qty, unit: 'UN', unitPrice, total },
    ];
    const sumTotal = nextItems.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
    setDraft((prev) => ({
      ...prev,
      items: nextItems,
      itemsCountStr: String(nextItems.length),
      totalStr:
        !prev.totalStr && sumTotal > 0 ? sumTotal.toFixed(2).replace('.', ',') : prev.totalStr,
    }));
    setNewItemName('');
    setNewItemQty('1');
    setNewItemPrice('');
  };

  const handleSaveDraft = async () => {
    const storeName = draft.storeName.trim();
    if (!storeName) {
      Alert.alert('Informe a loja', 'Digite o nome do estabelecimento da nota fiscal.');
      return;
    }
    const totalValue = parseMoneyInput(draft.totalStr);
    const discountValue = parseMoneyInput(draft.discountStr);
    const itemsCount = parseInt(draft.itemsCountStr, 10) || (draft.items?.length || 0);
    const groupId = draft.groupId && draft.groupId !== 'outras' ? draft.groupId : inferStoreGroupId(storeName);

    const { record, updated } = await databaseService.saveInvoice({
      ...draft,
      storeName,
      groupId,
      totalValue,
      subtotalValue: Number((totalValue + discountValue).toFixed(2)),
      discountValue,
      itemsCount,
    });

    setFormVisible(false);
    if (detailInvoice && detailInvoice.id === record.id) {
      setDetailInvoice(record);
    }
    Alert.alert(
      updated ? 'Nota Atualizada' : 'Nota Salva na Lista',
      `${record.storeName}\nData: ${record.issueDate} • Total: ${formatCurrencyBRL(record.totalValue)}`
    );
  };

  const resolveExportInvoices = (targetList, scopeOverride = null) => {
    const scope = scopeOverride || exportScope;
    if (scope === 'filtered' && Array.isArray(targetList) && targetList.length > 0) {
      return targetList;
    }
    if (scope === 'all' && allInvoices.length > 0) {
      return allInvoices;
    }
    if (Array.isArray(targetList) && targetList.length > 0) return targetList;
    return allInvoices;
  };

  const runInvoiceExport = async (
    kind,
    targetList = null,
    prefix = 'notas_fiscais_boalista',
    scopeOverride = null
  ) => {
    const listToExport =
      scopeOverride === 'explicit' && Array.isArray(targetList)
        ? targetList
        : resolveExportInvoices(targetList || summary.list, scopeOverride);
    setExportModalVisible(false);
    setExporting(true);
    // Pequeno atraso para garantir fechamento do modal antes do diálogo nativo de compartilhamento Android
    await new Promise((r) => setTimeout(r, 180));
    try {
      const res =
        kind === 'csv'
          ? await exportInvoicesToCsvFile(listToExport, prefix)
          : kind === 'html'
            ? await exportInvoicesToHtmlFile(listToExport, prefix)
            : await exportInvoicesToExcelFile(listToExport, prefix);
      if (!res.ok) {
        Alert.alert('Lista vazia', res.error);
      } else if (Platform.OS === 'web') {
        Alert.alert('Exportado', `Arquivo ${res.filename} baixado com ${res.totalRows} nota(s)!`);
      }
    } catch (e) {
      Alert.alert('Erro ao exportar', e?.message || 'Não foi possível gerar o arquivo.');
    }
    setExporting(false);
  };

  const handleExportExcel = (targetList = summary.list, prefix = 'notas_fiscais_boalista') =>
    runInvoiceExport('xlsx', targetList, prefix, Array.isArray(targetList) && targetList.length === 1 ? 'explicit' : null);

  const handleExportCsv = (targetList = summary.list, prefix = 'notas_fiscais_boalista') =>
    runInvoiceExport('csv', targetList, prefix, Array.isArray(targetList) && targetList.length === 1 ? 'explicit' : null);

  const handleDeleteInvoice = (inv) => {
    Alert.alert(
      'Excluir Nota Fiscal',
      `Deseja remover a nota de "${inv.storeName}" (${formatCurrencyBRL(inv.totalValue)}) da lista?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            await databaseService.deleteInvoice(inv.id);
            setDetailInvoice(null);
          },
        },
      ]
    );
  };

  const renderInvoiceCard = ({ item }) => {
    const st = statusBadgeMeta(item.sourceStatus);
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.85}
        onPress={() => setDetailInvoice(item)}
      >
        <View style={styles.cardTop}>
          <StoreBadge groupId={item.groupId} size={46} />
          <View style={styles.cardBody}>
            <Text style={styles.storeTitle} numberOfLines={1}>
              {item.storeName}
            </Text>
            <Text style={styles.cardMeta} numberOfLines={1}>
              {item.model} {item.number ? `Nº ${item.number}` : ''} • {item.issueDate || 'Sem data'}
              {item.issueTime ? ` às ${item.issueTime.slice(0, 5)}` : ''}
            </Text>
            <View style={styles.badgesRow}>
              <View style={[styles.badgePill, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.fg }]}>{st.label}</Text>
              </View>
              <View style={styles.catPill}>
                <Text style={styles.catPillText}>{item.category || 'Supermercado'}</Text>
              </View>
              {item.itemsCount > 0 && (
                <Text style={styles.itemsCountText}>{item.itemsCount} itens</Text>
              )}
            </View>
          </View>
          <View style={styles.priceCol}>
            <Text style={styles.totalValue}>{formatCurrencyBRL(item.totalValue)}</Text>
            {item.discountValue > 0 && (
              <Text style={styles.discountText}>-{formatCurrencyBRL(item.discountValue)} desc.</Text>
            )}
            <Text style={styles.paymentText} numberOfLines={1}>
              {item.paymentMethod || 'Pix'}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Cabeçalho */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.headerBrand}>Notas Fiscais</Text>
            <Text style={styles.headerSub}>Scanner QR / Barras • Excel (.xlsx) • Offline</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity style={styles.headerActionBtn} onPress={openScanner}>
              <Ionicons name="qr-code-outline" size={16} color={colors.white} />
              <Text style={styles.headerActionText}>Escanear</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.headerActionBtn, { backgroundColor: colors.white }]}
              disabled={exporting}
              onPress={() => {
                setExportScope('all');
                setExportModalVisible(true);
              }}
            >
              <Ionicons name="document-text" size={15} color={colors.primaryDark} />
              <Text style={[styles.headerActionText, { color: colors.primaryDark }]}>Exportar</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar mercado, CNPJ, nº nota, item ou chave..."
            placeholderTextColor={colors.textTertiary}
            value={query}
            onChangeText={setQuery}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Painel Resumo */}
      <View style={styles.summaryCardsRow}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Notas Salvas</Text>
          <Text style={styles.summaryNum}>{summary.count}</Text>
          <Text style={styles.summarySub}>{summary.totalItems} itens</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Total Gasto</Text>
          <Text style={[styles.summaryNum, { color: colors.primaryDark }]}>
            {formatCurrencyBRL(summary.totalSpent)}
          </Text>
          <Text style={styles.summarySub}>
            {monthFilter === 'all' ? 'Todos meses' : monthFilter}
          </Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Descontos</Text>
          <Text style={[styles.summaryNum, { color: colors.sourceDeal }]}>
            {formatCurrencyBRL(summary.totalDiscount)}
          </Text>
          <Text style={styles.summarySub}>economizados</Text>
        </View>
      </View>

      {/* Botões Principais */}
      <View style={styles.ctaBar}>
        <TouchableOpacity style={styles.ctaScanBtn} onPress={openScanner}>
          <Ionicons name="scan" size={18} color={colors.white} />
          <Text style={styles.ctaScanText}>Escanear Nota</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.ctaExcelBtn}
          disabled={exporting}
          onPress={() => {
            setExportScope('all');
            setExportModalVisible(true);
          }}
        >
          {exporting ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Ionicons name="download-outline" size={18} color={colors.white} />
          )}
          <Text style={styles.ctaExcelText}>Exportar Dados</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.ctaManualBtn} onPress={openManualForm}>
          <Ionicons name="add-circle-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.ctaManualText}>Manual</Text>
        </TouchableOpacity>
      </View>

      {/* Filtros de Mês & Categoria */}
      <View style={{ flexShrink: 0 }}>
        {summary.availableMonths.length > 0 && (
          <View style={{ flexShrink: 0 }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.filterStrip}
              contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 5, gap: 8, alignItems: 'center' }}
            >
              <TouchableOpacity
                style={[styles.filterChip, monthFilter === 'all' && styles.filterChipActive]}
                onPress={() => setMonthFilter('all')}
              >
                <Text style={[styles.filterChipText, monthFilter === 'all' && styles.filterChipTextActive]}>
                  Todos os Meses
                </Text>
              </TouchableOpacity>
              {summary.availableMonths.map((mk) => {
                const active = monthFilter === mk;
                return (
                  <TouchableOpacity
                    key={mk}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                    onPress={() => setMonthFilter(active ? 'all' : mk)}
                  >
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {mk}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        <View style={{ flexShrink: 0 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterStrip}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 5, gap: 8, alignItems: 'center' }}
          >
            {CATEGORIES.map((cat) => {
              const active = categoryFilter === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setCategoryFilter(cat)}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {summary.count > 0 && (
              <TouchableOpacity
                style={styles.csvPill}
                onPress={() => handleExportCsv(summary.list)}
              >
                <Ionicons name="document-outline" size={13} color={colors.textSecondary} />
                <Text style={styles.csvPillText}>.CSV</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </View>

      {/* Lista de Notas Fiscais */}
      <FlatList
        data={summary.list}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderInvoiceCard}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="receipt-outline" size={52} color={colors.textTertiary} />
            <Text style={styles.emptyTitle}>Nenhuma nota fiscal salva ainda</Text>
            <Text style={styles.emptySub}>
              Escaneie o QR Code ou código de barras do cupom fiscal (NFC-e / NF-e / SAT) para armazenar os principais dados e exportar sua planilha em Excel (.xlsx).
            </Text>
            <TouchableOpacity style={styles.emptyBtn} onPress={openScanner}>
              <Ionicons name="qr-code" size={18} color={colors.white} />
              <Text style={styles.emptyBtnText}>Escanear Primeira Nota</Text>
            </TouchableOpacity>
          </View>
        }
      />

      {/* Modal 1: Câmera QR / Código de Barras da Nota */}
      <Modal visible={scannerVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Escâner de Nota Fiscal</Text>
              <TouchableOpacity onPress={() => setScannerVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.subTabs}>
              <TouchableOpacity
                style={[styles.subTab, scannerMode === 'camera' && styles.subTabActive]}
                onPress={() => setScannerMode('camera')}
              >
                <Ionicons
                  name="camera"
                  size={15}
                  color={scannerMode === 'camera' ? colors.white : colors.textPrimary}
                />
                <Text style={[styles.subTabText, scannerMode === 'camera' && { color: colors.white }]}>
                  Câmera (QR/Barras)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.subTab, scannerMode === 'paste' && styles.subTabActive]}
                onPress={() => setScannerMode('paste')}
              >
                <Ionicons
                  name="keypad"
                  size={15}
                  color={scannerMode === 'paste' ? colors.white : colors.textPrimary}
                />
                <Text style={[styles.subTabText, scannerMode === 'paste' && { color: colors.white }]}>
                  Chave / Link SEFAZ
                </Text>
              </TouchableOpacity>
            </View>

            {scannerMode === 'camera' ? (
              <View style={styles.camContainer}>
                {!permission?.granted ? (
                  <View style={styles.camPermBox}>
                    <Ionicons name="camera-outline" size={42} color={colors.primary} />
                    <Text style={styles.camPermText}>
                      Autorize a câmera para ler o QR Code ou código de barras da nota fiscal.
                    </Text>
                    <TouchableOpacity style={styles.primaryBtn} onPress={requestPermission}>
                      <Text style={styles.primaryBtnText}>Permitir Câmera</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.camPreview}>
                    <CameraView
                      style={StyleSheet.absoluteFillObject}
                      facing="back"
                      enableTorch={torch}
                      barcodeScannerSettings={{
                        barcodeTypes: ['qr', 'code128', 'ean13', 'itf14', 'pdf417'],
                      }}
                      onBarcodeScanned={scanLock ? undefined : handleCameraScanned}
                    />
                    <View style={styles.camReticleWrap}>
                      <View style={styles.camReticle} />
                      <Text style={styles.camHint}>
                        {enriching
                          ? 'Decodificando nota & consultando SEFAZ/CNPJ...'
                          : 'Aponte para o QR Code ou Código de Barras'}
                      </Text>
                      {enriching && <ActivityIndicator color={colors.white} style={{ marginTop: 8 }} />}
                    </View>
                    <TouchableOpacity
                      style={styles.torchBtn}
                      onPress={() => setTorch((t) => !t)}
                    >
                      <Ionicons name={torch ? 'flash' : 'flash-off'} size={18} color={colors.white} />
                      <Text style={styles.torchText}>{torch ? 'Luz ON' : 'Luz OFF'}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ) : (
              <View>
                <Text style={styles.fieldLabel}>
                  Cole a URL do QR Code da SEFAZ ou a Chave de Acesso (44 dígitos):
                </Text>
                <TextInput
                  style={[styles.input, { minHeight: 84, textAlignVertical: 'top' }]}
                  multiline
                  value={pastedCode}
                  onChangeText={setPastedCode}
                  autoCapitalize="none"
                  placeholder="Ex: https://nfe.sefaz.ba.gov.br/...?p=2926... ou os 44 números da chave"
                  placeholderTextColor={colors.textTertiary}
                />
                <TouchableOpacity
                  style={styles.primaryBtn}
                  disabled={enriching}
                  onPress={() => processScannedOrPasted(pastedCode)}
                >
                  {enriching ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Decodificar Nota Fiscal</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => {
                setScannerVisible(false);
                openManualForm();
              }}
            >
              <Text style={styles.secondaryBtnText}>Ou Preencher Manualmente</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal 2: Conferir / Editar / Salvar Nota Fiscal */}
      <Modal visible={formVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '92%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {draft.id ? 'Editar Nota Fiscal' : 'Conferir e Salvar Nota'}
              </Text>
              <TouchableOpacity onPress={() => setFormVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.statusBanner}>
                <Ionicons name="information-circle" size={16} color={colors.primaryDark} />
                <Text style={styles.statusBannerText}>
                  {draft.sourceStatus === 'sefaz_ok'
                    ? 'Dados e itens extraídos automaticamente do portal SEFAZ.'
                    : draft.sourceStatus === 'sefaz_captcha'
                      ? 'SEFAZ pediu CAPTCHA: loja, itens e valor preenchidos pela chave e SEFAZ-BA.'
                      : draft.sourceStatus === 'cnpj_only'
                        ? 'Loja identificada via CNPJ com itens e cotações SEFAZ-BA.'
                        : draft.sourceStatus === 'offline_key'
                          ? 'Chave decodificada com cotações do mercado. Confira os campos abaixo.'
                          : 'Preencha os dados principais da nota fiscal para guardar e exportar.'}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.refillBtn}
                disabled={refillingDraft}
                onPress={() => handleRefillDraftData(null)}
              >
                {refillingDraft ? (
                  <ActivityIndicator size="small" color={colors.primaryDark} />
                ) : (
                  <Ionicons name="refresh-circle" size={18} color={colors.primaryDark} />
                )}
                <Text style={styles.refillBtnText}>
                  {refillingDraft
                    ? 'Preenchendo dados e itens...'
                    : 'Preencher / Recarregar Dados e Itens da Nota'}
                </Text>
              </TouchableOpacity>

              <Text style={styles.fieldLabel}>Estabelecimento / Mercado *</Text>
              <TextInput
                style={styles.input}
                value={draft.storeName}
                onChangeText={(v) => setDraft((p) => ({ ...p, storeName: v }))}
                placeholder="Ex: Atakarejo Iguatemi / Total Atacado"
              />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Valor Total (R$) *</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="decimal-pad"
                    value={draft.totalStr}
                    onChangeText={(v) => setDraft((p) => ({ ...p, totalStr: v }))}
                    placeholder="Ex: 148,90"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Desconto (R$)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="decimal-pad"
                    value={draft.discountStr}
                    onChangeText={(v) => setDraft((p) => ({ ...p, discountStr: v }))}
                    placeholder="0,00"
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Data (DD/MM/AAAA)</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.issueDate}
                    onChangeText={(v) => setDraft((p) => ({ ...p, issueDate: v }))}
                    placeholder="20/11/2026"
                  />
                </View>
                <View style={{ width: 95 }}>
                  <Text style={styles.fieldLabel}>Hora</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.issueTime}
                    onChangeText={(v) => setDraft((p) => ({ ...p, issueTime: v }))}
                    placeholder="18:30"
                  />
                </View>
                <View style={{ width: 78 }}>
                  <Text style={styles.fieldLabel}>Itens</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="number-pad"
                    value={draft.itemsCountStr}
                    onChangeText={(v) => setDraft((p) => ({ ...p, itemsCountStr: v }))}
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>CNPJ</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.cnpj}
                    onChangeText={(v) => setDraft((p) => ({ ...p, cnpj: v }))}
                    placeholder="00.000.000/0001-00"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Cidade / UF</Text>
                  <View style={styles.row2}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={draft.city}
                      onChangeText={(v) => setDraft((p) => ({ ...p, city: v }))}
                      placeholder="Salvador"
                    />
                    <TextInput
                      style={[styles.input, { width: 52 }]}
                      maxLength={2}
                      autoCapitalize="characters"
                      value={draft.state}
                      onChangeText={(v) => setDraft((p) => ({ ...p, state: v.toUpperCase() }))}
                      placeholder="BA"
                    />
                  </View>
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Nº da Nota</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.number}
                    onChangeText={(v) => setDraft((p) => ({ ...p, number: v }))}
                    placeholder="12345"
                  />
                </View>
                <View style={{ width: 76 }}>
                  <Text style={styles.fieldLabel}>Série</Text>
                  <TextInput
                    style={styles.input}
                    value={draft.series}
                    onChangeText={(v) => setDraft((p) => ({ ...p, series: v }))}
                    placeholder="1"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Modelo</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ alignItems: 'center', paddingVertical: 2 }}
                  >
                    {MODELS.map((md) => (
                      <TouchableOpacity
                        key={md}
                        style={[styles.miniChip, draft.model === md && styles.miniChipActive]}
                        onPress={() => setDraft((p) => ({ ...p, model: md }))}
                      >
                        <Text style={[styles.miniChipText, draft.model === md && { color: colors.white }]}>
                          {md}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              </View>

              <Text style={styles.fieldLabel}>Forma de Pagamento</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {PAYMENTS.map((pm) => (
                  <TouchableOpacity
                    key={pm}
                    style={[styles.miniChip, draft.paymentMethod === pm && styles.miniChipActive]}
                    onPress={() => setDraft((p) => ({ ...p, paymentMethod: pm }))}
                  >
                    <Text style={[styles.miniChipText, draft.paymentMethod === pm && { color: colors.white }]}>
                      {pm}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Categoria</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {CATEGORIES.filter((c) => c !== 'Todas').map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.miniChip, draft.category === cat && styles.miniChipActive]}
                    onPress={() => setDraft((p) => ({ ...p, category: cat }))}
                  >
                    <Text style={[styles.miniChipText, draft.category === cat && { color: colors.white }]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Chave de Acesso (44 dígitos)</Text>
              <TextInput
                style={styles.input}
                value={draft.accessKey}
                onChangeText={(v) => setDraft((p) => ({ ...p, accessKey: v.replace(/\D/g, '').slice(0, 44) }))}
                keyboardType="number-pad"
                placeholder="Opcional no modo manual"
              />

              <Text style={styles.fieldLabel}>Observações</Text>
              <TextInput
                style={styles.input}
                value={draft.notes}
                onChangeText={(v) => setDraft((p) => ({ ...p, notes: v }))}
                placeholder="Ex: Compra da semana / Combustível"
              />

              {/* Itens da Nota */}
              <Text style={styles.fieldLabel}>Itens da Nota ({draft.items?.length || 0})</Text>
              <View style={styles.addItemRow}>
                <TextInput
                  style={[styles.input, { flex: 2, marginBottom: 0 }]}
                  value={newItemName}
                  onChangeText={setNewItemName}
                  placeholder="Produto"
                />
                <TextInput
                  style={[styles.input, { width: 52, marginBottom: 0 }]}
                  value={newItemQty}
                  onChangeText={setNewItemQty}
                  keyboardType="decimal-pad"
                  placeholder="Qtd"
                />
                <TextInput
                  style={[styles.input, { width: 76, marginBottom: 0 }]}
                  value={newItemPrice}
                  onChangeText={setNewItemPrice}
                  keyboardType="decimal-pad"
                  placeholder="R$"
                />
                <TouchableOpacity style={styles.addItemBtn} onPress={handleAddDraftItem}>
                  <Ionicons name="add" size={20} color={colors.white} />
                </TouchableOpacity>
              </View>

              {(draft.items || []).map((it, idx) => (
                <View key={`${idx}_${it.name}`} style={styles.draftItemRow}>
                  <Text style={styles.draftItemText} numberOfLines={1}>
                    {it.qty}x {it.name} — {formatCurrencyBRL(it.total)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      const next = draft.items.filter((_, i) => i !== idx);
                      setDraft((p) => ({ ...p, items: next, itemsCountStr: String(next.length) }));
                    }}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.red} />
                  </TouchableOpacity>
                </View>
              ))}

              <TouchableOpacity
                style={[styles.primaryBtn, { marginTop: 14, marginBottom: 8 }]}
                onPress={handleSaveDraft}
              >
                <Text style={styles.primaryBtnText}>Salvar Nota na Lista</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal 3: Detalhes da Nota Fiscal */}
      <Modal visible={Boolean(detailInvoice)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          {detailInvoice && (
            <View style={[styles.modalCard, { maxHeight: '90%' }]}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {detailInvoice.storeName}
                </Text>
                <TouchableOpacity onPress={() => setDetailInvoice(null)}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.detailTotalBox}>
                  <Text style={styles.detailTotalLabel}>Valor Total da Nota</Text>
                  <Text style={styles.detailTotalValue}>
                    {formatCurrencyBRL(detailInvoice.totalValue)}
                  </Text>
                  {detailInvoice.discountValue > 0 && (
                    <Text style={styles.detailDiscText}>
                      Desconto obtido: {formatCurrencyBRL(detailInvoice.discountValue)}
                    </Text>
                  )}
                </View>

                <View style={styles.detailGrid}>
                  <Text style={styles.detailRow}>
                    <Text style={styles.detailKey}>Data / Hora: </Text>
                    {detailInvoice.issueDate || '--'} {detailInvoice.issueTime || ''}
                  </Text>
                  <Text style={styles.detailRow}>
                    <Text style={styles.detailKey}>Documento: </Text>
                    {detailInvoice.model} {detailInvoice.number ? `Nº ${detailInvoice.number}` : ''}{' '}
                    {detailInvoice.series ? `(Série ${detailInvoice.series})` : ''}
                  </Text>
                  <Text style={styles.detailRow}>
                    <Text style={styles.detailKey}>CNPJ: </Text>
                    {detailInvoice.cnpj || 'Não informado'}
                  </Text>
                  <Text style={styles.detailRow}>
                    <Text style={styles.detailKey}>Cidade / UF: </Text>
                    {detailInvoice.city || '--'} {detailInvoice.state ? `- ${detailInvoice.state}` : ''}
                  </Text>
                  <Text style={styles.detailRow}>
                    <Text style={styles.detailKey}>Pagamento: </Text>
                    {detailInvoice.paymentMethod || 'Não informado'}
                  </Text>
                  <Text style={styles.detailRow}>
                    <Text style={styles.detailKey}>Categoria: </Text>
                    {detailInvoice.category || 'Supermercado'}
                  </Text>
                  {detailInvoice.notes ? (
                    <Text style={styles.detailRow}>
                      <Text style={styles.detailKey}>Observações: </Text>
                      {detailInvoice.notes}
                    </Text>
                  ) : null}
                </View>

                {detailInvoice.accessKey ? (
                  <TouchableOpacity
                    style={styles.keyBox}
                    onPress={async () => {
                      try {
                        await Clipboard.setStringAsync(detailInvoice.accessKey);
                      } catch (e) {}
                      Alert.alert('Chave Copiada', 'Chave de 44 dígitos copiada.');
                    }}
                  >
                    <Text style={styles.keyTitle}>Chave de Acesso (toque para copiar):</Text>
                    <Text style={styles.keyDigits}>{formatAccessKey(detailInvoice.accessKey)}</Text>
                  </TouchableOpacity>
                ) : null}

                {Array.isArray(detailInvoice.items) && detailInvoice.items.length > 0 && (
                  <View style={styles.itemsSection}>
                    <Text style={styles.fieldLabel}>
                      Itens Extraídos ({detailInvoice.items.length})
                    </Text>
                    {detailInvoice.items.map((it, idx) => (
                      <View key={`${idx}_${it.name}`} style={styles.itemLine}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemLineName}>{it.name}</Text>
                          <Text style={styles.itemLineSub}>
                            {it.qty} {it.unit || 'UN'} × {formatCurrencyBRL(it.unitPrice)}
                            {it.code ? ` • Cód ${it.code}` : ''}
                          </Text>
                        </View>
                        <Text style={styles.itemLineTotal}>{formatCurrencyBRL(it.total)}</Text>
                      </View>
                    ))}
                  </View>
                )}

                <View style={styles.detailActionsGrid}>
                  <TouchableOpacity
                    style={styles.detailActionPrimary}
                    onPress={() => {
                      const target = detailInvoice;
                      setDetailInvoice(null);
                      runInvoiceExport(
                        'xlsx',
                        [target],
                        `nota_${target.number || target.id}`
                      );
                    }}
                  >
                    <Ionicons name="document-text" size={16} color={colors.white} />
                    <Text style={styles.detailActionPrimaryText}>Exportar Nota (.xlsx)</Text>
                  </TouchableOpacity>

                  {detailInvoice.qrUrl ? (
                    <TouchableOpacity
                      style={styles.detailActionSec}
                      onPress={() => Linking.openURL(detailInvoice.qrUrl).catch(() => {})}
                    >
                      <Ionicons name="open-outline" size={16} color={colors.primaryDark} />
                      <Text style={styles.detailActionSecText}>Abrir SEFAZ</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <View style={styles.detailActionsGrid}>
                  <TouchableOpacity
                    style={styles.detailActionSec}
                    onPress={() => {
                      const target = detailInvoice;
                      setDetailInvoice(null);
                      setDraft(draftFromInvoice(target));
                      setFormVisible(true);
                      if ((Number(target.totalValue) || 0) <= 0 || !target.items?.length) {
                        handleRefillDraftData(target);
                      }
                    }}
                  >
                    <Ionicons name="create-outline" size={16} color={colors.primaryDark} />
                    <Text style={styles.detailActionSecText}>Editar Dados</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.detailActionDel}
                    onPress={() => handleDeleteInvoice(detailInvoice)}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.red} />
                    <Text style={[styles.detailActionSecText, { color: colors.red }]}>Excluir</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>

      {/* Modal 4: Escolher Formato de Exportação das Notas Fiscais */}
      <Modal visible={exportModalVisible} transparent animationType="fade" onRequestClose={() => setExportModalVisible(false)}>
        <View style={styles.centerModalOverlay}>
          <View style={styles.centerModalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Exportar Notas Fiscais</Text>
              <TouchableOpacity onPress={() => setExportModalVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.exportSubText}>
              {resolveExportInvoices(summary.list).length} nota(s) pronta(s) para exportação completa:
            </Text>

            {hasActiveFilter && (
              <View style={styles.scopeToggleRow}>
                <TouchableOpacity
                  style={[styles.scopePill, exportScope === 'all' && styles.scopePillActive]}
                  onPress={() => setExportScope('all')}
                >
                  <Text style={[styles.scopePillText, exportScope === 'all' && styles.scopePillTextActive]}>
                    Todas ({allInvoices.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.scopePill, exportScope === 'filtered' && styles.scopePillActive]}
                  onPress={() => setExportScope('filtered')}
                >
                  <Text style={[styles.scopePillText, exportScope === 'filtered' && styles.scopePillTextActive]}>
                    Filtradas ({summary.list.length})
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => runInvoiceExport('xlsx', summary.list)}
            >
              <Ionicons name="grid" size={20} color="#15803D" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Planilha Excel (.xlsx)</Text>
                <Text style={styles.exportOptSub}>3 abas: Notas, Itens Detalhados e Resumo por Loja</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => runInvoiceExport('csv', summary.list)}
            >
              <Ionicons name="document-text" size={20} color={colors.blue} />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Tabela CSV UTF-8 (.csv)</Text>
                <Text style={styles.exportOptSub}>Notas + lista de itens compatível com Excel e Sheets</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportOptionBtn}
              disabled={exporting}
              onPress={() => runInvoiceExport('html', summary.list)}
            >
              <Ionicons name="print" size={20} color="#B45309" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>Relatório Visual A4 (.html)</Text>
                <Text style={styles.exportOptSub}>Documento formatado com totais e itens por loja</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* WebView oculto para ler DOM da SEFAZ caso fetch direto falhe no celular */}
      {Boolean(hiddenWebUrl) && Platform.OS !== 'web' && (
        <View style={{ width: 1, height: 1, opacity: 0.01, position: 'absolute', left: -9999 }} pointerEvents="none">
          <WebView
            source={{ uri: hiddenWebUrl }}
            javaScriptEnabled
            domStorageEnabled
            mixedContentMode="always"
            injectedJavaScript={`
              setTimeout(function() {
                try {
                  var html = document.documentElement ? document.documentElement.outerHTML : '';
                  var frames = document.querySelectorAll('iframe');
                  for (var i = 0; i < frames.length; i++) {
                    try {
                      if (frames[i].contentDocument && frames[i].contentDocument.documentElement) {
                        html += '\\n' + frames[i].contentDocument.documentElement.outerHTML;
                      }
                    } catch (e) {}
                  }
                  window.ReactNativeWebView.postMessage(html);
                } catch (e) {
                  window.ReactNativeWebView.postMessage('');
                }
              }, 1100);
              true;
            `}
            onMessage={(ev) => {
              if (hiddenWebTimerRef.current) clearTimeout(hiddenWebTimerRef.current);
              const fn = webExtractResolverRef.current;
              webExtractResolverRef.current = null;
              setHiddenWebUrl(null);
              if (fn) fn(ev?.nativeEvent?.data || null);
            }}
            onError={() => {
              if (hiddenWebTimerRef.current) clearTimeout(hiddenWebTimerRef.current);
              const fn = webExtractResolverRef.current;
              webExtractResolverRef.current = null;
              setHiddenWebUrl(null);
              if (fn) fn(null);
            }}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.grayBackground },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    ...shadows.medium,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerBrand: { fontSize: 22, fontWeight: '900', color: colors.white, letterSpacing: -0.4 },
  headerSub: { fontSize: 11, fontWeight: '700', color: colors.primarySoft, letterSpacing: 0.3 },
  headerActions: { flexDirection: 'row', gap: 6 },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  headerActionText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.textPrimary },
  summaryCardsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    marginTop: 10,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  summaryLabel: { fontSize: 10, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase' },
  summaryNum: { fontSize: 16, fontWeight: '900', color: colors.textPrimary, marginTop: 2 },
  summarySub: { fontSize: 10, color: colors.textTertiary, marginTop: 1 },
  ctaBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    marginTop: 10,
    marginBottom: 8,
  },
  ctaScanBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  ctaScanText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  ctaExcelBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primaryDark,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  ctaExcelText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  ctaManualBtn: {
    flex: 0.75,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  ctaManualText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  filterStrip: { flexGrow: 0, flexShrink: 0, marginBottom: 6 },
  filterChip: {
    minHeight: 34,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterChipText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  filterChipTextActive: { color: colors.white },
  csvPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  csvPillText: { fontSize: 11, fontWeight: '800', color: colors.textSecondary },
  listContent: { paddingHorizontal: 14, paddingBottom: 24, paddingTop: 2 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 13,
    marginBottom: 9,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    ...shadows.small,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  cardBody: { flex: 1, gap: 3 },
  storeTitle: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
  cardMeta: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  badgesRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 },
  badgePill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 10, fontWeight: '800' },
  catPill: { backgroundColor: colors.grayBackground, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  catPillText: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },
  itemsCountText: { fontSize: 10, color: colors.textSecondary, fontWeight: '700' },
  priceCol: { alignItems: 'flex-end', minWidth: 86 },
  totalValue: { fontSize: 17, fontWeight: '900', color: colors.primaryDark },
  discountText: { fontSize: 10, fontWeight: '700', color: colors.sourceDeal },
  paymentText: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  emptyBox: { alignItems: 'center', padding: 30, gap: 10, marginTop: 12 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radius.full,
    marginTop: 6,
  },
  emptyBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 18,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary, flex: 1 },
  subTabs: {
    flexDirection: 'row',
    backgroundColor: colors.grayBackground,
    borderRadius: radius.md,
    padding: 3,
    marginBottom: 12,
    gap: 4,
  },
  subTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  subTabActive: { backgroundColor: colors.primary },
  subTabText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  camContainer: { height: 320, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#0F172A' },
  camPermBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: colors.white, gap: 10 },
  camPermText: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  camPreview: { flex: 1, position: 'relative' },
  camReticleWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  camReticle: { width: 220, height: 150, borderWidth: 2, borderColor: colors.accent, borderRadius: 14 },
  camHint: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 12,
    backgroundColor: 'rgba(15,23,42,0.7)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    textAlign: 'center',
  },
  torchBtn: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15,23,42,0.75)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  torchText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  fieldLabel: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 10,
    backgroundColor: colors.white,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  secondaryBtn: {
    marginTop: 10,
    paddingVertical: 11,
    borderRadius: radius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  secondaryBtnText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryTint,
    padding: 10,
    borderRadius: radius.md,
    marginBottom: 12,
  },
  statusBannerText: { flex: 1, fontSize: 12, color: colors.primaryDark, fontWeight: '600', lineHeight: 16 },
  row2: { flexDirection: 'row', gap: 8 },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
    marginRight: 6,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  miniChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  miniChipText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  addItemRow: { flexDirection: 'row', gap: 6, alignItems: 'center', marginBottom: 8 },
  addItemBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.grayBackground,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    marginBottom: 4,
  },
  draftItemText: { flex: 1, fontSize: 12, color: colors.textPrimary, fontWeight: '600' },
  detailTotalBox: {
    backgroundColor: colors.primaryTint,
    borderRadius: radius.lg,
    padding: 14,
    alignItems: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.primarySoft,
  },
  detailTotalLabel: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase' },
  detailTotalValue: { fontSize: 28, fontWeight: '900', color: colors.primaryDark },
  detailDiscText: { fontSize: 12, fontWeight: '700', color: colors.sourceDeal, marginTop: 2 },
  detailGrid: {
    backgroundColor: colors.grayBackground,
    borderRadius: radius.md,
    padding: 12,
    gap: 6,
    marginBottom: 12,
  },
  detailRow: { fontSize: 13, color: colors.textPrimary },
  detailKey: { fontWeight: '800', color: colors.textSecondary },
  keyBox: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 12,
  },
  keyTitle: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 4 },
  keyDigits: { fontSize: 12, fontWeight: '700', color: colors.textPrimary, letterSpacing: 0.4 },
  itemsSection: { marginBottom: 12 },
  itemLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  itemLineName: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  itemLineSub: { fontSize: 11, color: colors.textSecondary },
  itemLineTotal: { fontSize: 13, fontWeight: '800', color: colors.primaryDark },
  detailActionsGrid: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  detailActionPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primaryDark,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  detailActionPrimaryText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  detailActionSec: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  detailActionSecText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  detailActionDel: {
    flex: 0.65,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.redLight,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  refillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    borderRadius: radius.md,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  refillBtnText: { fontSize: 12, fontWeight: '800', color: colors.primaryDark },
  centerModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  centerModalCard: {
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 18,
    gap: 10,
  },
  exportSubText: { fontSize: 12, color: colors.textSecondary, marginBottom: 2 },
  exportOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    padding: 12,
  },
  exportOptTitle: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  exportOptSub: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
  scopeToggleRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  scopePill: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radius.full,
    backgroundColor: colors.grayBackground,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopePillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  scopePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  scopePillTextActive: {
    color: colors.white,
  },
});
