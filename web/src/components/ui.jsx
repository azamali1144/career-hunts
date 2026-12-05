import { useEffect, useRef } from 'react';
import { X, Loader2 } from 'lucide-react';
import { STATUS_STYLE, STATUSES, STATUS_DOT } from '../lib/constants.js';

export const cx = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant = 'outline', size = 'md', className, busy, children, ...props }) {
  const base = 'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
  const sizes = { sm: 'h-8 px-2.5 text-[13px]', md: 'h-10 px-3.5 text-sm', icon: 'h-9 w-9' };
  const variants = {
    solid: 'bg-ink text-bg hover:opacity-90',
    accent: 'bg-acc text-white hover:brightness-95',
    outline: 'border border-line bg-card text-ink hover:border-ink',
    ghost: 'text-ink hover:bg-sunk',
  };
  return (
    <button className={cx(base, sizes[size], variants[variant], className)} disabled={busy || props.disabled} {...props}>
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Pill({ className, children, ...props }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] leading-5 whitespace-nowrap', className)} {...props}>{children}</span>;
}

export function NewBadge() {
  return <span className="ml-1.5 inline-block rounded-[4px] bg-acc px-1.5 align-[2px] text-[10px] font-semibold tracking-wide text-white">NEW</span>;
}

export function ResumeTag({ value }) {
  const styles = { Both: 'bg-acc border-acc text-white', AI: 'bg-ink border-ink text-bg', SDE: 'border-line text-ink' };
  const label = { Both: 'Both', AI: 'AI/ML', SDE: 'Senior SDE' }[value] || '—';
  return <Pill className={styles[value] || 'border-line text-mut'}>{label}</Pill>;
}

export function FitTag({ value }) {
  return <span className={cx('text-[13px] whitespace-nowrap', value === 'Strong' && 'font-semibold text-acc', value === 'Partial' && 'text-mut')}>{value || '—'}</span>;
}

export function StatusSelect({ value, onChange, className }) {
  return (
    <label className={cx('relative inline-flex items-center', className)}>
      <span className="sr-only">Application status</span>
      <span className={cx('pointer-events-none absolute left-2 size-2 rounded-full', STATUS_DOT[value])} aria-hidden />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        className={cx('h-8 cursor-pointer appearance-none rounded-full border pl-5 pr-3 text-[12.5px] font-medium', STATUS_STYLE[value])}
      >
        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
    </label>
  );
}

export function EmailPill({ sent, onToggle, at }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onToggle(!sent); }}
      title={sent && at ? `Sent ${new Date(at).toLocaleString()}` : 'Click to mark as sent'}
      aria-pressed={sent}
      className={cx('h-8 rounded-full border px-2.5 text-[12.5px] font-medium whitespace-nowrap', sent ? 'border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300' : 'border-line text-mut hover:border-ink')}
    >
      Email: {sent ? 'Sent' : 'Not Sent'}
    </button>
  );
}

export function Field({ label, hint, children, className }) {
  return (
    <label className={cx('flex flex-col gap-1 text-sm', className)}>
      <span className="text-[13px] text-mut">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-mut">{hint}</span>}
    </label>
  );
}

export const inputCls = 'h-10 rounded-md border border-line bg-card px-3 text-sm text-ink placeholder:text-mut';
export const textareaCls = 'rounded-md border border-line bg-card p-3 text-sm leading-relaxed text-ink placeholder:text-mut';

/** Right-hand slide-over panel. */
export function Drawer({ open, onClose, title, subtitle, width = 'max-w-3xl', children, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <button className="absolute inset-0 bg-black/30" onClick={onClose} aria-label="Close panel" tabIndex={-1} />
      <div ref={ref} tabIndex={-1} className={cx('drawer-in relative flex h-full w-full flex-col border-l border-line bg-bg shadow-2xl outline-none', width)}>
        <header className="flex items-start gap-3 border-b border-line bg-card px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-lg font-medium leading-tight">{title}</div>
            {subtitle && <div className="mt-0.5 text-sm text-mut">{subtitle}</div>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-5" /></Button>
        </header>
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer && <footer className="border-t border-line bg-card px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="p-10 text-center text-mut">{children}</div>;
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="rounded-md border border-red-700/30 bg-red-700/10 px-3 py-2 text-sm text-red-800 dark:text-red-300">{String(error.message || error)}</div>;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line px-5">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx('-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium', value === t.value ? 'border-acc text-ink' : 'border-transparent text-mut hover:text-ink')}
        >
          {t.icon}{t.label}
        </button>
      ))}
    </div>
  );
}
