import { Fragment, useEffect, useMemo, useState } from 'react';
import { Plus, Upload, Pencil, RefreshCw, ExternalLink, Lock, LockOpen, Search, ShieldCheck, AlertTriangle, MapPin } from 'lucide-react';
import { PlaceStrip } from './LocationPicker.jsx';
import { ImportCompanies } from './ImportCompanies.jsx';
import { groupRows } from './JobTable.jsx';
import { NONE, locParams, locLabel, groupKey } from '../lib/location.js';
import { api } from '../lib/api.js';
import { Button, Drawer, Field, inputCls, Pill, ErrorNote, Empty, cx } from './ui.jsx';
import { relTime } from '../lib/format.js';
import { useToast } from '../lib/useToast.jsx';

const STATUS = {
  active: { label: 'Active roles', cls: 'border-acc/40 bg-acc/10 text-acc' },
  no_roles: { label: 'No matching roles', cls: 'border-line text-mut' },
  error: { label: 'Fetch error', cls: 'border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300' },
};

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'no_roles', label: 'No roles' },
  { value: 'error', label: 'Errors' },
  { value: 'unchecked', label: 'Not checked' },
];

const PAGE = 250;
const SOCIAL = /^https?:\/\/([a-z0-9-]+\.)*(linkedin\.com|facebook\.com|fb\.com|instagram\.com|indeed\.com|rozee\.pk|glassdoor\.com|mustakbil\.com|google\.com|forms\.gle|twitter\.com|x\.com)(\/|$)/i;
const SITE_NAME = { linkedin: 'LinkedIn', facebook: 'Facebook', fb: 'Facebook', instagram: 'Instagram', indeed: 'Indeed', rozee: 'Rozee.pk', glassdoor: 'Glassdoor', mustakbil: 'Mustakbil', google: 'a Google Form', forms: 'a Google Form', twitter: 'X', x: 'X' };
const hostName = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

const real = (v) => (v && v !== NONE ? v : '');

function CompanyForm({ company, loc, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ name: '', website: '', careersUrl: '', hrEmail: '', primaryEmail: '', emailVerified: false, category: '', address: '', country: real(loc?.country) || 'Pakistan', city: real(loc?.city), area: real(loc?.area), ...(company || {}) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const save = async () => {
    setBusy(true); setError(null);
    const body = { name: f.name, website: f.website || null, careersUrl: f.careersUrl || null, hrEmail: f.hrEmail || null, primaryEmail: f.primaryEmail || null, emailVerified: f.emailVerified, category: f.category || null, address: f.address || null, country: f.country || null, city: f.city || null, area: f.area || null };
    try { company?.id ? await api.updateCompany(company.id, body) : await api.addCompany(body); onSaved(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Drawer open onClose={onClose} title={company?.id ? `Edit ${company.name}` : 'Add company'} width="max-w-lg"
      footer={<div className="flex gap-2"><Button variant="solid" onClick={save} busy={busy} disabled={!f.name.trim()}>Save</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>}>
      <div className="space-y-4 p-5">
        <ErrorNote error={error} />
        <Field label="Company name"><input className={inputCls} value={f.name} onChange={set('name')} /></Field>
        <Field label="Website"><input className={inputCls} value={f.website || ''} onChange={set('website')} placeholder="https://" /></Field>
        <Field label="Careers page URL" hint="Workable, JazzHR, Greenhouse, Lever, Pinpoint and Frappe portals are read through their APIs."><input className={inputCls} value={f.careersUrl || ''} onChange={set('careersUrl')} placeholder="https://company.com/careers" /></Field>
        <Field label="HR / hiring email" hint="Only use an address the company publishes."><input className={inputCls} value={f.hrEmail || ''} onChange={set('hrEmail')} /></Field>
        <Field label="Primary email"><input className={inputCls} value={f.primaryEmail || ''} onChange={set('primaryEmail')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.emailVerified} onChange={set('emailVerified')} className="size-4 accent-[#ff4f00]" />Primary email is published on the company's site</label>
        <Field label="Category"><input className={inputCls} value={f.category || ''} onChange={set('category')} /></Field>
        <Field label="Address"><input className={inputCls} value={f.address || ''} onChange={set('address')} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Country"><input className={inputCls} value={f.country || ''} onChange={set('country')} /></Field>
          <Field label="City"><input className={inputCls} value={f.city || ''} onChange={set('city')} placeholder="Islamabad" /></Field>
          <Field label="Area"><input className={inputCls} value={f.area || ''} onChange={set('area')} placeholder="Gulberg" /></Field>
        </div>
      </div>
    </Drawer>
  );
}

export function CompaniesView({ loc, setLoc, tree, bump, reloadKey, onFilterJobs, syncing }) {
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [careersOnly, setCareersOnly] = useState(true);
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState(null);
  const toast = useToast();
  const where = locParams(loc);
  const groups = useMemo(() => groupRows(rows, loc?.area ? null : (c) => groupKey(loc, c)), [rows, loc]);

  const load = () => Promise.all([api.companies({ q, status, careers: careersOnly ? 'yes' : undefined, ...where }), api.companyStats(where)])
    .then(([r, s]) => { setRows(r); setStats(s); setError(null); }).catch(setError);
  useEffect(() => { const t = setTimeout(load, q ? 200 : 0); return () => clearTimeout(t); }, [q, status, careersOnly, reloadKey, loc]);
  useEffect(() => setLimit(PAGE), [q, status, careersOnly, loc]);
  let budget = limit; // rows still to render; long lists show PAGE at a time

  const scrape = async (c) => {
    try { await api.scrapeCompany(c.id); toast(`Syncing ${c.name}…`); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <h2 className="text-xl font-medium">Companies in {locLabel(loc)}</h2>
        {stats && <span className="text-sm text-mut">{stats.total} companies · {stats.withCareers} careers pages{stats.onLinkedIn ? ` · ${stats.onLinkedIn} hire on LinkedIn` : ''} · <b className="text-acc">{stats.active}</b> with matching roles · {stats.noRoles} without · {stats.error} errors</span>}
      </div>
      <PlaceStrip tree={tree} sel={loc} setSel={setLoc} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex min-w-[220px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-mut" aria-hidden />
          <input className={cx(inputCls, 'h-9 w-full pl-8')} placeholder="Search name, site, category, note" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search companies" />
        </label>
        <div className="inline-flex overflow-hidden rounded-md border border-line bg-card" role="group" aria-label="Scrape status">
          {FILTERS.map((x) => <button key={x.value} onClick={() => setStatus(x.value)} aria-pressed={status === x.value} className={cx('h-9 px-3 text-[13.5px]', status === x.value ? 'bg-ink text-bg' : 'hover:bg-sunk')}>{x.label}</button>)}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={careersOnly} onChange={(e) => setCareersOnly(e.target.checked)} className="size-4 accent-[#ff4f00]" />With careers page</label>
        <Button onClick={() => setImporting(true)}><Upload className="size-4" />Import list</Button>
        <Button variant="solid" onClick={() => setEdit({})}><Plus className="size-4" />Add company</Button>
      </div>
      <ErrorNote error={error} />
      <div className="overflow-x-auto rounded-lg border border-line bg-card">
        {!rows.length ? <Empty>No companies match.</Empty> : (
          <table className="w-full text-[14px]">
            <thead><tr className="border-b border-line text-left text-[12.5px] text-mut">
              <th className="px-3 py-2.5 font-medium">Company</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5 font-medium">Careers page health</th><th className="px-3 py-2.5 font-medium">Emails</th><th className="px-3 py-2.5 font-medium">Last scraped</th><th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {groups.map((g) => {
              if (budget <= 0) return null;
              const shown = g.rows.slice(0, budget);
              budget -= shown.length;
              return (
              <Fragment key={g.key ?? 'all'}>
              {g.key && (
                <tr className="border-b border-line bg-sunk/70">
                  <th colSpan={6} scope="rowgroup" className="px-3 py-2 text-left text-[13px] font-medium">
                    <MapPin className="mr-1 inline size-3.5 align-[-2px] text-acc" aria-hidden />{g.key}
                    <span className="ml-2 font-normal text-mut">{g.rows.length} compan{g.rows.length === 1 ? 'y' : 'ies'} · {g.rows.reduce((n, c) => n + c.jobCount, 0)} roles</span>
                  </th>
                </tr>
              )}
              {shown.map((c) => {
                const st = STATUS[c.scrapeStatus];
                return (
                  <tr key={c.id} className="border-b border-line align-top last:border-0 hover:bg-sunk/60">
                    <td className="max-w-[300px] px-3 py-3">
                      <div className="font-semibold">{c.name}</div>
                      <div className="flex flex-wrap gap-x-3 text-[12.5px] text-mut">
                        {c.website && <a href={c.website} target="_blank" rel="noreferrer" className="underline">{hostName(c.website)}</a>}
                        {c.category && <span>{c.category}</span>}
                      </div>
                    </td>
                    <td className="max-w-[280px] px-3 py-3">
                      {st ? <Pill className={st.cls}>{st.label}</Pill> : c.careersUrl && SOCIAL.test(c.careersUrl) ? <Pill className="border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300" title="Jobs are posted on LinkedIn or social media, which a sync can't read">Hires on LinkedIn</Pill> : <Pill className="border-dashed border-line text-mut" title={c.relevance === 'Non-IT' ? 'Category looks non-IT, so syncs skip it' : undefined}>{c.relevance === 'Non-IT' ? 'Non-IT, skipped' : c.lastScrapedAt || (!c.careersUrl && c.careersCheckedAt) ? 'No careers page' : 'Not checked'}</Pill>}
                      {c.jobCount > 0 && <button onClick={() => onFilterJobs(c)} className="ml-2 text-[12.5px] underline">{c.jobCount} role{c.jobCount > 1 ? 's' : ''}{c.newCount ? ` (${c.newCount} new)` : ''}</button>}
                      {c.statusNote && !/^Jobs are posted on LinkedIn/.test(c.statusNote) && <div className="mt-1 text-[12.5px] text-mut">{c.statusNote}</div>}
                    </td>
                    <td className="px-3 py-3 text-[13px]">
                      {c.careersUrl && SOCIAL.test(c.careersUrl) ? (
                        <>
                          <a href={c.careersUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">Jobs on {SITE_NAME[hostName(c.careersUrl).split('.').slice(-2)[0]] || hostName(c.careersUrl)}<ExternalLink className="size-3 shrink-0" /></a>
                          <div className="mt-1 text-[12px] text-mut">Not synced: open the link to check</div>
                        </>
                      ) : c.careersUrl ? (
                        <>
                          <a href={c.careersUrl} target="_blank" rel="noreferrer" className="inline-flex max-w-[240px] items-center gap-1 truncate underline">{c.careersUrl.replace(/^https?:\/\/(www\.)?/, '')}<ExternalLink className="size-3 shrink-0" /></a>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-[12px] text-mut">
                            {c.httpStatus != null && <span className={cx(c.httpStatus >= 400 && 'text-amber-700')}>HTTP {c.httpStatus || 'n/a'}</span>}
                            {c.sslOk === true && <span className="inline-flex items-center gap-0.5"><Lock className="size-3" />SSL ok</span>}
                            {c.sslOk === false && <span className="inline-flex items-center gap-0.5 text-amber-700"><LockOpen className="size-3" />SSL error</span>}
                            {c.atsType && <span>· {c.atsType}</span>}
                          </div>
                        </>
                      ) : <span className="text-mut">None</span>}
                    </td>
                    <td className="px-3 py-3 text-[13px]">
                      {c.hrEmail && <div className="flex items-center gap-1"><ShieldCheck className="size-3.5 text-emerald-600" />{c.hrEmail}<span className="text-[11.5px] text-mut">HR</span></div>}
                      {c.primaryEmail && <div className="flex items-center gap-1">{c.emailVerified ? <ShieldCheck className="size-3.5 text-emerald-600" /> : <AlertTriangle className="size-3.5 text-amber-600" />}{c.primaryEmail}</div>}
                      {!c.hrEmail && !c.primaryEmail && <span className="text-mut">—</span>}
                    </td>
                    <td className="px-3 py-3 text-[13px] whitespace-nowrap text-mut">{relTime(c.lastScrapedAt)}</td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => setEdit(c)} aria-label={`Edit ${c.name}`}><Pencil className="size-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => scrape(c)} disabled={!(c.careersUrl || c.website) || syncing} aria-label={`Sync ${c.name} now`} title={c.careersUrl ? 'Sync this careers page now' : 'Look for a careers page on the website now'}><RefreshCw className="size-4" /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              </Fragment>
              );
              })}
            </tbody>
          </table>
        )}
      </div>
      {rows.length > limit && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <span className="text-mut">Showing {limit} of {rows.length}</span>
          <Button size="sm" onClick={() => setLimit((l) => l + PAGE * 2)}>Show {Math.min(PAGE * 2, rows.length - limit)} more</Button>
          <Button size="sm" variant="ghost" onClick={() => setLimit(rows.length)}>Show all</Button>
        </div>
      )}
      {importing && (
        <ImportCompanies
          loc={loc}
          onClose={() => setImporting(false)}
          onDone={(r) => {
            toast(`Imported ${r.added} compan${r.added === 1 ? 'y' : 'ies'}`);
            // Show what was just added: its city, all companies (most have no careers page yet).
            // Jump to the imported city (or its country when the file held several cities).
            const [city, country = r.location.country] = r.byCity.length === 1 ? r.byCity[0].place.split(', ') : [];
            if (r.added && city) setLoc({ country, city, ...(r.location.area ? { area: r.location.area } : {}) });
            else if (r.added) setLoc({ country: r.location.country });
            setCareersOnly(false);
            bump?.();
          }}
        />
      )}
      {edit && <CompanyForm company={edit} loc={loc} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast('Saved'); load(); bump?.(); }} />}
    </div>
  );
}
