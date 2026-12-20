import { Fragment, useMemo, useState } from 'react';
import { ExternalLink, EyeOff, Wand2, AlertCircle, Trash2, MapPin, ArrowDown, ArrowUp, ArrowUpDown, Globe, FileCheck2, ScrollText, Phone, ShieldCheck, Clock } from 'lucide-react';


/** Row colour: deleting (red), else a status tint once you've moved past Pending, else new (warm) or plain once opened. */
export const rowState = (j, deleting) => {
  if (deleting) return 'deleting';
  if (j.status && j.status !== 'Pending') return j.status.replace(/\s+/g, '-').toLowerCase();
  return j.isNew ? 'new' : 'seen';
};
import { Button, NewBadge, ResumeTag, FitTag, StatusSelect, EmailPill, Empty, MatchMeter, SourceTag, HealthTag, cx } from './ui.jsx';
import { fmtDate, isOverdue, hostName, relDay } from '../lib/format.js';

const SOURCE_LABEL = { hr: 'HR', company: 'Company', manual: 'Added by you' };
const MODE_STYLE = { Remote: 'border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300', Hybrid: 'border-sky-600/30 bg-sky-600/10 text-sky-800 dark:text-sky-300', 'On-site': 'border-line bg-sunk text-ink' };

/** The job's skills as chips: the ones on your resume first, then a few missing ones. */
function SkillChips({ job }) {
  const have = job.matchedSkills || [];
  const miss = job.missingSkills || [];
  if (!have.length && !miss.length) {
    return job.techStack ? <span className="line-clamp-2 text-[12.5px] text-mut">{job.techStack}</span> : <span className="text-[12.5px] text-mut">Not listed</span>;
  }
  const shownHave = have.slice(0, 4);
  const shownMiss = miss.slice(0, Math.max(0, 5 - shownHave.length));
  const rest = have.length + miss.length - shownHave.length - shownMiss.length;
  return (
    <div className="flex flex-wrap gap-1" title={[have.length && `On your resume: ${have.join(', ')}`, miss.length && `Missing: ${miss.join(', ')}`].filter(Boolean).join('\n')}>
      {shownHave.map((k) => <span key={`h-${k}`} className="rounded-md border border-emerald-600/25 bg-emerald-600/[0.07] px-1.5 text-[11.5px] leading-5 text-emerald-800 dark:text-emerald-300">{k}</span>)}
      {shownMiss.map((k) => <span key={`m-${k}`} className="rounded-md border border-dashed border-line px-1.5 text-[11.5px] leading-5 text-mut">{k}</span>)}
      {rest > 0 && <span className="px-1 text-[11.5px] leading-5 text-mut">+{rest}</span>}
    </div>
  );
}

/** Where to send outreach, and whether it went out. Disabled when there is no email at all. */
function Outreach({ job, onPatch }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <EmailPill sent={job.emailSent} at={job.emailSentAt} noEmail={!job.contactEmail} onToggle={(v) => onPatch(job, { emailSent: v })} />
      {job.contactEmail && (
        <a href={`mailto:${job.contactEmail}`} className="flex max-w-[210px] items-center gap-1 text-[12px] text-mut hover:text-ink" title={`${SOURCE_LABEL[job.contactSource] || ''} email: ${job.contactEmail}`}>
          {job.contactSource === 'hr' && <ShieldCheck className="size-3 shrink-0 text-emerald-600" aria-hidden />}
          <span className="truncate">{job.contactEmail}</span>
          <span className="shrink-0 rounded bg-sunk px-1 text-[10.5px] font-medium uppercase tracking-wide">{SOURCE_LABEL[job.contactSource] === 'Added by you' ? 'You' : SOURCE_LABEL[job.contactSource]}</span>
        </a>
      )}
      {!job.contactEmail && job.companyPhone && <span className="flex items-center gap-1 text-[12px] text-mut"><Phone className="size-3" aria-hidden />{job.companyPhone}</span>}
    </div>
  );
}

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

export function JobTable({ jobs, selected, setSelected, onApply, onOpen, onPatch, onDelete, onExclude, loading, groupOf, emptyText, sort, setSort }) {
  const [confirmId, setConfirmId] = useState(null);
  const groups = useMemo(() => groupRows(jobs, groupOf), [jobs, groupOf]);
  const allOn = jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(jobs.map((j) => j.id)));
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  if (!loading && !jobs.length) return <div className="rounded-lg border border-line bg-card"><Empty>{emptyText || 'No roles match these filters.'}</Empty></div>;

  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="border-b border-line bg-sunk text-left text-[11.5px] font-semibold tracking-wide text-mut uppercase">
            <th className="w-10 px-3 py-2.5"><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Select all rows" className="size-4 accent-[#ff4f00]" /></th>
            <th className="px-3 py-2.5">Role &amp; company</th>
            <th className="px-3 py-2.5" aria-sort={sort === 'match' ? 'descending' : sort === 'match_asc' ? 'ascending' : 'none'}>
              {setSort ? (
                <button
                  type="button"
                  onClick={() => setSort(sort === 'match' ? 'match_asc' : 'match')}
                  className={cx('-mx-1 inline-flex items-center gap-1 rounded px-1 tracking-wide uppercase hover:bg-card hover:text-ink', (sort === 'match' || sort === 'match_asc') && 'text-ink')}
                  title={sort === 'match' ? 'Sorted by match, high to low. Click for low to high.' : 'Sort by match %'}
                >
                  Fit &amp; match
                  {sort === 'match' ? <ArrowDown className="size-3.5 text-acc" aria-hidden /> : sort === 'match_asc' ? <ArrowUp className="size-3.5 text-acc" aria-hidden /> : <ArrowUpDown className="size-3.5 opacity-60" aria-hidden />}
                </button>
              ) : 'Fit & match'}
            </th>
            <th className="hidden px-3 py-2.5 xl:table-cell">Skills</th>
            <th className="hidden px-3 py-2.5 md:table-cell">Location</th>
            <th className="px-3 py-2.5">Application</th>
            <th className="hidden px-3 py-2.5 lg:table-cell">Outreach</th>
            <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
          <Fragment key={g.key ?? 'all'}>
          {g.key && (
            <tr className="border-b border-line bg-sunk/70">
              <th colSpan={8} scope="rowgroup" className="px-3 py-2 text-left text-[13px] font-medium">
                <MapPin className="mr-1 inline size-3.5 align-[-2px] text-acc" aria-hidden />{g.key}
                <span className="ml-2 font-normal text-mut">{g.rows.length} role{g.rows.length === 1 ? '' : 's'}{g.rows.some((j) => j.isNew) ? ` · ${g.rows.filter((j) => j.isNew).length} new` : ''}</span>
              </th>
            </tr>
          )}
          {g.rows.map((j) => (
            <tr key={j.id} data-row={rowState(j, confirmId === j.id)} className={cx('job-row border-b border-line last:border-0 align-top', !j.isActive && 'opacity-60')}>
              <td className="px-3 py-3.5"><input type="checkbox" checked={selected.has(j.id)} onChange={() => toggle(j.id)} aria-label={`Select ${j.title}`} className="size-4 accent-[#ff4f00]" /></td>
              <td className="max-w-[420px] min-w-[260px] px-3 py-3.5">
                <button onClick={() => onOpen(j)} className="text-left text-[14.5px] leading-snug font-semibold hover:underline">
                  {j.title}{j.isNew && <NewBadge />}
                </button>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px]">
                  <span className="font-medium">{j.company}</span>
                  {j.website && <a href={j.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[12px] text-mut hover:text-ink" title={j.website}><Globe className="size-3" aria-hidden />{hostName(j.website)}</a>}
                  {j.companyCategory && <span className="rounded bg-sunk px-1.5 text-[11.5px] leading-5 text-mut">{j.companyCategory}</span>}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-mut">
                  <span className="inline-flex items-center gap-1" title={`Ingested ${new Date(j.ingestedAt).toLocaleString()}`}><Clock className="size-3" aria-hidden />{relDay(j.ingestedAt)}</span>
                  <SourceTag source={j.source} className="max-w-[200px]" />
                  <HealthTag health={j.health} />
                  {!j.isActive && <span>No longer listed</span>}
                </div>
              </td>
              <td className="px-3 py-3.5" title={j.fitReasoning || ''}>
                <div className="flex items-center gap-2"><ResumeTag value={j.matchedResume} /><FitTag value={j.fitScore} /></div>
                <div className="mt-2"><MatchMeter percent={j.matchPercent} matched={j.matchedSkills} missing={j.missingSkills} /></div>
              </td>
              <td className="hidden w-[260px] px-3 py-3.5 xl:table-cell"><SkillChips job={j} /></td>
              <td className="hidden max-w-[240px] px-3 py-3.5 text-[13px] md:table-cell">
                {j.workMode && <span className={cx('mb-1 inline-block rounded-full border px-2 text-[11.5px] leading-5 font-medium', MODE_STYLE[j.workMode] || MODE_STYLE['On-site'])}>{j.workMode}</span>}
                {j.location && <div className="leading-snug">{j.location}</div>}
                {(j.area || !j.location || (j.city && !j.location.toLowerCase().includes(j.city.toLowerCase()))) && (
                  <div className="mt-0.5 flex items-start gap-1 text-[12px] text-mut" title={j.companyAddress || 'Company office'}>
                    <MapPin className="mt-[3px] size-3 shrink-0" aria-hidden />
                    <span>{[j.area, j.city, j.country].filter(Boolean).join(', ') || 'Company location unknown'}</span>
                  </div>
                )}
              </td>
              <td className="px-3 py-3.5">
                <StatusSelect value={j.status} onChange={(v) => onPatch(j, { status: v })} />
                <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[12px] text-mut">
                  {j.hasResume && <span className="inline-flex items-center gap-1 text-ink" title="Tailored resume ready"><FileCheck2 className="size-3 text-emerald-600" aria-hidden />Resume{j.atsAfter != null && <b className="font-semibold tabular-nums">{j.atsAfter}%</b>}</span>}
                  {j.hasCoverLetter && <span className="inline-flex items-center gap-1 text-ink" title="Cover letter ready"><ScrollText className="size-3 text-emerald-600" aria-hidden />Letter</span>}
                  {j.appliedAt && <span>Applied {fmtDate(j.appliedAt)}</span>}
                  {j.followUpDate && (
                    <span className={cx(isOverdue(j.followUpDate, j.status) && 'font-medium text-orange-600')}>
                      {isOverdue(j.followUpDate, j.status) && <AlertCircle className="mr-0.5 inline size-3 align-[-1px]" />}Follow up {fmtDate(j.followUpDate)}
                    </span>
                  )}
                </div>
              </td>
              <td className="hidden px-3 py-3.5 lg:table-cell"><Outreach job={j} onPatch={onPatch} /></td>
              <td className="px-3 py-3.5">
                <div className="flex items-center justify-end gap-1">
                  {j.jobUrl && (
                    <a href={j.jobUrl} target="_blank" rel="noreferrer" className="inline-flex size-8 items-center justify-center rounded-md text-mut hover:bg-sunk hover:text-ink" aria-label="Open job posting" title="Open job posting">
                      <ExternalLink className="size-4" />
                    </a>
                  )}
                  {onExclude && (
                    <button type="button" onClick={() => onExclude(j)} className="inline-flex size-8 items-center justify-center rounded-md text-mut hover:bg-sunk hover:text-ink" aria-label={`Hide ${j.company} and its jobs`} title={`Hide ${j.company} and all its jobs (undo under "Excluded companies")`}>
                      <EyeOff className="size-4" />
                    </button>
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
