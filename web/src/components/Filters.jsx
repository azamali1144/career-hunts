import { Search, X } from 'lucide-react';
import { PIPELINE_STATUSES, MY_STATUSES, FITS, WORK_MODES, SORTS } from '../lib/constants.js';
import { cx, inputCls } from './ui.jsx';

function Seg({ label, options, value, onChange }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-line bg-card" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cx('h-9 px-3 text-[13.5px] whitespace-nowrap', value === o.value ? 'bg-ink text-bg' : 'text-ink hover:bg-sunk')}
        >{o.label}</button>
      ))}
    </div>
  );
}

const opt = (o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>;

/** options: a flat list, or groups: [{ label, options }]. */
function Select({ label, value, onChange, options = [], groups, placeholder }) {
  return (
    <select aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value || undefined)} className={cx(inputCls, 'h-9 pr-8')}>
      <option value="">{placeholder}</option>
      {options.map(opt)}
      {groups?.map((g) => <optgroup key={g.label} label={g.label}>{g.options.map(opt)}</optgroup>)}
    </select>
  );
}

export function Filters({ filters, setFilters, sort, setSort, count }) {
  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v }));
  const resume = filters.resume?.[0] || 'all';
  const any = Object.values(filters).some((v) => (Array.isArray(v) ? v.length : v));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative flex min-w-[200px] flex-1 items-center">
        <Search className="pointer-events-none absolute left-2.5 size-4 text-mut" aria-hidden />
        <input
          className={cx(inputCls, 'h-9 w-full pl-8')}
          placeholder="Search title, company, stack, location"
          value={filters.q || ''}
          onChange={(e) => set('q', e.target.value)}
          aria-label="Search"
        />
      </label>
      <Seg
        label="Resume"
        value={resume}
        onChange={(v) => set('resume', v === 'all' ? [] : [v])}
        options={[{ value: 'all', label: 'All' }, { value: 'AI', label: 'AI/ML' }, { value: 'SDE', label: 'Senior SDE' }, { value: 'Both', label: 'Both' }]}
      />
      <Select label="Fit" value={filters.fit?.[0]} onChange={(v) => set('fit', v ? [v] : [])} options={FITS} placeholder="Any fit" />
      <Select label="Application status" value={filters.status?.[0]} onChange={(v) => set('status', v ? [v] : [])} groups={[{ label: 'Application', options: PIPELINE_STATUSES }, { label: 'My labels', options: MY_STATUSES }]} placeholder="Any status" />
      <Select label="Email status" value={filters.email} onChange={(v) => set('email', v)} options={[{ value: 'sent', label: 'Email sent' }, { value: 'not_sent', label: 'Email not sent' }, { value: 'has', label: 'Has an email' }, { value: 'none', label: 'No email on file' }]} placeholder="Any email" />
      <Select label="Work mode" value={filters.workMode?.[0]} onChange={(v) => set('workMode', v ? [v] : [])} options={WORK_MODES} placeholder="Any work mode" />
      <Select label="Sort" value={sort} onChange={(v) => setSort(v || 'newest')} options={SORTS} placeholder="Sort" />
      {any && (
        <button onClick={() => setFilters({})} className="inline-flex h-9 items-center gap-1 px-2 text-[13px] text-mut hover:text-ink"><X className="size-4" />Clear</button>
      )}
      <span className="ml-auto text-[13px] text-mut tabular-nums">{count} roles</span>
    </div>
  );
}
