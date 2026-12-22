import { useEffect, useRef, useState } from 'react';
import { FileText, Mail, MailX, ScrollText, Download, Copy, Wand2, AlertTriangle, Send, ExternalLink, Check, X, RotateCcw, Paperclip, Loader2, Upload } from 'lucide-react';
import { api } from '../lib/api.js';
import { hasApplied } from '../lib/constants.js';
import { lintEmail, EMAIL_MAX_WORDS } from '../lib/emailLint.js';
import { Drawer, Tabs, Button, Pill, ErrorNote, ResumeTag, FitTag, MatchMeter, EngineNote, SourceTag, HealthNote, Field, inputCls, textareaCls, cx } from './ui.jsx';
import { useToast } from '../lib/useToast.jsx';

function copy(text, toast, label = 'Copied') {
  navigator.clipboard.writeText(text).then(() => toast(label), () => toast('Copy failed', 'error'));
}

function Score({ label, value, tone }) {
  return (
    <div className="flex-1">
      <div className="flex items-baseline justify-between text-[13px] text-mut"><span>{label}</span><span className={cx('text-2xl font-medium tabular-nums', tone === 'acc' ? 'text-acc' : 'text-ink')}>{value}%</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded bg-sunk"><div className={cx('h-full', tone === 'acc' ? 'bg-acc' : 'bg-ink/50')} style={{ width: `${value}%` }} /></div>
    </div>
  );
}

const lc = (x) => String(x).toLowerCase();

/** Keyword buckets for a tailoring result (older results have no `keywords`, so derive them). */
function keywordsOf(ats) {
  if (ats.keywords) return ats.keywords;
  return { matched: ats.before.matched, reworded: ats.before.synonymOnly, added: [], rejected: [], missing: ats.after.missing };
}

const ROW = 'flex flex-wrap items-center gap-1.5';
const LABEL = 'w-20 shrink-0 text-mut';

/** One missing keyword with Add / Reject buttons. */
function KeywordChoice({ term, state, onChange }) {
  const tone = state === 'accepted'
    ? 'border-sky-600/40 bg-sky-600/10 text-sky-800 dark:text-sky-300'
    : state === 'rejected' ? 'border-line text-mut line-through decoration-mut/50' : 'border-dashed border-ink/30 text-ink';
  return (
    <span className={cx('inline-flex items-center rounded-full border pl-2 text-[12px] leading-6', tone)}>
      <span className="pr-1">{term}</span>
      <button type="button" title={`Add “${term}” to the tailored resume`} aria-label={`Add ${term}`} aria-pressed={state === 'accepted'}
        onClick={() => onChange(state === 'accepted' ? 'pending' : 'accepted')}
        className={cx('grid size-6 place-items-center rounded-full', state === 'accepted' ? 'bg-sky-600 text-white' : 'hover:bg-sky-600/15 hover:text-sky-700')}><Check className="size-3.5" /></button>
      <button type="button" title={`Reject “${term}”, keep it off the resume`} aria-label={`Reject ${term}`} aria-pressed={state === 'rejected'}
        onClick={() => onChange(state === 'rejected' ? 'pending' : 'rejected')}
        className={cx('grid size-6 place-items-center rounded-full', state === 'rejected' ? 'bg-ink/70 text-bg' : 'hover:bg-red-600/10 hover:text-red-700')}><X className="size-3.5" /></button>
    </span>
  );
}

function TailoringHistory({ runs }) {
  if (!runs?.length) return null;
  const list = (xs) => (xs?.length ? xs.join(', ') : '—');
  return (
    <details className="rounded-lg border border-line bg-card p-4 text-[13px]">
      <summary className="cursor-pointer font-medium">Tailoring history ({runs.length})</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-mut"><tr><th className="py-1 pr-3 font-normal">When</th><th className="pr-3 font-normal">Resume</th><th className="pr-3 font-normal">Score</th><th className="pr-3 font-normal">Added</th><th className="pr-3 font-normal">Rejected</th><th className="font-normal">Still missing</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="py-1.5 pr-3 whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td>
                <td className="pr-3">{r.baseResume === 'AI' ? 'AI/ML' : 'SDE'}</td>
                <td className="pr-3 whitespace-nowrap tabular-nums">{r.scoreBefore}% → <b>{r.scoreAfter}%</b></td>
                <td className="pr-3">{list(r.added)}</td>
                <td className="pr-3">{list(r.rejected)}</td>
                <td>{list(r.missing)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ResumeTab({ jobId, state, reload }) {
  const [kind, setKind] = useState(state.defaultKind);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(state.tailored);
  const [history, setHistory] = useState(state.history || []);
  const [summary, setSummary] = useState('');
  const [choice, setChoice] = useState({});
  const [stamp, setStamp] = useState(Date.now());
  const toast = useToast();
  const summarySection = result?.resume?.sections.find((s) => s.type === 'paragraph');
  useEffect(() => { setSummary(summarySection?.paragraphs?.[0] || ''); }, [result]);

  const ats = result?.ats;
  const kw = ats ? keywordsOf(ats) : null;
  // Every keyword the base resume is missing, with its saved decision.
  const saved = {};
  if (kw) {
    for (const k of kw.missing) saved[lc(k)] = 'pending';
    for (const k of kw.rejected) saved[lc(k)] = 'rejected';
    for (const k of kw.added) saved[lc(k)] = 'accepted';
  }
  const candidates = kw ? [...kw.added, ...kw.missing, ...kw.rejected] : [];
  useEffect(() => { setChoice(saved); }, [result]);
  const stateOf = (k) => choice[lc(k)] || 'pending';
  const accepted = candidates.filter((k) => stateOf(k) === 'accepted');
  const rejected = candidates.filter((k) => stateOf(k) === 'rejected');
  const dirty = candidates.some((k) => stateOf(k) !== saved[lc(k)]);
  const total = ats?.after.total || 0;
  const baseMatched = ats ? ats.after.matched.length - kw.added.length : 0;
  const projected = total ? Math.round(((baseMatched + accepted.length) / total) * 100) : 0;

  const run = async (body = {}) => {
    setBusy(true); setError(null);
    try {
      const r = await api.tailor(jobId, { kind, ...body });
      setResult(r); setHistory(r.history || []); setStamp(Date.now()); reload();
      toast(`${r.engine === 'claude' ? `Tailored with Claude ${state.ai?.tailor || ''}`.trim() : 'Tailored with the local engine'} · ATS ${r.ats.after.score}%${r.coverLetterStale ? ' · regenerate the cover letter' : ''}`);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const applyKeywords = () => run({ accepted, rejected });

  const canBoth = state.job.matchedResume === 'Both';
  return (
    <div className="space-y-5 p-5">
      <section className="flex flex-wrap items-end gap-3">
        <Field label="Base resume">
          <div className="inline-flex gap-1 rounded-lg border border-line bg-sunk p-1" role="radiogroup" aria-label="Base resume">
            {[['AI', 'AI/ML', 'Azam_Resume.pdf'], ['SDE', 'Senior SDE', 'Resume.pdf']].map(([k, l, file]) => {
              const on = kind === k;
              return (
                <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setKind(k)} disabled={!state.resumes[k]}
                  className={cx('flex h-10 items-center gap-2 rounded-md px-3 text-left text-sm transition-colors disabled:opacity-40',
                    on ? 'bg-card text-acc shadow-sm ring-1 ring-acc/60' : 'text-mut hover:bg-card/60 hover:text-ink')}>
                  <span className={cx('grid size-4 place-items-center rounded-full border', on ? 'border-acc bg-acc text-white' : 'border-line bg-card')}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                  <span className="leading-tight"><span className="font-medium">{l}</span> <span className={cx('text-[12px]', on ? 'text-acc/80' : 'text-mut')}>({file})</span></span>
                  {k === (state.job.match?.resume || state.defaultKind) && <span className="rounded-full bg-emerald-600/10 px-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">best match</span>}
                </button>
              );
            })}
          </div>
        </Field>
        <Button variant="accent" onClick={() => run()} busy={busy}><Wand2 className="size-4" />{result ? 'Re-tailor' : 'Tailor resume'}</Button>
        {!canBoth && kind !== state.defaultKind && <span className="text-[12.5px] text-mut">This role was matched to the {state.defaultKind === 'AI' ? 'AI/ML' : 'Senior SDE'} resume.</span>}
      </section>
      {!state.resumes[kind] && <ErrorNote error={`Upload the ${kind === 'AI' ? 'AI/ML' : 'Senior SDE'} resume in Settings first.`} />}
      <ErrorNote error={error} />

      {ats && (
        <>
          <section className="rounded-lg border border-line bg-card p-4">
            <div className="mb-3 text-sm font-medium">ATS keyword match</div>
            {result.stale && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[13px] text-amber-900 dark:text-amber-200">
                <AlertTriangle className="size-4" />
                <span>The job description changed after this resume was tailored. Scores below are re-checked against it; click <b>Re-tailor</b> to update the resume and files.</span>
              </div>
            )}
            {ats.after.total === 0 && <p className="mb-3 text-[13px] text-mut">This posting names no skills we recognise yet, so there is no ATS score. Open the job post to check it.</p>}
            <div className="flex gap-6"><Score label="Before" value={ats.before.score} /><Score label="After" value={ats.after.score} tone="acc" /></div>
            <div className="mt-4 space-y-2 text-[13px]">
              <div className={ROW}><span className={LABEL}>Matched</span>{kw.matched.length ? kw.matched.map((k) => <Pill key={k} className="border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300">{k}</Pill>) : <span className="text-mut">none</span>}<span className="text-mut">already on the resume</span></div>
              {kw.reworded.length > 0 && <div className={ROW}><span className={LABEL}>Re-worded</span>{kw.reworded.map((k) => <Pill key={k} className="border-acc/40 text-acc">{k}</Pill>)}<span className="text-mut">on the resume under another spelling, now in the job's wording</span></div>}
              {kw.added.length > 0 && <div className={ROW}><span className={LABEL}>Added</span>{kw.added.map((k) => <Pill key={k} className="border-sky-600/40 bg-sky-600/10 text-sky-800 dark:text-sky-300">{k}</Pill>)}<span className="text-mut">you accepted these; now in Technical Skills and Professional Experience</span></div>}
            </div>

            {candidates.length > 0 && (
              <div className="mt-4 border-t border-line pt-3 text-[13px]">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">Missing keywords: add or reject each one</span>
                  <span className="text-mut">
                    {accepted.length} added · {rejected.length} rejected · {candidates.length - accepted.length - rejected.length} undecided
                  </span>
                </div>
                <div className={ROW}>
                  {candidates.map((k) => <KeywordChoice key={lc(k)} term={k} state={stateOf(k)} onChange={(v) => setChoice((c) => ({ ...c, [lc(k)]: v }))} />)}
                </div>
                <p className="mt-2 text-[12.5px] text-mut">Add only skills you really have. Matched, re-worded and added keywords go into Technical Skills and onto a “Technologies” line under the role that used them (your current role when no role mentions them). Added ones also go into the next cover letter. Bullet wording is never changed.</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="accent" onClick={applyKeywords} busy={busy} disabled={!dirty}><Wand2 className="size-4" />Apply keywords · {projected}%</Button>
                  <Button size="sm" onClick={() => setChoice(Object.fromEntries(candidates.map((k) => [lc(k), stateOf(k) === 'rejected' ? 'rejected' : 'accepted'])))}><Check className="size-4" />Add all undecided</Button>
                  {dirty && <Button size="sm" variant="ghost" onClick={() => setChoice(saved)}><RotateCcw className="size-4" />Undo changes</Button>}
                  {dirty && <span className="text-[12.5px] text-mut">Score after applying: {ats.after.score}% → {projected}%</span>}
                </div>
              </div>
            )}
            {result.notes?.length > 0 && <p className="mt-3 text-[12.5px] text-mut">{result.notes.join(' ')}</p>}
          </section>

          <section className="space-y-2">
            <Field label="Professional summary (edit, then regenerate the files)">
              <textarea className={cx(textareaCls, 'min-h-32')} value={summary} onChange={(e) => setSummary(e.target.value)} />
            </Field>
            <Button size="sm" onClick={() => run({ summary })} busy={busy} disabled={!summary.trim()}>Apply edit to PDF and DOCX</Button>
          </section>

          <section className="rounded-lg border border-line bg-card p-4 text-[13.5px]">
            <div className="mb-2 font-medium">What changed</div>
            <ul className="list-disc space-y-1 pl-5 text-mut">
              <li>Summary opens with the target role; sentences ordered by relevance.</li>
              <li>"Key skills for this role" line added from skills already on the resume{kw.added.length ? `, plus the ${kw.added.length} keyword${kw.added.length > 1 ? 's' : ''} you added` : ''}.</li>
              <li>Skill groups and experience bullets reordered by keyword relevance. Bullet wording is unchanged.</li>
              <li>Matched, re-worded and added keywords listed on a "Technologies" line under Professional Experience.</li>
            </ul>
          </section>

          <TailoringHistory runs={history} />

          <section className="flex flex-wrap gap-2">
            <a className="inline-flex h-10 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-bg" href={`${api.fileUrl(jobId, 'resume.pdf')}?t=${stamp}`} download="Resume.pdf"><Download className="size-4" />Download Tailored Resume (PDF)</a>
            <a className="inline-flex h-10 items-center gap-1.5 rounded-md border border-line bg-card px-3.5 text-sm font-medium hover:border-ink" href={`${api.fileUrl(jobId, 'resume.docx')}?t=${stamp}`} download="Resume.docx"><Download className="size-4" />DOCX</a>
            <a className="inline-flex h-10 items-center gap-1.5 rounded-md px-3 text-sm text-mut hover:text-ink" href={`${api.fileUrl(jobId, 'resume.pdf')}?t=${stamp}`} target="_blank" rel="noreferrer"><ExternalLink className="size-4" />Preview</a>
          </section>
        </>
      )}
    </div>
  );
}

function CoverLetterTab({ jobId, state, reload }) {
  const [text, setText] = useState(state.application.coverLetterText || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [stamp, setStamp] = useState(Date.now());
  const [dirty, setDirty] = useState(false);
  const toast = useToast();

  const generate = async () => {
    setBusy('gen'); setError(null);
    try { const r = await api.coverLetter(jobId, {}); setText(r.text); setDirty(false); setStamp(Date.now()); reload(); } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const save = async () => {
    setBusy('save'); setError(null);
    try { await api.saveCoverLetter(jobId, text); setDirty(false); setStamp(Date.now()); toast('Cover letter saved'); reload(); } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const words = (text.match(/\S+/g) || []).length;
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap gap-2">
        <Button variant="accent" onClick={generate} busy={busy === 'gen'}><Wand2 className="size-4" />{text ? 'Regenerate' : 'Generate cover letter'}</Button>
        {text && <Button onClick={save} busy={busy === 'save'} disabled={!dirty}><Check className="size-4" />Save edits</Button>}
      </div>
      <ErrorNote error={error} />
      {text && state.coverLetterStale && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[13px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="size-4" />
          <span>The resume's added keywords changed since this letter was written{state.application.atsAccepted?.length ? ` (now: ${state.application.atsAccepted.join(', ')})` : ''}. Regenerate to match the tailored resume.</span>
        </div>
      )}
      {text ? (
        <>
          <textarea className={cx(textareaCls, 'min-h-[420px] w-full font-[450]')} value={text} onChange={(e) => { setText(e.target.value); setDirty(true); }} aria-label="Cover letter text" />
          <div className="flex flex-wrap items-center gap-2">
            <a className={cx('inline-flex h-10 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-bg', dirty && 'pointer-events-none opacity-50')} href={`${api.fileUrl(jobId, 'cover-letter.pdf')}?t=${stamp}`} download="Cover letter.pdf"><Download className="size-4" />Download Cover Letter (PDF)</a>
            <Button onClick={() => copy(text, toast, 'Cover letter copied')}><Copy className="size-4" />Copy Text</Button>
            <span className="text-[13px] text-mut">{words} words{dirty ? ' · save to update the PDF' : ''}</span>
          </div>
        </>
      ) : <p className="text-sm text-mut">Connects 2–3 achievements from your {state.defaultKind === 'AI' ? 'AI/ML' : 'Senior SDE'} resume to {state.company.name}'s stack. Nothing is invented.</p>}
    </div>
  );
}

const SOURCE_TAG = { tailored: 'tailored', base: 'base resume', saved: 'tailored', generated: 'just written', own: 'my file', missing: 'missing' };
const PART = { resume: 'resume', cover_letter: 'cover-letter' };
const PART_LABEL = { resume: 'resume', cover_letter: 'cover letter' };
const kb = (n) => (n ? `${Math.max(1, Math.round(n / 1024))} KB` : '');

/**
 * The files this email carries: the tailored resume (or the matching base resume when none was
 * tailored) and a cover letter for this job, written on first open when there is none yet.
 * Either one can be replaced with your own file, for this job only.
 */
function Attachments({ jobId, active, version, onWritten, onBusy }) {
  const [files, setFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [stamp, setStamp] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    let gone = false;
    setBusy(true); setError(null);
    api.prepareAttachments(jobId)
      .then((r) => { if (gone) return; setFiles(r.attachments); setStamp(Date.now()); if (r.attachments.some((f) => f.source === 'generated')) onWritten?.(); })
      .catch((e) => !gone && setError(e))
      .finally(() => !gone && setBusy(false));
    return () => { gone = true; };
  }, [jobId, active, version]);

  const [changing, setChanging] = useState('');
  const picker = useRef(null);
  const target = useRef(null);
  const toast = useToast();
  const change = async (kind, call, done) => {
    setChanging(kind); onBusy?.(true); setError(null);
    try {
      const r = await call();
      // A missing letter is written again by the refresh that onWritten triggers.
      setFiles(r.attachments); setStamp(Date.now()); toast(done); onWritten?.();
    } catch (e) { setError(e); } finally { setChanging(''); onBusy?.(false); }
  };
  const pick = (kind) => { target.current = kind; picker.current?.click(); };
  const onPicked = (e) => {
    const file = e.target.files?.[0];
    const kind = target.current;
    e.target.value = ''; // so the same file can be picked again
    if (file && kind) change(kind, () => api.uploadAttachment(jobId, PART[kind], file), `Your own ${PART_LABEL[kind]} is attached`);
  };
  const restore = (kind) => change(kind, () => api.removeAttachment(jobId, PART[kind]), `Back to the app's ${PART_LABEL[kind]}`);

  // Not a <Field>: its <label> would pass clicks on the text to the first button inside.
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="text-[13px] text-mut">Attachments <span className="text-[12px]">(replace either one with your own PDF or Word file, for this job only)</span></span>
      <input ref={picker} type="file" className="hidden" accept=".pdf,.docx,application/pdf" onChange={onPicked} aria-label="Own attachment file" />
      <ErrorNote error={error} />
      {busy && !files && <span className="inline-flex items-center gap-1.5 text-[12.5px] text-mut"><Loader2 className="size-3.5 animate-spin" />Preparing resume and writing the cover letter…</span>}
      {files && (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <div key={f.kind} className={cx('flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-[13px]', f.source === 'missing' ? 'border-dashed border-red-700/40' : 'border-line')}>
              <Paperclip className="size-4 text-mut" aria-hidden />
              <div className="min-w-0">
                <div className="font-medium">{f.filename} <span className="font-normal text-mut">{kb(f.size)}</span></div>
                <div className="max-w-64 truncate text-[12px] text-mut" title={f.label}>{f.label}</div>
              </div>
              <Pill className={cx('text-[10.5px] tracking-wide uppercase', f.source === 'missing' ? 'border-red-700/40 text-red-700' : f.source === 'base' ? 'border-line text-mut' : f.source === 'own' ? 'border-sky-600/40 text-sky-800 dark:text-sky-300' : 'border-emerald-600/30 text-emerald-700 dark:text-emerald-300')}>{SOURCE_TAG[f.source]}</Pill>
              {f.stale && <Pill className="border-amber-500/50 text-[10.5px] text-amber-800 dark:text-amber-300" title="Written before your latest keyword choices. Regenerate it in the Cover Letter tab if you like.">older keywords</Pill>}
              {f.source !== 'missing' && (
                <>
                  {/\.pdf$/.test(f.filename) && <a className="text-mut hover:text-ink" href={`${api.attachmentUrl(jobId, f.kind === 'resume' ? 'resume.pdf' : 'cover-letter.pdf')}?t=${stamp}`} target="_blank" rel="noreferrer" title="Preview"><ExternalLink className="size-4" /></a>}
                  <a className="text-mut hover:text-ink" href={`${api.attachmentUrl(jobId, f.kind === 'resume' ? 'resume.pdf' : 'cover-letter.pdf')}?download=1&t=${stamp}`} download={f.filename} title="Download"><Download className="size-4" /></a>
                </>
              )}
              <div className="ml-1 flex items-center gap-1 border-l border-line pl-2">
                <Button size="sm" variant="ghost" onClick={() => pick(f.kind)} busy={changing === f.kind} disabled={Boolean(changing)} title={`Attach your own ${PART_LABEL[f.kind]} instead`}><Upload className="size-3.5" />{f.source === 'own' ? 'Change file' : 'Use my own'}</Button>
                {f.source === 'own' && <Button size="sm" variant="ghost" onClick={() => restore(f.kind)} disabled={Boolean(changing)} title={`Remove your file and attach the app's ${PART_LABEL[f.kind]} again`}><RotateCcw className="size-3.5" />Undo</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const ROLES = ['to', 'cc', 'bcc'];
const ROLE_LABEL = { to: 'To', cc: 'CC', bcc: 'BCC' };
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const splitAddresses = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/** Saved To/CC/BCC as one list of { email, role }; a new job starts with the suggested address in To. */
function initialRecipients(app, suggested) {
  const list = [];
  for (const role of ROLES) {
    const saved = { to: app.recipientEmail, cc: app.recipientCc, bcc: app.recipientBcc }[role];
    for (const email of splitAddresses(saved)) if (!list.some((r) => r.email === email)) list.push({ email, role });
  }
  if (!list.length && suggested) list.push({ email: suggested.toLowerCase(), role: 'to' });
  return list;
}

const byRole = (list) => Object.fromEntries(ROLES.map((role) => [role, list.filter((r) => r.role === role).map((r) => r.email)]));

/**
 * The company's known emails plus any you type, each one off or set to To, CC or BCC.
 * Clicking an address switches it on (To) or off.
 */
function Recipients({ state, recipients, onChange }) {
  const [draft, setDraft] = useState('');
  const [draftRole, setDraftRole] = useState('to');
  const [bad, setBad] = useState('');
  const known = (state.emails || []).slice(0, 12);
  const knownSet = new Set(known.map((e) => e.email.toLowerCase()));
  const extras = recipients.filter((r) => !knownSet.has(r.email));
  const roleOf = (email) => recipients.find((r) => r.email === email)?.role || null;
  const setRole = (email, role) => {
    const rest = recipients.filter((r) => r.email !== email);
    onChange(role ? [...rest, { email, role }] : rest);
  };
  const add = () => {
    const parts = splitAddresses(draft);
    if (!parts.length) return;
    const wrong = parts.filter((p) => !EMAIL_RE.test(p));
    if (wrong.length) { setBad(`Not an email address: ${wrong.join(', ')}`); return; }
    setBad('');
    onChange([...recipients.filter((r) => !parts.includes(r.email)), ...parts.map((email) => ({ email, role: draftRole }))]);
    setDraft('');
  };
  const unverified = (email) => state.recipient.source === 'primary_email' && !state.recipient.verified && email === state.recipient.email?.toLowerCase();

  const row = (email, tag, extra) => {
    const role = roleOf(email);
    return (
      <div key={email} className={cx('flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-[13px]', role ? 'border-ink/60 bg-card' : 'border-line')}>
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
          <input type="checkbox" className="size-4 accent-acc" checked={Boolean(role)} onChange={(e) => setRole(email, e.target.checked ? 'to' : null)} />
          <span className={cx('truncate', !role && 'text-mut')}>{email}</span>
        </label>
        {tag}
        {unverified(email) && <Pill className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"><AlertTriangle className="size-3.5" />Unverified</Pill>}
        {extra}
        <div className="inline-flex overflow-hidden rounded-md border border-line" role="group" aria-label={`Send ${email} as`}>
          {ROLES.map((r) => (
            <button key={r} type="button" onClick={() => setRole(email, role === r ? null : r)}
              className={cx('px-2 py-0.5 text-[11.5px] font-medium', role === r ? 'bg-ink text-bg' : 'text-mut hover:text-ink')}
              aria-pressed={role === r}>{ROLE_LABEL[r]}</button>
          ))}
        </div>
      </div>
    );
  };

  const groups = byRole(recipients);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="text-[13px] text-mut">Recipients <span className="text-[12px]">(tick the addresses to email, then pick To, CC or BCC for each)</span></span>
      {!state.recipient.email && !known.length && <span className="text-[12.5px] text-mut">No published email for this company. Type one below, apply on the job page, or add an email in Companies.</span>}
      <div className="flex flex-col gap-1.5">
        {known.map((e) => row(e.email.toLowerCase(), (
          <>
            <span className="rounded bg-sunk px-1 text-[10px] font-medium tracking-wide text-mut uppercase">{e.jobId === state.job?.id ? 'job post' : e.kind === 'hr' ? 'HR' : 'general'}</span>
            {e.sourceUrl && /^https?:/.test(e.sourceUrl) && <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="text-[12px] text-mut hover:text-ink" title={`Found on ${e.sourceUrl}`}>source</a>}
          </>
        )))}
        {extras.map((r) => row(r.email, <span className="rounded bg-sunk px-1 text-[10px] font-medium tracking-wide text-mut uppercase">typed</span>,
          <button type="button" className="text-mut hover:text-ink" title="Remove" onClick={() => setRole(r.email, null)}><X className="size-3.5" /></button>))}
      </div>
      <div className="flex items-center gap-2">
        <input className={cx(inputCls, 'flex-1')} value={draft} onChange={(e) => { setDraft(e.target.value); setBad(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} placeholder="Add another address, e.g. hr@company.com" />
        <select className={cx(inputCls, 'w-20 px-2')} value={draftRole} onChange={(e) => setDraftRole(e.target.value)} aria-label="Add as">
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
        <Button onClick={add} disabled={!draft.trim()}>Add</Button>
      </div>
      {bad && <span className="text-[12.5px] text-red-700">{bad}</span>}
      <div className="text-[12.5px] text-mut">
        {recipients.length
          ? ROLES.filter((r) => groups[r].length).map((r) => <span key={r} className="mr-3"><b className="font-medium text-ink">{ROLE_LABEL[r]}:</b> {groups[r].join(', ')}</span>)
          : 'No recipients selected.'}
        {recipients.length > 0 && !groups.to.length && <span className="text-red-700">Pick at least one To address.</span>}
      </div>
    </div>
  );
}

function EmailTab({ jobId, state, reload, smtp, active }) {
  const app = state.application;
  const [recipients, setRecipients] = useState(() => initialRecipients(app, state.recipient.email));
  const groups = byRole(recipients);
  const to = groups.to.join(', ');
  const [subject, setSubject] = useState(app.emailSubject || '');
  const [body, setBody] = useState(app.emailBody || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [armed, setArmed] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const toast = useToast();
  const lint = lintEmail(body);

  const fields = (list) => { const g = byRole(list); return { recipientEmail: g.to.join(', '), recipientCc: g.cc.join(', '), recipientBcc: g.bcc.join(', ') }; };
  const persist = () => api.saveEmail(jobId, { subject, body, ...fields(recipients) });
  const changeRecipients = (list) => {
    setRecipients(list);
    api.saveEmail(jobId, fields(list)).catch(setError);
  };
  const generate = async () => {
    setBusy('gen'); setError(null);
    try {
      const r = await api.email(jobId, {});
      setSubject(r.application.emailSubject); setBody(r.application.emailBody);
      if (!recipients.length && r.application.recipientEmail) setRecipients(initialRecipients(r.application));
      reload();
    } catch (e) { setError(e); } finally { setBusy(''); }
  };
  // Gmail's web compose window, opened in a new tab (a mailto: link would replace the app in this tab).
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(groups.to.join(','))}${groups.cc.length ? `&cc=${encodeURIComponent(groups.cc.join(','))}` : ''}${groups.bcc.length ? `&bcc=${encodeURIComponent(groups.bcc.join(','))}` : ''}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const send = async () => {
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 5000); return; }
    setBusy('send'); setError(null); setArmed(false);
    try { await persist(); await api.sendEmail(jobId); toast(`Sent to ${recipients.length} address${recipients.length === 1 ? '' : 'es'}`); reload(); } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const markSent = async () => { await persist(); await api.updateApplication(jobId, { emailSent: true, status: hasApplied(app.status) ? app.status : 'Applied' }); toast('Marked as sent'); reload(); };

  return (
    <div className="space-y-4 p-5">
      <Button variant="accent" onClick={generate} busy={busy === 'gen'}><Wand2 className="size-4" />{body ? 'Regenerate email' : 'Write email'}</Button>
      <ErrorNote error={error} />
      <Recipients state={state} recipients={recipients} onChange={changeRecipients} />
      <Field label="Subject"><input className={inputCls} value={subject} onChange={(e) => setSubject(e.target.value)} onBlur={persist} /></Field>
      <Field label="Body">
        <textarea className={cx(textareaCls, 'min-h-64')} value={body} onChange={(e) => setBody(e.target.value)} onBlur={persist} />
      </Field>
      {body && (
        <div className="flex flex-wrap gap-2 text-[12.5px]">
          <Pill className={lint.words > EMAIL_MAX_WORDS ? 'border-red-700/40 text-red-700' : 'border-line text-mut'}>{lint.words}/{EMAIL_MAX_WORDS} words</Pill>
          <Pill className={lint.paras > 3 ? 'border-red-700/40 text-red-700' : 'border-line text-mut'}>{lint.paras} paragraphs</Pill>
          {lint.banned.map((w) => <Pill key={w} className="border-red-700/40 text-red-700">avoid “{w}”</Pill>)}
        </div>
      )}
      <Attachments jobId={jobId} active={active} version={`${app.updatedAt}`} onWritten={reload} onBusy={setSwapping} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => copy(`Subject: ${subject}\n\n${body}`, toast, 'Subject and body copied')} disabled={!body}><Copy className="size-4" />Copy Subject & Body</Button>
        <a href={gmail} target="_blank" rel="noreferrer" onClick={persist} className={cx('inline-flex h-10 items-center gap-1.5 rounded-md border border-line bg-card px-3.5 text-sm font-medium hover:border-ink', (!body || !to) && 'pointer-events-none opacity-50')}><Mail className="size-4" />Open in Gmail</a>
        {smtp && <Button variant={armed ? 'accent' : 'solid'} onClick={send} busy={busy === 'send'} disabled={!body || !to || swapping}><Send className="size-4" />{armed ? 'Click again to send' : 'Send via SMTP'}</Button>}
        {!app.emailSent && body && <Button variant="ghost" onClick={markSent}><Check className="size-4" />Mark as sent</Button>}
      </div>
      <p className="text-[12.5px] text-mut">
        {smtp ? 'Send via SMTP attaches both files above. ' : ''}Open in Gmail can’t attach files from a link: download the two files above and attach them there.
        {app.emailSent && app.emailSentAt && <> Sent {new Date(app.emailSentAt).toLocaleString()}.</>}
      </p>
    </div>
  );
}

const RESUME_NAME = { AI: 'AI/ML resume', SDE: 'Senior SDE resume' };

/** Match percentage with the skills behind it. */
function MatchPanel({ match }) {
  if (!match) return null;
  if (match.percent == null) {
    return <div className="border-b border-line px-5 py-2.5 text-[13px] text-mut">Match: the posting doesn't list a stack we recognise, so there's no percentage. Open the post to check.</div>;
  }
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2 border-b border-line px-5 py-3 text-[13px]">
      <div className="flex items-center gap-2">
        <MatchMeter percent={match.percent} size="lg" />
        <span className="text-mut">match with your {RESUME_NAME[match.resume] || 'resume'} ({match.matched.length} of {match.total} skills, {match.basis === 'description' ? 'from the job description' : 'from the title; no description yet'})</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {match.matched.map((s) => <Pill key={`m-${s}`} className="border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300">{s}</Pill>)}
        {match.missing.map((s) => <Pill key={`x-${s}`} className="border-dashed border-line text-mut" title="Not on this resume">{s}</Pill>)}
      </div>
    </div>
  );
}

/** The Application Studio: tailor resume, cover letter and outreach email for one job. */
export function ApplyStudio({ jobId, onClose, onChanged, smtp }) {
  const [tab, setTab] = useState('resume');
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const reload = () => { api.studio(jobId).then(setState).catch(setError); onChanged?.(); };
  useEffect(() => { setState(null); setTab('resume'); if (jobId) api.studio(jobId).then(setState).catch(setError); }, [jobId]);

  const job = state?.job;
  // Outreach needs somebody to write to: the company's HR or general email, or one typed earlier.
  const hasEmail = Boolean(state && (state.recipient?.email || state.application?.recipientEmail));
  useEffect(() => { if (state && !hasEmail && tab === 'email') setTab('resume'); }, [state, hasEmail, tab]);
  return (
    <Drawer
      open={Boolean(jobId)}
      onClose={onClose}
      width="max-w-[min(1240px,94vw)]"
      title={job ? <span>Apply · {job.title}</span> : 'Apply'}
      subtitle={job && (
        <span className="flex flex-wrap items-center gap-2">
          <b className="font-semibold text-ink">{state.company.name}</b>
          <ResumeTag value={job.matchedResume} /><FitTag value={job.fitScore} />
          <MatchMeter percent={job.match?.percent} matched={job.match?.matched} missing={job.match?.missing} />
          {(job.location || state.company.city) && <span>{[job.location, [state.company.area, state.company.city, state.company.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</span>}
          {job.jobUrl && <a href={job.jobUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">Job post<ExternalLink className="size-3" /></a>}
          <SourceTag source={job.source} className="text-[12.5px]" />
        </span>
      )}
    >
      <ErrorNote error={error} />
      {state && (
        <>
          {job.health && !job.health.ok && <div className="border-b border-line px-5 py-3"><HealthNote health={job.health} company={state.company.name} /></div>}
          <MatchPanel match={job.match} />
          {job.fitReasoning && <p className="border-b border-line bg-sunk px-5 py-2.5 text-[13px] text-mut">{job.fitReasoning} <EngineNote fitEngine={job.fitEngine} keywordSource={job.match?.keywordSource} /></p>}
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'resume', label: 'ATS Resume', icon: <FileText className="size-4" /> },
            { value: 'cover', label: 'Cover Letter', icon: <ScrollText className="size-4" /> },
            ...(hasEmail ? [{ value: 'email', label: 'Outreach Email', icon: <Mail className="size-4" /> }] : []),
          ]} trailing={!hasEmail && (
            <span className="ml-auto hidden items-center gap-1.5 self-center text-[12.5px] text-mut sm:inline-flex" title="Outreach Email appears once the company has an HR or company email. Add one in Companies.">
              <MailX className="size-3.5" aria-hidden />No email on file, so outreach is hidden
            </span>
          )} />
          <div hidden={tab !== 'resume'}><ResumeTab jobId={jobId} state={state} reload={reload} /></div>
          <div hidden={tab !== 'cover'}><CoverLetterTab jobId={jobId} state={state} reload={reload} /></div>
          {hasEmail && <div hidden={tab !== 'email'}><EmailTab jobId={jobId} state={state} reload={reload} smtp={smtp} active={tab === 'email'} /></div>}
        </>
      )}
    </Drawer>
  );
}
