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
  KeyboardAvoidingView,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { WebView } from 'react-native-webview';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { colors, radius, shadows } from '../theme/colors';
import { databaseService } from '../services/databaseService';
import { formatCurrencyBRL } from '../services/catalogEngine';
import {
  formatAccessKey,
  formatCnpj,
  buildSefazLookupUrl,
  fetchAndEnrichInvoice,
  parseSefazNfceHtml,
} from '../services/invoiceService';
import {
  exportInvoicesToExcelFile,
  exportInvoicesToCsvFile,
  exportInvoicesToHtmlFile,
  exportInvoicesToDanfePdfFile,
} from '../services/excelExportService';
import {
  recognizeInvoiceImageUri,
  mergeOcrItems,
  parseInvoiceOcrResult,
} from '../services/invoiceOcrService';
import { inferStoreGroupId } from '../services/locationService';
import { useAppDatabase } from '../hooks/useAppDatabase';
import StoreBadge from '../components/StoreBadge';

const CATEGORIES = ['Todas', 'Supermercado', 'Atacarejo', 'Farmácia', 'Combustível', 'Outros'];
const PAYMENTS = ['Pix', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro', 'Vale Alimentação'];
const MODELS = ['NFC-e', 'NF-e', 'CF-e SAT'];

const MOBILE_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

const SEFAZ_DOM_OBSERVER_JS = `
(function() {
  if (window.__boaListaSefazObserverActive) return true;
  window.__boaListaSefazObserverActive = true;
  var attempt = 0;
  function collectHtml() {
    var html = document.documentElement ? document.documentElement.outerHTML : '';
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      try {
        if (frames[i].contentDocument && frames[i].contentDocument.documentElement) {
          html += '\\n' + frames[i].contentDocument.documentElement.outerHTML;
        }
      } catch (e) {}
    }
    return html;
  }
  function check() {
    attempt++;
    try {
      var html = collectHtml();
      var ready = document.readyState === 'complete';
      var hasItems = Boolean(
        html.indexOf('tabResult') !== -1 ||
        html.indexOf('txtTit') !== -1 ||
        html.indexOf('NFCDetalhe_Item_Left') !== -1 ||
        html.indexOf('fixo-prod-serv-descricao') !== -1 ||
        /Valor\\s+a\\s+pagar/i.test(html) ||
        /Valor\\s+Total\\s+da\\s+(?:NFe|NFC-?e|Nota\\s+Fiscal)/i.test(html)
      );
      var hasCaptcha = Boolean(
        document.getElementById('img_captcha') ||
        document.getElementById('txt_cod_antirobo') ||
        document.querySelector('.g-recaptcha, .h-captcha, iframe[src*="recaptcha"]') ||
        /NFCEC_anti_robo|validar\\s+captcha/i.test(html)
      );
      var infoEl = document.getElementById('lblInformacao');
      var infoText = infoEl ? String(infoEl.textContent || '').trim() : '';
      var hasError = Boolean(
        infoText.length > 0 ||
        /Hash\\s+QR\\s*Code|Par.{1,2}metros\\s+essenciais|n.{1,2}o\\s+encontrada/i.test(html)
      );
      if ((hasItems && ready) || hasCaptcha || hasError || attempt >= 22) {
        window.__boaListaSefazObserverActive = false;
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'sefaz_dom',
          url: window.location.href,
          ready: ready,
          hasItems: hasItems,
          hasCaptcha: hasCaptcha,
          hasError: hasError,
          html: html
        }));
        return;
      }
    } catch (e) {}
    setTimeout(check, 450);
  }
  setTimeout(check, 300);
})();
true;
`;

const SEFAZ_MANUAL_CAPTURE_JS = `
(function() {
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
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'sefaz_modal_dom',
      auto: false,
      url: window.location.href,
      html: html
    }));
  } catch (e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'sefaz_modal_dom',
      auto: false,
      url: '',
      html: ''
    }));
  }
})();
true;
`;

function buildPrefillKeyAndAutoCaptureJs(accessKey) {
  const safeKey = String(accessKey || '').replace(/\D/g, '').slice(0, 44);
  return `
(function() {
  try {
    var key = ${JSON.stringify(safeKey)};
    if (key.length === 44) {
      var inputs = document.querySelectorAll(
        '#txt_chave_acesso, #ctl00_ContentPlaceHolder1_txtChaveAcessoAba, #ctl00_ContentPlaceHolder1_txtChaveAcessoResumo, input[maxlength="44"], input[maxlength="64"]'
      );
      for (var i = 0; i < inputs.length; i++) {
        var inp = inputs[i];
        var existing = String(inp.value || '').replace(/\\D/g, '');
        if (!existing) {
          inp.value = key;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }
    var html = document.documentElement ? document.documentElement.outerHTML : '';
    var frames = document.querySelectorAll('iframe');
    for (var j = 0; j < frames.length; j++) {
      try {
        if (frames[j].contentDocument && frames[j].contentDocument.documentElement) {
          html += '\\n' + frames[j].contentDocument.documentElement.outerHTML;
        }
      } catch (e) {}
    }
    var hasItems = Boolean(
      html.indexOf('tabResult') !== -1 ||
      html.indexOf('NFCDetalhe_Item_Left') !== -1 ||
      html.indexOf('fixo-prod-serv-descricao') !== -1 ||
      html.indexOf('totalNumb') !== -1
    );
    if (hasItems && window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'sefaz_modal_dom',
        auto: true,
        url: window.location.href,
        html: html
      }));
    }
  } catch (e) {}
})();
true;
`;
}

function mergeParsedSefazIntoBase(base, parsedDom) {
  return {
    ...base,
    storeName: parsedDom.storeName || base.storeName,
    cnpj: parsedDom.cnpj ? formatCnpj(parsedDom.cnpj) : base.cnpj,
    issueDate: parsedDom.issueDate || base.issueDate,
    issueTime: parsedDom.issueTime || base.issueTime,
    totalValue: parsedDom.totalValue ?? base.totalValue,
    subtotalValue: parsedDom.subtotalValue ?? base.subtotalValue,
    discountValue: parsedDom.discountValue ?? base.discountValue,
    paymentMethod: parsedDom.paymentMethod || base.paymentMethod,
    items: parsedDom.items?.length > 0 ? parsedDom.items : base.items || [],
    itemsCount:
      parsedDom.items?.length > 0
        ? parsedDom.items.length
        : parsedDom.itemsCount || base.itemsCount || 0,
    notes: '',
    sourceStatus: 'sefaz_ok',
  };
}

function statusBadgeMeta(status) {
  if (status === 'sefaz_ok') {
    return { label: 'SEFAZ Completa', bg: '#DCFCE7', fg: '#15803D' };
  }
  if (status === 'ocr_photo') {
    return { label: 'Foto (OCR)', bg: '#EDE9FE', fg: '#6D28D9' };
  }
  if (status === 'sefaz_captcha') {
    return { label: 'Confirmar na SEFAZ', bg: '#FEF3C7', fg: '#B45309' };
  }
  if (status === 'sefaz_error') {
    return { label: 'Erro na SEFAZ', bg: '#FEE2E2', fg: '#B91C1C' };
  }
  if (status === 'cnpj_only') {
    return { label: 'Dados Básicos (CNPJ)', bg: '#DBEAFE', fg: '#1D4ED8' };
  }
  if (status === 'manual') {
    return { label: 'Manual', bg: '#F1F5F9', fg: '#475569' };
  }
  return { label: 'Chave (Sem Itens)', bg: '#E0F2FE', fg: '#0369A1' };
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
  const { state } = useAppDatabase(['invoices', 'settings']);
  const insets = useSafeAreaInsets();
  const modalBottomPad = Math.max(22, insets.bottom + 14);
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
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemPrice, setNewItemPrice] = useState('');

  const [detailInvoice, setDetailInvoice] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exportScope, setExportScope] = useState('all'); // 'all' | 'filtered'
  const [refillingDraft, setRefillingDraft] = useState(false);

  // Prioridade para QR Code ao escanear câmera + extrator WebView oculto + modal interativo SEFAZ
  const qrBufferTimerRef = useRef(null);
  const [pendingBarcodeHint, setPendingBarcodeHint] = useState(false);
  const hiddenWebRef = useRef(null);
  const [hiddenWebUrl, setHiddenWebUrl] = useState(null);
  const webExtractResolverRef = useRef(null);
  const hiddenWebTimerRef = useRef(null);

  const sefazModalWebRef = useRef(null);
  const [sefazModalVisible, setSefazModalVisible] = useState(false);
  const [sefazModalUrl, setSefazModalUrl] = useState('');
  const [sefazModalKey, setSefazModalKey] = useState('');
  const [sefazModalLoading, setSefazModalLoading] = useState(false);

  // Importação por Foto da Nota (OCR offline Google ML Kit)
  const ocrCameraRef = useRef(null);
  const ocrModalTimerRef = useRef(null);
  const ocrReturnToFormRef = useRef(false);
  const [ocrModalVisible, setOcrModalVisible] = useState(false);
  const [ocrStep, setOcrStep] = useState('choose'); // 'choose' | 'camera' | 'review'
  const [ocrProcessing, setOcrProcessing] = useState(false);
  const [ocrPhotoUri, setOcrPhotoUri] = useState('');
  const [ocrPhotosCount, setOcrPhotosCount] = useState(0);
  const ocrPhotosCountRef = useRef(0);
  ocrPhotosCountRef.current = ocrPhotosCount;
  const [ocrDraftData, setOcrDraftData] = useState(null);
  const ocrDraftRef = useRef(null);
  ocrDraftRef.current = ocrDraftData;
  const [ocrRawTextVisible, setOcrRawTextVisible] = useState(false);
  const [ocrTorch, setOcrTorch] = useState(false);
  const [ocrTargetMode, setOcrTargetMode] = useState('new'); // 'new' | 'merge_draft'
  const [ocrWebText, setOcrWebText] = useState('');

  useEffect(() => {
    return () => {
      if (qrBufferTimerRef.current) clearTimeout(qrBufferTimerRef.current);
      if (hiddenWebTimerRef.current) clearTimeout(hiddenWebTimerRef.current);
      if (ocrModalTimerRef.current) clearTimeout(ocrModalTimerRef.current);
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

  const resolveHiddenWeb = (payload) => {
    if (hiddenWebTimerRef.current) {
      clearTimeout(hiddenWebTimerRef.current);
      hiddenWebTimerRef.current = null;
    }
    const fn = webExtractResolverRef.current;
    webExtractResolverRef.current = null;
    setHiddenWebUrl(null);
    if (fn) fn(payload);
  };

  const extractSefazHtmlViaWebView = (url) => {
    if (!url || Platform.OS === 'web') return Promise.resolve(null);
    return new Promise((resolve) => {
      if (hiddenWebTimerRef.current) clearTimeout(hiddenWebTimerRef.current);
      webExtractResolverRef.current = resolve;
      setHiddenWebUrl(buildSefazLookupUrl('', url, ''));
      hiddenWebTimerRef.current = setTimeout(() => {
        resolveHiddenWeb(null);
      }, 14000);
    });
  };

  const openInteractiveSefazModal = (sourceObj) => {
    const src = sourceObj || draft;
    const url = buildSefazLookupUrl(src?.accessKey, src?.qrUrl, src?.state);
    if (Platform.OS === 'web') {
      Linking.openURL(url).catch(() => {});
      Alert.alert(
        'Portal SEFAZ aberto',
        'No navegador, consulte a nota no portal oficial e depois preencha o total/itens aqui.'
      );
      return;
    }
    setSefazModalKey(String(src?.accessKey || '').replace(/\D/g, '').slice(0, 44));
    setSefazModalUrl(url);
    setSefazModalLoading(true);
    setSefazModalVisible(true);
  };

  const handleHiddenWebViewMessage = (ev) => {
    const raw = ev?.nativeEvent?.data;
    if (!raw) return;
    try {
      const msg = JSON.parse(raw);
      if (msg?.type !== 'sefaz_dom') return;
      if (msg.hasItems) {
        const parsed = parseSefazNfceHtml(msg.html);
        if (parsed.ok && (parsed.items?.length > 0 || parsed.totalValue > 0)) {
          resolveHiddenWeb({ status: 'sefaz_ok', parsed });
          return;
        }
      }
      if (msg.hasCaptcha) {
        resolveHiddenWeb({ status: 'sefaz_captcha', url: msg.url || '' });
        return;
      }
      if (msg.hasError) {
        const parsedErr = parseSefazNfceHtml(msg.html);
        resolveHiddenWeb({
          status: 'sefaz_error',
          sefazError: parsedErr?.sefazError || 'A SEFAZ retornou um erro ao abrir o QR Code.',
        });
        return;
      }
      if (msg.html) {
        const parsedLast = parseSefazNfceHtml(msg.html);
        if (parsedLast.ok && (parsedLast.items?.length > 0 || parsedLast.totalValue > 0)) {
          resolveHiddenWeb({ status: 'sefaz_ok', parsed: parsedLast });
          return;
        }
        if (parsedLast.blocked) {
          resolveHiddenWeb({ status: 'sefaz_captcha', url: msg.url || '' });
          return;
        }
        if (parsedLast.sefazError) {
          resolveHiddenWeb({ status: 'sefaz_error', sefazError: parsedLast.sefazError });
          return;
        }
      }
      resolveHiddenWeb(null);
    } catch (e) {
      // ignora payload inválido
    }
  };

  const openPhotoOcrModal = (targetMode = 'new', sourceInvoice = null) => {
    if (ocrModalTimerRef.current) {
      clearTimeout(ocrModalTimerRef.current);
      ocrModalTimerRef.current = null;
    }
    if (sourceInvoice) {
      const prepared = draftFromInvoice(sourceInvoice);
      draftRef.current = prepared;
      setDraft(prepared);
    }
    const hadOtherModalOpen = Boolean(
      formVisible || scannerVisible || sefazModalVisible || detailInvoice
    );
    ocrReturnToFormRef.current = targetMode === 'merge_draft';
    setScannerVisible(false);
    setSefazModalVisible(false);
    setFormVisible(false);
    if (sourceInvoice) setDetailInvoice(null);

    setOcrTargetMode(targetMode);
    setOcrStep('choose');
    setOcrProcessing(false);
    setOcrPhotoUri('');
    setOcrPhotosCount(0);
    ocrPhotosCountRef.current = 0;
    setOcrDraftData(null);
    ocrDraftRef.current = null;
    setOcrRawTextVisible(false);
    setOcrTorch(false);
    setOcrWebText('');

    if (hadOtherModalOpen && Platform.OS !== 'web') {
      ocrModalTimerRef.current = setTimeout(() => {
        ocrModalTimerRef.current = null;
        setOcrModalVisible(true);
      }, 140);
    } else {
      setOcrModalVisible(true);
    }
  };

  const closePhotoOcrModal = () => {
    if (ocrModalTimerRef.current) {
      clearTimeout(ocrModalTimerRef.current);
      ocrModalTimerRef.current = null;
    }
    setOcrModalVisible(false);
    if (ocrReturnToFormRef.current) {
      ocrReturnToFormRef.current = false;
      if (Platform.OS !== 'web') {
        ocrModalTimerRef.current = setTimeout(() => {
          ocrModalTimerRef.current = null;
          setFormVisible(true);
        }, 140);
      } else {
        setFormVisible(true);
      }
    }
  };

  const openOcrCamera = async () => {
    if (Platform.OS === 'web') {
      Alert.alert('OCR nativo', 'A captura de foto com OCR offline funciona no app Android/iOS.');
      return;
    }
    if (!permission?.granted) {
      const req = await requestPermission().catch(() => null);
      if (!req?.granted) {
        Alert.alert('Permissão necessária', 'Autorize o acesso à câmera para fotografar a nota fiscal.');
        return;
      }
    }
    setOcrStep('camera');
  };

  const runOcrOnUri = async (uri, appendMode = false) => {
    if (!uri) return;
    setOcrPhotoUri(uri);
    setOcrProcessing(true);
    setOcrStep('review');
    try {
      const res = await recognizeInvoiceImageUri(uri);
      if (!res.ok) {
        if (!appendMode && !ocrDraftRef.current) {
          setOcrStep('choose');
        }
        Alert.alert('OCR da Foto', res.error || 'Não foi possível ler os dados dessa foto.');
        return;
      }
      const p = res.parsed;
      try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (e) {}

      const nextCount = appendMode ? ocrPhotosCountRef.current + 1 : 1;
      setOcrDraftData((prev) => {
        let nextData;
        if (appendMode && prev) {
          const mergedItems = mergeOcrItems(prev.items, p.items);
          const mergedSum = mergedItems.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
          nextData = {
            ...prev,
            storeName: prev.storeName || p.storeName,
            cnpj: prev.cnpj || p.cnpj,
            accessKey: prev.accessKey || p.accessKey,
            model: prev.model || p.model,
            number: prev.number || p.number,
            series: prev.series || p.series,
            issueDate: prev.issueDate || p.issueDate,
            issueTime: prev.issueTime || p.issueTime,
            paymentMethod: prev.paymentMethod || p.paymentMethod,
            discountValue: prev.discountValue || p.discountValue || 0,
            totalValue: prev.totalValue > 0 ? prev.totalValue : p.totalValue > 0 ? p.totalValue : Number(mergedSum.toFixed(2)),
            items: mergedItems,
            itemsCount: mergedItems.length,
            rawText: `${prev.rawText || ''}\n--- FOTO ${nextCount} ---\n${p.rawText || ''}`.trim(),
          };
        } else {
          nextData = {
            ...p,
            items: Array.isArray(p.items) ? p.items : [],
            itemsCount: Array.isArray(p.items) ? p.items.length : 0,
          };
        }
        ocrDraftRef.current = nextData;
        return nextData;
      });
      ocrPhotosCountRef.current = nextCount;
      setOcrPhotosCount(nextCount);
    } catch (e) {
      if (!appendMode && !ocrDraftRef.current) setOcrStep('choose');
      Alert.alert('Erro no OCR', e?.message || 'Não foi possível processar a imagem.');
    } finally {
      setOcrProcessing(false);
    }
  };

  const handlePickOcrGallery = async (appendMode = false) => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm?.granted) {
        Alert.alert('Permissão necessária', 'Autorize o acesso à galeria para escolher a foto da nota.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (!picked.canceled && picked.assets?.[0]?.uri) {
        await runOcrOnUri(picked.assets[0].uri, appendMode);
      }
    } catch (e) {
      Alert.alert('Galeria', e?.message || 'Não foi possível abrir a galeria.');
    }
  };

  const handleCaptureOcrPhoto = async () => {
    if (!ocrCameraRef.current || ocrProcessing) return;
    setOcrProcessing(true);
    try {
      const photo = await ocrCameraRef.current.takePictureAsync({
        quality: 0.85,
        skipProcessing: false,
      });
      if (photo?.uri) {
        await runOcrOnUri(photo.uri, ocrPhotosCountRef.current > 0 && Boolean(ocrDraftRef.current));
      } else {
        setOcrProcessing(false);
      }
    } catch (e) {
      setOcrProcessing(false);
      Alert.alert('Câmera', e?.message || 'Não foi possível capturar a foto.');
    }
  };

  const commitOcrToInvoice = async (ocr, { saveImmediately = false } = {}) => {
    const ocrItems = Array.isArray(ocr.items) ? ocr.items : [];
    const itemsSum = ocrItems.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
    const ocrTotal = Number(ocr.totalValue) > 0 ? Number(ocr.totalValue) : Number(itemsSum.toFixed(2));
    const photosUsed = Math.max(1, ocrPhotosCountRef.current || ocrPhotosCount || 1);

    let nextDraft;
    if (ocrTargetMode === 'merge_draft') {
      const prev = draftRef.current || emptyDraft(userLoc);
      const mergedItems = mergeOcrItems(prev.items || [], ocrItems);
      const mergedItemsSum = mergedItems.reduce((a, it) => a + (Number(it.total) || 0), 0);
      const prevTot = parseMoneyInput(prev.totalStr);
      const nextTotal =
        prevTot > 0 ? prevTot : ocrTotal > 0 ? ocrTotal : Number(mergedItemsSum.toFixed(2));
      const prevDisc = parseMoneyInput(prev.discountStr);
      const nextDisc = prevDisc > 0 ? prevDisc : Number(ocr.discountValue) || 0;
      const resolvedStore =
        prev.storeName && !/^CNPJ\s+/i.test(prev.storeName)
          ? prev.storeName
          : ocr.storeName || prev.storeName || (ocr.cnpj ? `CNPJ ${ocr.cnpj}` : 'Nota via Foto');
      nextDraft = {
        ...prev,
        storeName: resolvedStore,
        groupId: prev.groupId && prev.groupId !== 'outras' ? prev.groupId : inferStoreGroupId(resolvedStore),
        cnpj: prev.cnpj || ocr.cnpj || '',
        accessKey: prev.accessKey || ocr.accessKey || '',
        model: prev.model || ocr.model || 'NF-e',
        number: prev.number || ocr.number || '',
        series: prev.series || ocr.series || '1',
        issueDate: prev.issueDate || ocr.issueDate || '',
        issueTime: prev.issueTime || ocr.issueTime || '',
        paymentMethod: prev.paymentMethod || ocr.paymentMethod || 'Pix',
        discountStr: nextDisc > 0 ? nextDisc.toFixed(2).replace('.', ',') : prev.discountStr,
        totalStr: nextTotal > 0 ? nextTotal.toFixed(2).replace('.', ',') : prev.totalStr,
        items: mergedItems,
        itemsCountStr: String(mergedItems.length),
        sourceStatus: 'ocr_photo',
        notes: prev.notes || `Itens importados via foto (OCR) em ${photosUsed} imagem(ns).`,
      };
    } else {
      const store = ocr.storeName || (ocr.cnpj ? `CNPJ ${ocr.cnpj}` : 'Nota via Foto');
      nextDraft = draftFromInvoice({
        accessKey: ocr.accessKey || '',
        model: ocr.model || 'NF-e',
        number: ocr.number || '',
        series: ocr.series || '1',
        storeName: store,
        cnpj: ocr.cnpj || '',
        groupId: inferStoreGroupId(store),
        city: userLoc?.city || 'Salvador',
        state: ocr.state || userLoc?.state || 'BA',
        issueDate: ocr.issueDate || '',
        issueTime: ocr.issueTime || '',
        totalValue: ocrTotal,
        discountValue: Number(ocr.discountValue) || 0,
        paymentMethod: ocr.paymentMethod || 'Pix',
        category: inferStoreGroupId(store) !== 'outras' ? 'Atacarejo' : 'Supermercado',
        items: ocrItems,
        itemsCount: ocrItems.length,
        sourceStatus: 'ocr_photo',
        notes: `Importado via foto (OCR) em ${photosUsed} imagem(ns). Confira nomes e valores.`,
      });
    }

    // Se já é uma nota salva (tem id) ou o usuário escolheu salvar diretamente, já persiste no banco!
    const shouldAutoPersist = Boolean(saveImmediately || nextDraft.id);
    let savedRecord = null;
    if (shouldAutoPersist) {
      const finalStore = String(nextDraft.storeName || '').trim() || 'Nota via Foto';
      const totalVal = parseMoneyInput(nextDraft.totalStr);
      const discVal = parseMoneyInput(nextDraft.discountStr);
      const countVal = Math.max(
        nextDraft.items?.length || 0,
        parseInt(nextDraft.itemsCountStr, 10) || 0
      );
      const grp =
        nextDraft.groupId && nextDraft.groupId !== 'outras'
          ? nextDraft.groupId
          : inferStoreGroupId(finalStore);
      const saved = await databaseService.saveInvoice({
        ...nextDraft,
        storeName: finalStore,
        groupId: grp,
        totalValue: totalVal,
        subtotalValue: Number((totalVal + discVal).toFixed(2)),
        discountValue: discVal,
        itemsCount: countVal,
      });
      savedRecord = saved.record;
      nextDraft = draftFromInvoice(savedRecord);
    }

    draftRef.current = nextDraft;
    setDraft(nextDraft);
    ocrReturnToFormRef.current = false;
    setOcrModalVisible(false);

    const openReviewModal = () => {
      if (saveImmediately && savedRecord) {
        setDetailInvoice(savedRecord);
      } else {
        setFormVisible(true);
      }
      const totalApplied = nextDraft.items?.length || 0;
      const valApplied = parseMoneyInput(nextDraft.totalStr);
      Alert.alert(
        shouldAutoPersist ? 'Itens Importados na Nota' : 'Foto aplicada na nota',
        shouldAutoPersist
          ? `${totalApplied} item(ns) salvo(s) na nota • Total: ${formatCurrencyBRL(valApplied)}`
          : `${totalApplied} item(ns) • Total: ${formatCurrencyBRL(valApplied)}\n\nRevise rapidamente e toque em "Salvar Nota na Lista".`
      );
    };

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {}

    if (Platform.OS !== 'web') {
      if (ocrModalTimerRef.current) clearTimeout(ocrModalTimerRef.current);
      ocrModalTimerRef.current = setTimeout(() => {
        ocrModalTimerRef.current = null;
        openReviewModal();
      }, 160);
    } else {
      openReviewModal();
    }
  };

  const handleApplyOcrToDraft = async (opts = {}) => {
    const ocr = ocrDraftRef.current || ocrDraftData;
    if (!ocr) return;
    const ocrItems = Array.isArray(ocr.items) ? ocr.items : [];
    if (ocrItems.length === 0) {
      Alert.alert(
        'Nenhum item separado nesta foto',
        'O OCR leu o texto da nota, mas não conseguiu separar linhas de produtos.\n\nVocê pode tirar outra foto mais próxima da tabela de itens ou aplicar apenas o cabeçalho/total na nota.',
        [
          { text: 'Tirar Outra Foto', style: 'cancel' },
          {
            text: 'Aplicar Mesmo Assim',
            onPress: () => commitOcrToInvoice(ocr, opts),
          },
        ]
      );
      return;
    }
    await commitOcrToInvoice(ocr, opts);
  };

  const handleSefazModalMessage = async (ev) => {
    const raw = ev?.nativeEvent?.data;
    if (!raw) return;
    try {
      const msg = JSON.parse(raw);
      if (msg?.type !== 'sefaz_modal_dom') return;
      const parsedDom = parseSefazNfceHtml(msg.html);
      if (parsedDom.ok && parsedDom.maskedItems) {
        setSefazModalVisible(false);
        setDraft((prev) => {
          const base = {
            ...prev,
            totalValue: parseMoneyInput(prev.totalStr),
            discountValue: parseMoneyInput(prev.discountStr),
            itemsCount: parseInt(prev.itemsCountStr, 10) || (prev.items?.length || 0),
          };
          const merged = {
            ...base,
            storeName: parsedDom.storeName || base.storeName,
            cnpj: parsedDom.cnpj ? formatCnpj(parsedDom.cnpj) : base.cnpj,
            issueDate: parsedDom.issueDate || base.issueDate,
            issueTime: parsedDom.issueTime || base.issueTime,
            totalValue: parsedDom.totalValue ?? base.totalValue,
            itemsCount: parsedDom.itemsCount || base.itemsCount,
            sourceStatus: 'cnpj_only',
            notes: 'NF-e 55 sem certificado: SEFAZ ocultou nomes dos produtos (A..., B...). Use Foto (OCR) para importar.',
          };
          return {
            ...draftFromInvoice(merged),
            id: prev.id,
            accessKey: prev.accessKey,
            qrUrl: prev.qrUrl,
            number: prev.number,
            series: prev.series,
            model: prev.model,
            city: prev.city,
            state: prev.state,
            category: prev.category,
          };
        });
        setFormVisible(true);
        Alert.alert(
          'Nomes ocultados pela SEFAZ (NF-e 55)',
          `A SEFAZ retornou o total (${formatCurrencyBRL(parsedDom.totalValue || 0)}) e ${parsedDom.itemsCount || 0} linha(s), mas ocultou os nomes dos produtos (A..., B...) porque NF-e Modelo 55 sem certificado só exibe resumo.\n\nDeseja tirar uma foto do DANFE para importar os itens completos?`,
          [
            { text: 'Agora Não', style: 'cancel' },
            {
              text: 'Ler por Foto (OCR)',
              onPress: () => openPhotoOcrModal('merge_draft'),
            },
          ]
        );
        return;
      }
      if (parsedDom.ok && (parsedDom.items?.length > 0 || parsedDom.totalValue > 0)) {
        setSefazModalVisible(false);
        setDraft((prev) => {
          const base = {
            ...prev,
            totalValue: parseMoneyInput(prev.totalStr),
            discountValue: parseMoneyInput(prev.discountStr),
            itemsCount: parseInt(prev.itemsCountStr, 10) || (prev.items?.length || 0),
          };
          const merged = mergeParsedSefazIntoBase(base, parsedDom);
          return {
            ...draftFromInvoice(merged),
            id: prev.id,
            accessKey: prev.accessKey,
            qrUrl: prev.qrUrl,
            number: prev.number,
            series: prev.series,
            model: prev.model,
            city: prev.city,
            state: prev.state,
            category: prev.category,
          };
        });
        setFormVisible(true);
        try {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (e) {}
        Alert.alert(
          'Nota importada da SEFAZ',
          `${parsedDom.items?.length || 0} item(ns) capturado(s) • Total: ${formatCurrencyBRL(parsedDom.totalValue || 0)}`
        );
      } else if (!msg.auto) {
        Alert.alert(
          'Nota ainda não carregada',
          'Aguarde o cupom/DANFE abrir na tela (se houver código de imagem/CAPTCHA, digite e toque em Consultar) e depois toque novamente em "Capturar Itens desta Tela".'
        );
      }
    } catch (e) {
      if (!raw.includes('"auto":true')) {
        Alert.alert('Erro na leitura', 'Não foi possível ler os itens desta página ainda.');
      }
    }
  };

  const openScanner = async () => {
    if (qrBufferTimerRef.current) {
      clearTimeout(qrBufferTimerRef.current);
      qrBufferTimerRef.current = null;
    }
    setPendingBarcodeHint(false);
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
    setPendingBarcodeHint(false);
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
    // Se há QR URL e o fetch direto não trouxe os itens/total da SEFAZ no aparelho, usa WebView oculto com observer
    if (res.needsWebViewFallback && finalInv.qrUrl && Platform.OS !== 'web') {
      try {
        const webRes = await extractSefazHtmlViaWebView(finalInv.qrUrl);
        if (webRes?.status === 'sefaz_ok' && webRes.parsed) {
          finalInv = mergeParsedSefazIntoBase(finalInv, webRes.parsed);
        } else if (webRes?.status === 'sefaz_captcha') {
          finalInv = { ...finalInv, sourceStatus: 'sefaz_captcha' };
        } else if (webRes?.status === 'sefaz_error') {
          finalInv = {
            ...finalInv,
            sourceStatus: 'sefaz_error',
            notes: webRes.sefazError ? `SEFAZ: ${webRes.sefazError}` : finalInv.notes,
          };
        }
      } catch (e) {
        // segue com os dados já decodificados
      }
    }

    setEnriching(false);
    setScannerVisible(false);
    setDraft(draftFromInvoice(finalInv));
    setFormVisible(true);
  };

  const handleCameraScanned = ({ type, data }) => {
    if (scanLock || enriching) return;
    const raw = String(data || '');
    const isQrCode =
      type === 'qr' ||
      /^https?:\/\//i.test(raw) ||
      raw.includes('?p=') ||
      raw.includes('|');
    if (isQrCode) {
      if (qrBufferTimerRef.current) {
        clearTimeout(qrBufferTimerRef.current);
        qrBufferTimerRef.current = null;
      }
      setPendingBarcodeHint(false);
      processScannedOrPasted(raw);
      return;
    }
    // Ignora códigos de barras menores que 44 dígitos (ex.: EAN de produtos)
    const digitsOnly = raw.replace(/\D/g, '');
    if (digitsOnly.length < 44) return;
    // Se leu primeiro o código de barras 1D de 44 dígitos, aguarda 1800ms pelo QR Code antes de travar
    if (!qrBufferTimerRef.current) {
      setPendingBarcodeHint(true);
      qrBufferTimerRef.current = setTimeout(() => {
        qrBufferTimerRef.current = null;
        setPendingBarcodeHint(false);
        processScannedOrPasted(digitsOnly);
      }, 1800);
    }
  };

  const handleRefillDraftData = async (sourceObj = null) => {
    const cur = sourceObj || draft;
    setRefillingDraft(true);
    try {
      const codeOrUrl = cur.qrUrl || cur.accessKey;
      let mergedInv = null;
      if (codeOrUrl) {
        const res = await fetchAndEnrichInvoice(codeOrUrl, userLoc, databaseService.getState());
        if (res.ok) {
          let candidate = res.invoice;
          if (res.needsWebViewFallback && candidate.qrUrl && Platform.OS !== 'web') {
            const webRes = await extractSefazHtmlViaWebView(candidate.qrUrl);
            if (webRes?.status === 'sefaz_ok' && webRes.parsed) {
              candidate = mergeParsedSefazIntoBase(candidate, webRes.parsed);
            } else if (webRes?.status === 'sefaz_captcha') {
              candidate = { ...candidate, sourceStatus: 'sefaz_captcha' };
            } else if (webRes?.status === 'sefaz_error') {
              candidate = {
                ...candidate,
                sourceStatus: 'sefaz_error',
                notes: webRes.sefazError ? `SEFAZ: ${webRes.sefazError}` : candidate.notes,
              };
            }
          }
          if (candidate.sourceStatus === 'sefaz_ok' && (candidate.items?.length > 0 || candidate.totalValue > 0)) {
            mergedInv = candidate;
          }
        }
      }
      if (mergedInv) {
        setDraft((prev) => ({
          ...draftFromInvoice({
            ...mergedInv,
            id: prev.id || cur.id || null,
            storeName: mergedInv.storeName || prev.storeName,
            accessKey: prev.accessKey || mergedInv.accessKey,
            qrUrl: prev.qrUrl || mergedInv.qrUrl,
          }),
        }));
        Alert.alert(
          'Dados atualizados da SEFAZ',
          `${mergedInv.items?.length || 0} item(ns) • Total: ${formatCurrencyBRL(mergedInv.totalValue || 0)}`
        );
      } else {
        openInteractiveSefazModal(cur);
      }
    } catch (e) {
      openInteractiveSefazModal(cur);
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
        kind === 'pdf'
          ? await exportInvoicesToDanfePdfFile(listToExport, prefix)
          : kind === 'csv'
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
          <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
            <Text style={styles.headerBrand} numberOfLines={1}>Notas Fiscais</Text>
            <Text style={styles.headerSub} numberOfLines={1}>QR Code • DANFE PDF • Excel</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity style={styles.headerActionBtn} onPress={openScanner}>
              <Ionicons name="qr-code-outline" size={15} color={colors.white} />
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
              <Ionicons name="document-text" size={14} color={colors.primaryDark} />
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
          <View style={[styles.modalCard, { maxHeight: '90%', paddingBottom: modalBottomPad }]}>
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
                    {scannerVisible && !enriching && (
                      <CameraView
                        style={StyleSheet.absoluteFillObject}
                        facing="back"
                        enableTorch={torch && scannerVisible && !enriching}
                        active={scannerVisible && !enriching}
                        barcodeScannerSettings={{
                          barcodeTypes: ['qr', 'code128', 'itf14', 'pdf417'],
                        }}
                        onBarcodeScanned={scanLock ? undefined : handleCameraScanned}
                      />
                    )}
                    <View style={styles.camReticleWrap}>
                      <View style={styles.camReticle} />
                      <Text style={styles.camHint}>
                        {enriching
                          ? 'Decodificando nota & consultando SEFAZ/CNPJ...'
                          : pendingBarcodeHint
                            ? 'Chave 44 dígitos lida — aponte para o QR Code para puxar os itens...'
                            : 'Aponte para o QR Code do cupom fiscal (ou código de barras de 44 dígitos)'}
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
              style={[styles.primaryBtn, { marginTop: 10, backgroundColor: '#6D28D9', flexDirection: 'row', justifyContent: 'center', gap: 7 }]}
              onPress={() => {
                setScannerVisible(false);
                openPhotoOcrModal('new');
              }}
            >
              <Ionicons name="camera-outline" size={18} color={colors.white} />
              <Text style={styles.primaryBtnText}>Importar por Foto da Nota (OCR)</Text>
            </TouchableOpacity>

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
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalCard, { maxHeight: '92%', paddingBottom: modalBottomPad }]}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>
                  {draft.id ? 'Editar Nota Fiscal' : 'Conferir e Salvar Nota'}
                </Text>
                <TouchableOpacity onPress={() => setFormVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 12 }}
              >
              <View style={styles.statusBanner}>
                <Ionicons name="information-circle" size={16} color={colors.primaryDark} />
                <Text style={styles.statusBannerText}>
                  {draft.sourceStatus === 'sefaz_ok'
                    ? 'Dados e itens reais extraídos diretamente do portal SEFAZ.'
                    : draft.sourceStatus === 'ocr_photo'
                      ? `Itens lidos pela foto da nota (${draft.items?.length || 0} item(ns) no rascunho). Confira nomes, quantidades e valor total antes de salvar.`
                      : draft.sourceStatus === 'sefaz_captcha'
                      ? 'A SEFAZ exigiu CAPTCHA. Toque em "Consultar na SEFAZ e Importar Itens" para confirmar e importar os itens reais.'
                      : draft.sourceStatus === 'sefaz_error'
                        ? `A SEFAZ retornou um erro ao abrir o QR Code.${draft.notes ? ` (${draft.notes})` : ''} Você pode tentar no portal ou preencher manualmente.`
                        : draft.sourceStatus === 'cnpj_only'
                          ? 'Loja identificada via CNPJ. Chave de 44 dígitos não traz itens/total — consulte na SEFAZ para importar os dados reais.'
                          : draft.sourceStatus === 'offline_key'
                            ? 'Chave de 44 dígitos decodificada (sem itens/total embutidos). Toque em "Consultar na SEFAZ e Importar Itens" ou preencha abaixo.'
                            : 'Preencha os dados principais da nota fiscal para guardar e exportar.'}
                </Text>
              </View>

              <View style={{ gap: 8, marginBottom: 12 }}>
                {(Boolean(draft.qrUrl) || Boolean(draft.accessKey)) && (
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flexDirection: 'row', justifyContent: 'center', gap: 7 }]}
                    onPress={() => openInteractiveSefazModal(draft)}
                  >
                    <Ionicons name="globe-outline" size={18} color={colors.white} />
                    <Text style={styles.primaryBtnText}>Consultar na SEFAZ e Importar Itens</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: '#6D28D9', flexDirection: 'row', justifyContent: 'center', gap: 7 }]}
                  onPress={() => openPhotoOcrModal('merge_draft')}
                >
                  <Ionicons name="camera-outline" size={18} color={colors.white} />
                  <Text style={styles.primaryBtnText}>Importar Itens por Foto (OCR)</Text>
                </TouchableOpacity>
                {Boolean(draft.qrUrl) && (
                  <TouchableOpacity
                    style={[styles.refillBtn, { marginBottom: 0 }]}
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
                        ? 'Tentando importar automaticamente...'
                        : 'Recarregar Automático via QR Code'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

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

            </ScrollView>

            <View style={styles.pinnedModalFooter}>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleSaveDraft}
              >
                <Text style={styles.primaryBtnText}>Salvar Nota na Lista</Text>
              </TouchableOpacity>
            </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 3: Detalhes da Nota Fiscal */}
      <Modal visible={Boolean(detailInvoice)} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          {detailInvoice && (
            <View style={[styles.modalCard, { maxHeight: '90%', paddingBottom: modalBottomPad }]}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {detailInvoice.storeName}
                </Text>
                <TouchableOpacity onPress={() => setDetailInvoice(null)}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 12 }}
              >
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

              </ScrollView>

              <View style={styles.pinnedModalFooter}>
                <View style={styles.detailActionsGrid}>
                  <TouchableOpacity
                    style={[styles.detailActionPrimary, { backgroundColor: '#B91C1C' }]}
                    onPress={() => {
                      const target = detailInvoice;
                      setDetailInvoice(null);
                      runInvoiceExport(
                        'pdf',
                        [target],
                        `danfe_${target.number || target.id}`,
                        'explicit'
                      );
                    }}
                  >
                    <Ionicons name="document-outline" size={16} color={colors.white} />
                    <Text style={styles.detailActionPrimaryText}>DANFE (.pdf)</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.detailActionPrimary}
                    onPress={() => {
                      const target = detailInvoice;
                      setDetailInvoice(null);
                      runInvoiceExport(
                        'xlsx',
                        [target],
                        `nota_${target.number || target.id}`,
                        'explicit'
                      );
                    }}
                  >
                    <Ionicons name="grid-outline" size={16} color={colors.white} />
                    <Text style={styles.detailActionPrimaryText}>Excel (.xlsx)</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.detailActionsGrid, { marginBottom: 0 }]}>
                  <TouchableOpacity
                    style={styles.detailActionSec}
                    onPress={() => {
                      const target = detailInvoice;
                      setDetailInvoice(null);
                      setDraft(draftFromInvoice(target));
                      setFormVisible(true);
                    }}
                  >
                    <Ionicons name="create-outline" size={15} color={colors.primaryDark} />
                    <Text style={styles.detailActionSecText}>Editar</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.detailActionSec}
                    onPress={() => openPhotoOcrModal('merge_draft', detailInvoice)}
                  >
                    <Ionicons name="camera-outline" size={15} color="#6D28D9" />
                    <Text style={[styles.detailActionSecText, { color: '#6D28D9' }]}>Foto (OCR)</Text>
                  </TouchableOpacity>

                  {(detailInvoice.qrUrl || detailInvoice.accessKey) && !detailInvoice.items?.length ? (
                    <TouchableOpacity
                      style={styles.detailActionSec}
                      onPress={() => {
                        const target = detailInvoice;
                        setDetailInvoice(null);
                        setDraft(draftFromInvoice(target));
                        setFormVisible(true);
                        openInteractiveSefazModal(target);
                      }}
                    >
                      <Ionicons name="cloud-download-outline" size={15} color={colors.primaryDark} />
                      <Text style={styles.detailActionSecText}>Importar</Text>
                    </TouchableOpacity>
                  ) : detailInvoice.qrUrl ? (
                    <TouchableOpacity
                      style={styles.detailActionSec}
                      onPress={() => Linking.openURL(detailInvoice.qrUrl).catch(() => {})}
                    >
                      <Ionicons name="open-outline" size={15} color={colors.primaryDark} />
                      <Text style={styles.detailActionSecText}>Abrir SEFAZ</Text>
                    </TouchableOpacity>
                  ) : null}

                  <TouchableOpacity
                    style={styles.detailActionDel}
                    onPress={() => handleDeleteInvoice(detailInvoice)}
                  >
                    <Ionicons name="trash-outline" size={15} color={colors.red} />
                    <Text style={[styles.detailActionSecText, { color: colors.red }]}>Excluir</Text>
                  </TouchableOpacity>
                </View>
              </View>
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
              style={[styles.exportOptionBtn, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}
              disabled={exporting}
              onPress={() => runInvoiceExport('pdf', summary.list, 'danfe_boalista')}
            >
              <Ionicons name="document-attach" size={20} color="#B91C1C" />
              <View style={{ flex: 1 }}>
                <Text style={styles.exportOptTitle}>DANFE Estilo NF-e (.pdf)</Text>
                <Text style={styles.exportOptSub}>Espelho A4 padrão NF-e com código de barras, chave e itens</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
            </TouchableOpacity>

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

      {/* Modal 5: Consulta Oficial SEFAZ (para CAPTCHA / Chave 44 dígitos / JS) */}
      <Modal
        visible={sefazModalVisible && Platform.OS !== 'web'}
        animationType="slide"
        onRequestClose={() => setSefazModalVisible(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.white }} edges={['top', 'bottom']}>
          <View style={styles.sefazModalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sefazModalTitle}>Consulta Oficial SEFAZ</Text>
              <Text style={styles.sefazModalSub} numberOfLines={1}>
                {sefazModalKey
                  ? 'Chave pré-preenchida • confirme o código se solicitado'
                  : 'Aguarde o cupom abrir para importar itens e valor total'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.sefazOcrJumpBtn}
              onPress={() => {
                setSefazModalVisible(false);
                openPhotoOcrModal('merge_draft');
              }}
            >
              <Ionicons name="camera-outline" size={14} color="#6D28D9" />
              <Text style={styles.sefazOcrJumpText}>Foto (OCR)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ padding: 6 }}
              onPress={() => setSefazModalVisible(false)}
            >
              <Ionicons name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {sefazModalLoading && (
            <View style={styles.sefazModalLoadingBar}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.sefazModalLoadingText}>Carregando portal SEFAZ...</Text>
            </View>
          )}

          {Platform.OS !== 'web' && Boolean(sefazModalUrl) && (
            <WebView
              ref={sefazModalWebRef}
              source={{ uri: sefazModalUrl }}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              mixedContentMode="always"
              userAgent={MOBILE_CHROME_UA}
              style={{ flex: 1 }}
              onLoadStart={() => setSefazModalLoading(true)}
              onLoadEnd={() => {
                setSefazModalLoading(false);
                sefazModalWebRef.current?.injectJavaScript(
                  buildPrefillKeyAndAutoCaptureJs(sefazModalKey)
                );
              }}
              onMessage={handleSefazModalMessage}
              onError={() => {
                setSefazModalLoading(false);
              }}
            />
          )}

          <View style={styles.sefazModalFooter}>
            {Boolean(sefazModalKey) && (
              <TouchableOpacity
                style={styles.sefazModalSecBtn}
                onPress={async () => {
                  try {
                    await Clipboard.setStringAsync(sefazModalKey);
                  } catch (e) {}
                  Alert.alert('Chave copiada', 'Chave de acesso de 44 dígitos copiada.');
                }}
              >
                <Ionicons name="copy-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.sefazModalSecText}>Copiar Chave</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.sefazModalPrimBtn}
              onPress={() => {
                sefazModalWebRef.current?.injectJavaScript(SEFAZ_MANUAL_CAPTURE_JS);
              }}
            >
              <Ionicons name="download-outline" size={17} color={colors.white} />
              <Text style={styles.sefazModalPrimText}>Capturar Itens desta Tela</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Modal 6: Importar Nota por Foto (OCR offline Google ML Kit) */}
      <Modal
        visible={ocrModalVisible}
        animationType="slide"
        onRequestClose={closePhotoOcrModal}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: ocrStep === 'camera' ? '#000' : colors.white }} edges={['top', 'bottom']}>
          {ocrModalVisible && ocrStep === 'camera' && Platform.OS !== 'web' ? (
            <View style={{ flex: 1, backgroundColor: '#000' }}>
              <CameraView
                ref={ocrCameraRef}
                style={StyleSheet.absoluteFillObject}
                facing="back"
                enableTorch={ocrTorch && ocrModalVisible}
                active={ocrModalVisible && ocrStep === 'camera' && !ocrProcessing}
              />
              <View style={styles.ocrCamTopBar}>
                <TouchableOpacity
                  style={styles.ocrCamIconBtn}
                  onPress={() => setOcrStep(ocrDraftData ? 'review' : 'choose')}
                >
                  <Ionicons name="arrow-back" size={22} color={colors.white} />
                </TouchableOpacity>
                <Text style={styles.ocrCamTopTitle}>Fotografar Nota Fiscal</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    style={styles.ocrCamIconBtn}
                    onPress={() => setOcrTorch((t) => !t)}
                  >
                    <Ionicons name={ocrTorch ? 'flash' : 'flash-off'} size={20} color={colors.white} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.ocrCamIconBtn}
                    onPress={closePhotoOcrModal}
                  >
                    <Ionicons name="close" size={22} color={colors.white} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.ocrCamFrameWrap} pointerEvents="none">
                <View style={styles.ocrCamFrame} />
                <Text style={styles.ocrCamHint}>
                  Enquadre a tabela de produtos da nota com boa nitidez
                </Text>
              </View>

              <View style={[styles.ocrCamShutterWrap, { paddingBottom: Math.max(20, insets.bottom + 14) }]}>
                <TouchableOpacity
                  style={styles.ocrShutterBtn}
                  disabled={ocrProcessing}
                  onPress={handleCaptureOcrPhoto}
                >
                  {ocrProcessing ? (
                    <ActivityIndicator color={colors.primaryDark} size="small" />
                  ) : (
                    <View style={styles.ocrShutterInner} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={{ flex: 1, backgroundColor: colors.white }}>
              <View style={styles.sefazModalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sefazModalTitle}>Importar Nota por Foto (OCR)</Text>
                  <Text style={styles.sefazModalSub} numberOfLines={1}>
                    {ocrTargetMode === 'merge_draft'
                      ? 'Os itens lidos serão adicionados à nota atual'
                      : 'Leitura offline no aparelho (NF-e 55 e NFC-e 65)'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={{ padding: 6 }}
                  onPress={closePhotoOcrModal}
                >
                  <Ionicons name="close" size={24} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              {ocrStep === 'choose' ? (
                <ScrollView
                  contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: modalBottomPad }}
                  showsVerticalScrollIndicator={false}
                >
                  <View style={styles.ocrTipsCard}>
                    <Ionicons name="bulb-outline" size={20} color="#6D28D9" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ocrTipsTitle}>Dicas para uma leitura fiel</Text>
                      <Text style={styles.ocrTipsText}>
                        Apoie a nota em uma superfície plana e bem iluminada. Para notas grandes (DANFE A4 com muitos itens), você pode tirar 2 ou mais fotos pegando a tabela em partes e juntar tudo antes de aplicar.
                      </Text>
                    </View>
                  </View>

                  {Platform.OS !== 'web' ? (
                    <>
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: '#6D28D9', flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 15 }]}
                        onPress={openOcrCamera}
                      >
                        <Ionicons name="camera" size={20} color={colors.white} />
                        <Text style={[styles.primaryBtnText, { fontSize: 15 }]}>Tirar Foto da Nota</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.secondaryBtn, { marginTop: 0, flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 14, borderColor: '#C4B5FD', backgroundColor: '#F5F3FF' }]}
                        onPress={() => handlePickOcrGallery(false)}
                      >
                        <Ionicons name="images-outline" size={20} color="#6D28D9" />
                        <Text style={[styles.secondaryBtnText, { color: '#6D28D9', fontSize: 14 }]}>
                          Escolher Foto da Galeria
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <View style={{ gap: 10 }}>
                      <Text style={styles.fieldLabel}>
                        OCR por câmera funciona nativamente no app Android/iOS. Na web, cole o texto da nota para testar o parser:
                      </Text>
                      <TextInput
                        style={[styles.input, { minHeight: 130, textAlignVertical: 'top' }]}
                        multiline
                        value={ocrWebText}
                        onChangeText={setOcrWebText}
                        placeholder="Cole aqui o texto lido de uma DANFE ou cupom..."
                      />
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: '#6D28D9' }]}
                        onPress={() => {
                          const parsed = parseInvoiceOcrResult(ocrWebText);
                          if (!parsed.ok) {
                            Alert.alert('Texto vazio', 'Cole um texto com loja, valor ou itens.');
                            return;
                          }
                          ocrDraftRef.current = parsed;
                          ocrPhotosCountRef.current = 1;
                          setOcrDraftData(parsed);
                          setOcrPhotosCount(1);
                          setOcrStep('review');
                        }}
                      >
                        <Text style={styles.primaryBtnText}>Interpretar Texto</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </ScrollView>
              ) : (
                <View style={{ flex: 1 }}>
                  {ocrProcessing ? (
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
                      <ActivityIndicator size="large" color="#6D28D9" />
                      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' }}>
                        Lendo texto da foto no aparelho...
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textSecondary, textAlign: 'center' }}>
                        Reconstruindo linhas e colunas da tabela de produtos (offline).
                      </Text>
                    </View>
                  ) : (
                    <>
                      <ScrollView
                        showsVerticalScrollIndicator={true}
                        contentContainerStyle={{ padding: 14, paddingBottom: 16 }}
                      >
                        <View style={styles.ocrSummaryCard}>
                          {ocrPhotoUri ? (
                            <Image source={{ uri: ocrPhotoUri }} style={styles.ocrThumb} />
                          ) : (
                            <View style={[styles.ocrThumb, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#EDE9FE' }]}>
                              <Ionicons name="document-text" size={24} color="#6D28D9" />
                            </View>
                          )}
                          <View style={{ flex: 1 }}>
                            <View style={styles.ocrCountBadge}>
                              <Text style={styles.ocrCountBadgeText}>
                                {ocrPhotosCount} foto(s) • {ocrDraftData?.items?.length || 0} item(ns)
                              </Text>
                            </View>
                            <Text style={styles.ocrStoreName} numberOfLines={2}>
                              {ocrDraftData?.storeName || 'Estabelecimento não identificado'}
                            </Text>
                            <Text style={styles.ocrTotalText}>
                              Total detectado: {formatCurrencyBRL(ocrDraftData?.totalValue || 0)}
                            </Text>
                          </View>
                        </View>

                        <Text style={[styles.fieldLabel, { marginTop: 10 }]}>
                          Itens identificados (toque na lixeira para remover linhas erradas):
                        </Text>

                        {!ocrDraftData?.items?.length ? (
                          <View style={styles.ocrEmptyItems}>
                            <Ionicons name="alert-circle-outline" size={24} color="#B45309" />
                            <Text style={{ flex: 1, fontSize: 12, color: '#92400E', fontWeight: '600' }}>
                              Nenhum item estruturado foi separado automaticamente. Tire uma foto mais próxima da tabela de itens ou verifique o texto lido abaixo.
                            </Text>
                          </View>
                        ) : (
                          ocrDraftData.items.map((it, idx) => (
                            <View key={`${idx}_${it.name}`} style={styles.draftItemRow}>
                              <View style={{ flex: 1, marginRight: 8 }}>
                                <Text style={styles.draftItemText} numberOfLines={2}>
                                  {it.qty} {it.unit || 'UN'} × {it.name}
                                </Text>
                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                  Unit.: {formatCurrencyBRL(it.unitPrice)} • Total: {formatCurrencyBRL(it.total)}
                                  {it.code ? ` • Cód ${it.code}` : ''}
                                </Text>
                              </View>
                              <TouchableOpacity
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                onPress={() => {
                                  setOcrDraftData((prev) => {
                                    if (!prev) return prev;
                                    const next = prev.items.filter((_, i) => i !== idx);
                                    return { ...prev, items: next, itemsCount: next.length };
                                  });
                                }}
                              >
                                <Ionicons name="trash-outline" size={18} color={colors.red} />
                              </TouchableOpacity>
                            </View>
                          ))
                        )}

                        <TouchableOpacity
                          style={styles.ocrRawToggle}
                          onPress={() => setOcrRawTextVisible((v) => !v)}
                        >
                          <Ionicons name={ocrRawTextVisible ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
                          <Text style={styles.ocrRawToggleText}>
                            {ocrRawTextVisible ? 'Ocultar texto lido pelo OCR' : 'Ver texto lido pelo OCR'}
                          </Text>
                        </TouchableOpacity>
                        {ocrRawTextVisible && (
                          <View style={styles.ocrRawBox}>
                            <Text style={styles.ocrRawText}>
                              {ocrDraftData?.rawText || '(vazio)'}
                            </Text>
                          </View>
                        )}
                      </ScrollView>

                      <View style={[styles.sefazModalFooter, { paddingBottom: Math.max(10, insets.bottom + 8) }]}>
                        <TouchableOpacity
                          style={[styles.sefazModalSecBtn, { backgroundColor: '#F5F3FF', borderWidth: 1, borderColor: '#C4B5FD' }]}
                          onPress={() => {
                            if (Platform.OS === 'web') {
                              setOcrStep('choose');
                              return;
                            }
                            Alert.alert(
                              'Adicionar outra foto',
                              'Escolha como adicionar mais uma parte desta mesma nota:',
                              [
                                { text: 'Cancelar', style: 'cancel' },
                                { text: 'Galeria', onPress: () => handlePickOcrGallery(true) },
                                { text: 'Câmera', onPress: () => openOcrCamera() },
                              ]
                            );
                          }}
                        >
                          <Ionicons name="add-circle-outline" size={16} color="#6D28D9" />
                          <Text style={[styles.sefazModalSecText, { color: '#6D28D9' }]}>+ Mais 1 Foto</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.sefazModalPrimBtn, { backgroundColor: '#6D28D9' }]}
                          onPress={() => handleApplyOcrToDraft({ saveImmediately: false })}
                        >
                          <Ionicons name="checkmark-circle" size={17} color={colors.white} />
                          <Text style={styles.sefazModalPrimText}>
                            {ocrTargetMode === 'merge_draft' && draftRef.current?.id
                              ? 'Importar e Salvar'
                              : 'Aplicar na Nota'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  )}
                </View>
              )}
            </View>
          )}
        </SafeAreaView>
      </Modal>

      {/* WebView oculto para ler DOM da SEFAZ com observer após redirects */}
      {Boolean(hiddenWebUrl) && Platform.OS !== 'web' && (
        <View style={{ width: 1, height: 1, opacity: 0.01, position: 'absolute', left: -9999 }} pointerEvents="none">
          <WebView
            ref={hiddenWebRef}
            source={{ uri: hiddenWebUrl }}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            mixedContentMode="always"
            userAgent={MOBILE_CHROME_UA}
            onLoadEnd={() => {
              hiddenWebRef.current?.injectJavaScript(SEFAZ_DOM_OBSERVER_JS);
            }}
            onMessage={handleHiddenWebViewMessage}
            onError={() => {
              resolveHiddenWeb(null);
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
  headerActions: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  headerActionText: { color: colors.white, fontSize: 11.5, fontWeight: '800' },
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
  pinnedModalFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 10,
    marginTop: 4,
    backgroundColor: colors.white,
  },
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
  sefazModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    backgroundColor: colors.white,
    gap: 8,
  },
  sefazModalTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  sefazModalSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  sefazModalLoadingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: colors.primaryTint,
    borderBottomWidth: 1,
    borderBottomColor: colors.primarySoft,
  },
  sefazModalLoadingText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  sefazModalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.white,
  },
  sefazModalSecBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  sefazModalSecText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  sefazModalPrimBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  sefazModalPrimText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.white,
  },
  sefazOcrJumpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#C4B5FD',
  },
  sefazOcrJumpText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#6D28D9',
  },
  ocrCamTopBar: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    zIndex: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ocrCamTopTitle: {
    flex: 1,
    textAlign: 'center',
    color: colors.white,
    fontSize: 15,
    fontWeight: '800',
  },
  ocrCamIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ocrCamFrameWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  ocrCamFrame: {
    width: '92%',
    height: '62%',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
    borderRadius: 16,
    borderStyle: 'dashed',
  },
  ocrCamHint: {
    marginTop: 12,
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    textAlign: 'center',
  },
  ocrCamShutterWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
  },
  ocrShutterBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#6D28D9',
  },
  ocrShutterInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.white,
  },
  ocrTipsCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#F5F3FF',
    borderWidth: 1,
    borderColor: '#DDD6FE',
    borderRadius: radius.lg,
    padding: 14,
  },
  ocrTipsTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#4C1D95',
    marginBottom: 4,
  },
  ocrTipsText: {
    fontSize: 12.5,
    color: '#5B21B6',
    lineHeight: 18,
  },
  ocrSummaryCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.lg,
    padding: 10,
    alignItems: 'center',
  },
  ocrThumb: {
    width: 58,
    height: 74,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
  },
  ocrCountBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#EDE9FE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    marginBottom: 4,
  },
  ocrCountBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#6D28D9',
  },
  ocrStoreName: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  ocrTotalText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primaryDark,
    marginTop: 2,
  },
  ocrEmptyItems: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radius.md,
    padding: 10,
    marginBottom: 8,
  },
  ocrRawToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    marginTop: 8,
  },
  ocrRawToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  ocrRawBox: {
    backgroundColor: '#0F172A',
    borderRadius: radius.md,
    padding: 10,
  },
  ocrRawText: {
    color: '#E2E8F0',
    fontSize: 11,
    lineHeight: 16,
  },
});
