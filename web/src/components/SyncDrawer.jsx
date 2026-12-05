import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import { Drawer, Button, Empty, cx } from './ui.jsx';
import { api } from '../lib/api.js';
import { fmtDateTime } from '../lib/format.js';

export function SyncDrawer({ open, onClose, state, events, onStart }) {
  const [logs, setLogs] = useState([]);
  useEffect(() => { if (open) api.scrapeLogs().then(setLogs).catch(() => {}); }, [open, state?.running]);
  const running = state?.running;
  const pct = state?.total ? Math.round((state.done / state.total) * 100) : 0;
  return (
    <Drawer open={open} onClose={onClose} title="Careers sync" subtitle={running ? `Checking ${state.total} careers pages, 3 at a time` : 'Runs automatically on the schedule in Settings'} width="max-w-xl">
      <div className="space-y-5 p-5">
        <section className="rounded-lg border border-line bg-card p-4">
          <div className="flex items-baseline justify-between">
            <div className="text-3xl font-medium tabular-nums">{running ? `${state.done}/${state.total}` : 'Idle'}</div>
            {!running && <Button variant="accent" onClick={onStart}>Start sync</Button>}
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded bg-sunk"><div className="h-full bg-acc transition-all" style={{ width: `${running ? pct : 0}%` }} /></div>
          {running && (
            <div className="mt-3 flex flex-wrap gap-x-6 text-sm text-mut">
              <span><b className="text-ink">{state.newJobs}</b> new roles</span>
              <span><b className="text-ink">{state.errors}</b> errors</span>
              {state.current?.length > 0 && <span className="truncate">Now: {state.current.join(', ')}</span>}
            </div>
          )}
        </section>

        {events.length > 0 && (
          <section>
            <h3 className="mb-2 text-sm font-medium text-mut">This run</h3>
            <ul className="divide-y divide-line rounded-lg border border-line bg-card">
              {events.filter((e) => e.type === 'company').map((e, i) => (
                <li key={i} className="flex gap-3 px-3 py-2 text-sm">
                  {e.error ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" /> : e.newJobs?.length ? <Sparkles className="mt-0.5 size-4 shrink-0 text-acc" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-mut" />}
                  <div className="min-w-0">
                    <div className="font-medium">{e.company} <span className="font-normal text-mut">{e.ats ? `· ${e.ats}` : ''}</span></div>
                    <div className={cx('text-[13px]', e.error ? 'text-amber-700 dark:text-amber-400' : 'text-mut')}>
                      {e.error || `${e.found} listed, ${e.newJobs.length} new`}
                    </div>
                    {e.newJobs?.map((j) => <div key={j.id} className="text-[13px]">+ {j.title} <span className="text-mut">({j.resume}, {j.fit})</span></div>)}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3 className="mb-2 text-sm font-medium text-mut">Past runs</h3>
          {logs.length === 0 ? <Empty>No runs yet.</Empty> : (
            <table className="w-full overflow-hidden rounded-lg border border-line bg-card text-sm">
              <thead><tr className="text-left text-[12.5px] text-mut"><th className="p-2 font-medium">When</th><th className="p-2 font-medium">Trigger</th><th className="p-2 text-right font-medium">Checked</th><th className="p-2 text-right font-medium">New</th><th className="p-2 text-right font-medium">Errors</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id} className="border-t border-line"><td className="p-2">{fmtDateTime(l.runAt)}</td><td className="p-2 text-mut">{l.trigger}</td><td className="p-2 text-right tabular-nums">{l.companiesChecked}</td><td className="p-2 text-right tabular-nums">{l.newJobsFound}</td><td className="p-2 text-right tabular-nums">{l.errorsCount}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </Drawer>
  );
}
