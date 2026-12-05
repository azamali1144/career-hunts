import { useEffect, useState } from 'react';
import { Upload, CheckCircle2, CircleDashed } from 'lucide-react';
import { Drawer, Button, Field, inputCls, ErrorNote } from './ui.jsx';
import { api } from '../lib/api.js';
import { fmtDateTime } from '../lib/format.js';
import { useToast } from '../lib/useToast.jsx';

const PRESETS = [
  { label: 'Every 6 hours', cron: '0 */6 * * *' },
  { label: 'Every 12 hours', cron: '0 */12 * * *' },
  { label: 'Daily at 9:00', cron: '0 9 * * *' },
  { label: 'Weekdays at 9:00', cron: '0 9 * * 1-5' },
];

export function SettingsDrawer({ open, onClose }) {
  const [s, setS] = useState(null);
  const [cron, setCron] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');
  const [profile, setProfile] = useState({ address: '', position: '', company: '', phone: '', email: '' });
  const toast = useToast();

  const load = () => api.settings().then((d) => { setS(d); setCron(d.schedule.cron); setProfile({ address: '', position: '', company: '', phone: '', email: '', ...d.profile }); }).catch(setError);
  useEffect(() => { if (open) load(); }, [open]);

  const save = async (patch) => {
    setBusy('cron'); setError(null);
    try { await api.schedule(patch); await load(); toast('Schedule saved'); } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const saveProfile = async () => {
    setBusy('profile'); setError(null);
    try { setProfile(await api.saveProfile(profile)); toast('Cover letter details saved'); } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const upload = async (kind, file) => {
    if (!file) return;
    setBusy(kind); setError(null);
    try { await api.uploadResume(kind, file); await load(); toast(`${kind === 'AI' ? 'AI/ML' : 'Senior SDE'} resume uploaded`); } catch (e) { setError(e); } finally { setBusy(''); }
  };

  const resume = (kind) => s?.resumes.find((r) => r.kind === kind);
  return (
    <Drawer open={open} onClose={onClose} title="Settings" width="max-w-lg">
      {!s ? <div className="p-5"><ErrorNote error={error} /></div> : (
        <div className="space-y-6 p-5">
          <ErrorNote error={error} />
          <section className="space-y-3">
            <h3 className="font-medium">Base resumes</h3>
            <p className="text-sm text-mut">Stored only on this machine (data/resumes). Tailored versions keep the layout of these files.</p>
            {[['AI', 'AI/ML resume'], ['SDE', 'Senior SDE resume']].map(([kind, label]) => (
              <div key={kind} className="flex items-center gap-3 rounded-lg border border-line bg-card p-3">
                {resume(kind) ? <CheckCircle2 className="size-5 text-emerald-600" /> : <CircleDashed className="size-5 text-mut" />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{label}</div>
                  <div className="truncate text-[12.5px] text-mut">{resume(kind) ? `${resume(kind).fileName} · ${fmtDateTime(resume(kind).uploadedAt)}` : 'Not uploaded'}</div>
                </div>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-[13px] font-medium hover:border-ink">
                  <Upload className="size-4" />{busy === kind ? 'Uploading…' : 'Upload PDF'}
                  <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => upload(kind, e.target.files?.[0])} />
                </label>
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <h3 className="font-medium">Cover letter details</h3>
            <p className="text-sm text-mut">Printed on every cover letter. Saved only in your local database. Phone and email fall back to your resume.</p>
            <Field label="Current address"><input className={inputCls} value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} placeholder="Area, City" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Current position" hint="Defaults to your latest resume role"><input className={inputCls} value={profile.position} onChange={(e) => setProfile({ ...profile, position: e.target.value })} placeholder="From resume" /></Field>
              <Field label="Current company" hint="Company, City"><input className={inputCls} value={profile.company} onChange={(e) => setProfile({ ...profile, company: e.target.value })} placeholder="Company, City" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone"><input className={inputCls} value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="From resume" /></Field>
              <Field label="Email"><input className={inputCls} value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} placeholder="From resume" /></Field>
            </div>
            <div className="flex justify-end"><Button onClick={saveProfile} busy={busy === 'profile'}>Save details</Button></div>
          </section>

          <section className="space-y-3">
            <h3 className="font-medium">Automatic sync</h3>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={s.schedule.enabled} onChange={(e) => save({ enabled: e.target.checked })} className="size-4 accent-[#ff4f00]" />
              Run the careers sync on a schedule
            </label>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <Button key={p.cron} size="sm" variant={cron === p.cron ? 'solid' : 'outline'} onClick={() => { setCron(p.cron); save({ cron: p.cron }); }}>{p.label}</Button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <Field label="Cron expression" hint="minute hour day month weekday" className="flex-1">
                <input className={inputCls} value={cron} onChange={(e) => setCron(e.target.value)} spellCheck={false} />
              </Field>
              <Button onClick={() => save({ cron })} busy={busy === 'cron'}>Save</Button>
            </div>
            <p className="text-[13px] text-mut">Next run: {s.schedule.enabled && s.schedule.nextRun ? fmtDateTime(s.schedule.nextRun) : 'not scheduled'}</p>
          </section>

          <section className="space-y-2 text-sm">
            <h3 className="font-medium">Integrations</h3>
            <div className="rounded-lg border border-line bg-card p-3">
              <b>Claude AI:</b> {s.ai.enabled ? `on (${s.ai.model})` : 'off, using the local keyword engine'}
              <div className="text-[12.5px] text-mut">Set ANTHROPIC_API_KEY in .env to use Claude for fit scoring, tailoring and letters.</div>
            </div>
            <div className="rounded-lg border border-line bg-card p-3">
              <b>Email sending:</b> {s.smtp.enabled ? `SMTP as ${s.smtp.from}` : 'off, use the mail app button'}
              <div className="text-[12.5px] text-mut">Set SMTP_* in .env (Gmail needs an App Password).</div>
            </div>
            <div className="rounded-lg border border-line bg-card p-3">
              <b>Headless browser fallback:</b> {s.headless ? 'on' : 'off'} · {s.concurrency} concurrent requests
            </div>
          </section>
        </div>
      )}
    </Drawer>
  );
}
