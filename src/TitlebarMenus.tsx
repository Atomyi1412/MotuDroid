import { useEffect, useRef, useState } from 'react';
import { Cable, Check, CircleHelp, FolderOpen, Info, Palette, Settings, Usb, Trash2, RefreshCw, FileArchive } from 'lucide-react';
import { themeOptions, type Theme } from './theme';

export type SettingKind = 'directory' | 'adb' | 'connection' | 'cleanup' | 'diagnostics' | 'help' | 'about';
export function TitlebarMenus({ theme, onTheme, onSetting, locked, ios = false, checkForUpdates, onToggleUpdates, onCheckUpdates }: { theme: Theme; onTheme: (value: Theme) => void; onSetting: (value: SettingKind) => void; locked: boolean; ios?: boolean; checkForUpdates: boolean; onToggleUpdates: () => void; onCheckUpdates: () => void }) {
  const [open, setOpen] = useState<'theme' | 'settings' | null>(null);
  const root = useRef<HTMLDivElement>(null), themeButton = useRef<HTMLButtonElement>(null), settingsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(null); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function focusFirst() { requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('[role="menu"] button:not(:disabled)')?.focus()); }
  function keyboard(event: React.KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); const trigger = open === 'theme' ? themeButton : settingsButton; setOpen(null); trigger.current?.focus(); }
    if (event.key === 'Tab') setOpen(null);
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menu"] button:not(:disabled)') || [])];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (current + 1) % items.length : (current <= 0 ? items.length : current) - 1;
    items[next].focus();
  }
  const settings = [
    { value: 'directory', label: '导出目录', icon: FolderOpen },
    { value: 'adb', label: 'ADB 工具', icon: Usb },
    { value: 'connection', label: '手动连接', icon: Cable },
    { value: 'cleanup', label: '清理数据', icon: Trash2 },
    { value: 'diagnostics', label: '导出诊断包', icon: FileArchive },
    { value: 'help', label: '连接帮助', icon: CircleHelp },
    { value: 'about', label: '关于 MotuDroid', icon: Info },
  ] as const;
  return <div className="titlebar-menus" ref={root} onKeyDown={keyboard}>
    <div className="titlebar-menu-anchor">
      <button className={`titlebar-icon ${open === 'theme' ? 'selected' : ''}`} ref={themeButton} title="切换主题" aria-label="切换主题" aria-haspopup="menu" aria-expanded={open === 'theme'} aria-controls={open === 'theme' ? 'theme-menu' : undefined} onClick={() => setOpen(value => value === 'theme' ? null : 'theme')} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); setOpen('theme'); focusFirst(); } }}><Palette size={20} /></button>
      {open === 'theme' && <div className="header-menu theme-menu" role="menu" id="theme-menu" aria-label="主题">{themeOptions.map(option => <button key={option.value} role="menuitemradio" aria-checked={theme === option.value} onClick={() => { onTheme(option.value); setOpen(null); themeButton.current?.focus(); }}><span className="theme-swatch" style={{ background: option.swatch }} /><span>{option.label}</span>{theme === option.value && <Check size={16} />}</button>)}</div>}
    </div>
    <div className="titlebar-menu-anchor">
      <button className={`titlebar-icon ${open === 'settings' ? 'selected' : ''}`} ref={settingsButton} title="设置" aria-label="设置" aria-haspopup="menu" aria-expanded={open === 'settings'} aria-controls={open === 'settings' ? 'settings-menu' : undefined} onClick={() => setOpen(value => value === 'settings' ? null : 'settings')} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); setOpen('settings'); focusFirst(); } }}><Settings size={20} /></button>
      {open === 'settings' && <div className="header-menu" role="menu" id="settings-menu" aria-label="设置"><button role="menuitemcheckbox" aria-checked={checkForUpdates} onClick={onToggleUpdates}><span className="menu-check">{checkForUpdates && <Check size={16} />}</span><span>启动时检查更新</span></button><button role="menuitem" disabled={locked} onClick={() => { setOpen(null); onCheckUpdates(); }}><RefreshCw size={18} /><span>检查更新</span></button><div className="menu-divider" role="separator" />{settings.filter(item => !ios || item.value !== 'directory').map(item => <button key={item.value} role="menuitem" disabled={locked && !['help', 'about'].includes(item.value)} onClick={() => { setOpen(null); settingsButton.current?.focus(); onSetting(item.value); }}><item.icon size={18} /><span>{item.label}</span></button>)}</div>}
    </div>
  </div>;
}
