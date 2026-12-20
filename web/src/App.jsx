import { useCallback, useEffect, useState } from 'react';
import { TopBar } from './components/TopBar.jsx';
import { FeedView } from './components/FeedView.jsx';
import { TrackerView } from './components/TrackerView.jsx';
import { CompaniesView } from './components/CompaniesView.jsx';
import { ApplyStudio } from './components/ApplyStudio.jsx';
import { JobDetail } from './components/JobDetail.jsx';
import { SyncDrawer } from './components/SyncDrawer.jsx';
import { SettingsDrawer } from './components/SettingsDrawer.jsx';
import { ToastProvider, useToast } from './lib/useToast.jsx';
import { useScrape } from './lib/useScrape.js';
import { api } from './lib/api.js';
import { useLocationSel, locParams, findNode } from './lib/location.js';

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem('ch-theme') || 'system');
  useEffect(() => {
    if (theme === 'system') { delete document.documentElement.dataset.theme; localStorage.removeItem('ch-theme'); }
    else { document.documentElement.dataset.theme = theme; localStorage.setItem('ch-theme', theme); }
  }, [theme]);
  return [theme, setTheme];
}

const viewFromHash = () => (['feed', 'tracker', 'companies'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'feed');

function Shell() {
  const [view, setViewState] = useState(viewFromHash);
  const [theme, setTheme] = useTheme();
  const [reloadKey, setReloadKey] = useState(0);
  const [applyId, setApplyId] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [health, setHealth] = useState({ smtp: false });
  const [companyCount, setCompanyCount] = useState(null);
  const [feedPreset, setFeedPreset] = useState(null);
  // A job changed in a drawer: the feed refreshes just that row, without re-ordering.
  const [changed, setChanged] = useState(null);
  const [loc, setLoc] = useLocationSel();
  const [tree, setTree] = useState(null);
  const toast = useToast();

  const bump = useCallback(() => setReloadKey((k) => k + 1), []);
  const setView = (v) => { setViewState(v); history.replaceState(null, '', `#${v}`); };
  useEffect(() => { const f = () => setViewState(viewFromHash()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => { fetch('/api/health').then((r) => r.json()).then(setHealth).catch(() => {}); }, []);
  useEffect(() => { api.locations().then(setTree).catch(() => {}); }, [reloadKey]);
  // A saved location that no longer exists (e.g. after a reset) falls back to everywhere.
  useEffect(() => { if (tree && !findNode(tree, loc)) setLoc({}); }, [tree]);
  useEffect(() => { setCompanyCount(findNode(tree, loc)?.companies ?? null); }, [tree, loc]);

  const { state: scrape, events } = useScrape((e) => {
    toast(`Sync finished: ${e.newJobs} new role(s), ${e.errors} error(s)`);
    bump();
  });

  const startSync = async () => {
    setSyncOpen(true);
    if (scrape?.running) return;
    try { await api.scrapeRun(locParams(loc)); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="min-h-full">
      <TopBar
        view={view}
        setView={setView}
        onSync={startSync}
        syncing={Boolean(scrape?.running)}
        progress={scrape?.running ? `${scrape.done}/${scrape.total}` : ''}
        onSettings={() => setSettingsOpen(true)}
        theme={theme}
        setTheme={setTheme}
        companyCount={companyCount}
        tree={tree}
        loc={loc}
        setLoc={setLoc}
      />
      <main className="w-full px-4 py-5 sm:px-6 lg:px-8">
        {view === 'feed' && <FeedView loc={loc} setLoc={setLoc} tree={tree} bump={bump} preset={feedPreset} reloadKey={reloadKey} changed={changed} onApply={(j) => setApplyId(j.id)} onOpen={(j) => setDetailId(j.id)} />}
        {view === 'tracker' && <TrackerView loc={loc} reloadKey={reloadKey} onOpen={(j) => setDetailId(j.id)} />}
        {view === 'companies' && <CompaniesView loc={loc} setLoc={setLoc} tree={tree} bump={bump} reloadKey={reloadKey} syncing={Boolean(scrape?.running)} onFilterJobs={(c) => { setFeedPreset({ q: c.name, t: Date.now() }); setView('feed'); }} />}
      </main>
      <ApplyStudio jobId={applyId} onClose={() => setApplyId(null)} onChanged={() => setChanged({ id: applyId, t: Date.now() })} smtp={health.smtp} />
      <JobDetail jobId={detailId} onClose={() => setDetailId(null)} onApply={(j) => { setDetailId(null); setApplyId(j.id); }} onChanged={() => setChanged({ id: detailId, t: Date.now() })} />
      <SyncDrawer open={syncOpen} onClose={() => setSyncOpen(false)} state={scrape} events={events} onStart={startSync} />
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}
