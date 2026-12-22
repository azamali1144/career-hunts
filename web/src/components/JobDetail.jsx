import { useEffect, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { Download, Wand2, ExternalLink, Clock, FileText, Mail, Send, Sparkles, ArrowRightLeft, CalendarClock, ScrollText } from 'lucide-react';
import { api } from '../lib/api.js';
import { Drawer, Button, StatusSelect, EmailPill, ResumeTag, FitTag, MatchMeter, EngineNote, SourceTag, HealthNote, Field, inputCls, textareaCls, ErrorNote, cx } from './ui.jsx';
import { fmtDateTime, isOverdue } from '../lib/format.js';
import { useToast } from '../lib/useToast.jsx';

const ICON = { ingested: Sparkles, resume_tailored: FileText, cover_letter: ScrollText, applied: Send, email_sent: Mail, status_change: ArrowRightLeft, follow_up: CalendarClock };

/** Application detail: status, follow-up, notes, saved artifacts and activity timeline. */
export function JobDetail({ jobId, onClose, onApply, onChanged }) {
  const [job, setJob] = useState(null);
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState(null);
  const toast = useToast();

  const load = () => api.job(jobId).then((j) => { setJob(j); setNotes(j.notes || ''); }).catch(setError);
  useEffect(() => { setJob(null); if (jobId) load(); }, [jobId]);

  const patch = async (p, msg) => {
    try { await api.updateApplication(jobId, p); await load(); onChanged?.(); if (msg) toast(msg); } catch (e) { toast(e.message, 'error'); }
  };

  const overdue = job && isOverdue(job.followUpDate, job.status);
  return (
    <Drawer
      open={Boolean(jobId)}
      onClose={onClose}
      width="max-w-4xl"
      title={job?.title || 'Role'}
      subtitle={job && <span className="flex flex-wrap items-center gap-2"><b className="font-semibold text-ink">{job.company}</b><ResumeTag value={job.matchedResume} /><FitTag value={job.fitScore} /><MatchMeter percent={job.matchPercent} matched={job.matchedSkills} missing={job.missingSkills} />{[job.location, [job.area, job.city, job.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</span>}
      footer={job && (
        <div className="flex flex-wrap gap-2">
          <Button variant="solid" onClick={() => onApply(job)}><Wand2 className="size-4" />Open Apply studio</Button>
          {job.jobUrl && <a href={job.jobUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-md border border-line bg-card px-3.5 text-sm font-medium hover:border-ink"><ExternalLink className="size-4" />Job posting</a>}
        </div>
      )}
    >
      <ErrorNote error={error} />
      {job && (
        <div className="space-y-6 p-5">
          <section className="flex flex-wrap items-end gap-4">
            <Field label="Status"><StatusSelect value={job.status} onChange={(v) => patch({ status: v })} /></Field>
            <Field label="Outreach"><span className="flex items-center gap-2"><EmailPill sent={job.emailSent} at={job.emailSentAt} noEmail={!job.contactEmail} onToggle={(v) => patch({ emailSent: v })} />{job.contactEmail && <a href={`mailto:${job.contactEmail}`} className="text-[13px] text-mut hover:text-ink">{job.contactEmail}</a>}</span></Field>
            <Field label="Follow-up reminder">
              <input type="date" value={job.followUpDate || ''} onChange={(e) => patch({ followUpDate: e.target.value || null })}
                className={cx(inputCls, 'h-9', overdue && 'border-orange-500 text-orange-600')} />
            </Field>
            {overdue && <span className="pb-2 text-[13px] font-medium text-orange-600">Follow-up overdue</span>}
          </section>

          <HealthNote health={job.health} company={job.company} />
          <p className="flex flex-wrap items-center gap-x-2 text-[13px]"><span className="text-mut">Source:</span><SourceTag source={job.source} url={job.jobUrl} long /><span className="text-mut">· ingested {new Date(job.ingestedAt).toLocaleDateString()}</span></p>

          {job.fitReasoning && <p className="rounded-lg border border-line bg-card p-3 text-[13.5px]"><span className="text-mut">Why it matched: </span>{job.fitReasoning}<EngineNote className="mt-1 block" fitEngine={job.fitEngine} keywordSource={job.keywordSource} /></p>}

          <section>
            <div className="mb-1.5 flex items-center justify-between">
              <h3 className="text-sm font-medium">Interview & follow-up notes</h3>
              <div className="flex gap-1 text-[12.5px]">
                <button className={cx('rounded px-2 py-0.5', !preview && 'bg-sunk')} onClick={() => setPreview(false)}>Write</button>
                <button className={cx('rounded px-2 py-0.5', preview && 'bg-sunk')} onClick={() => setPreview(true)}>Preview</button>
              </div>
            </div>
            {preview
              ? <div className="md min-h-40 rounded-md border border-line bg-card p-3 text-sm" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(notes || '_No notes yet._')) }} />
              : <textarea className={cx(textareaCls, 'min-h-40 w-full font-mono text-[13px]')} value={notes} placeholder={'Markdown supported.\n\n## Round 1\n- Interviewer: ...\n- Questions: ...'}
                  onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (job.notes || '') && patch({ notes }, 'Notes saved')} />}
          </section>

          <section>
            <h3 className="mb-1.5 text-sm font-medium">Saved artifacts</h3>
            {job.hasResume || job.hasCoverLetter || job.ownResume || job.ownCoverLetter ? (
              <div className="flex flex-wrap gap-2">
                {job.hasResume && <a href={api.fileUrl(job.id, 'resume.pdf')} download="Resume.pdf" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-card px-3 text-[13.5px] hover:border-ink"><Download className="size-4" />Tailored resume (PDF){job.atsAfter != null && <span className="text-mut">· ATS {job.atsBefore}→{job.atsAfter}%</span>}</a>}
                {job.hasResume && <a href={api.fileUrl(job.id, 'resume.docx')} download="Resume.docx" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-card px-3 text-[13.5px] hover:border-ink"><Download className="size-4" />DOCX</a>}
                {job.hasCoverLetter && <a href={api.fileUrl(job.id, 'cover-letter.pdf')} download="Cover letter.pdf" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-card px-3 text-[13.5px] hover:border-ink"><Download className="size-4" />Cover letter (PDF)</a>}
                {job.ownResume && <a href={`${api.attachmentUrl(job.id, 'resume.pdf')}?download=1`} title={job.ownResume} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-card px-3 text-[13.5px] hover:border-ink"><Download className="size-4" />My own resume</a>}
                {job.ownCoverLetter && <a href={`${api.attachmentUrl(job.id, 'cover-letter.pdf')}?download=1`} title={job.ownCoverLetter} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-card px-3 text-[13.5px] hover:border-ink"><Download className="size-4" />My own cover letter</a>}
              </div>
            ) : <p className="text-sm text-mut">Nothing generated yet. Use the Apply studio.</p>}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-medium">Activity timeline</h3>
            <ol className="relative space-y-3 border-l border-line pl-5">
              {job.timeline.map((t) => {
                const Icon = ICON[t.type] || Clock;
                return (
                  <li key={t.id} className="relative">
                    <span className="absolute -left-[29px] flex size-[18px] items-center justify-center rounded-full border border-line bg-card"><Icon className="size-3 text-mut" /></span>
                    <div className="text-sm">{t.message}</div>
                    <div className="text-[12px] text-mut">{fmtDateTime(t.at)}</div>
                  </li>
                );
              })}
            </ol>
          </section>

          {job.jobDescriptionRaw && (
            <details className="rounded-lg border border-line bg-card p-3 text-sm">
              <summary className="cursor-pointer font-medium">Job description</summary>
              <div className="mt-2 whitespace-pre-wrap text-[13.5px] text-mut">{job.jobDescriptionRaw}</div>
            </details>
          )}
        </div>
      )}
    </Drawer>
  );
}
