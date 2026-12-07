import { useEffect, useState } from 'react';
import { FileText, Mail, ScrollText, Download, Copy, Wand2, AlertTriangle, ShieldCheck, Send, ExternalLink, Check } from 'lucide-react';
import { api } from '../lib/api.js';
import { lintEmail, EMAIL_MAX_WORDS } from '../lib/emailLint.js';
import { Drawer, Tabs, Button, Pill, ErrorNote, ResumeTag, FitTag, MatchMeter, Field, inputCls, textareaCls, cx } from './ui.jsx';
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

function ResumeTab({ jobId, state, reload }) {
  const [kind, setKind] = useState(state.defaultKind);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(state.tailored);
  const [summary, setSummary] = useState('');
  const [stamp, setStamp] = useState(Date.now());
  const toast = useToast();
  const summarySection = result?.resume?.sections.find((s) => s.type === 'paragraph');
  useEffect(() => { setSummary(summarySection?.paragraphs?.[0] || ''); }, [result]);

  const run = async (body = {}) => {
    setBusy(true); setError(null);
    try {
      const r = await api.tailor(jobId, { kind, ...body });
      setResult(r); setStamp(Date.now()); reload();
      toast(r.engine === 'claude' ? 'Tailored with Claude' : 'Tailored with the local engine');
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  const ats = result?.ats;
  const canBoth = state.job.matchedResume === 'Both';
  return (
    <div className="space-y-5 p-5">
      <section className="flex flex-wrap items-end gap-3">
        <Field label="Base resume">
          <div className="inline-flex overflow-hidden rounded-md border border-line bg-card" role="group">
            {[['AI', 'AI/ML (Azam_Resume.pdf)'], ['SDE', 'Senior SDE (Resume.pdf)']].map(([k, l]) => (
              <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} disabled={!state.resumes[k]}
                className={cx('h-10 px-3 text-sm disabled:opacity-40', kind === k ? 'bg-ink text-bg' : 'hover:bg-sunk')}>{l}</button>
            ))}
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
            <div className="flex gap-6"><Score label="Before" value={ats.before.score} /><Score label="After" value={ats.after.score} tone="acc" /></div>
            <div className="mt-4 space-y-2 text-[13px]">
              <div className="flex flex-wrap items-center gap-1.5"><span className="w-20 text-mut">Matched</span>{ats.after.matched.map((k) => <Pill key={k} className="border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300">{k}</Pill>)}</div>
              {ats.before.synonymOnly.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="w-20 text-mut">Re-worded</span>{ats.before.synonymOnly.map((k) => <Pill key={k} className="border-acc/40 text-acc">{k}</Pill>)}<span className="text-mut">on the resume under another spelling, now in the job's wording</span></div>}
              {ats.after.missing.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="w-20 text-mut">Missing</span>{ats.after.missing.map((k) => <Pill key={k} className="border-line text-mut line-through decoration-mut/40">{k}</Pill>)}<span className="text-mut">not on the resume, so not added</span></div>}
            </div>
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
              <li>"Key skills for this role" line added from skills already on the resume.</li>
              <li>Skill groups and experience bullets reordered by keyword relevance. Bullet wording is unchanged.</li>
            </ul>
          </section>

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

function EmailTab({ jobId, state, reload, smtp }) {
  const app = state.application;
  const [to, setTo] = useState(app.recipientEmail || state.recipient.email || '');
  const [subject, setSubject] = useState(app.emailSubject || '');
  const [body, setBody] = useState(app.emailBody || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [armed, setArmed] = useState(false);
  const toast = useToast();
  const lint = lintEmail(body);
  const unverified = state.recipient.source === 'primary_email' && !state.recipient.verified && to === state.recipient.email;

  const persist = () => api.saveEmail(jobId, { subject, body, recipientEmail: to });
  const generate = async () => {
    setBusy('gen'); setError(null);
    try {
      const r = await api.email(jobId, {});
      setSubject(r.application.emailSubject); setBody(r.application.emailBody);
      if (!to && r.application.recipientEmail) setTo(r.application.recipientEmail);
      reload();
    } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const send = async () => {
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 5000); return; }
    setBusy('send'); setError(null); setArmed(false);
    try { await persist(); await api.sendEmail(jobId); toast(`Sent to ${to}`); reload(); } catch (e) { setError(e); } finally { setBusy(''); }
  };
  const markSent = async () => { await persist(); await api.updateApplication(jobId, { emailSent: true, status: app.status === 'Pending' ? 'Applied' : app.status }); toast('Marked as sent'); reload(); };

  return (
    <div className="space-y-4 p-5">
      <Button variant="accent" onClick={generate} busy={busy === 'gen'}><Wand2 className="size-4" />{body ? 'Regenerate email' : 'Write email'}</Button>
      <ErrorNote error={error} />
      <Field label="To">
        <div className="flex items-center gap-2">
          <input className={cx(inputCls, 'flex-1')} value={to} onChange={(e) => setTo(e.target.value)} onBlur={persist} placeholder="hr@company.com" />
          {to && (unverified
            ? <Pill className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"><AlertTriangle className="size-3.5" />Unverified</Pill>
            : state.recipient.source && to === state.recipient.email && <Pill className="border-emerald-600/30 text-emerald-700 dark:text-emerald-300"><ShieldCheck className="size-3.5" />{state.recipient.source === 'hr_email' ? 'HR email' : 'Verified'}</Pill>)}
        </div>
        {!state.recipient.email && <span className="text-[12.5px] text-mut">No published email for this company. Apply on the job page or add an email in Companies.</span>}
      </Field>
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
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => copy(`Subject: ${subject}\n\n${body}`, toast, 'Subject and body copied')} disabled={!body}><Copy className="size-4" />Copy Subject & Body</Button>
        <a href={mailto} onClick={persist} className={cx('inline-flex h-10 items-center gap-1.5 rounded-md border border-line bg-card px-3.5 text-sm font-medium hover:border-ink', (!body || !to) && 'pointer-events-none opacity-50')}><Mail className="size-4" />Open in Mail App</a>
        {smtp && <Button variant={armed ? 'accent' : 'solid'} onClick={send} busy={busy === 'send'} disabled={!body || !to}><Send className="size-4" />{armed ? 'Click again to send' : 'Send via SMTP'}</Button>}
        {!app.emailSent && body && <Button variant="ghost" onClick={markSent}><Check className="size-4" />Mark as sent</Button>}
      </div>
      <p className="text-[12.5px] text-mut">
        {smtp ? 'SMTP sends attach the tailored resume and cover letter PDFs.' : 'The mail app can’t attach files automatically: download the PDFs from the first two tabs and attach them.'}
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
        <span className="text-mut">match with your {RESUME_NAME[match.resume] || 'resume'} ({match.matched.length} of {match.total} skills)</span>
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
  return (
    <Drawer
      open={Boolean(jobId)}
      onClose={onClose}
      width="max-w-4xl"
      title={job ? <span>Apply · {job.title}</span> : 'Apply'}
      subtitle={job && (
        <span className="flex flex-wrap items-center gap-2">
          <b className="font-semibold text-ink">{state.company.name}</b>
          <ResumeTag value={job.matchedResume} /><FitTag value={job.fitScore} />
          <MatchMeter percent={job.match?.percent} matched={job.match?.matched} missing={job.match?.missing} />
          {(job.location || state.company.city) && <span>{[job.location, [state.company.area, state.company.city, state.company.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</span>}
          {job.jobUrl && <a href={job.jobUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">Job post<ExternalLink className="size-3" /></a>}
        </span>
      )}
    >
      <ErrorNote error={error} />
      {state && (
        <>
          <MatchPanel match={job.match} />
          {job.fitReasoning && <p className="border-b border-line bg-sunk px-5 py-2.5 text-[13px] text-mut">{job.fitReasoning}</p>}
          <Tabs value={tab} onChange={setTab} tabs={[
            { value: 'resume', label: 'ATS Resume', icon: <FileText className="size-4" /> },
            { value: 'cover', label: 'Cover Letter', icon: <ScrollText className="size-4" /> },
            { value: 'email', label: 'Outreach Email', icon: <Mail className="size-4" /> },
          ]} />
          <div hidden={tab !== 'resume'}><ResumeTab jobId={jobId} state={state} reload={reload} /></div>
          <div hidden={tab !== 'cover'}><CoverLetterTab jobId={jobId} state={state} reload={reload} /></div>
          <div hidden={tab !== 'email'}><EmailTab jobId={jobId} state={state} reload={reload} smtp={smtp} /></div>
        </>
      )}
    </Drawer>
  );
}
