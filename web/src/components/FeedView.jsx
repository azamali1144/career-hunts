import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCheck, Download, Eye, Send } from 'lucide-react';
import { api } from '../lib/api.js';
import { KpiBar } from './KpiBar.jsx';
import { Filters } from './Filters.jsx';
import { JobTable } from './JobTable.jsx';
import { Button, ErrorNote } from './ui.jsx';
import { useToast } from '../lib/useToast.jsx';

export function FeedView({ preset, reloadKey, onApply, onOpen, bump }) {
  const [filters, setFilters] = useState({});
  const [kpiFilter, setKpiFilter] = useState({ key: null, filter: {} });
  const [sort, setSort] = useState('newest');
  const [jobs, setJobs] = useState([]);
  const [kpis, setKpis] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const toast = useToast();
  useEffect(() => { if (preset) { setFilters({ q: preset.q }); setKpiFilter({ key: null, filter: {} }); } }, [preset]);

  const params = useMemo(() => ({ ...filters, ...kpiFilter.filter, sort }), [filters, kpiFilter, sort]);

  const load = useCallback(async () => {
    try {
      const [j, k] = await Promise.all([api.jobs(params), api.kpis()]);
      setJobs(j); setKpis(k); setError(null);
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, [params]);

  useEffect(() => {
    const t = setTimeout(load, filters.q ? 200 : 0);
    return () => clearTimeout(t);
  }, [load, reloadKey, filters.q]);

  const patch = async (job, p) => {
    setJobs((xs) => xs.map((x) => (x.id === job.id ? { ...x, ...p, isNew: false } : x)));
    try { await api.updateApplication(job.id, p); load(); bump?.('tracker'); } catch (e) { toast(e.message, 'error'); load(); }
  };

  const bulk = async (action, label) => {
    const ids = [...selected];
    try { await api.bulk(ids, action); toast(`${label}: ${ids.length} role(s)`); setSelected(new Set()); load(); } catch (e) { toast(e.message, 'error'); }
  };

  const markAllSeen = async () => {
    const { updated } = await api.markAllSeen();
    toast(`Marked ${updated} role(s) as seen`);
    load();
  };

  return (
    <div className="space-y-4">
      <KpiBar kpis={kpis} active={kpiFilter.key} onPick={(key, filter) => setKpiFilter({ key, filter })} />
      <Filters filters={filters} setFilters={setFilters} sort={sort} setSort={setSort} count={jobs.length} />
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {selected.size > 0 ? (
          <>
            <span className="text-sm font-medium">{selected.size} selected</span>
            <Button size="sm" onClick={() => bulk('seen', 'Marked seen')}><Eye className="size-4" />Mark seen</Button>
            <Button size="sm" onClick={() => bulk('applied', 'Marked applied')}><Send className="size-4" />Mark applied</Button>
            <a href={api.exportUrl({ ids: [...selected] })} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-[13px] font-medium hover:border-ink"><Download className="size-4" />Export CSV</a>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" onClick={markAllSeen} disabled={!kpis?.unseen}><CheckCheck className="size-4" />Mark all as seen{kpis?.unseen ? ` (${kpis.unseen})` : ''}</Button>
            <a href={api.exportUrl(params)} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium hover:bg-sunk"><Download className="size-4" />Export view</a>
          </>
        )}
      </div>
      <ErrorNote error={error} />
      <JobTable
        jobs={jobs}
        loading={loading}
        selected={selected}
        setSelected={setSelected}
        onApply={(j) => { onApply(j); if (j.isNew) api.markSeen(j.id).then(load); }}
        onOpen={(j) => { onOpen(j); if (j.isNew) api.markSeen(j.id).then(load); }}
        onPatch={patch}
      />
    </div>
  );
}
