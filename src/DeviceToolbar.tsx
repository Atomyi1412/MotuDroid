import { useEffect, useId, useRef, useState } from 'react';
import { Cable, ChevronDown, Monitor, Plug, RefreshCw, Smartphone, Tablet, X } from 'lucide-react';
import './DeviceToolbar.css';

export type Device = { serial: string; state: string; model: string; emulator: boolean; aliases?: string[]; platform?: 'android' | 'ios'; connectionMessage?: string; connectionType?: string; usb?: string };
export type DeviceInfo = { model: string; manufacturer: string; android: string; sdk: number; abis: string[]; os?: string; productType?: string; serial?: string };

function isIos(device: Device) { return device.platform === 'ios' || device.serial.startsWith('ios:'); }
function connectionLabel(device: Device) {
  if (device.emulator || device.serial.startsWith('emulator-')) return '模拟器';
  if (device.connectionType?.toLowerCase() === 'usb' || device.usb) return 'USB';
  if (/^(network|wireless)$/i.test(device.connectionType || '') || (!isIos(device) && /:|_adb-tls-/.test(device.serial))) return '网络';
  return isIos(device) ? '' : 'ADB';
}
const stateLabel = (device: Device) => device.state === 'device' ? '已连接' : device.state === 'unauthorized' ? '等待授权' : '已离线';

export function DeviceToolbar({ devices, serial, info, locked, refreshing, onSelect, onRefresh, onConnect }: {
  devices: Device[]; serial: string; info: DeviceInfo | null; locked: boolean; refreshing: boolean;
  onSelect: (serial: string) => void; onRefresh: () => void; onConnect: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const root = useRef<HTMLElement>(null), detailsButton = useRef<HTMLButtonElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const detailsId = useId();
  const device = devices.find(value => value.serial === serial), ready = device?.state === 'device';
  const ios = device ? isIos(device) : false;
  const name = device ? device.model.trim() || info?.model || '未命名设备' : '未连接设备';
  const connection = device ? connectionLabel(device) : '';
  const system = `${ios ? 'iOS' : 'Android'} ${ios ? info?.os || '' : info?.android || ''}`.trim();
  const hint = !device ? '连接手机、平板或启动模拟器' : device.state === 'unauthorized'
    ? ios ? '请解锁设备并信任此电脑' : '请在手机上允许 USB 调试'
    : '检查连接后刷新';
  const DeviceIcon = !device ? Plug : device.emulator ? Monitor : ios && /ipad/i.test(`${info?.productType || ''} ${name}`) ? Tablet : Smartphone;

  useEffect(() => setDetailsOpen(false), [serial, device?.state, device?.platform]);
  useEffect(() => {
    if (!detailsOpen) return;
    const frame = requestAnimationFrame(() => closeButton.current?.focus());
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setDetailsOpen(false); };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDetailsOpen(false); detailsButton.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', keyboard);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', keyboard); };
  }, [detailsOpen]);

  function closeDetails() { setDetailsOpen(false); detailsButton.current?.focus(); }
  return <section className="device-toolbar" aria-label="设备" data-platform={ios ? 'ios' : 'android'} ref={root}>
    <div className={`device-picker ${locked || !devices.length ? 'disabled' : ''}`}>
      <div className="device-picker-display" aria-hidden="true">
        <span className="device-symbol"><DeviceIcon size={27} strokeWidth={1.6} /></span>
        <span className="device-identity">
          <span className="device-title-line"><strong title={name}>{name}</strong>{device && <span className={`device-state ${ready ? 'ready' : device.state === 'unauthorized' ? 'waiting' : 'offline'}`}><i />{stateLabel(device)}</span>}<ChevronDown size={15} className="device-chevron" /></span>
          <span className="device-meta" title={ready ? [system, connection].filter(Boolean).join(' · ') : hint}>{ready ? <><span>{system}</span>{connection && <><span className="device-meta-dot">·</span><span>{connection}</span></>}</> : <span className="device-hint">{hint}</span>}</span>
        </span>
      </div>
      <select className="device-picker-select" aria-label="选择设备" title={devices.length ? '切换设备' : hint} value={serial} disabled={locked || !devices.length} onChange={event => { setDetailsOpen(false); onSelect(event.target.value); }}>
        {!devices.length && <option value="">未连接设备</option>}
        {devices.map(value => <option key={value.serial} value={value.serial}>{value.model || '未命名设备'} · {value.serial.replace(/^ios:/, '').slice(-8)}{value.state !== 'device' ? ` · ${stateLabel(value)}` : ''}</option>)}
      </select>
    </div>
    <div className="device-tools">
      <button className="device-detail-toggle" type="button" disabled={!device} ref={detailsButton} aria-expanded={detailsOpen} aria-controls={detailsOpen ? detailsId : undefined} onClick={() => setDetailsOpen(value => !value)}>详情</button>
      <span className="device-tool-divider" aria-hidden="true" />
      <button className="device-icon-button" type="button" title="刷新设备列表" aria-label="刷新设备列表" disabled={locked || refreshing} onClick={onRefresh}><RefreshCw size={19} strokeWidth={1.8} className={refreshing ? 'spin' : ''} /></button>
      <button className="device-icon-button" type="button" title="手动连接设备" aria-label="手动连接设备" disabled={locked} onClick={onConnect}><Cable size={20} strokeWidth={1.8} /></button>
    </div>
    {detailsOpen && device && <section className="device-details-popover" id={detailsId} aria-label="设备详情" role="region">
      <div className="device-details-heading"><h3>设备详情</h3><button className="device-details-close" type="button" aria-label="关闭设备详情" title="关闭详情" ref={closeButton} onClick={closeDetails}><X size={17} /></button></div>
      <dl><div><dt>设备</dt><dd>{name}</dd></div><div><dt>系统</dt><dd>{ready ? system : '未提供'}</dd></div><div><dt>架构</dt><dd>{ready ? info?.abis?.join(' / ') || '未提供' : '未提供'}</dd></div><div><dt>连接</dt><dd>{connection || '未提供'}</dd></div></dl>
      <div className="device-full-serial"><span>设备标识</span><code>{device.serial.replace(/^ios:/, '')}</code></div>
      {!ready && <p className="device-connection-hint">{device.connectionMessage || hint}</p>}
    </section>}
  </section>;
}
