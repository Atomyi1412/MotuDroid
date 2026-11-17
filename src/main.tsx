import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronsLeft, ChevronsRight, ArrowDownToLine, ArrowUpFromLine, ArrowRight, ArrowLeftRight, Box, Cable, Check, CheckCircle2, ChevronDown, CircleHelp, Clock3, FileArchive, FileBox, FolderOpen, HardDrive, History, Info, Layers3, Loader2, Package, Plug, RefreshCw, Search, Settings2, ShieldCheck, TriangleAlert, Upload, Usb, X } from 'lucide-react';
import './styles.css';
import packageMeta from '../package.json';
import brandLogo from '../assets/brand-icon.png';
import brandWordmark from '../assets/wordmark.svg';
import { feedbackFromError, mergeFeedback, type Task } from './feedback.mjs';
import { applyTheme, type Theme } from './theme';
import { TitlebarMenus, type SettingKind } from './TitlebarMenus';
import { SettingsDialog } from './SettingsDialog';
import { Dialog } from './Dialog';
import { CleanupDialog } from './CleanupDialog';
import { UpdateDialog, type UpdateState } from './UpdateDialog';
import { AppActions, AppActionDialog, type AppAction, type ActionTarget } from './AppActions';
import { DiagnosticsDialog } from './DiagnosticsDialog';
import { DeviceToolbar, type Device, type DeviceInfo } from './DeviceToolbar';

type InstalledApp = { packageName: string; versionCode: string; installer: string; googlePlay: boolean; label?: string; icon?: string };
type Detail = InstalledApp & { versionName: string; splitCount: number; suggestedType: string; paths: string[]; platform?: string; size?: number; minOS?: string; appType?: string; system?: boolean };
type Preview = { token: string; source: string; size: number; packageName: string; label: string; icon: string; versionName: string; versionCode: string; minSdk: number; type: string; apkCount: number; obbCount: number; abis: string[]; platform?: string; minOS?: string; signature?: string; variantCount?: number; importNote?: string };
type LibraryItem = { id: string; source: string; label: string; packageName: string; versionName: string; type: string; size: number; missing: boolean };
type LibraryResult = { items: LibraryItem[]; selectedId: string; preview: Preview };
type Config = { exportDir: string; adbPath: string; resolvedAdb: string; platform: string; theme: Theme; iosToolAvailable?: boolean; iosStatus?: string; checkForUpdates: boolean; skippedVersion: string };
declare global { interface Window { dock: { call: (name: string, args?: unknown) => Promise<{ ok: boolean; data: unknown; error?: { message: string; detail: string; task?: Task } }>; filePath: (file: File) => string; onProgress: (callback: (task: Task) => void) => () => void; onUpdate: (callback: (state: UpdateState) => void) => () => void } } }
async function call<T>(name: string, args?: unknown): Promise<T> { const result = await window.dock.call(name, args); if (!result.ok) throw Object.assign(new Error(result.error?.message || '操作失败'), { detail: result.error?.detail, task: result.error?.task }); return result.data as T; }
const bytes = (n: number) => !n ? '—' : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} GB` : `${(n / 1024 ** 2).toFixed(1)} MB`;
const fileName = (p: string) => p.split(/[\\/]/).at(-1);
function AppIcon({ app, large = false }: { app: { icon?: string; label?: string; packageName?: string }; large?: boolean }) {
  return <span className={`app-icon ${large ? 'large' : ''}`}>{app.icon ? <img src={app.icon} alt="" /> : <Package size={large ? 30 : 22} strokeWidth={1.5} />}</span>;
}
function Empty({ icon: Icon, title, text, children }: { icon: typeof Package; title: string; text: string; children?: React.ReactNode }) { return <div className="empty"><span className="empty-icon"><Icon size={32} strokeWidth={1.35} /></span><h3>{title}</h3><p>{text}</p>{children}</div>; }
function FeedbackNotice({ task, onDismiss, onReveal }: { task: Task | null; onDismiss: () => void; onReveal: (file: string) => void }) {
  const [open, setOpen] = useState(false), container = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [task?.id]);
  useEffect(() => {
    if (!open) return;
    const pointer = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const keyboard = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', pointer); document.addEventListener('keydown', keyboard);
    return () => { document.removeEventListener('pointerdown', pointer); document.removeEventListener('keydown', keyboard); };
  }, [open]);
  if (!task) return <div className="toolbar-feedback-placeholder" />;
  const action = task.kind === 'install' ? '安装' : task.kind === 'export' ? '导出' : task.kind === 'diagnostics' ? '诊断包导出' : '操作';
  const stage = task.state === 'running' ? `${action}进行中` : task.state === 'success' ? `${action}完成` : task.state === 'warning' ? '部分完成' : `${action}失败`;
  const context = [stage, task.state === 'running' && task.percent !== null ? `${task.percent}%` : task.duration ? `${(task.duration / 1000).toFixed(1)} 秒` : '点击查看详情'].filter(Boolean).join(' · ');
  return <div className={`toolbar-feedback ${task.state}`} ref={container}>
    <div className="feedback-compact" role={task.state === 'error' ? 'alert' : 'status'}>
      <button className="feedback-toggle" aria-label={`操作反馈：${task.message}`} aria-expanded={open} aria-controls="feedback-details" title={task.message} onClick={() => setOpen(value => !value)}>
        {task.state === 'running' ? <Loader2 size={17} className="spin" /> : task.state === 'success' ? <CheckCircle2 size={17} /> : <TriangleAlert size={17} />}
        <span><strong>{task.message}</strong><small>{context}</small></span><ChevronDown size={13} className={open ? 'rotated' : ''} />
      </button>
      {task.state !== 'running' && <button className="icon-button" aria-label="关闭操作反馈" title="关闭操作反馈" onClick={onDismiss}><X size={14} /></button>}
    </div>
    {task.state === 'running' && <div className="progress-track">{task.percent === null ? <span className="indeterminate" /> : <span style={{ width: `${task.percent}%` }} />}</div>}
    {open && <section className="feedback-popover" id="feedback-details" aria-label="操作反馈详情"><h3>{stage}</h3><p className="feedback-message">{task.message}</p>{(task.label || task.serial) && <p className="feedback-context">{[task.label, task.serial].filter(Boolean).join(' · ')}</p>}{task.warning && <p className="feedback-warning">{task.warning}</p>}{task.detail && <div className="feedback-detail"><h4>系统返回</h4><pre>{task.detail}</pre></div>}{task.file && <button className="button secondary small" onClick={() => onReveal(task.file!)}><FolderOpen size={15} />显示文件</button>}</section>}
  </div>;
}
function App() {
  const [page, setPage] = useState('apps');
  const [theme, setTheme] = useState<Theme>('light');
  const [update, setUpdate] = useState<UpdateState>({ phase: 'idle', message: '' }), [updateOpen, setUpdateOpen] = useState(false);
  const startupChecked = useRef(false);
  const updating = ['downloading', 'verifying', 'ready', 'handoff'].includes(update.phase);
  const [settingsDialog, setSettingsDialog] = useState<Exclude<SettingKind, 'connection'> | null>(null);
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null), [actionError, setActionError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const themeGeneration = useRef(0);
  useEffect(() => applyTheme(theme), [theme]);
  const [devices, setDevices] = useState<Device[]>([]), [serial, setSerial] = useState('');
  const [info, setInfo] = useState<DeviceInfo | null>(null), [apps, setApps] = useState<InstalledApp[]>([]);
  const [config, setConfig] = useState<Config | null>(null), [history, setHistory] = useState<Task[]>([]);
  const [selected, setSelected] = useState(''), [detail, setDetail] = useState<Detail | null>(null);
  const [query, setQuery] = useState(''), [system, setSystem] = useState(false), [format, setFormat] = useState('auto'), [includeObb, setIncludeObb] = useState(true);
  const [listLoading, setListLoading] = useState(false), [detailLoading, setDetailLoading] = useState(false), [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false), [task, setTask] = useState<Task | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null), [dragging, setDragging] = useState(false), [inspecting, setInspecting] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[]>([]), [packageId, setPackageId] = useState('');
  const [connectOpen, setConnectOpen] = useState(false), [address, setAddress] = useState('127.0.0.1:5555'), [connecting, setConnecting] = useState(false);
  const busyRef = useRef(false), listGeneration = useRef(0), detailGeneration = useRef(0);
  const current = devices.find(v => v.serial === serial), ready = current?.state === 'device';
  const iosDevice = current?.platform === 'ios' || serial.startsWith('ios:');
  const compatible = Boolean(preview && ((preview.platform === 'ios') === iosDevice));
  const showTask = (next: Task) => setTask(previous => mergeFeedback(previous, next));
  const fail = (e: unknown) => showTask(feedbackFromError(e));
  const loadHistory = async () => setHistory(await call<Task[]>('history'));
  async function refreshDevices() {
    setRefreshing(true);
    try { const rows = await call<Device[]>('devices'); setDevices(rows); setSerial(prev => (rows.find(v => v.serial === prev || v.aliases?.includes(prev)) || rows.find(v => v.state === 'device') || rows[0])?.serial || ''); }
    catch (e) { fail(e); } finally { setRefreshing(false); }
  }
  async function loadApps() {
    const id = ++listGeneration.current; setApps([]); setDetail(null); setSelected(''); detailGeneration.current++; setDetailLoading(false);
    if (!serial || !ready) { setListLoading(false); return; }
    setListLoading(true);
    try { const rows = await call<InstalledApp[]>('packages', { serial, includeSystem: system }); if (id === listGeneration.current) setApps(rows); }
    catch (e) { if (id === listGeneration.current) fail(e); } finally { if (id === listGeneration.current) setListLoading(false); }
  }
  useEffect(() => {
    if (!window.dock) { fail(new Error('请从 MotuDroid 桌面应用打开此界面。')); return; }
    refreshDevices(); call<Config>('settings').then(value => { setConfig(value); setTheme(value.theme || 'light'); }).catch(fail); loadHistory().catch(fail); call<LibraryItem[]>('library-list').then(setLibrary).catch(fail);
    const off = window.dock.onProgress(next => { showTask(next); if (next.state !== 'running') loadHistory().catch(fail); });
    const offUpdate = window.dock.onUpdate(setUpdate);
    void call<UpdateState>('update-state').then(setUpdate).catch(fail);
    const timer = setInterval(() => { if (!busyRef.current) refreshDevices(); }, 10000);
    return () => { off(); offUpdate(); clearInterval(timer); };
  }, []);
  useEffect(() => {
    let active = true;
    loadApps(); setInfo(null);
    if (serial && ready) call<DeviceInfo>('device-info', { serial }).then(value => { if (active) setInfo({ ...value, serial }); }).catch(e => { if (active) fail(e); });
    return () => { active = false; listGeneration.current++; detailGeneration.current++; };
  }, [serial, ready, system]);
  async function selectApp(item: InstalledApp) {
    const id = ++detailGeneration.current; setSelected(item.packageName); setDetail(null); setDetailLoading(true);
    try { const data = await call<Detail>('details', { serial, packageName: item.packageName }); if (id === detailGeneration.current) { setDetail(data); setApps(prev => prev.map(v => v.packageName === data.packageName ? { ...v, label: data.label, icon: data.icon } : v)); } }
    catch (e) { if (id === detailGeneration.current) fail(e); } finally { if (id === detailGeneration.current) setDetailLoading(false); }
  }
  async function perform(action: () => Promise<Task>) {
    if (busyRef.current) return;
    setTask(null); setBusy(true); busyRef.current = true;
    try { showTask(await action()); await loadHistory(); }
    catch (e) { fail(e); } finally { setBusy(false); busyRef.current = false; }
  }
  async function runAppAction(target: ActionTarget, confirmed = false) {
    if (busyRef.current) return;
    setBusy(true); busyRef.current = true; setTask(null); setActionError('');
    try {
      showTask(await call<Task>('app-action', { serial: target.serial, packageName: target.packageName, action: target.action, confirmed }));
      setActionTarget(null);
      if (target.action === 'uninstall') await loadApps();
      await loadHistory();
    } catch (error) { fail(error); setActionError(error instanceof Error ? error.message : '操作失败，请重试。'); }
    finally { setBusy(false); busyRef.current = false; }
  }
  function requestAppAction(action: AppAction) {
    if (!detail || !current) return;
    const target = { action, serial, device: current.model, packageName: detail.packageName, label: detail.label || detail.packageName };
    setActionError('');
    if (action === 'uninstall' || action === 'clear') setActionTarget(target);
    else void runAppAction(target);
  }
  async function exportDiagnostics() {
    if (busyRef.current) return null;
    setBusy(true); busyRef.current = true;
    try { const result = await call<Task | null>('export-diagnostics', { serial }); if (result) { showTask(result); await loadHistory(); } return result; }
    catch (error) { fail(error); throw error; }
    finally { setBusy(false); busyRef.current = false; }
  }
  async function inspect(files?: string[]) {
    if (busy || inspecting) return;
    try {
      const chosen = files || await call<string[]>('pick-package'); if (!chosen?.length) return;
      setInspecting(true); setTask(null);
      for (const file of chosen) {
        try { const result = await call<LibraryResult>('library-add', { file }); setPreview(result.preview); setLibrary(result.items); setPackageId(result.selectedId); }
        catch (e) { setPreview(null); setPackageId(''); fail(e); }
      }
    } catch (e) { fail(e); } finally { setInspecting(false); }
  }
  async function selectPackage(id: string) {
    if (busy || inspecting) return;
    setInspecting(true); setPreview(null); setPackageId(''); setTask(null);
    try { const result = await call<LibraryResult>('library-select', { id }); setPreview(result.preview); setLibrary(result.items); setPackageId(result.selectedId); }
    catch (e) { setLibrary(await call<LibraryItem[]>('library-list')); fail(e); } finally { setInspecting(false); }
  }
  async function removePackage(id: string) {
    if (busy || inspecting) return;
    setInspecting(true);
    try { setLibrary(await call<LibraryItem[]>('library-remove', { id })); if (id === packageId) { setPreview(null); setPackageId(''); } }
    catch (e) { fail(e); } finally { setInspecting(false); }
  }
  async function changeTheme(value: Theme) {
    const generation = ++themeGeneration.current, previous = theme;
    setTheme(value);
    try { const next = await call<Config>('save-settings', { theme: value }); if (generation === themeGeneration.current) { setConfig(next); setTheme(next.theme); } }
    catch (error) { if (generation === themeGeneration.current) { setTheme(previous); fail(error); } }
  }
  function openConnection() { setConnectionError(''); setConnectOpen(true); }
  function openSetting(value: SettingKind) { if (value === 'connection') openConnection(); else { setSettingsDialog(value); if (value === 'help') void call<Config>('settings').then(setConfig).catch(fail); } }
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const filtered = apps.filter(v => `${v.packageName} ${v.label || ''}`.toLowerCase().includes(query.toLowerCase()));
  const connected = devices.filter(v => v.state === 'device').length;
  const locked = busy || inspecting || updating;
  const updateBlocked = busy || inspecting || detailLoading || connecting || connectOpen || settingsDialog !== null || actionTarget !== null;
  useEffect(() => {
    if (!updateBlocked && (update.phase === 'available' || (update.manual && ['failed', 'current', 'cancelled'].includes(update.phase)))) setUpdateOpen(true);
  }, [update, updateBlocked]);
  useEffect(() => {
    if (!config || startupChecked.current || updateBlocked || !config.checkForUpdates) return;
    const timer = setTimeout(() => { startupChecked.current = true; void call('update-check', { manual: false }).catch(() => {}); }, 4000);
    return () => clearTimeout(timer);
  }, [config?.checkForUpdates, updateBlocked]);
  async function updateAction(name: string, args?: unknown) {
    try { return await call<UpdateState>(name, args); }
    catch (error) { setUpdate(previous => ({ ...previous, phase: 'failed', manual: true, message: error instanceof Error ? error.message : '更新操作失败。' })); setUpdateOpen(true); }
  }
  function checkUpdates() { startupChecked.current = true; setUpdateOpen(true); void updateAction('update-check', { manual: true }); }
  async function downloadUpdate() { const result = await updateAction('update-download'); if (result?.phase === 'ready') await updateAction('update-install'); }
  const exportSelected = () => !iosDevice && detail && perform(() => call<Task>('export', { serial, packageName: detail.packageName, format, includeObb }));
  const openPackage = () => { setPage('install'); void inspect(); };
  const deviceState = ready ? '已连接' : current?.state === 'unauthorized' ? '等待授权' : current ? '设备离线' : '未连接';
  const tabs = [
    { id: 'apps', title: '应用详情', icon: Package },
    { id: 'install', title: '安装应用', icon: ArrowDownToLine },
    { id: 'history', title: '操作记录', icon: History },
  ];

  return <div className={`shell ${config?.platform === 'darwin' ? 'platform-mac' : ''}`}>
    <header className="titlebar">
      <div className="brand">
        <img className="brand-logo" src={brandLogo} alt="MotuDroid 兔子圆环图标" />
        <img className="brand-wordmark" src={brandWordmark} alt="MoTuDroid" />
        <span className="version">v{packageMeta.version}</span>
      </div>
      <div className="titlebar-actions">
        {['checking', 'downloading', 'verifying'].includes(update.phase) && <span className="titlebar-update-status"><Loader2 size={14} className="spin" />{update.phase === 'checking' ? '正在检查更新…' : '正在下载并校验更新…'}</span>}<span className="connection-status"><i className={connected ? 'online' : ''} />{connected ? `${connected} 台设备在线` : '未连接设备'}</span><TitlebarMenus theme={theme} onTheme={value => { void changeTheme(value); }} onSetting={openSetting} locked={locked || update.phase === 'checking'} ios={iosDevice} checkForUpdates={config?.checkForUpdates !== false} onToggleUpdates={() => { if (config) void call<Config>('save-settings', { checkForUpdates: !config.checkForUpdates }).then(setConfig).catch(fail); }} onCheckUpdates={checkUpdates} />
      </div>
    </header>

    <div className="toolbar" role="toolbar" aria-label="常用操作">
      <DeviceToolbar devices={devices} serial={serial} info={info?.serial === serial ? info : null} locked={locked} refreshing={refreshing} onSelect={setSerial} onRefresh={refreshDevices} onConnect={openConnection} />
      <FeedbackNotice task={task} onDismiss={() => setTask(null)} onReveal={file => { void call('reveal', { file }).catch(fail); }} />
      <div className="toolbar-files"><button className="tool-button" disabled={locked} onClick={openPackage}><FolderOpen size={20} /><span>打开安装包</span></button></div>
    </div>

    <div className="workspace">
      <aside className={`device-panel ${panelCollapsed ? 'collapsed' : ''}`} aria-label="已安装应用">
        <div className="pane-heading"><h2><Package size={17} /><span>已安装应用 <span className="app-count">{apps.length}</span></span></h2><div className="pane-actions">{!panelCollapsed && <button className="icon-button" title="刷新应用列表" aria-label="刷新应用列表" disabled={!ready || locked || listLoading} onClick={loadApps}><RefreshCw size={15} className={listLoading ? 'spin' : ''} /></button>}<button className="icon-button" title={panelCollapsed ? '展开应用列表' : '收起应用列表'} aria-label={panelCollapsed ? '展开应用列表' : '收起应用列表'} onClick={() => setPanelCollapsed(v => !v)}>{panelCollapsed ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}</button></div></div>
        {!panelCollapsed && <>
          <div className="list-toolbar">
            <div className="search-box"><Search size={16} /><input placeholder="搜索应用名称或包名" aria-label="搜索应用" value={query} onChange={e => setQuery(e.target.value)} />{query && <button onClick={() => setQuery('')} aria-label="清空搜索"><X size={14} /></button>}</div>
            <div className="list-filters"><label className="checkbox"><input type="checkbox" checked={system} disabled={locked} onChange={e => setSystem(e.target.checked)} />显示系统应用</label><span>{query ? `${filtered.length} 个匹配` : '名称 / 包名'}</span></div>
          </div>
          <div className="app-list">
            {!ready ? <Empty icon={Cable} title={current?.state === 'unauthorized' ? '等待设备授权' : '连接你的设备'} text={current?.state === 'unauthorized' ? iosDevice ? current.connectionMessage || '解锁 iPhone / iPad，信任此电脑后刷新。' : '在手机上允许 USB 调试后，点击刷新设备。' : '连接安卓手机、iPhone / iPad，或启动安卓模拟器。'} />
              : listLoading ? <div className="loading"><Loader2 className="spin" size={23} /><p>正在读取应用列表…</p></div>
                : !filtered.length ? <Empty icon={Search} title={query ? '没有匹配的应用' : '没有找到应用'} text={query ? '尝试名称或包名关键词。' : '可勾选“显示系统应用”查看全部。'} />
                  : filtered.map(item => <button key={item.packageName} disabled={locked} className={`app-row ${selected === item.packageName ? 'selected' : ''}`} onClick={() => { setPage('apps'); void selectApp(item); }}>
                    <AppIcon app={item} /><span className="app-title"><strong>{item.label || item.packageName.split('.').slice(-2).join('.')}</strong><small title={item.packageName}>{item.packageName}</small></span>{item.googlePlay && <span className="play-badge" title="Google Play 安装来源">Play</span>}<ArrowRight className="row-arrow" size={14} />
                  </button>)}
          </div>
          <div className="list-footer"><Info size={13} />{apps.some(v => !v.label) ? '部分名称未读到，可按包名搜索' : iosDevice ? '选择应用，查看包体信息' : '选择应用，查看详情并导出'}</div>
        </>}
      </aside>

      <main className="main">
        <nav className="workspace-tabs" aria-label="工作区">{tabs.map(({ id, title, icon: Icon }) => <button key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}><Icon size={17} />{title}{id === 'history' && history.length > 0 && <span className="tab-count">{history.length}</span>}</button>)}</nav>
        <div className="main-content">
          {page === 'apps' && (detailLoading ? <div className="panel details-loading"><Loader2 className="spin" size={27} /><h3>正在读取应用详情</h3><p>{iosDevice ? '正在查询设备提供的应用信息…' : '首次需要读取设备上的主 APK，大型应用可能需要稍等片刻。'}</p></div> : !detail ? <div className="welcome">
            <section className="panel welcome-main"><div className="welcome-icon"><Package size={38} strokeWidth={1.4} /></div><div><span className="eyebrow">安装包工作区</span><h1>选择应用，查看安装包</h1><p>{iosDevice ? '从左侧选择应用，查看包体信息；也可打开签名有效的 IPA 安装。' : '从左侧选择应用查看包结构并导出，或打开 APK / XAPK / APKS / APKM / IPA 安装。'}</p><div className="welcome-actions"><button className="button primary" disabled={locked} onClick={openPackage}><FolderOpen size={17} />打开安装包</button></div></div></section>
          </div> : <div className="details-view">
            <section className={`panel app-summary ${iosDevice ? 'ios-summary' : ''}`}>
              <div className="summary-identity"><AppIcon app={detail} large /><div className="summary-title"><div><h1>{detail.label || detail.packageName.split('.').at(-1)}</h1><span className="pill green">{iosDevice ? 'iOS 应用' : detail.splitCount > 1 ? '拆分安装包' : '单一安装包'}</span></div><p>{detail.packageName}</p><span className="summary-version">版本 {detail.versionName || '未知'} <span>·</span> {iosDevice ? 'Build' : 'versionCode'} {detail.versionCode || '未知'}</span></div></div>
              {!iosDevice && <div className="summary-export" role="group" aria-label="导出选项">
                <div className="summary-export-heading"><div className="summary-export-title"><h2><ArrowUpFromLine size={15} />导出选项</h2><button className="summary-directory-button" aria-label="打开导出目录" title="打开当前导出目录" disabled={!config} onClick={() => config && call('reveal', { file: config.exportDir }).catch(fail)}><HardDrive size={16} />导出目录</button></div><label className="checkbox" title="包含可读取的 OBB 资源"><input type="checkbox" checked={includeObb} disabled={locked} onChange={e => setIncludeObb(e.target.checked)} />包含 OBB 资源</label></div>
                <div className="summary-export-actions"><div className="select-wrap"><select id="format" aria-label="导出格式" value={format} disabled={locked} onChange={e => setFormat(e.target.value)}><option value="auto">自动选择 · {detail.suggestedType}</option><option value="xapk">始终导出 XAPK</option></select><ChevronDown size={15} /></div><button className="button primary" disabled={locked || !ready} onClick={() => { void exportSelected(); }}>{busy ? <Loader2 size={17} className="spin" /> : <ArrowUpFromLine size={17} />}导出安装包</button></div>
                <div className="summary-destination"><span>保存到</span><button className="path-button" title={config?.exportDir} disabled={!config} onClick={() => config && call('reveal', { file: config.exportDir }).catch(fail)}><FolderOpen size={14} /><span>{config?.exportDir || '下载 / MotuDroid'}</span></button><button className="text-button" disabled={locked} onClick={() => setSettingsDialog('directory')}>更改</button></div>
                <p className="summary-export-hint">同名文件自动编号，不覆盖已有导出。</p>
              </div>}
            </section>
            <AppActions ios={iosDevice} system={Boolean(detail.system || detail.appType === 'System')} locked={locked || !ready || listLoading} onAction={requestAppAction} />
            {iosDevice ? <><div className="fact-grid"><div><span>应用版本</span><strong>{detail.versionName || '未知'}</strong></div><div><span>构建号</span><strong>{detail.versionCode || '未提供'}</strong></div><div><span>包体占用</span><strong>{detail.size ? bytes(detail.size) : '设备未提供'}</strong></div><div><span>最低系统</span><strong>{detail.minOS ? `iOS ${detail.minOS}` : '设备未提供'}</strong></div></div><section className="panel package-panel"><div className="section-heading"><h2><Info size={18} />包体信息</h2><span className="pill gray">{detail.appType === 'System' ? '系统应用' : '用户应用'}</span></div><dl className="package-facts"><div className="wide"><dt>Bundle ID</dt><dd>{detail.packageName}</dd></div><div className="wide"><dt>设备安装位置</dt><dd>{detail.paths[0] || '设备未提供'}</dd></div></dl><div className="card-note"><Info size={14} /><p>普通未越狱设备不支持直接导出可安装的 IPA。此处仅展示设备返回的信息；包体占用不等于原始 IPA 大小。</p></div></section></> : <><div className="fact-grid"><div><span>应用版本</span><strong>{detail.versionName || '未知'}</strong></div><div><span>安装文件</span><strong>{detail.splitCount} <small>个 APK</small></strong></div><div><span>安装来源</span><strong className="source-value" title={detail.installer}>{detail.googlePlay ? 'Google Play' : detail.installer ? '其他来源' : '未知 / ADB'}</strong></div><div><span>建议导出</span><strong className="accent-text">{detail.suggestedType}</strong></div></div>
            <section className="panel package-panel"><div className="section-heading"><h2><Layers3 size={18} />安装包结构</h2><span className="muted">{detail.splitCount} 个文件</span></div><div className="files-list">{detail.paths.map(file => <div className="file-row" key={file}><FileBox size={18} /><span title={file}>{fileName(file)}</span><small>{fileName(file) === 'base.apk' || detail.splitCount === 1 ? '主安装包' : '拆分包'}</small></div>)}</div><div className="card-note"><Info size={14} /><p>导出会保留当前设备上全部已安装的 APK 和原始签名，不包含账号、存档及未下载的动态资源。</p></div><details className="raw-paths"><summary>查看设备文件路径</summary><pre>{detail.paths.join('\n')}</pre></details></section></>}
          </div>)}

          {page === 'install' && <section className="panel install-panel">
            <div className="section-heading install-heading"><div className="install-heading-title"><h2><FileArchive size={18} />本地安装包</h2><span className="pill gray">{preview?.type || '安卓 / iOS'}</span></div>{preview && <div className="install-target"><div><strong>安装到 {current?.model || '所选设备'}</strong><small title={serial}>{!ready ? '请先连接并选择可用设备' : !compatible ? preview.platform === 'ios' ? '请切换到 iPhone / iPad' : '请切换到安卓设备' : serial}</small></div><button className="button primary" disabled={!ready || !compatible || locked} onClick={() => perform(() => call<Task>('install', { serial, token: preview.token }))}>{busy ? <Loader2 size={18} className="spin" /> : <ArrowDownToLine size={18} />}安装到设备</button></div>}</div>
            {library.length > 0 && <div className="library"><div className="library-header"><div><strong>安装包列表</strong><span>{library.length} 个 · 点击选择</span></div><button className="button secondary small" disabled={locked} onClick={() => inspect()}><FolderOpen size={16} />添加安装包</button></div><div className="library-list">{library.map(item => <div className={`library-row ${packageId === item.id ? 'active' : ''}`} key={item.id}><button className="library-select" disabled={locked} onClick={() => selectPackage(item.id)} title={item.source}><FileArchive size={19} /><span><strong>{item.label || fileName(item.source)}</strong><small>{fileName(item.source)} · {item.versionName || item.type} {item.missing ? ' · 文件不存在' : ''}</small></span>{packageId === item.id && <Check size={17} />}</button><button className="icon-button library-remove" disabled={locked} onClick={() => removePackage(item.id)} title="从列表移除" aria-label={`移除 ${item.label || fileName(item.source)}`}><X size={17} /></button></div>)}</div><p className="library-note">移除仅从列表删除记录，不会删除原文件。</p></div>}
            <div className={`drop-zone ${dragging ? 'dragging' : ''} ${preview ? 'has-preview' : ''}`} onDragOver={e => { e.preventDefault(); if (!locked) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); const files = Array.from(e.dataTransfer.files).map(file => window.dock.filePath(file)).filter(Boolean); if (files.length && !locked) void inspect(files); }}>
              {inspecting ? <div className="loading"><Loader2 className="spin" size={30} /><h3>正在解析安装包</h3><p>检查安装包信息与文件结构…</p></div> : preview ? <div className="install-package-summary"><AppIcon app={preview} large /><div><h2>{preview.label || preview.packageName}</h2><p className="selected-file" title={preview.source}>{fileName(preview.source)}</p><button className="text-button" disabled={locked} onClick={() => inspect()}>添加安装包</button></div></div> : <><span className="upload-icon"><Upload size={34} strokeWidth={1.4} /></span><h2>{library.length ? '选择列表中的安装包' : '拖入安装包'}</h2><p>APK · XAPK · APKS · APKM · IPA</p><button className="button primary" disabled={locked} onClick={() => inspect()}><FolderOpen size={17} />添加安装包</button><small>支持一次选择多个文件</small></>}
            </div>{preview && <><dl className="package-facts"><div className="wide"><dt>{preview.platform === 'ios' ? 'Bundle ID' : '应用包名'}</dt><dd>{preview.packageName}</dd></div><div><dt>应用版本</dt><dd>{preview.versionName || '未知'}</dd></div><div><dt>文件大小</dt><dd>{bytes(preview.size)}</dd></div>{preview.platform === 'ios' ? <><div><dt>构建号</dt><dd>{preview.versionCode || '未知'}</dd></div><div><dt>最低系统</dt><dd>{preview.minOS ? `iOS ${preview.minOS}` : '未提供'}</dd></div><div className="wide"><dt>签名信息</dt><dd>{preview.signature}</dd></div></> : <><div><dt>安装文件</dt><dd>{preview.apkCount} 个 APK</dd></div><div><dt>资源文件</dt><dd>{preview.obbCount} 个 OBB</dd></div></>}</dl>{preview.importNote && <div className="card-note"><Info size={14} /><p>{preview.variantCount} 个变体 · {preview.importNote}</p></div>}{preview.platform === 'ios' && <div className="card-note"><Info size={14} /><p>IPA 需签名有效、描述文件未过期且授权目标设备。MotuDroid 保留原始签名，安装权限由 iOS 校验。</p></div>}</>}
          </section>}

          {page === 'history' && <section className="panel history-panel"><div className="section-heading"><h2><History size={18} />最近操作 <span className="count">{history.length}</span></h2><span className="muted">仅保留最近 50 条</span></div>{!history.length ? <Empty icon={Clock3} title="还没有操作记录" text="应用操作、安装及导出结果会显示在这里。" /> : <div className="history-list">{history.map(item => <div className="history-row" key={item.id}><span className={`history-icon ${item.state}`}>{item.kind === 'export' ? <ArrowUpFromLine size={20} /> : item.kind === 'diagnostics' ? <FileArchive size={20} /> : item.kind === 'app-action' ? <Settings2 size={20} /> : <ArrowDownToLine size={20} />}</span><div className="history-content"><div><strong>{item.label}</strong><span className={`pill ${item.state === 'success' ? 'green' : item.state === 'warning' ? 'amber' : 'red'}`}>{item.state === 'success' ? '已完成' : item.state === 'warning' ? '部分完成' : '失败'}</span></div><p>{item.message}</p>{item.warning && <p className="warning-text">{item.warning}</p>}{item.detail && <details><summary>查看系统返回</summary><pre>{item.detail}</pre></details>}<small>{item.kind === 'app-action' ? '应用管理' : item.kind === 'diagnostics' ? '诊断包' : item.kind === 'export' ? '导出' : '安装'} · {item.time ? new Date(item.time).toLocaleString('zh-CN', { hour12: false }) : ''} · {item.serial}{item.size ? ` · ${bytes(item.size)}` : ''}</small></div>{item.file && <button className="icon-button" title="显示导出文件" aria-label="显示导出文件" onClick={() => call('reveal', { file: item.file }).catch(fail)}><FolderOpen size={19} /></button>}</div>)}</div>}</section>}

        </div>
      </main>
    </div>

    <footer className="statusbar"><span><i className={ready ? 'online' : ''} />{busy ? '任务进行中' : ready ? '设备就绪' : deviceState}</span><span className="status-device">{current ? `${current.model} · ${serial}` : '连接安卓设备或 iPhone / iPad 开始使用'}</span><span className="statusbar-spacer" /><span><ShieldCheck size={13} />仅本地处理</span><span>{connected} 台设备在线</span></footer>

    {settingsDialog === 'cleanup' ? <CleanupDialog onClose={() => setSettingsDialog(null)} onInfo={() => call('cleanup-info')} onClear={async options => { const result = await call<{ tempBytes: number; historyCount: number; previewCleared: boolean }>('clear-data', options); if (result.previewCleared) { setPreview(null); setPackageId(''); setDetail(null); setSelected(''); } setTask(null); await loadHistory(); return result; }} /> : settingsDialog === 'diagnostics' ? <DiagnosticsDialog onClose={() => setSettingsDialog(null)} onExport={exportDiagnostics} onReveal={file => call('reveal', { file })} /> : settingsDialog && <SettingsDialog key={settingsDialog} kind={settingsDialog} config={config} onClose={() => setSettingsDialog(null)} onSave={async patch => { setConfig(await call<Config>('save-settings', patch)); }} onBrowse={kind => call<string | null>(kind === 'dir' ? 'pick-directory' : 'pick-adb')} />}
    {actionTarget && <AppActionDialog target={actionTarget} busy={busy} error={actionError} onClose={() => setActionTarget(null)} onConfirm={() => { void runAppAction(actionTarget, true); }} />}
    {connectOpen && <Dialog title="手动连接设备" busy={connecting} onClose={() => setConnectOpen(false)} footer={<><button className="button secondary" disabled={connecting} onClick={() => setConnectOpen(false)}>取消</button><button className="button primary" form="connection-form" disabled={connecting || !address.trim()}>{connecting ? <Loader2 className="spin" size={17} /> : <Cable size={17} />}{connecting ? '正在连接…' : '连接设备'}</button></>}>
      <p className="dialog-intro">已检测到的设备无需操作。仅在模拟器未出现时，输入地址与端口手动连接。</p>
      <form id="connection-form" onSubmit={async event => { event.preventDefault(); setConnecting(true); setConnectionError(''); try { await call('connect', { address: address.trim() }); setConnectOpen(false); await refreshDevices(); } catch (error) { setConnectionError(error instanceof Error ? error.message : '连接失败，请检查地址与端口。'); } finally { setConnecting(false); } }}><label className="field-label" htmlFor="address">ADB 地址</label><input className="dialog-input" id="address" data-autofocus value={address} disabled={connecting} placeholder="127.0.0.1:5555" onChange={event => setAddress(event.target.value)} /><p className="field-hint">请先在模拟器中开启 ADB，地址和端口以模拟器设置为准。</p>{connectionError && <p className="dialog-error" role="alert">{connectionError}</p>}</form>
    </Dialog>}
    {updateOpen && <UpdateDialog state={update} blocked={updateBlocked} onDismiss={action => { void updateAction('update-dismiss', { action }).then(result => { if (result?.phase === 'idle') setUpdateOpen(false); }); }} onCheck={checkUpdates} onDownload={() => { void downloadUpdate(); }} onInstall={() => { void updateAction('update-install'); }} onCancel={() => { void updateAction('update-cancel'); }} onNotes={() => { void call('update-notes').catch(fail); }} />}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
