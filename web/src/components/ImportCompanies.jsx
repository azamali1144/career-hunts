import { useState } from 'react';
import { Upload, MapPin } from 'lucide-react';
import { api } from '../lib/api.js';
import { Button, Drawer, Field, inputCls, ErrorNote } from './ui.jsx';
import { NONE } from '../lib/location.js';

const real = (v) => (v && v !== NONE ? v : '');

function Summary({ s }) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-sunk/50 p-4 text-sm">
      <div>
        {s.dryRun ? 'This file has' : 'Imported'} <b>{s.rows}</b> rows: <b className="text-acc">{s.added} new</b> compan{s.added === 1 ? 'y' : 'ies'}, {s.alreadyListed} already listed{s.skipped ? `, ${s.skipped} without a name` : ''}.
        {s.filledBlanks ? ` ${s.filledBlanks} listed compan${s.filledBlanks === 1 ? 'y gets' : 'ies get'} missing details filled in.` : ''}
      </div>
      {s.byCity.length > 1 && (
        <div>
          <div className="mb-1 text-[12.5px] text-mut">New companies by city</div>
          <ul className="flex flex-wrap gap-1.5">
            {s.byCity.map((p) => <li key={p.place} className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-0.5 text-[12.5px]"><MapPin className="size-3 text-acc" aria-hidden />{p.place} <b>{p.count}</b></li>)}
          </ul>
        </div>
      )}
      {s.byPlace.length > 0 && (
        <div>
          <div className="mb-1 text-[12.5px] text-mut">New companies by area ({s.byPlace.length})</div>
          <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-auto">
            {s.byPlace.map((p) => <li key={p.place} className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-0.5 text-[12.5px]"><MapPin className="size-3 text-acc" aria-hidden />{p.place} <b>{p.count}</b></li>)}
          </ul>
        </div>
      )}
      {s.added > 0 && (
        <div className="text-[12.5px] text-mut">
          {s.withWebsite} have a website, {s.withCareers} a careers page{s.onLinkedIn ? `, ${s.onLinkedIn} only post jobs on LinkedIn (link kept, not synced)` : ''}.{s.nonIt ? ` ${s.nonIt} look non-IT by category and are left out of syncs.` : ''} Sync finds careers pages from the websites.
        </div>
      )}
      {s.samples.alreadyListed.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[12.5px] text-mut">Already listed (not added again)</summary>
          <ul className="mt-1 max-h-40 space-y-0.5 overflow-auto text-[12.5px]">
            {s.samples.alreadyListed.map((a, i) => <li key={i}>{a.name} <span className="text-mut">= {a.matched} · {a.place} · same {a.by}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Upload a company list (.csv / .xlsx) for one city or area. Preview first, then import. */
export function ImportCompanies({ loc, onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [place, setPlace] = useState(() => ({ country: real(loc?.country) || 'Pakistan', city: real(loc?.city), area: real(loc?.area) }));
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const set = (k) => (e) => { setPlace((p) => ({ ...p, [k]: e.target.value })); setPreview(null); };

  const send = async (dryRun) => {
    setBusy(dryRun ? 'preview' : 'import'); setError(null);
    try {
      const r = await api.importCompanies(file, { ...place, dryRun: dryRun ? '1' : '' });
      if (dryRun) setPreview(r); else { setResult(r); onDone(r); }
    } catch (e) { setError(e); } finally { setBusy(''); }
  };

  const footer = result
    ? <Button variant="solid" onClick={onClose}>Done</Button>
    : (
      <div className="flex gap-2">
        {preview
          ? <Button variant="solid" onClick={() => send(false)} busy={busy === 'import'} disabled={!preview.added}>Import {preview.added} compan{preview.added === 1 ? 'y' : 'ies'}</Button>
          : <Button variant="solid" onClick={() => send(true)} busy={busy === 'preview'} disabled={!file}>Preview</Button>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
      </div>
    );

  return (
    <Drawer open onClose={onClose} title="Import a company list" subtitle="One city or area at a time. Companies you already have are not added twice." width="max-w-lg" footer={footer}>
      <div className="space-y-4 p-5">
        <ErrorNote error={error} />
        {!result && (
          <>
            <Field label="File" hint="CSV or Excel with a header row. Recognised columns: Business Name (or Company), Website, Careers Page, Category, Address, Phone, Email, HR Email, and optionally Country, City, Area.">
              <input type="file" accept=".csv,.xlsx,.tsv,.txt" onChange={(e) => { setFile(e.target.files?.[0] || null); setPreview(null); }} className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-card file:px-3 file:py-1.5 file:text-sm" />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Country"><input className={inputCls} value={place.country} onChange={set('country')} /></Field>
              <Field label="City" hint="Optional"><input className={inputCls} value={place.city} onChange={set('city')} placeholder="From file" /></Field>
              <Field label="Area" hint="Optional"><input className={inputCls} value={place.area} onChange={set('area')} placeholder="From address" /></Field>
            </div>
            <p className="text-[12.5px] text-mut">Leave City empty when the file has a City column (the city sheets do). A City you type wins over the file, and other towns in the file become its areas (Taxila in a Rawalpindi list). Leave Area empty to use the file's Area column or read it from each address (F-7, Blue Area, DHA, Johar Town…); the rest go under "Other areas".</p>
          </>
        )}
        {(result || preview) && <Summary s={result || preview} />}
        {result && <p className="text-sm">Next: pick a city in the location switcher and press <b>Sync Now</b> to read the careers pages there and find matching roles.</p>}
        {!result && <p className="flex items-center gap-1.5 text-[12.5px] text-mut"><Upload className="size-3.5" aria-hidden />The file is read on the server and stored in the database only.</p>}
      </div>
    </Drawer>
  );
}
