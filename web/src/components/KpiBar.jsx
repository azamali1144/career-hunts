import { cx } from './ui.jsx';

const CARDS = [
  { key: 'total', label: 'Total matching roles', filter: {} },
  { key: 'newToday', label: 'New today', filter: { newToday: 'true' }, accent: true },
  { key: 'pending', label: 'Pending review', filter: { status: ['Pending'] } },
  { key: 'applied', label: 'Applied', filter: { applied: 'true' } },
  { key: 'emailsSent', label: 'Emails sent', filter: { email: 'sent' } },
  { key: 'interviews', label: 'Interviews', filter: { interviews: 'true' } },
  { key: 'myLabels', label: 'Shortlisted / Hold', hint: 'Jobs you labelled Shortlisted or Hold', filter: { status: ['Shortlisted', 'Hold'] } },
  { key: 'setAside', label: 'Set aside', hint: 'Jobs you marked Skip, Unable to apply, Ignore, Irrelevant or Expired. They are hidden from the feed and the other counts.', filter: { status: ['Skip', 'Unable to apply', 'Ignore', 'Irrelevant', 'Expired'] } },
];

/** KPI strip; clicking a card applies its filter (clicking again clears it). */
export function KpiBar({ kpis, active, onPick }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4 lg:grid-cols-8">
      {CARDS.map((c) => {
        const on = active === c.key;
        return (
          <button
            key={c.key}
            onClick={() => onPick(on ? null : c.key, on ? {} : c.filter)}
            aria-pressed={on}
            title={c.hint}
            className={cx('flex flex-col items-start gap-1 bg-card px-4 py-3 text-left transition-colors hover:bg-sunk', on && 'bg-sunk shadow-[inset_0_-3px_0_var(--acc)]')}
          >
            <span className={cx('text-[28px] leading-none font-medium tabular-nums', c.accent && kpis?.[c.key] ? 'text-acc' : '')}>{kpis?.[c.key] ?? '–'}</span>
            <span className="text-[13px] text-mut">{c.label}</span>
          </button>
        );
      })}
    </div>
  );
}
