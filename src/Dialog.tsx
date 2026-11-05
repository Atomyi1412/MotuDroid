import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Dialog({ title, children, footer, onClose, busy = false, className = '' }: { title: string; children: ReactNode; footer?: ReactNode; onClose: () => void; busy?: boolean; className?: string }) {
  const root = useRef<HTMLElement>(null), titleId = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const frame = requestAnimationFrame(() => (root.current?.querySelector<HTMLElement>('[data-autofocus]') || root.current)?.focus());
    return () => { cancelAnimationFrame(frame); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className={`settings-dialog ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={root} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); if (!busy) onClose(); }
      if (event.key !== 'Tab') return;
      const controls = [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]') || [])];
      if (!controls.length) { event.preventDefault(); return; }
      const first = controls[0], last = controls.at(-1)!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === root.current)) { event.preventDefault(); first.focus(); }
    }}>
      <header className="dialog-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" title="关闭" aria-label="关闭设置窗口" disabled={busy} onClick={onClose}><X size={20} /></button></header>
      <div className="dialog-body">{children}</div>
      {footer && <footer className="dialog-footer">{footer}</footer>}
    </section>
  </div>;
}
