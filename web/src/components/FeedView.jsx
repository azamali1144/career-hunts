import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCheck, Download, Eye, EyeOff, Send, Trash2, Filter, Ban } from 'lucide-react';
import { api } from '../lib/api.js';
import { KpiBar } from './KpiBar.jsx';
import { PlaceStrip } from './LocationPicker.jsx';
import { Filters } from './Filters.jsx';
import { JobTable } from './JobTable.jsx';
import { ExclusionsDrawer } from './ExclusionsDrawer.jsx';
import { Button, ErrorNote, cx } from './ui.jsx';
import { useToast } from '../lib/useToast.jsx';
import { locParams, locLabel, groupKey } from '../lib/location.js';
import { hasApplied } from '../lib/constants.js';

const ISSUE_NAME = { aggregator: 'aggregator ads (e.g. Jobz.pk)', listing: 'search/category pages', 'site-down': 'company website down', 'no-link': 'no posting link' };

export function FeedView({ loc, setLoc, tree, bump, preset, reloadKey, changed, onApply, onOpen }) {
  const [filters, setFilters] = useState({});
  const [kpiFilter, setKpiFilter] = useState({ key: null, filter: {} });
  const [sort, setSort] = useState('newest');
  const [jobs, setJobs] = useState([]);
  const [kpis, setKpis] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [recheck, setRecheck] = useState(null);
  const [busy, setBusy] = useState('');
  const [health, setHealth] = useState(null);
  const [exclOpen, setExclOpen] = useState(false);
  const [exclCount, setExclCount] = useState(0);
  const countExclusions = useCallback(() => api.exclusions().then((r) => setExclCount(r.length)).catch(() => {}), []);
  useEffect(() => { countExclusions(); }, [countExclusions]);
  const [grouped, setGrouped] = useState(() => localStorage.getItem('ch-group') !== 'off');
  useEffect(() => { localStorage.setItem('ch-group', grouped ? 'on' : 'off'); }, [grouped]);
  const canGroup = !loc?.area;
  const toast = useToast();
  useEffect(() => { if (preset) { setFilters({ q: preset.q }); setKpiFilter({ key: null, filter: {} }); } }, [preset]);

  const where = useMemo(() => locParams(loc), [loc]);
  // Grouped lists are sorted by place first so each section is contiguous; the chosen sort applies inside it.
  const params = useMemo(() => ({ ...filters, ...kpiFilter.filter, ...where, sort }), [filters, kpiFilter, where, sort]);

  const load = useCallback(async () => {
    try {
      const [j, k, h] = await Promise.all([api.jobs(params), api.kpis(where), api.healthSummary(where).catch(() => null)]);
      setJobs(j); setKpis(k); setHealth(h); setError(null);
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, [params]);

  useEffect(() => {
    const t = setTimeout(load, filters.q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, reloadKey, filters.q]);

  // Row actions update the row where it is and refresh only the stats cards. The list is
  // re-fetched (and may re-order) only when you change a filter, the sort or the location.
  const refreshKpis = useCallback(() => api.kpis(where).then(setKpis).catch(() => {}), [where]);
  const update = (id, p) => setJobs((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const patch = async (job, p) => {
    const before = jobs.find((x) => x.id === job.id);
    update(job.id, { ...p, isNew: false });
    try {
      const row = await api.updateApplication(job.id, p);
      update(job.id, row);
      refreshKpis();
    } catch (e) { toast(e.message, 'error'); if (before) update(job.id, before); }
  };

  const markSeen = (j) => {
    if (!j.isNew) return;
    update(j.id, { isNew: false });
    api.markSeen(j.id).then(refreshKpis).catch(() => update(j.id, { isNew: true }));
  };

  // A change made in the Apply studio or the details panel: refresh that one row in place.
  useEffect(() => {
    if (!changed?.id) return;
    api.job(changed.id).then((row) => {
      const { timeline, jobDescriptionRaw, ...rest } = row;
      update(changed.id, rest);
      refreshKpis();
    }).catch(() => {});
  }, [changed]);

  const bulk = async (action, label) => {
    const ids = [...selected];
    try {
      await api.bulk(ids, action);
      toast(`${label}: ${ids.length} role(s)`);
      setSelected(new Set());
      setJobs((xs) => xs.map((x) => (!ids.includes(x.id) ? x : action === 'seen' ? { ...x, isNew: false } : { ...x, isNew: false, status: hasApplied(x.status) ? x.status : 'Applied' })));
      refreshKpis();
    } catch (e) { toast(e.message, 'error'); }
  };

  const remove = async (job) => {
    const at = jobs.findIndex((x) => x.id === job.id);
    setJobs((xs) => xs.filter((x) => x.id !== job.id));
    try { await api.deleteJob(job.id); toast(`Deleted "${job.title}"`); refreshKpis(); } catch (e) {
      toast(e.message, 'error');
      setJobs((xs) => [...xs.slice(0, at), job, ...xs.slice(at)]);
    }
  };

  // Hide a company (and every listing of it) from now on. Undo from "Excluded companies".
  const exclude = async (job) => {
    const before = jobs;
    setJobs((xs) => xs.filter((x) => x.companyId !== job.companyId));
    try {
      await api.addExclusions({ companyIds: [job.companyId] });
      toast(`Hid ${job.company} and its jobs. Undo under "Excluded companies".`);
      countExclusions();
      bump?.();
    } catch (e) { toast(e.message, 'error'); setJobs(before); }
  };

  const bulkDelete = async () => {
    const ids = [...selected];
    try {
      const r = await api.bulk(ids, 'delete');
      toast(`Deleted ${r.deleted} role(s)`);
      setSelected(new Set());
      setJobs((xs) => xs.filter((x) => !ids.includes(x.id)));
      refreshKpis();
    } catch (e) { toast(e.message, 'error'); }
  };

  const runRecheck = async (apply) => {
    setBusy('recheck');
    try {
      const r = await api.recheck(!apply);
      if (apply) { toast(`Removed ${r.removed} role(s) that don't fit your resumes`); setRecheck(null); load(); }
      else if (!r.toRemove.length) { toast('Every role in the feed passes the check'); setRecheck(null); }
      else setRecheck(r);
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); }
  };

  const markAllSeen = async () => {
    const { updated } = await api.markAllSeen();
    toast(`Marked ${updated} role(s) as seen`);
    setJobs((xs) => xs.map((x) => ({ ...x, isNew: false })));
    refreshKpis();
  };

  return (
    <div className="space-y-4">
      <PlaceStrip tree={tree} sel={loc} setSel={setLoc} minItems={2} openingsOnly />
      <KpiBar kpis={kpis} active={kpiFilter.key} onPick={(key, filter) => setKpiFilter({ key, filter })} />
      <Filters filters={filters} setFilters={setFilters} sort={sort} setSort={setSort} count={jobs.length} />
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {selected.size > 0 ? (
          <>
            <span className="text-sm font-medium">{selected.size} selected</span>
            <Button size="sm" onClick={() => bulk('seen', 'Marked seen')}><Eye className="size-4" />Mark seen</Button>
            <Button size="sm" onClick={() => bulk('applied', 'Marked applied')}><Send className="size-4" />Mark applied</Button>
            <a href={api.exportUrl({ ids: [...selected] })} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-[13px] font-medium hover:border-ink"><Download className="size-4" />Export CSV</a>
            <Button size="sm" onClick={bulkDelete} className="hover:border-red-600 hover:text-red-600"><Trash2 className="size-4" />Delete</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" onClick={markAllSeen} disabled={!kpis?.unseen}><CheckCheck className="size-4" />Mark all as seen{kpis?.unseen ? ` (${kpis.unseen})` : ''}</Button>
            <a href={api.exportUrl(params)} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium hover:bg-sunk"><Download className="size-4" />Export view</a>
            {canGroup && <label className="ml-auto flex items-center gap-2 text-[13px]"><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} className="size-4 accent-[#ff4f00]" />Group by {loc?.city ? 'area' : loc?.country ? 'city' : 'location'}</label>}
            {(health?.total > 0 || filters.health) && (
              <Button size="sm" variant="ghost" aria-pressed={filters.health === 'issues'}
                onClick={() => setFilters((f) => ({ ...f, health: f.health === 'issues' ? undefined : 'issues' }))}
                className={cx(filters.health === 'issues' && 'bg-amber-500/15 text-amber-800 dark:text-amber-300')}
                title="Jobs whose link is an aggregator ad or a search page, or whose company website is down">
                <Ban className="size-4" />Can't apply ({health?.total ?? 0})
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setExclOpen(true)} title="Companies whose jobs you never want to see"><EyeOff className="size-4" />Excluded companies{exclCount ? ` (${exclCount})` : ''}</Button>
            <Button size="sm" variant="ghost" onClick={() => runRecheck(false)} busy={busy === 'recheck'} title="Find roles that don't match your resumes"><Filter className="size-4" />Re-check feed</Button>
          </>
        )}
      </div>
      {recheck && (
        <div className="rounded-lg border border-line bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 text-sm"><b>{recheck.toRemove.length}</b> of {recheck.checked} roles should go{recheck.duplicates ? ` (${recheck.duplicates} duplicate${recheck.duplicates === 1 ? '' : 's'}, ${recheck.toRemove.length - recheck.duplicates} off-stack)` : ' because they don\'t fit your resumes'}.{recheck.keptBecauseActedOn.length ? ` ${recheck.keptBecauseActedOn.length} more would fail but are kept because you already acted on them.` : ''}</div>
            <Button size="sm" variant="solid" onClick={() => runRecheck(true)} busy={busy === 'recheck'} className="bg-red-600 hover:bg-red-700"><Trash2 className="size-4" />Remove {recheck.toRemove.length}</Button>
            <Button size="sm" variant="ghost" onClick={() => setRecheck(null)}>Cancel</Button>
          </div>
          <ul className="mt-3 max-h-64 space-y-1 overflow-auto text-[13px]">
            {recheck.toRemove.map((r) => <li key={r.id}><b>{r.title}</b> <span className="text-mut">· {r.company} · {r.reason}</span></li>)}
          </ul>
        </div>
      )}
      <ErrorNote error={error} />
      <ExclusionsDrawer open={exclOpen} onClose={() => setExclOpen(false)} onChanged={() => { countExclusions(); bump?.(); }} />
      {filters.health === 'issues' && health && (
        <div className="mb-3 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-2.5 text-[13px] text-amber-900 dark:text-amber-200">
          <b>{health.total} job{health.total === 1 ? '' : 's'} you probably can't apply to from their link</b>
          {Object.keys(health.byIssue).length > 0 && <>: {Object.entries(health.byIssue).map(([k, n]) => `${n} ${ISSUE_NAME[k] || k}`).join(', ')}</>}.
          {' '}Hover a row's “Can't apply” tag for the reason. To remove them, tick the box in the table header and press Delete; deleted roles are never ingested again.
        </div>
      )}
      <JobTable
        sort={sort}
        setSort={setSort}
        groupOf={canGroup && grouped ? (j) => groupKey(loc, j) : null}
        emptyText={kpis && !kpis.total && Object.keys(where).length ? `No matching roles in ${locLabel(loc)} yet. Press Sync Now to read the careers pages there.` : null}
        onDelete={remove}
        onExclude={exclude}
        jobs={jobs}
        loading={loading}
        selected={selected}
        setSelected={setSelected}
        onApply={(j) => { onApply(j); markSeen(j); }}
        onOpen={(j) => { onOpen(j); markSeen(j); }}
        onPatch={patch}
      />
    </div>
  );
}
