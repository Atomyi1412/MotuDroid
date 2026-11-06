import { useState } from 'react';
import { FolderOpen, Loader2, Monitor, Smartphone, FileArchive } from 'lucide-react';
import packageMeta from '../package.json';
import brandLogo from '../assets/brand-icon.png';
import { Dialog } from './Dialog';
import type { SettingKind } from './TitlebarMenus';

export function SettingsDialog({ kind, config, onClose, onSave, onBrowse }: { kind: Exclude<SettingKind, 'connection' | 'cleanup' | 'diagnostics'>; config: { exportDir: string; adbPath: string; resolvedAdb: string; iosToolAvailable?: boolean; iosStatus?: string } | null; onClose: () => void; onSave: (patch: { exportDir?: string; adbPath?: string }) => Promise<void>; onBrowse: (kind: 'dir' | 'adb') => Promise<string | null> }) {
  const [value, setValue] = useState(kind === 'directory' ? config?.exportDir || '' : config?.adbPath || '');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const editable = kind === 'directory' || kind === 'adb';
  const title = { directory: '设置导出目录', adb: '设置 ADB 工具', help: '连接帮助', about: '关于 MotuDroid' }[kind];
  async function save() {
    setBusy(true); setError('');
    try { await onSave(kind === 'directory' ? { exportDir: value.trim() } : { adbPath: value.trim() }); onClose(); }
    catch (error) { setError(error instanceof Error ? error.message : '保存失败，请重试。'); }
    finally { setBusy(false); }
  }
  async function browse() {
    setBusy(true); setError('');
    try { const path = await onBrowse(kind === 'directory' ? 'dir' : 'adb'); if (path) setValue(path); }
    catch (error) { setError(error instanceof Error ? error.message : '无法打开选择窗口。'); }
    finally { setBusy(false); }
  }
  return <Dialog title={title} onClose={onClose} busy={busy} className={kind === 'help' ? 'help-dialog' : ''} footer={editable ? <><button className="button secondary" disabled={busy} onClick={onClose}>取消</button><button className="button primary" form="setting-form" disabled={busy || (kind === 'directory' && !value.trim())}>{busy && <Loader2 size={17} className="spin" />}保存</button></> : <button className="button primary" onClick={onClose}>知道了</button>}>
    {editable ? <form id="setting-form" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="field-label" htmlFor="setting-path">{kind === 'directory' ? '安装包保存目录' : 'ADB 可执行文件'}</label>
      <div className="path-field"><input id="setting-path" data-autofocus value={value} disabled={busy} placeholder={kind === 'adb' ? '留空使用内置 ADB' : '请选择导出目录'} onChange={event => setValue(event.target.value)} /><button className="button secondary" type="button" disabled={busy} onClick={() => { void browse(); }}><FolderOpen size={17} />浏览…</button></div>
      <p className="field-hint">{kind === 'directory' ? '新的导出保存到此目录，同名文件自动编号。已有导出文件保留在原目录。' : '默认使用随软件附带的 ADB，也可选择电脑上已有的版本。'}</p>
      {kind === 'adb' && <><p className="field-hint current-adb">当前使用：<code>{config?.resolvedAdb}</code></p><button className="text-button" type="button" disabled={busy || !value} onClick={() => setValue('')}>恢复内置 ADB</button></>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
    </form> : kind === 'help' ? <div className="connection-tips"><div><Smartphone size={24} /><section><h3>安卓手机</h3><p>开启开发者选项中的 USB 调试，通过数据线连接，并在手机上允许电脑授权。部分系统安装时仍需允许 USB 安装和手动确认。</p></section></div><div><Smartphone size={24} /><section><h3>iPhone / iPad</h3><p>通过 USB 连接，解锁并在设备上信任此电脑。Windows 需安装 Apple Devices 或 iTunes 的设备服务与驱动；macOS 先确认访达可以识别设备。</p><p>安装使用签名有效、包含目标设备授权的 IPA。部分系统需开启开发者模式并准备匹配的开发者镜像；不提供自动重签名或商店应用导出。</p>{config?.iosStatus && <p className="dialog-error">{config.iosStatus}</p>}{config?.iosToolAvailable === false && <p className="dialog-error">缺少 iOS 工具，请使用完整发行包。</p>}</section></div><div><Monitor size={24} /><section><h3>安卓模拟器</h3><p>启动雷电、MuMu 或其他模拟器，设备列表会自动更新。未出现时先开启模拟器的 ADB，再通过“手动连接”输入实际地址与端口。</p></section></div><div><FileArchive size={24} /><section><h3>安卓安装包</h3><p>导出包含当前设备已安装的 APK 和可读取资源。不同架构设备可能不兼容，游戏仍可能需要联网下载资源或验证商店授权。</p></section></div></div> : <div className="about-content"><img src={brandLogo} alt="MotuDroid 图标" /><div><h3>MotuDroid <span>v{packageMeta.version}</span></h3><p>移动设备安装包工作台</p></div><p>支持安卓手机、安卓模拟器与 iPhone / iPad，导出 APK / XAPK，安装 APK / XAPK / APKS / APKM / IPA。文件在本地处理。</p></div>}
  </Dialog>;
}
