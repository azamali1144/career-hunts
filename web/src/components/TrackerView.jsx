import { useEffect, useState } from 'react';
import { AlertCircle, Mail, FileText } from 'lucide-react';
import { api } from '../lib/api.js';
import { STATUSES, STATUS_DOT, SET_ASIDE_STATUSES, hasApplied } from '../lib/constants.js';
import { ResumeTag, FitTag, ErrorNote, NewBadge, cx } from './ui.jsx';
import { fmtDate, isOverdue } from '../lib/format.js';
import { useToast } from '../lib/useToast.jsx';
import { locParams } from '../lib/location.js';

/** Kanban pipeline. Drag a card to another column (or use the detail panel) to change status. */
export function TrackerView({ loc, reloadKey, onOpen }) {
  const [jobs, setJobs] = useState([]);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [hidePending, setHidePending] = useState(false);
  const [showSetAside, setShowSetAside] = useState(false);
  const toast = useToast();

  const load = () => api.jobs({ sort: 'followup', setAside: 'show', ...locParams(loc) }).then(setJobs).catch(setError);
  useEffect(() => { load(); }, [reloadKey, loc]);

  const move = async (job, status) => {
    if (!job || job.status === status) return;
    setJobs((xs) => xs.map((x) => (x.id === job.id ? { ...x, status } : x)));
    try { await api.updateApplication(job.id, { status }); toast(`${job.company}: ${status}`); load(); } catch (e) { toast(e.message, 'error'); load(); }
  };

  const columns = STATUSES.filter((s) => !(hidePending && s === 'Pending') && (showSetAside || !SET_ASIDE_STATUSES.includes(s)));
  const overdue = jobs.filter((j) => isOverdue(j.followUpDate, j.status));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-medium">Pipeline</h2>
        <span className="text-sm text-mut">{jobs.filter((j) => hasApplied(j.status)).length} in progress · {overdue.length} overdue follow-ups</span>
        <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={hidePending} onChange={(e) => setHidePending(e.target.checked)} className="size-4 accent-[#ff4f00]" />Hide Pending column</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showSetAside} onChange={(e) => setShowSetAside(e.target.checked)} className="size-4 accent-[#ff4f00]" />Show Skip, Unable to apply, Ignore, Irrelevant, Expired</label>
      </div>
      <ErrorNote error={error} />
      <div className="flex gap-3 overflow-x-auto pb-4">
        {columns.map((status) => {
          const items = jobs.filter((j) => j.status === status);
          return (
            <section
              key={status}
              onDragOver={(e) => { e.preventDefault(); setOver(status); }}
              onDragLeave={() => setOver((o) => (o === status ? null : o))}
              onDrop={() => { move(drag, status); setDrag(null); setOver(null); }}
              className={cx('flex w-[272px] shrink-0 flex-col rounded-lg border bg-sunk', over === status ? 'border-acc' : 'border-line')}
              aria-label={`${status} column`}
            >
              <header className="flex items-center gap-2 px-3 py-2.5">
                <span className={cx('size-2.5 rounded-full', STATUS_DOT[status])} />
                <span className="text-sm font-medium">{status}</span>
                <span className="ml-auto text-[13px] text-mut tabular-nums">{items.length}</span>
              </header>
              <div className="flex max-h-[calc(100vh-260px)] flex-col gap-2 overflow-y-auto px-2 pb-2">
                {items.map((j) => {
                  const od = isOverdue(j.followUpDate, j.status);
                  return (
                    <button
                      key={j.id}
                      draggable
                      onDragStart={() => setDrag(j)}
                      onClick={() => onOpen(j)}
                      className={cx('rounded-md border bg-card p-3 text-left shadow-sm hover:border-ink', od ? 'border-orange-500' : 'border-line', j.isNew && 'shadow-[inset_3px_0_0_var(--acc)]')}
                    >
                      <div className="text-[13.5px] font-medium leading-snug">{j.title}{j.isNew && <NewBadge />}</div>
                      <div className="text-[12.5px] font-semibold">{j.company}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5"><ResumeTag value={j.matchedResume} /><FitTag value={j.fitScore} /></div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-mut">
                        {j.emailSent && <span className="inline-flex items-center gap-1"><Mail className="size-3" />Sent {fmtDate(j.emailSentAt)}</span>}
                        {j.hasResume && <span className="inline-flex items-center gap-1"><FileText className="size-3" />Tailored</span>}
                        {j.followUpDate && <span className={cx('inline-flex items-center gap-1', od && 'font-medium text-orange-600')}>{od && <AlertCircle className="size-3" />}Follow up {fmtDate(j.followUpDate)}</span>}
                      </div>
                    </button>
                  );
                })}
                {!items.length && <div className="rounded-md border border-dashed border-line p-4 text-center text-[12.5px] text-mut">Drop here</div>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
