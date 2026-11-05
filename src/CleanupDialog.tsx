import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Trash2 } from 'lucide-react';
import { Dialog } from './Dialog';
type Info = { tempBytes: number; historyCount: number };
export function CleanupDialog({ onClose, onInfo, onClear }: { onClose: () => void; onInfo: () => Promise<Info>; onClear: (options: { cache: boolean; history: boolean }) => Promise<Info> }) {
  const [info, setInfo] = useState<Info | null>(null), [cache, setCache] = useState(true), [history, setHistory] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [confirm, setConfirm] = useState(false), [done, setDone] = useState(false);
  useEffect(() => { let active = true; onInfo().then(value => { if (active) setInfo(value); }).catch(error => { if (active) setError(error.message); }); return () => { active = false; }; }, []);
  async function clear() {
    setBusy(true); setError('');
    try { setInfo(await onClear({ cache, history })); setDone(true); setConfirm(false); }
    catch (error) { setError(error instanceof Error ? error.message : '清理失败。'); setConfirm(false); }
    finally { setBusy(false); }
  }
  return <Dialog title="清理数据" onClose={onClose} busy={busy} footer={done ? <button className="button primary" onClick={onClose}>完成</button> : <><button className="button secondary" disabled={busy} onClick={confirm ? () => setConfirm(false) : onClose}>{confirm ? '返回' : '取消'}</button><button className="button primary" disabled={busy || !info || (!cache && !history)} onClick={() => confirm ? void clear() : setConfirm(true)}>{busy ? <Loader2 size={17} className="spin" /> : <Trash2 size={17} />}{confirm ? '确认清理' : '清理所选数据'}</button></>}>
    {done ? <div className="cleanup-result" role="status"><CheckCircle2 size={28} /><h3>清理完成</h3><p>设置、导出的文件及设备数据均已保留。</p></div> : confirm ? <div className="cleanup-confirm"><p>将清理{[cache && '临时文件与当前安装包预览', history && `${info?.historyCount || 0} 条操作记录`].filter(Boolean).join('、')}。</p><p className="field-hint">操作记录清理后无法恢复。已导出的安装包和原始安装包不会删除。</p></div> : <><p className="dialog-intro">清理 MotuDroid 在这台电脑上的临时文件或操作记录。</p><div className="cleanup-options"><label><input type="checkbox" checked={cache} disabled={busy} onChange={event => setCache(event.target.checked)} /><span><strong>临时文件与缓存</strong><small>{info ? `${(info.tempBytes / 1024 ** 2).toFixed(1)} MB` : '正在计算…'} · 清除解包文件、详情缓存和当前预览</small></span></label><label><input type="checkbox" checked={history} disabled={busy} onChange={event => setHistory(event.target.checked)} /><span><strong>操作记录</strong><small>{info?.historyCount ?? '—'} 条 · 清除本机的安装与导出记录</small></span></label></div><p className="field-hint">保留主题、工具设置、原始安装包、已导出文件，以及手机或模拟器上的全部数据。</p></>}
    {error && <p className="dialog-error" role="alert">{error}</p>}
  </Dialog>;
}
