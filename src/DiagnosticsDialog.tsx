import { useState } from 'react';
import { FileArchive, Loader2, CheckCircle2, FolderOpen } from 'lucide-react';
import { Dialog } from './Dialog';
import type { Task } from './feedback.mjs';

export function DiagnosticsDialog({ onClose, onExport, onReveal }: { onClose: () => void; onExport: () => Promise<Task | null>; onReveal: (file: string) => Promise<unknown> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<Task | null>(null);
  async function save() {
    setBusy(true); setError('');
    try { const item = await onExport(); if (item) setResult(item); }
    catch (error) { setError(error instanceof Error ? error.message : '诊断包导出失败。'); }
    finally { setBusy(false); }
  }
  return <Dialog title="导出诊断包" onClose={onClose} busy={busy} footer={<><button className="button secondary" disabled={busy} onClick={onClose}>{result ? '关闭' : '取消'}</button>{result?.file ? <button className="button primary" onClick={() => { void onReveal(result.file!).catch(error => setError(error.message)); }}><FolderOpen size={17} />显示文件</button> : <button className="button primary" disabled={busy} onClick={() => { void save(); }}>{busy ? <Loader2 size={17} className="spin" /> : <FileArchive size={17} />}{busy ? '正在生成…' : '选择保存位置'}</button>}</>}>
    {result ? <div className="diagnostic-result"><CheckCircle2 size={28} /><h3>诊断包已保存</h3><p>可以将 ZIP 提供给开发人员排查问题。</p><p className="field-hint">{result.file}</p></div> : <><p className="dialog-intro">将连接状态与最近的操作整理为 ZIP，方便排查安装或设备连接问题。</p><ul className="diagnostic-scope"><li>软件、系统及内置工具版本</li><li>设备连接状态、所选设备系统与架构</li><li>最近 50 条操作的结果和错误信息</li></ul><div className="card-note"><FileArchive size={18} /><p>自动遮盖设备标识、应用名称及包名、本机路径和常见凭据。不包含安装包、账号存档或系统全量日志。</p></div></>}
    <p className="field-hint">仅保存在本机，不自动上传。错误文本可能带有业务信息，分享前请检查 diagnostics.json。</p>
    {error && <p className="dialog-error" role="alert">{error}</p>}
  </Dialog>;
}
