import { Play, Square, Trash2, RotateCcw, Loader2, TriangleAlert } from 'lucide-react';
import { Dialog } from './Dialog';

export type AppAction = 'launch' | 'stop' | 'clear' | 'uninstall';
export type ActionTarget = { action: AppAction; serial: string; device: string; packageName: string; label: string };
export const actionLabels = { launch: '启动', stop: '停止', clear: '清除数据', uninstall: '卸载' };
export function AppActions({ ios, system, locked, onAction }: { ios: boolean; system: boolean; locked: boolean; onAction: (action: AppAction) => void }) {
  return <section className="panel app-actions" aria-label="应用操作">
    <div><h2>应用操作</h2><p>{ios ? '启动与停止需要设备开发服务就绪' : '作用于设备当前用户'}</p></div>
    <div className="app-action-buttons">
      <button className="button secondary small" disabled={locked} onClick={() => onAction('launch')}><Play size={16} />启动</button>
      <button className="button secondary small" title="强制停止应用，未保存的内容可能丢失" disabled={locked} onClick={() => onAction('stop')}><Square size={15} />{ios ? '停止' : '强行停止'}</button>
      {!ios && <button className="button secondary small" title={system ? '系统应用不支持清除数据' : '恢复应用初始状态，需确认'} disabled={locked || system} onClick={() => onAction('clear')}><RotateCcw size={16} />清除数据</button>}
      <button className="button danger-outline small" title={system ? '系统应用不支持卸载' : '卸载应用及其本地数据，需确认'} disabled={locked || system} onClick={() => onAction('uninstall')}><Trash2 size={16} />卸载</button>
    </div>
  </section>;
}
export function AppActionDialog({ target, busy, error, onClose, onConfirm }: { target: ActionTarget; busy: boolean; error: string; onClose: () => void; onConfirm: () => void }) {
  return <Dialog title={target.action === 'clear' ? '清除应用数据' : '卸载应用'} busy={busy} onClose={onClose} footer={<><button className="button secondary" data-autofocus disabled={busy} onClick={onClose}>取消</button><button className="button danger" disabled={busy} onClick={onConfirm}>{busy ? <Loader2 size={17} className="spin" /> : <Trash2 size={17} />}{busy ? '正在操作…' : `确认${actionLabels[target.action]}`}</button></>}>
    <div className="action-warning"><TriangleAlert size={21} /><p>{target.action === 'clear' ? '将删除此应用的账号登录、本地存档、设置和缓存，应用保留。此操作无法撤销。' : '将移除此应用及其本地数据。重新安装通常无法恢复未备份的数据。'}</p></div>
    <dl className="action-target"><div><dt>应用</dt><dd>{target.label}</dd></div><div><dt>包名</dt><dd>{target.packageName}</dd></div><div><dt>设备</dt><dd>{target.device}<small>{target.serial}</small></dd></div></dl>
    {error && <p className="dialog-error" role="alert">{error}</p>}
  </Dialog>;
}
