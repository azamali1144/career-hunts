import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { X, Loader2, ChevronDown, Check, Globe, Ban, Mail, MailCheck, MailX } from 'lucide-react';
import { STATUS_STYLE, STATUSES, STATUS_DOT, MY_STATUSES } from '../lib/constants.js';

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

const STATUS_HINT = {
  Pending: 'Not applied yet',
  Applied: 'Application sent',
  Interviewing: 'In interviews',
  'Technical Test': 'Take-home or live test',
  Offer: 'Offer received',
  Rejected: 'Closed by the company',
  Ghosted: 'No reply after follow-ups',
  Shortlisted: 'Want to apply, high priority',
  Hold: 'Decide later',
  Skip: 'Passing on this one, hide',
  'Unable to apply': "Tried, but couldn't apply, hide",
  Ignore: 'Not for me, hide from the feed',
  Irrelevant: "Doesn't match my skills, hide",
  Expired: 'Posting closed or gone, hide',
};

/**
 * Status picker: a coloured pill that opens a small menu (dot, name, hint, check). The menu is
 * positioned against the viewport so a scrolling table can't clip it. Keyboard: arrows, Enter, Esc.
 */
export function StatusSelect({ value, onChange, className }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(Math.max(0, STATUSES.indexOf(value)));
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const menu = useRef(null);
  const id = useId();

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const h = Math.min(STATUSES.length * 40 + 40, window.innerHeight - 16);
    const below = window.innerHeight - r.bottom > h + 8;
    setPos({ left: Math.min(r.left, window.innerWidth - 240), top: below ? r.bottom + 6 : Math.max(8, r.top - h - 6) });
  };
  const show = () => { setActive(Math.max(0, STATUSES.indexOf(value))); place(); setOpen(true); };
  const choose = (s) => { setOpen(false); btn.current?.focus(); if (s !== value) onChange(s); };

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!menu.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false); };
    const away = () => setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('resize', away);
    window.addEventListener('scroll', away, true);
    menu.current?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('resize', away); window.removeEventListener('scroll', away, true); };
  }, [open]);

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % STATUSES.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + STATUSES.length) % STATUSES.length); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(STATUSES[active]); }
    else if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); btn.current?.focus(); }
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={(e) => { e.stopPropagation(); open ? setOpen(false) : show(); }}
        onKeyDown={(e) => { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); show(); } }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Application status: ${value}`}
        className={cx('group inline-flex h-8 min-w-[132px] items-center gap-2 rounded-full border pr-2 pl-3 text-[12.5px] font-medium whitespace-nowrap shadow-[0_1px_0_rgb(0_0_0/0.03)] transition-colors hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-acc/40 focus-visible:outline-none', STATUS_STYLE[value], className)}
      >
        <span className={cx('size-2 shrink-0 rounded-full', STATUS_DOT[value])} aria-hidden />
        <span className="flex-1 text-left">{value}</span>
        <ChevronDown className={cx('size-3.5 shrink-0 opacity-60 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && pos && (
        <div
          ref={menu}
          id={id}
          role="listbox"
          tabIndex={-1}
          aria-label="Application status"
          aria-activedescendant={`${id}-${active}`}
          onKeyDown={onKey}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-[240px] overflow-y-auto rounded-xl border border-line bg-card p-1.5 shadow-xl focus:outline-none"
          style={{ left: pos.left, top: pos.top, maxHeight: 'calc(100vh - 16px)' }}
        >
          {STATUSES.map((s, i) => (
            <Fragment key={s}>
            {s === MY_STATUSES[0] && <div className="mx-1 mt-1.5 mb-1 border-t border-line px-1.5 pt-2 text-[11px] font-medium tracking-wide text-mut uppercase" role="presentation">My labels</div>}
            <div
              key={s}
              id={`${id}-${i}`}
              role="option"
              aria-selected={s === value}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(s)}
              className={cx('flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5', i === active && 'bg-sunk')}
            >
              <span className={cx('size-2.5 shrink-0 rounded-full', STATUS_DOT[s])} aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className={cx('text-[13px]', s === value && 'font-semibold')}>{s}</span>
                <span className="truncate text-[11.5px] text-mut">{STATUS_HINT[s]}</span>
              </span>
              {s === value && <Check className="size-4 shrink-0 text-acc" aria-hidden />}
            </div>
            </Fragment>
          ))}
        </div>
      )}
    </>
  );
}

/** Match percentage as a small bar: green from 70%, amber from 40%, grey below. */
export function MatchMeter({ percent, matched = [], missing = [], size = 'sm' }) {
  if (percent == null) return <span className="text-[12px] text-mut" title="The posting doesn't list a stack we recognise">—</span>;
  const tone = percent >= 70 ? 'bg-emerald-600' : percent >= 40 ? 'bg-amber-500' : 'bg-zinc-400';
  const title = [`${percent}% of the job's skills are on your resume`, matched.length ? `Have: ${matched.join(', ')}` : '', missing.length ? `Missing: ${missing.join(', ')}` : ''].filter(Boolean).join('\n');
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap', size === 'lg' && 'gap-2')} title={title}>
      <span className={cx('relative overflow-hidden rounded-full bg-line', size === 'lg' ? 'h-2 w-24' : 'h-1.5 w-12')} aria-hidden>
        <span className={cx('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.max(4, percent)}%` }} />
      </span>
      <span className={cx('font-semibold tabular-nums', size === 'lg' ? 'text-[14px]' : 'text-[12.5px]')}>{percent}%</span>
      <span className="sr-only">match</span>
    </span>
  );
}

/**
 * Outreach toggle. With no email on file (no HR, company or typed address) there is nobody to
 * write to, so it shows a muted, disabled "No email" pill instead of "Not Sent".
 */
export function EmailPill({ sent, onToggle, at, noEmail = false }) {
  if (noEmail && !sent) {
    return (
      <span
        role="button"
        aria-disabled="true"
        title="No HR or company email on file, so there's nothing to send. Add one in Companies."
        className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-full border border-dashed border-line px-2.5 text-[12.5px] font-medium whitespace-nowrap text-mut/70 select-none"
      >
        <MailX className="size-3.5" aria-hidden />No email
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onToggle(!sent); }}
      title={sent && at ? `Sent ${new Date(at).toLocaleString()}` : 'Click to mark as sent'}
      aria-pressed={sent}
      className={cx('inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors', sent ? 'border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300' : 'border-line bg-card text-ink hover:border-ink')}
    >
      {sent ? <MailCheck className="size-3.5" aria-hidden /> : <Mail className="size-3.5 text-mut" aria-hidden />}
      {sent ? 'Email sent' : 'Not sent'}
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

export function Tabs({ tabs, value, onChange, trailing }) {
  return (
    <div role="tablist" className="sticky top-0 z-10 flex gap-1 border-b border-line bg-bg/95 px-5 backdrop-blur">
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
      {trailing}
    </div>
  );
}

const MODEL_NAMES = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' };

/** Small note on who did the work: Claude (with model) or the local keyword engine. */
export function EngineNote({ fitEngine, keywordSource, className }) {
  const fit = fitEngine?.startsWith('claude')
    ? `Fit judged by Claude ${MODEL_NAMES[fitEngine.split(':')[1]] || ''}`.trim()
    : fitEngine === 'local' ? 'Fit judged by the keyword engine' : null;
  const kw = keywordSource === 'claude' ? 'keywords read by Claude Haiku 5.5' : keywordSource === 'dictionary' ? 'keywords from the built-in skill list' : null;
  const parts = [fit, kw].filter(Boolean);
  if (!parts.length) return null;
  return <span className={cx('text-[12px] text-mut', className)}>{parts.join(' · ')}</span>;
}

/** Where a job came from: "LinkedIn", "Company careers page", an ATS board..., with how it was added on hover. */
export function SourceTag({ source, url, className, long = false }) {
  if (!source) return null;
  const tone = { board: 'text-sky-700 dark:text-sky-300', ats: 'text-violet-700 dark:text-violet-300', company: 'text-emerald-700 dark:text-emerald-300' }[source.kind] || 'text-mut';
  const title = [source.host, source.methodLabel].filter(Boolean).join(' · ');
  const body = (
    <>
      <Globe className="size-3 shrink-0" />
      <span className="truncate">{source.label}</span>
      {long && source.methodLabel && <span className="text-mut">· {source.methodLabel}</span>}
    </>
  );
  const cls = cx('inline-flex max-w-full items-center gap-1', tone, className);
  return url && long
    ? <a href={url} target="_blank" rel="noreferrer" title={title} className={cx(cls, 'hover:underline')}>{body}</a>
    : <span title={title} className={cls}>{body}</span>;
}

/** Amber "Can't apply" marker for jobs whose link or company site has a problem (reasons on hover). */
export function HealthTag({ health, className }) {
  if (!health || health.ok) return null;
  return (
    <span title={health.issues.map((i) => i.label).join('\n')} className={cx('inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-1.5 text-[11.5px] font-medium text-amber-800 dark:text-amber-300', className)}>
      <Ban className="size-3" />Can't apply
    </span>
  );
}

/** The same, spelled out, for the drawers. */
export function HealthNote({ health, company }) {
  if (!health || health.ok) return null;
  return (
    <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-[13px] text-amber-900 dark:text-amber-200">
      <div className="mb-1 flex items-center gap-1.5 font-medium"><Ban className="size-4" />You probably can't apply from this link</div>
      <ul className="list-disc space-y-0.5 pl-5">{health.issues.map((i) => <li key={i.code}>{i.label}</li>)}</ul>
      <p className="mt-1.5 text-[12.5px]">Check {company ? `${company}'s` : "the company's"} LinkedIn page or search the role name before spending time on it, or delete it. Nothing is deleted automatically.</p>
    </div>
  );
}
