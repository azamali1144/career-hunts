import { Fragment, useMemo, useState } from 'react';
import { ExternalLink, Wand2, AlertCircle, Trash2, MapPin, ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';


/** Row colour: deleting (red), else a status tint once you've moved past Pending, else new (warm) or plain once opened. */
export const rowState = (j, deleting) => {
  if (deleting) return 'deleting';
  if (j.status && j.status !== 'Pending') return j.status.replace(/\s+/g, '-').toLowerCase();
  return j.isNew ? 'new' : 'seen';
};
import { Button, NewBadge, ResumeTag, FitTag, StatusSelect, EmailPill, Empty, MatchMeter, SourceTag, HealthTag, cx } from './ui.jsx';
import { fmtDate, isOverdue } from '../lib/format.js';

const LAST = /^(Other areas|Unknown city|No location)$/;

/** Split rows into sections, keeping the list's own order inside each one. */
export function groupRows(rows, groupOf) {
  if (!groupOf) return [{ key: null, rows }];
  const map = new Map();
  for (const r of rows) {
    const k = groupOf(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  return [...map.entries()]
    .map(([key, items]) => ({ key, rows: items }))
    .sort((a, b) => LAST.test(a.key) - LAST.test(b.key) || b.rows.length - a.rows.length || a.key.localeCompare(b.key));
}

export function JobTable({ jobs, selected, setSelected, onApply, onOpen, onPatch, onDelete, loading, groupOf, emptyText, sort, setSort }) {
  const [confirmId, setConfirmId] = useState(null);
  const groups = useMemo(() => groupRows(jobs, groupOf), [jobs, groupOf]);
  const allOn = jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(jobs.map((j) => j.id)));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  if (!loading && !jobs.length) return <div className="rounded-lg border border-line bg-card"><Empty>{emptyText || 'No roles match these filters.'}</Empty></div>;

  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="border-b border-line text-left text-[12.5px] text-mut">
            <th className="w-10 px-3 py-2.5"><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all rows" className="size-4 accent-[#ff4f00]" /></th>
            <th className="px-3 py-2.5 font-medium">Role</th>
            <th className="px-3 py-2.5 font-medium">Resume</th>
            <th className="px-3 py-2.5 font-medium" aria-sort={sort === 'match' ? 'descending' : sort === 'match_asc' ? 'ascending' : 'none'}>
              {setSort ? (
                <button
                  type="button"
                  onClick={() => setSort(sort === 'match' ? 'match_asc' : 'match')}
                  className={cx('inline-flex items-center gap-1 rounded px-1 -mx-1 hover:bg-sunk hover:text-ink', (sort === 'match' || sort === 'match_asc') && 'text-ink')}
                  title={sort === 'match' ? 'Sorted by match, high to low. Click for low to high.' : 'Sort by match %'}
                >
                  Fit · Match
                  {sort === 'match' ? <ArrowDown className="size-3.5 text-acc" aria-hidden /> : sort === 'match_asc' ? <ArrowUp className="size-3.5 text-acc" aria-hidden /> : <ArrowUpDown className="size-3.5 opacity-60" aria-hidden />}
                </button>
              ) : 'Fit · Match'}
            </th>
            <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Stack</th>
            <th className="hidden px-3 py-2.5 font-medium md:table-cell">Location</th>
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-3 py-2.5 font-medium">Email</th>
            <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
          <Fragment key={g.key ?? 'all'}>
          {g.key && (
            <tr className="border-b border-line bg-sunk/70">
              <th colSpan={9} scope="rowgroup" className="px-3 py-2 text-left text-[13px] font-medium">
                <MapPin className="mr-1 inline size-3.5 align-[-2px] text-acc" aria-hidden />{g.key}
                <span className="ml-2 font-normal text-mut">{g.rows.length} role{g.rows.length === 1 ? '' : 's'}{g.rows.some((j) => j.isNew) ? ` · ${g.rows.filter((j) => j.isNew).length} new` : ''}</span>
              </th>
            </tr>
          )}
          {g.rows.map((j) => (
            <tr key={j.id} data-row={rowState(j, confirmId === j.id)} className={cx('job-row border-b border-line last:border-0 align-top', !j.isActive && 'opacity-60')}>
              <td className="px-3 py-3"><input type="checkbox" checked={selected.has(j.id)} onChange={() => toggle(j.id)} aria-label={`Select ${j.title}`} className="size-4 accent-[#ff4f00]" /></td>
              <td className="max-w-[340px] min-w-[230px] px-3 py-3">
                <button onClick={() => onOpen(j)} className="text-left font-medium hover:underline">
                  {j.title}{j.isNew && <NewBadge />}
                </button>
                <div className="text-[13px] font-semibold">{j.company}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-mut">
                  <span>Ingested {fmtDate(j.ingestedAt)}</span>
                  <SourceTag source={j.source} className="max-w-[180px]" />
                  <HealthTag health={j.health} />
                  {j.followUpDate && (
                    <span className={cx(isOverdue(j.followUpDate, j.status) && 'font-medium text-orange-600')}>
                      {isOverdue(j.followUpDate, j.status) && <AlertCircle className="mr-0.5 inline size-3 align-[-1px]" />}Follow up {fmtDate(j.followUpDate)}
                    </span>
                  )}
                  {!j.isActive && <span>No longer listed</span>}
                </div>
              </td>
              <td className="px-3 py-3"><ResumeTag value={j.matchedResume} /></td>
              <td className="px-3 py-3" title={j.fitReasoning || ''}>
                <div><FitTag value={j.fitScore} /></div>
                <div className="mt-1"><MatchMeter percent={j.matchPercent} matched={j.matchedSkills} missing={j.missingSkills} /></div>
              </td>
              <td className="hidden max-w-[260px] px-3 py-3 text-[13px] text-mut lg:table-cell">{j.techStack}</td>
              <td className="hidden max-w-[230px] px-3 py-3 text-[13px] md:table-cell">
                {(j.location || j.workMode) && <div>{j.location}{j.workMode && !new RegExp(j.workMode, 'i').test(j.location || '') && <span className={cx(j.location && 'text-mut')}>{j.location ? ' · ' : ''}{j.workMode}</span>}</div>}
                <div className="mt-0.5 flex items-start gap-1 text-[12px] text-mut" title={j.companyAddress || ''}>
                  <MapPin className="mt-[3px] size-3 shrink-0" aria-hidden />
                  <span>{[j.area, j.city, j.country].filter(Boolean).join(', ') || 'Company location unknown'}</span>
                </div>
              </td>
              <td className="px-3 py-3"><StatusSelect value={j.status} onChange={(v) => onPatch(j, { status: v })} /></td>
              <td className="px-3 py-3"><EmailPill sent={j.emailSent} at={j.emailSentAt} onToggle={(v) => onPatch(j, { emailSent: v })} /></td>
              <td className="px-3 py-3">
                <div className="flex items-center justify-end gap-1">
                  {j.jobUrl && (
                    <a href={j.jobUrl} target="_blank" rel="noreferrer" className="inline-flex size-8 items-center justify-center rounded-md text-mut hover:bg-sunk hover:text-ink" aria-label="Open job posting" title="Open job posting">
                      <ExternalLink className="size-4" />
                    </a>
                  )}
                  <Button size="sm" variant="solid" onClick={() => onApply(j)}><Wand2 className="size-3.5" />Apply</Button>
                  {onDelete && <span className="inline-flex w-[76px] justify-end">{confirmId === j.id ? (
                    <button type="button" onClick={() => { setConfirmId(null); onDelete(j); }} onBlur={() => setConfirmId(null)} onKeyDown={(e) => { if (e.key === 'Escape') setConfirmId(null); }} ref={(el) => el?.focus({ preventScroll: true })} className="inline-flex h-8 w-[76px] items-center justify-center gap-1 rounded-md bg-red-600 text-[12.5px] font-medium text-white hover:bg-red-700" title="Remove this job and don't add it again (Esc to cancel)">
                      <Trash2 className="size-3.5" />Delete?
                    </button>
                  ) : (
                    <button type="button" onClick={() => setConfirmId(j.id)} className="inline-flex size-8 items-center justify-center rounded-md text-mut hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950" aria-label="Delete job" title="Delete job">
                      <Trash2 className="size-4" />
                    </button>
                  )}</span>}
                </div>
              </td>
            </tr>
          ))}
          </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
