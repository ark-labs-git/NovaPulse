import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Alert, Animated, AppState, BackHandler, Image, Linking,
  Platform, Pressable, ScrollView, Share, StyleSheet, Switch, Text as NativeText, type TextProps,
  TextInput, useColorScheme,
  useWindowDimensions, View
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Battery from 'expo-battery';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LineIcon, type IconName } from './src/LineIcon';
import { addReading, batteryPercent, defaults, formatBytes, medianRate, recommendations, storageUsage, type Palette, type Preferences,
  type Reading, type SavedData, type Theme } from './src/model';
import { highContrastTokens, paletteIds, paletteSwatch, paletteTokens } from './src/palettes';
import { mapBatteryState, readDevice } from './src/telemetry';
import { loadData, saveData } from './src/storage';
import { translate, type StringKey } from './src/strings';
import { runBenchmark } from './src/benchmark';
import { shareCsv, sharePdf } from './src/export';
import { androidApkDownloadUrl, checkAndroidVersion, compareVersions } from './src/updates';
import { cacheSummary, cleanExports } from './src/cleanup';

const appVersion: string = require('./app.json').expo.version;
let largeTextScale = 1;

function Text(props: TextProps) {
  const flattened = StyleSheet.flatten(props.style);
  const style = flattened?.fontSize
    ? { ...flattened, fontSize: flattened.fontSize * largeTextScale }
    : props.style;
  return <NativeText {...props} style={style} />;
}

type Tab = 'home' | 'tools' | 'history' | 'settings';
type Detail = 'battery' | 'storage' | 'device' | 'performance' | 'cleanup' | 'feedback' |
  'gaming' | 'phoneSettings' | 'record';
type Colors = { bg: string; card: string; raised: string; text: string; muted: string;
  line: string; lineLight: string; accent: string; accentBorder: string; onAccent: string; tint: string; hero: string };
function colors(light: boolean, palette: Palette, highContrast = false): Colors {
  const mode = light ? 'light' : 'dark';
  const source = paletteTokens(palette, mode);
  const tokens = highContrast ? highContrastTokens(source, mode) : source;
  return {
    bg: tokens['--bg-deep'], card: tokens['--bg-card'], raised: tokens['--bg-subtle'],
    text: tokens['--text-white'], muted: tokens['--text-gray'], line: tokens['--border-dim'],
    lineLight: tokens['--border-light'], accent: tokens['--accent'], accentBorder: tokens['--accent-border'],
    onAccent: tokens['--inverse-fg'],
    tint: tokens['--accent-soft'], hero: tokens['--hero-grad-a']
  };
}
const tabs: { id: Tab; icon: IconName }[] = [
  { id: 'home', icon: 'home' }, { id: 'tools', icon: 'tools' },
  { id: 'history', icon: 'history' }, { id: 'settings', icon: 'settings' }
];
const tools: { id: Exclude<Detail, 'record'>; icon: IconName; desc: StringKey }[] = [
  { id: 'battery', icon: 'battery', desc: 'batteryDesc' },
  { id: 'storage', icon: 'storage', desc: 'storageDesc' },
  { id: 'device', icon: 'device', desc: 'deviceDesc' },
  { id: 'performance', icon: 'bolt', desc: 'performanceDesc' },
  { id: 'cleanup', icon: 'storage', desc: 'cleanupDesc' },
  { id: 'feedback', icon: 'share', desc: 'feedbackDesc' },
  { id: 'gaming', icon: 'bolt', desc: 'gamingDesc' },
  { id: 'phoneSettings', icon: 'settings', desc: 'phoneSettingsDesc' }
];
const locale = () => Intl.DateTimeFormat().resolvedOptions().locale;

function MobileApp() {
  const initial = useRef(defaults(locale()));
  const dataRef = useRef<SavedData>(initial.current);
  const [data, setData] = useState(initial.current);
  const [ready, setReady] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [tab, setTab] = useState<Tab>('home');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [record, setRecord] = useState<Reading | null>(null);
  const [intro, setIntro] = useState<number | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState<{ at: number; level: number } | null>(null);
  const sessionRef = useRef<{ at: number; level: number } | null>(null);
  const sessionBusy = useRef(false);
  const [sessionPending, setSessionPending] = useState(false);
  const [sessionResult, setSessionResult] = useState<{ seconds: number; change: number | null } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [testProgress, setTestProgress] = useState<number | null>(null);
  const testCancel = useRef(false);
  const testRunning = useRef(false);
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'ok' | 'available' | 'error' | 'downloading' | 'downloadError'>('idle');
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const updateRunning = useRef(false);
  const [cache, setCache] = useState<{ count: number; bytes: number } | null>(null);
  const [feedbackTitle, setFeedbackTitle] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const systemScheme = useColorScheme();
  const { width } = useWindowDimensions();
  const p = data.preferences;
  const light = p.theme === 'light' || (p.theme === 'system' && systemScheme === 'light');
  const c = colors(light, p.palette, p.highContrast);
  const t = (key: StringKey) => translate(p.language, key);

  const notify = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(''), 3500);
  }, []);

  const commit = useCallback((next: SavedData) => {
    dataRef.current = next;
    setData(next);
    try { saveData(next); return true; }
    catch { notify(translate(next.preferences.language, 'storageError')); return false; }
  }, [notify]);

  const changePref = (patch: Partial<Preferences>) => {
    commit({ ...dataRef.current, preferences: { ...dataRef.current.preferences, ...patch } });
  };
  const refresh = useCallback(async () => {
    try { setReading(await readDevice()); } catch { setReading(null); }
  }, []);

  const checkUpdates = useCallback(async () => {
    if (Platform.OS !== 'android' || updateRunning.current) return;
    updateRunning.current = true;
    setUpdateState('checking');
    try {
      const version = await checkAndroidVersion();
      commit({ ...dataRef.current, update: { checkedAt: Date.now(), version } });
      setUpdateState(compareVersions(version, appVersion) > 0 ? 'available' : 'ok');
    } catch { setUpdateState('error'); }
    finally { updateRunning.current = false; }
  }, [commit]);

  const downloadUpdate = useCallback(async () => {
    const version = dataRef.current.update?.version;
    if (Platform.OS !== 'android' || !version || updateRunning.current) return;
    updateRunning.current = true;
    setUpdateState('downloading');
    setDownloadProgress(0);
    const filename = `NovaPulse-Mobile-Android-${version}.apk`;
    const destination = FileSystem.cacheDirectory ? FileSystem.cacheDirectory + filename : null;
    try {
      if (!destination) throw new Error('No app cache directory');
      const previous = await FileSystem.getInfoAsync(destination);
      if (previous.exists) await FileSystem.deleteAsync(destination, { idempotent: true });
      const task = FileSystem.createDownloadResumable(
        androidApkDownloadUrl(version), destination, { headers: { Accept: 'application/octet-stream' } },
        progress => {
          if (progress.totalBytesExpectedToWrite > 0) {
            setDownloadProgress(Math.min(100, Math.round(progress.totalBytesWritten / progress.totalBytesExpectedToWrite * 100)));
          }
        }
      );
      const result = await task.downloadAsync();
      if (!result || result.status < 200 || result.status >= 300) throw new Error('APK download failed');
      const info = await FileSystem.getInfoAsync(result.uri);
      if (!info.exists || !('size' in info) || info.size < 1024) throw new Error('APK download was incomplete');
      const contentUri = await FileSystem.getContentUriAsync(result.uri);
      await IntentLauncher.startActivityAsync('android.intent.action.INSTALL_PACKAGE', {
        data: contentUri,
        type: 'application/vnd.android.package-archive',
        flags: 1
      });
      setUpdateState('available');
    } catch {
      setUpdateState('downloadError');
      notify(t('updateDownloadError'));
    } finally {
      setDownloadProgress(null);
      updateRunning.current = false;
    }
  }, [notify, t]);

  useEffect(() => {
    if (!ready || Platform.OS !== 'android') return;
    const saved = dataRef.current;
    const last = saved.update;
    if (last?.version) setUpdateState(compareVersions(last.version, appVersion) > 0 ? 'available' : 'ok');
    if (saved.preferences.autoUpdates && (!last || Date.now() - last.checkedAt >= 86400000)) checkUpdates();
  }, [ready, checkUpdates]);

  useEffect(() => {
    if (detail !== 'performance') testCancel.current = true;
    if (detail === 'cleanup') {
      try { setCache(cacheSummary()); } catch { setCache(null); }
    }
  }, [detail]);

  const startTest = async () => {
    if (testRunning.current) return;
    testRunning.current = true;
    testCancel.current = false;
    setTestProgress(0);
    try {
      const result = await runBenchmark(setTestProgress, () => testCancel.current);
      if (result && !testCancel.current) {
        const saved = dataRef.current;
        if (commit({ ...saved, benchmarks: [result, ...saved.benchmarks].slice(0, 30) }))
          notify(translate(dataRef.current.preferences.language, 'testSaved'));
      }
    } catch { notify(translate(dataRef.current.preferences.language, 'noReading')); }
    finally { testRunning.current = false; setTestProgress(null); }
  };

  const stopSession = useCallback(async () => {
    const active = sessionRef.current;
    if (!active) return;
    sessionRef.current = null;
    setSession(null);
    sessionBusy.current = true;
    setSessionPending(true);
    const seconds = Math.max(0, Math.floor((Date.now() - active.at) / 1000));
    let end: number | null = null;
    try { end = batteryPercent(await Battery.getBatteryLevelAsync()); } catch { /* Reading unavailable. */ }
    setSessionResult({ seconds, change: end === null ? null : end - active.level });
    sessionBusy.current = false;
    setSessionPending(false);
  }, []);

  const startSession = async () => {
    if (sessionBusy.current || sessionRef.current) return;
    sessionBusy.current = true;
    setSessionPending(true);
    let level: number | null = null;
    try { level = batteryPercent(await Battery.getBatteryLevelAsync()); } catch { /* Reading unavailable. */ }
    if (level === null || AppState.currentState !== 'active') notify(t('sessionUnavailable'));
    else {
      const current = { at: Date.now(), level };
      sessionRef.current = current;
      setNow(current.at); setSession(current); setSessionResult(null);
    }
    sessionBusy.current = false;
    setSessionPending(false);
  };

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') stopSession();
    });
    return () => { clearInterval(timer); listener.remove(); };
  }, [session, stopSession]);
  useEffect(() => {
    if (detail !== 'battery' && sessionRef.current) stopSession();
  }, [detail, session, stopSession]);

  useEffect(() => {
    let active = true;
    loadData(locale()).then(saved => {
      if (!active) return;
      dataRef.current = saved;
      setData(saved);
      if (!saved.preferences.introSeen) setIntro(0);
    }).catch(() => {
      if (active) notify(translate(initial.current.preferences.language, 'loadError'));
    }).finally(() => { if (active) setReady(true); });
    refresh();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const level = Battery.addBatteryLevelListener(event => {
      const value = event.batteryLevel;
      setReading(old => old && ({ ...old, battery: value >= 0 && value <= 1 ? Math.round(value * 100) : null }));
    });
    const state = Battery.addBatteryStateListener(event => {
      setReading(old => old && ({ ...old, batteryState: mapBatteryState(event.batteryState) }));
    });
    const interval = setInterval(() => { if (AppState.currentState === 'active') refresh(); }, 60000);
    return () => {
      active = false;
      appState.remove(); level.remove(); state.remove(); clearInterval(interval);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, [notify, refresh]);

  const analyze = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await readDevice();
      setReading(result);
      if (commit({ ...dataRef.current, history: addReading(dataRef.current.history, result) })) notify(t('saved'));
    } catch { notify(t('noReading')); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const openDetail = (id: Detail, item?: Reading) => {
    setDetail(id); setRecord(item ?? null); setChecked([]);
  };
  const switchTab = (id: Tab) => { setTab(id); setDetail(null); setRecord(null); setChecked([]); setNotice(''); };
  const endIntro = () => { setIntro(null); changePref({ introSeen: true }); };
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (intro !== null) {
        setIntro(null);
        commit({ ...dataRef.current, preferences: { ...dataRef.current.preferences, introSeen: true } });
        return true;
      }
      if (detail) { setDetail(null); setRecord(null); return true; }
      if (tab !== 'home') { setTab('home'); return true; }
      return false;
    });
    return () => handler.remove();
  }, [intro, detail, tab, commit]);
  const nextIntro = () => {
    if (intro === null || intro >= 2) endIntro();
    else setIntro(intro + 1);
  };
  const date = (timestamp: number) => new Date(timestamp).toLocaleString(p.language, {
    dateStyle: 'medium', timeStyle: 'short'
  });
  const reportText = (r: Reading) => [
    t('report'), date(r.at), '', t('model') + ' · ' + (r.model || t('unknown')),
    t('os') + ' · ' + (r.os || t('unknown')), t('memory') + ' · ' + formatBytes(r.memory, p.language),
    t('battery') + ' · ' + (r.battery === null ? t('unknown') : r.battery + '%') + ' · ' + t(r.batteryState),
    t('lowPower') + ' · ' + (r.lowPower === null ? t('unknown') : t(r.lowPower ? 'on' : 'off')),
    t('free') + ' · ' + formatBytes(r.free, p.language),
    t('total') + ' · ' + formatBytes(r.total, p.language)
  ].join('\n');
  const share = async (r: Reading) => {
    try { await Share.share({ message: reportText(r), title: t('report') }); }
    catch { notify(t('shareError')); }
  };
  const openSystem = async (kind: 'battery' | 'storage' | 'general') => {
    if (Platform.OS === 'android') {
      try {
        const action = kind === 'battery' ? 'android.intent.action.POWER_USAGE_SUMMARY'
          : kind === 'storage' ? 'android.settings.INTERNAL_STORAGE_SETTINGS' : 'android.settings.SETTINGS';
        await Linking.sendIntent(action);
        return;
      } catch { notify(t('settingsError')); }
    }
    const key = kind === 'general' ? 'iosGeneral' : kind === 'battery' ? 'iosBattery' : 'iosStorage';
    const androidKey = kind === 'general' ? 'settingsError' : kind === 'battery' ? 'androidBattery' : 'androidStorage';
    Alert.alert(t(kind === 'general' ? 'phoneSettings' : kind), t(Platform.OS === 'ios' ? key : androidKey));
  };
  const openLink = async (url: string) => {
    try { await Linking.openURL(url); } catch { notify(t('settingsError')); }
  };
  const clearHistory = () => Alert.alert(t('clear'), t('confirmClear'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('delete'), style: 'destructive', onPress: () => commit({ ...dataRef.current, history: [], benchmarks: [] }) }
  ]);
  const exportHistory = async () => {
    try { await shareCsv(dataRef.current.history, dataRef.current.benchmarks); }
    catch { notify(t('shareError')); }
  };
  const exportPdf = async () => {
    try {
      await sharePdf(dataRef.current.history, dataRef.current.benchmarks, dataRef.current.preferences.language);
      notify(t('reportGenerated'));
    } catch { notify(t('shareError')); }
  };
  const cleanup = () => Alert.alert(t('cleanupAction'), t('cleanupConfirm'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('delete'), style: 'destructive', onPress: () => {
      try { cleanExports(); setCache(cacheSummary()); notify(t('cleanupDone')); }
      catch { setCache(null); notify(t('cleanupError')); }
    } }
  ]);
  const openFeedback = () => {
    if (!feedbackTitle.trim() || !feedbackMessage.trim()) { notify(t('feedbackRequired')); return; }
    const body = feedbackMessage.trim() + '\n\nNovaPulse Mobile ' + appVersion + ' · ' + Platform.OS;
    openLink('https://github.com/ark-labs-git/NovaPulse/issues/new?title=' +
      encodeURIComponent(feedbackTitle.trim()) + '&body=' + encodeURIComponent(body));
  };
  const usage = storageUsage(reading?.free ?? null, reading?.total ?? null);
  const current = detail === 'record' ? record : reading;
  const s = makeStyles(c, light);
  const icon = (name: IconName, size = 22, color = c.accent) => <LineIcon name={name} size={size} color={color} />;
  const label = (key: StringKey) => <Text style={s.label}>{t(key)}</Text>;
  const button = (text: string, onPress: () => void, primary = false, glyph?: IconName, disabled = false) =>
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.button, primary ? s.primary : s.secondary, pressed && s.pressed, disabled && s.disabled]}>
      {glyph && icon(glyph, 19, primary ? c.onAccent : c.accent)}
      <Text style={[s.buttonText, { color: primary ? c.onAccent : c.text }]}>{text}</Text>
    </Pressable>;
  const meter = (percent: number | null) => <View style={s.track} accessibilityRole="progressbar"
    accessibilityValue={percent === null ? undefined : { min: 0, max: 100, now: percent }}>
    <View style={[s.fill, { width: (percent ?? 0) + '%' }]} />
  </View>;
  const updateStatus = () => {
    const key: StringKey = updateState === 'checking' ? 'checkingUpdates'
      : updateState === 'downloading' ? 'downloadingUpdate'
      : updateState === 'available' ? 'updateAvailable'
      : updateState === 'downloadError' ? 'updateDownloadError'
      : updateState === 'ok' ? 'upToDate' : 'updateError';
    return <Text style={s.small} accessibilityLiveRegion="polite">
      {t(key)}{updateState === 'available' || updateState === 'downloading' || updateState === 'downloadError'
        ? ' · ' + data.update?.version : ''}
      {updateState === 'downloading' && downloadProgress !== null ? ` · ${downloadProgress}%` : ''}
    </Text>;
  };
  const updateDownloadControl = () => <>
    {button(t(updateState === 'downloading' ? 'downloadingUpdate' : 'downloadUpdate'), downloadUpdate,
      true, updateState === 'downloading' ? undefined : 'arrow', updateState === 'downloading')}
    {updateState === 'downloading' && meter(downloadProgress)}
    <Text style={s.small}>{t('downloadInstallNote')}</Text>
  </>;
  const row = (key: StringKey, value: string) => <View style={s.dataRow}>
    <Text style={s.rowLabel}>{t(key)}</Text><Text selectable style={s.rowValue}>{value}</Text>
  </View>;
  const metric = (id: 'battery' | 'storage', value: string, percent: number | null, sub: string) =>
    <Pressable accessibilityRole="button" onPress={() => openDetail(id)}
      style={({ pressed }) => [s.card, s.metric, width >= 650 && s.half, pressed && s.pressed]}>
      <View style={s.cardTop}><View style={s.iconBox}>{icon(id)}</View>{icon('arrow', 18, c.muted)}</View>
      <Text style={s.metricLabel}>{t(id)}</Text><Text style={s.metricValue}>{value}</Text>
      {meter(percent)}<Text style={s.small}>{sub}</Text>
    </Pressable>;
  const option = <T extends string>(value: T, selected: T, title: string, onPress: () => void) =>
    <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: value === selected }}
      onPress={onPress} style={[s.option, value === selected && s.optionActive]}>
      <Text style={[s.optionText, value === selected && { color: c.accent }]}>{title}</Text>
    </Pressable>;
  const paletteOption = (value: Palette) => {
    const swatch = paletteSwatch(value);
    const active = value === p.palette;
    return <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: active }}
      onPress={() => changePref({ palette: value })}
      style={[s.paletteOption, active && s.paletteOptionActive]}>
      <View style={[s.paletteSwatch, { backgroundColor: swatch.bg, borderColor: c.lineLight }]}>
        <View style={[s.paletteSwatchAccent, { backgroundColor: swatch.accent }]} />
        <View style={[s.paletteSwatchDot, { backgroundColor: swatch.accent, borderColor: swatch.bg }]} />
      </View>
      <Text style={[s.optionText, active && { color: c.text }]}>{t(value)}</Text>
    </Pressable>;
  };
  const toggle = (key: 'showBattery' | 'showStorage' | 'showDevice' | 'autoUpdates' |
    'largeText' | 'highContrast' | 'simpleMode' | 'alertsEnabled') =>
    <View style={s.dataRow} key={key}>
      <Text style={[s.rowLabel, { flex: 1 }]}>{t(key)}</Text>
      <Switch accessibilityLabel={t(key)} value={p[key]} onValueChange={value => changePref({ [key]: value })}
        trackColor={{ true: c.accent }} />
    </View>;
  const rate = (rates: number[]) => new Intl.NumberFormat(p.language, { maximumFractionDigits: 0 }).format(medianRate(rates));
  const chart = () => {
    const values = data.benchmarks.slice(0, 12).reverse().map(b => medianRate(b.rates));
    const max = Math.max(...values, 1);
    return <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 90, gap: 5 }}>
      {values.map((value, index) => <View key={index} style={{ flex: 1, height: Math.max(3, value / max * 85),
        backgroundColor: c.accent, borderRadius: 3 }} />)}
    </View>;
  };
  const trend = (kind: 'battery' | 'storage') => {
    const values = data.history.slice(0, 12).reverse().map(r =>
      kind === 'battery' ? r.battery : storageUsage(r.free, r.total));
    const valid = values.filter((v): v is number => v !== null);
    if (!valid.length) return null;
    const average = Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
    return <View style={s.card}>
      <Text style={s.listTitle}>{t(kind)} · {average}%</Text>
      <Text style={s.small}>{t('trendAverage')} · {Math.max(...valid)}% {t('trendPeak')}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 75, gap: 5 }}>
        {values.map((v, i) => <View key={i} style={{ flex: 1, height: v === null ? 2 : Math.max(2, v * 0.7),
          borderRadius: 3, backgroundColor: v === null ? c.line : c.accent }} />)}
      </View>
    </View>;
  };
  largeTextScale = p.largeText ? 1.2 : 1;

  return <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}>
    <StatusBar style={light ? 'dark' : 'light'} />
    {!ready ? <View style={s.center}><ActivityIndicator color={c.accent} /></View> : intro !== null ?
      <View style={s.introPage}>
        <View style={s.headerInner}>
          <Text style={s.brand}>NOVAPULSE</Text>
          {button(t('skip'), endIntro)}
        </View>
        <ScrollView contentContainerStyle={s.introScroll}>
          <IntroScene key={intro} index={intro} color={c.accent} background={c.tint} borderColor={c.accentBorder}
            title={t((['intro1', 'intro2', 'intro3'] as const)[intro])}
            description={t((['intro1d', 'intro2d', 'intro3d'] as const)[intro])} styles={s} />
        </ScrollView>
        <View style={s.introBottom}>
          <View style={s.dots}>{[0, 1, 2].map(n => <View key={n} style={[s.dot, n <= intro && { backgroundColor: c.accent }]} />)}</View>
          {button(t(intro === 2 ? 'finish' : 'next'), nextIntro, true, 'arrow')}
        </View>
      </View> : <>
      <View style={s.header}>
        <View style={s.headerInner}>
          <View style={s.brandGroup}>
            <Image source={require('./assets/icon.png')} style={s.logo} accessibilityLabel="NovaPulse" />
            <View><Text style={s.brand}>NOVAPULSE</Text><Text style={s.brandSub}>{t('mobile')}</Text></View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('refresh')} onPress={refresh}
            style={({ pressed }) => [s.headerButton, pressed && s.pressed]}>{icon('refresh')}</Pressable>
        </View>
      </View>
      <ScrollView key={tab + ':' + detail} style={s.scroll} contentContainerStyle={s.scrollContent}
        showsVerticalScrollIndicator={false}>
        <View style={s.content}>
          {detail ? <>
            <Pressable accessibilityRole="button" onPress={() => { setDetail(null); setRecord(null); }}
              style={s.back}>{icon('back', 18)}<Text style={s.backText}>{t('back')}</Text></Pressable>
            <Text style={s.title}>{t(detail === 'record' ? 'report' : detail)}</Text>
            {detail === 'cleanup' && <View style={s.card}>
              <Text style={s.small}>{t('cleanupNote')}</Text>
              {row('cleanupCount', cache ? String(cache.count) + ' · ' + formatBytes(cache.bytes, p.language) : '—')}
              {button(t('cleanupAction'), cleanup, false, 'storage', !cache?.count)}
            </View>}
            {detail === 'feedback' && <View style={s.card}>
              <Text style={s.listTitle}>{t('feedbackTitle')}</Text>
              <TextInput accessibilityLabel={t('feedbackTitle')} value={feedbackTitle} onChangeText={setFeedbackTitle}
                maxLength={120} style={[s.option, { color: c.text, fontSize: p.largeText ? 19 : 16 }]}
                placeholder={t('feedbackTitle')} placeholderTextColor={c.muted} />
              <Text style={s.listTitle}>{t('feedbackMessage')}</Text>
              <TextInput accessibilityLabel={t('feedbackMessage')} value={feedbackMessage} onChangeText={setFeedbackMessage}
                maxLength={2500} multiline textAlignVertical="top"
                style={[s.option, { color: c.text, fontSize: p.largeText ? 19 : 16, minHeight: 120 }]}
                placeholder={t('feedbackMessage')} placeholderTextColor={c.muted} />
              <Text style={s.note}>{t('feedbackNote')}</Text>
              {button(t('feedbackOpen'), openFeedback, true, 'arrow')}
            </View>}
            {detail === 'phoneSettings' && <View style={s.card}>
              <Text style={s.small}>{t('phoneSettingsDesc')}</Text>
              {button(t('batterySettings'), () => openSystem('battery'), false, 'battery')}
              {button(t('storageSettings'), () => openSystem('storage'), false, 'storage')}
              {button(t('generalSettings'), () => openSystem('general'), false, 'settings')}
            </View>}
            {detail === 'gaming' && <View style={s.card}>
              <Text style={s.small}>{t('gamingDesc')}</Text>
              {(['gamingTip1', 'gamingTip2', 'gamingTip3'] as const).map(key =>
                <View key={key} style={s.checkRow}>
                  <View style={s.iconBox}>{icon('check', 17)}</View><Text style={s.checkText}>{t(key)}</Text>
                </View>)}
              {button(t('phoneSettings'), () => openSystem('general'), false, 'settings')}
            </View>}
            {detail === 'performance' && <View style={s.card}>
              <Text style={s.small}>{t('performanceNote')}</Text>
              {testProgress !== null && <>{meter(testProgress)}<Text style={s.small}>{testProgress}%</Text></>}
              {button(t(testProgress === null ? 'runTest' : 'stopTest'),
                testProgress === null ? startTest : () => { testCancel.current = true; }, true, 'bolt')}
              {data.benchmarks[0] && <>
                <Text style={s.listTitle}>{t('testResult')}</Text>
                <Text style={s.metricValue}>{rate(data.benchmarks[0].rates)}</Text>
                <Text style={s.small}>{t('testRate')} · {date(data.benchmarks[0].at)}</Text>
                {chart()}
                {button(t('exportCsv'), exportHistory, false, 'share')}
                {button(t('exportPdf'), exportPdf, false, 'share')}
              </>}
            </View>}
            {!['performance', 'cleanup', 'feedback', 'gaming', 'phoneSettings'].includes(detail) && (current ? <>
              {detail === 'record' && <Text style={s.subtitle}>{date(current.at)}</Text>}
              <View style={s.card}>
                {detail === 'battery' ? <>
                  <View style={s.cardTop}><View style={s.iconBox}>{icon('battery')}</View></View>
                  <Text style={s.metricValue}>{current.battery === null ? '—' : current.battery + '%'}</Text>
                  {meter(current.battery)}
                  {row('battery', t(current.batteryState))}
                  {row('lowPower', current.lowPower === null ? t('unknown') : t(current.lowPower ? 'on' : 'off'))}
                </> : detail === 'storage' ? <>
                  <Text style={s.metricValue}>{formatBytes(current.free, p.language)}</Text>
                  <Text style={s.small}>{t('free')}</Text>{meter(storageUsage(current.free, current.total) === null ? null : 100 - storageUsage(current.free, current.total)!)}
                  {row('used', formatBytes(current.free !== null && current.total !== null &&
                    current.total >= current.free ? current.total - current.free : null, p.language))}
                  {row('total', formatBytes(current.total, p.language))}
                </> : <>
                  {row('model', current.model || t('unknown'))}{row('os', current.os || t('unknown'))}
                  {row('memory', formatBytes(current.memory, p.language))}
                  {detail === 'record' && <>
                    {row('battery', current.battery === null ? t('unknown') : current.battery + '%')}
                    {row('free', formatBytes(current.free, p.language))}
                  </>}
                </>}
              </View>
              {detail === 'record' && button(t('share'), () => share(current), false, 'share')}
            </> : <Text style={s.subtitle}>{t('noReading')}</Text>)}
            {detail === 'battery' && <View style={s.card}>
              <Text style={s.listTitle}>{t('batterySession')}</Text>
              <Text style={s.small}>{t('sessionHint')}</Text>
              {(session || sessionResult) && row('sessionDuration', (() => {
                const seconds = session ? Math.max(0, Math.floor((now - session.at) / 1000)) : sessionResult!.seconds;
                return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
              })())}
              {sessionResult && row('sessionChange', sessionResult.change === null ? '—' :
                (sessionResult.change > 0 ? '+' : '') + sessionResult.change)}
              {button(t(session ? 'sessionStop' : 'sessionStart'), session ? stopSession : startSession,
                true, undefined, sessionPending)}
              <Text style={s.note}>{t('sessionNote')}</Text>
            </View>}
            {(detail === 'battery' || detail === 'storage') && <>
              {label('checklist')}
              <View style={s.card}>
                {(detail === 'battery' ? ['batteryTip1', 'batteryTip2', 'batteryTip3'] as const :
                  ['storageTip1', 'storageTip2', 'storageTip3'] as const).map((key, index) =>
                  <Pressable key={key} accessibilityRole="checkbox" accessibilityState={{ checked: checked.includes(index) }}
                    onPress={() => setChecked(old => old.includes(index) ? old.filter(n => n !== index) : [...old, index])}
                    style={s.checkRow}>
                    <View style={[s.checkbox, checked.includes(index) && { backgroundColor: c.tint }]}>
                      {checked.includes(index) && icon('check', 17)}
                    </View><Text style={s.checkText}>{t(key)}</Text>
                  </Pressable>)}
              </View>
              {button(t(detail === 'battery' ? 'batterySettings' : 'storageSettings'),
                () => openSystem(detail), false, 'settings')}
              <Text style={s.note}>{t('limits')}</Text>
            </>}
          </> : tab === 'home' ? <>
            <View style={s.hero}>
              <View style={s.heroTop}><Text style={s.kicker}>{t('overview')}</Text>
                <View style={s.heroGlyph}>{icon('device', 36)}</View></View>
              <Text style={s.heroTitle}>{t('hello')}</Text>
              <Text style={s.subtitle}>{t('introHome')}</Text>
              <Pressable accessibilityRole="button" disabled={busy} onPress={analyze}
                style={({ pressed }) => [s.button, s.primary, pressed && s.pressed, busy && s.disabled]}>
                {busy ? <ActivityIndicator color={c.onAccent} /> : icon('bolt', 20, c.onAccent)}
                <Text style={[s.buttonText, { color: c.onAccent }]}>{t(busy ? 'analyzing' : 'analyze')}</Text>
              </Pressable>
            </View>
            {label('lastReading')}
            {p.alertsEnabled && reading && <>
              {reading.battery !== null && reading.battery <= 20 && reading.batteryState === 'unplugged' &&
                <View style={s.card}><Text style={s.listTitle}>{t('lowBatteryAlert')}</Text></View>}
              {reading.free !== null && reading.free < 2 * 1024 ** 3 &&
                <View style={s.card}><Text style={s.listTitle}>{t('lowStorageAlert')}</Text></View>}
            </>}
            <View style={s.metrics}>
              {p.showBattery && metric('battery', reading?.battery == null ? '—' : reading.battery + '%',
                reading?.battery ?? null, reading ? t(reading.batteryState) : t('unknown'))}
              {p.showStorage && metric('storage', formatBytes(reading?.free ?? null, p.language), usage === null ? null : 100 - usage, t('free'))}
            </View>
            {p.showDevice && <Pressable accessibilityRole="button" onPress={() => openDetail('device')} style={s.card}>
              <View style={s.listRow}><View style={s.iconBox}>{icon('device')}</View>
                <View style={s.flex}><Text style={s.listTitle}>{t('device')}</Text>
                  <Text style={s.small}>{reading?.model || t('unknown')}</Text></View>{icon('arrow', 18, c.muted)}</View>
            </Pressable>}
            {['available', 'downloading', 'downloadError'].includes(updateState) && <View style={s.card}>
              <Text style={s.listTitle}>{t('updateAvailable')} · {data.update?.version}</Text>
              {updateDownloadControl()}
            </View>}
            <View style={s.card}>
              <Text style={s.listTitle}>{t('recommendations')}</Text>
              {recommendations(reading).map(advice => <Text key={advice} style={s.small}>{t(advice)}</Text>)}
            </View>
          </> : tab === 'tools' ? <>
            <Text style={s.title}>{t('tools')}</Text><Text style={s.subtitle}>{t('toolIntro')}</Text>
            {(p.simpleMode ? tools.filter(tool => ['battery', 'storage', 'device', 'phoneSettings', 'feedback'].includes(tool.id)) : tools)
              .map(tool => <Pressable key={tool.id} accessibilityRole="button" onPress={() => openDetail(tool.id)}
              style={({ pressed }) => [s.card, pressed && s.pressed]}>
              <View style={s.listRow}><View style={s.iconBox}>{icon(tool.icon)}</View>
                <View style={s.flex}><Text style={s.listTitle}>{t(tool.id)}</Text>
                  <Text style={s.small}>{t(tool.desc)}</Text></View>{icon('arrow', 18, c.muted)}</View>
            </Pressable>)}
          </> : tab === 'history' ? <>
            <Text style={s.title}>{t('history')}</Text><Text style={s.subtitle}>{t('historyIntro')}</Text>
            {data.history.length > 1 && <>
              {label('trends')}{trend('battery')}{trend('storage')}
            </>}
            {data.history.length === 0 && data.benchmarks.length === 0 ? <View style={s.card}>
              <View style={s.iconBox}>{icon('history')}</View><Text style={s.listTitle}>{t('emptyHistory')}</Text>
              <Text style={s.small}>{t('emptyHint')}</Text>
            </View> : <>
              {data.history.map((item, index) => <Pressable key={item.at + ':' + index} accessibilityRole="button"
                onPress={() => openDetail('record', item)} style={s.card}>
                <View style={s.listRow}><View style={s.iconBox}>{icon('history')}</View>
                  <View style={s.flex}><Text style={s.listTitle}>{date(item.at)}</Text>
                    <Text style={s.small}>{t('battery')} · {item.battery === null ? '—' : item.battery + '%'}  ·  {t('free')} · {formatBytes(item.free, p.language)}</Text>
                  </View>{icon('arrow', 18, c.muted)}</View>
              </Pressable>)}
              {data.benchmarks.length > 0 && <View style={s.card}>
                <Text style={s.listTitle}>{t('testHistory')}</Text>{chart()}
                {data.benchmarks.map((b, i) => <View key={b.at + ':' + i}>
                  {row('testRate', rate(b.rates))}<Text style={s.small}>{date(b.at)}</Text>
                </View>)}
              </View>}
              {button(t('exportCsv'), exportHistory, false, 'share')}
              {button(t('exportPdf'), exportPdf, false, 'share')}
              {button(t('clear'), clearHistory)}
            </>}
          </> : <>
            <Text style={s.title}>{t('settings')}</Text>
            <View style={s.card}>
              <Text style={s.listTitle}>{t('appearance')}</Text>
              <View style={s.options}>{(['dark', 'light', 'system'] as Theme[]).map(value =>
                option(value, p.theme, t(value), () => changePref({ theme: value })))}</View>
              <Text style={s.listTitle}>{t('palette')}</Text>
              <View style={s.paletteOptions}>{paletteIds.map(paletteOption)}</View>
            </View>
            <View style={s.card}>
              <Text style={s.listTitle}>{t('language')}</Text>
              <View style={s.options}>
                {option('fr', p.language, 'Français', () => changePref({ language: 'fr' }))}
                {option('en', p.language, 'English', () => changePref({ language: 'en' }))}
              </View>
              {button(t('replay'), () => setIntro(0), false, 'refresh')}
            </View>
            <View style={s.card}>
              <Text style={s.listTitle}>{t('accessibility')}</Text>
              {toggle('largeText')}{toggle('highContrast')}{toggle('simpleMode')}
              {toggle('alertsEnabled')}
            </View>
            <View style={s.card}>
              <Text style={s.listTitle}>{t('dashboard')}</Text>
              {toggle('showBattery')}{toggle('showStorage')}{toggle('showDevice')}
            </View>
            <View style={s.card}>
              <Text style={s.listTitle}>{t('updates')}</Text>
              {row('currentVersion', appVersion)}
              {Platform.OS === 'android' ? <>
                {toggle('autoUpdates')}
                {data.update && row('lastCheck', date(data.update.checkedAt))}
                {updateState !== 'idle' && updateStatus()}
                {button(t('checkUpdates'), checkUpdates, false, 'refresh', updateState === 'checking' || updateState === 'downloading')}
                {['available', 'downloading', 'downloadError'].includes(updateState) && updateDownloadControl()}
              </> : <Text style={s.small}>{t('iosUpdates')}</Text>}
            </View>
            <View style={s.card}>
              <Text style={s.listTitle}>{t('about')}</Text><Text style={s.small}>{t('aboutText')}</Text>
              {button(t('discord'), () => openLink('https://discord.gg/gHykvjz9nB'), false, 'arrow')}
              {button(t('donate'), () => openLink('https://ko-fi.com/arklabs'), false, 'arrow')}
            </View>
          </>}
        </View>
      </ScrollView>
      {notice !== '' && <View style={s.notice} accessibilityLiveRegion="polite"><Text style={s.noticeText}>{notice}</Text></View>}
      <View style={s.nav}>
        {tabs.map(item => <Pressable key={item.id} accessibilityRole="tab"
          accessibilityState={{ selected: tab === item.id }} onPress={() => switchTab(item.id)}
          style={({ pressed }) => [s.navItem, pressed && s.pressed]}>
          <View style={[s.navIcon, tab === item.id && { backgroundColor: c.tint }]}>
            {icon(item.icon, 22, tab === item.id ? c.accent : c.muted)}
          </View>
          <Text style={[s.navText, { color: tab === item.id ? c.accent : c.muted }]}>{t(item.id)}</Text>
        </Pressable>)}
      </View>
    </>}
  </SafeAreaView>;
}

function IntroScene({ index, color, background, borderColor, title, description, styles: s }: {
  index: number; color: string; background: string; borderColor: string; title: string; description: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active || reduced) return;
      opacity.setValue(0);
      Animated.timing(opacity, { toValue: 1, duration: 450, useNativeDriver: true }).start();
    }).catch(() => {});
    return () => { active = false; opacity.stopAnimation(); };
  }, [opacity]);
  return <Animated.View style={[s.introScene, { opacity }]}>
    <View style={[s.introArt, { backgroundColor: background, borderColor }]}>
      <LineIcon name={index === 0 ? 'bolt' : index === 1 ? 'tools' : 'device'} size={72} color={color} />
    </View>
    <Text style={s.kicker}>0{index + 1} / 03</Text>
    <Text style={s.introTitle}>{title}</Text><Text style={s.introDesc}>{description}</Text>
  </Animated.View>;
}

export default function App() {
  return <SafeAreaProvider><MobileApp /></SafeAreaProvider>;
}

function makeStyles(c: Colors, _light: boolean) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    flex: { flex: 1, minWidth: 0 },
    header: { borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.bg },
    headerInner: { width: '100%', maxWidth: 820, alignSelf: 'center', paddingHorizontal: 20,
      minHeight: 66, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    brandGroup: { flexDirection: 'row', alignItems: 'center', gap: 11 },
    logo: { width: 40, height: 40, borderRadius: 12 },
    brand: { color: c.text, fontSize: 16, fontWeight: '800', letterSpacing: 2 },
    brandSub: { color: c.muted, fontSize: 10, fontWeight: '600', letterSpacing: 1.2, marginTop: 2 },
    headerButton: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, borderColor: c.line,
      backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
    scroll: { flex: 1 },
    scrollContent: { flexGrow: 1, alignItems: 'center', paddingBottom: 24 },
    content: { width: '100%', maxWidth: 820, padding: 18, gap: 14 },
    hero: { padding: 20, borderRadius: 24, borderWidth: 1, borderColor: c.lineLight, backgroundColor: c.hero, gap: 10 },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    heroGlyph: { width: 54, height: 54, borderRadius: 18, borderWidth: 1, borderColor: c.line,
      backgroundColor: c.tint, justifyContent: 'center', alignItems: 'center' },
    kicker: { color: c.accent, fontSize: 11, letterSpacing: 1.6, fontWeight: '700', textTransform: 'uppercase' },
    heroTitle: { color: c.text, fontSize: 32, fontWeight: '800', letterSpacing: -1.2 },
    title: { color: c.text, fontSize: 28, fontWeight: '800', letterSpacing: -.7 },
    subtitle: { color: c.muted, fontSize: 16, lineHeight: 23 },
    label: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2,
      textTransform: 'uppercase', marginTop: 5 },
    card: { padding: 17, borderRadius: 20, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, gap: 11 },
    metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    metric: { width: '100%', flexGrow: 1 },
    half: { width: '48%', flexGrow: 1 },
    cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    iconBox: { width: 46, height: 46, borderRadius: 15, backgroundColor: c.tint,
      borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' },
    metricLabel: { color: c.muted, fontSize: 14, fontWeight: '600' },
    metricValue: { color: c.text, fontSize: 30, fontWeight: '800', letterSpacing: -.8 },
    track: { height: 7, borderRadius: 6, backgroundColor: c.raised, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 6, backgroundColor: c.accent },
    small: { color: c.muted, fontSize: 14, lineHeight: 20 },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: 13 },
    listTitle: { color: c.text, fontSize: 17, fontWeight: '700' },
    button: { minHeight: 48, paddingVertical: 11, paddingHorizontal: 15, borderRadius: 14,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderWidth: 1 },
    primary: { backgroundColor: c.accent, borderColor: c.accent },
    secondary: { backgroundColor: c.card, borderColor: c.line },
    buttonText: { fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
    pressed: { opacity: .72 },
    disabled: { opacity: .55 },
    back: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, alignSelf: 'flex-start' },
    backText: { color: c.accent, fontSize: 15, fontWeight: '600' },
    dataRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12,
      borderTopWidth: 1, borderColor: c.line, paddingTop: 12 },
    rowLabel: { color: c.muted, fontSize: 15, flex: 1 },
    rowValue: { color: c.text, fontSize: 15, fontWeight: '600', flex: 1, textAlign: 'right' },
    checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 44, paddingVertical: 6 },
    checkbox: { width: 24, height: 24, borderWidth: 1, borderColor: c.line, borderRadius: 7,
      alignItems: 'center', justifyContent: 'center' },
    checkText: { color: c.text, fontSize: 15, lineHeight: 22, flex: 1 },
    note: { color: c.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 3 },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    option: { minHeight: 44, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 12,
      borderWidth: 1, borderColor: c.line, justifyContent: 'center', backgroundColor: c.raised },
    optionActive: { backgroundColor: c.tint, borderColor: c.accent },
    optionText: { color: c.text, fontSize: 14, fontWeight: '600' },
    paletteOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    paletteOption: { width: '31%', minWidth: 92, flexGrow: 1, minHeight: 70, padding: 9,
      borderRadius: 12, borderWidth: 1, borderColor: c.line, backgroundColor: c.bg,
      flexDirection: 'row', alignItems: 'center', gap: 9 },
    paletteOptionActive: { backgroundColor: c.tint, borderColor: c.accent },
    paletteSwatch: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, overflow: 'hidden', position: 'relative' },
    paletteSwatchAccent: { position: 'absolute', width: 19, height: 42, right: -5, top: -6,
      transform: [{ rotate: '42deg' }] },
    paletteSwatchDot: { position: 'absolute', width: 9, height: 9, borderRadius: 5, left: 16, top: 5, borderWidth: 1.5 },
    nav: { flexDirection: 'row', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.card,
      paddingHorizontal: 8, paddingTop: 6, paddingBottom: 4 },
    navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 54 },
    navIcon: { width: 48, height: 28, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    navText: { fontSize: 11, fontWeight: '700' },
    notice: { backgroundColor: c.raised, borderTopWidth: 1, borderColor: c.line, padding: 10 },
    noticeText: { color: c.text, textAlign: 'center', fontSize: 14 },
    introPage: { flex: 1, padding: 18 },
    introScroll: { flexGrow: 1 },
    introScene: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 16 },
    introArt: { width: 150, height: 150, borderRadius: 75, borderWidth: 1,
      alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
    introTitle: { color: c.text, fontSize: 31, fontWeight: '800', textAlign: 'center', letterSpacing: -.8 },
    introDesc: { color: c.muted, fontSize: 17, lineHeight: 25, textAlign: 'center', maxWidth: 460 },
    introBottom: { width: '100%', maxWidth: 820, alignSelf: 'center', flexDirection: 'row',
      alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10 },
    dots: { flexDirection: 'row', gap: 6 },
    dot: { width: 18, height: 4, borderRadius: 4, backgroundColor: c.line }
  });
}
