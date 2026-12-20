import { useEffect, useState } from 'react';
import { EyeOff, Globe, Building2, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { Button, Drawer, ErrorNote, Empty } from './ui.jsx';
import { useToast } from '../lib/useToast.jsx';

const PLURAL = { company: 'companies', entry: 'entries', role: 'roles' };
const plural = (n, word) => `${n} ${n === 1 ? word : PLURAL[word] || `${word}s`}`;

/**
 * The company exclusion list: companies whose jobs you never want to see. Each line you add is a
 * company name or a website. Names cover every listing that starts with them ("Securiti" also hides
 * "Securiti AI"); a website covers every company on that domain. Nothing is deleted.
 */
export function ExclusionsDrawer({ open, onClose, onChanged }) {
  const [rows, setRows] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const toast = useToast();

  const load = () => api.exclusions().then((r) => { setRows(r); setError(null); }).catch(setError);
  useEffect(() => { if (open) load(); }, [open]);

  const add = async () => {
    setBusy('add');
    try {
      const r = await api.addExclusions({ text });
      toast(r.added ? `Excluded ${plural(r.added, 'company')}${r.duplicates ? ` (${r.duplicates} already on the list)` : ''}` : 'Already on the list');
      setText('');
      await load();
      onChanged?.();
    } catch (e) { setError(e); } finally { setBusy(''); }
  };

  const remove = async (row) => {
    setBusy(`del-${row.id}`);
    try {
      await api.removeExclusion(row.id);
      setRows((xs) => xs.filter((x) => x.id !== row.id));
      toast(`${row.label} is back in the feed`);
      onChanged?.();
    } catch (e) { setError(e); } finally { setBusy(''); }
  };

  const hiddenJobs = rows?.reduce((n, r) => n + r.jobs, 0) ?? 0;
  const hiddenCompanies = rows?.reduce((n, r) => n + r.companies, 0) ?? 0;

  return (
    <Drawer open={open} onClose={onClose} width="max-w-2xl" title="Excluded companies"
      subtitle={rows ? `${plural(rows.length, 'entry')} hiding ${plural(hiddenCompanies, 'company')} and ${plural(hiddenJobs, 'role')}` : 'Companies whose jobs you never want to see'}>
      <div className="space-y-4 p-5">
        <ErrorNote error={error} />
        <section className="rounded-xl border border-line bg-card p-5">
          <label htmlFor="excl-text" className="text-[14px] font-semibold">Add companies</label>
          <p className="mt-0.5 mb-3 text-[12.5px] text-mut">One per line: a company name (e.g. <i>Securiti</i>, which also hides <i>Securiti AI</i>) or a website (e.g. <i>10pearls.com</i>, which hides every company on that site). Their jobs leave the feed, the counts and syncs. Nothing is deleted; remove an entry to bring them back.</p>
          <textarea id="excl-text" value={text} onChange={(e) => setText(e.target.value)} rows={5}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && text.trim()) add(); }}
            placeholder={'Securiti\n10pearls.com\nSystems Limited'}
            className="w-full rounded-md border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-mut" />
          <div className="mt-2 flex justify-end"><Button variant="solid" onClick={add} busy={busy === 'add'} disabled={!text.trim()}><EyeOff className="size-4" />Exclude</Button></div>
        </section>

        <section className="overflow-hidden rounded-xl border border-line bg-card">
          {rows && !rows.length && <Empty>No companies excluded yet. Add some above, or press the hide button on a job row.</Empty>}
          <ul className="divide-y divide-line">
            {rows?.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                {r.domain && !r.nameKey ? <Globe className="mt-0.5 size-4 shrink-0 text-mut" aria-hidden /> : <Building2 className="mt-0.5 size-4 shrink-0 text-mut" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-medium">{r.label}{r.domain && r.nameKey && <span className="ml-2 text-[12px] font-normal text-mut">and {r.domain}</span>}</div>
                  <div className="mt-0.5 text-[12.5px] text-mut">
                    {r.companies ? `Hides ${plural(r.companies, 'company')}, ${plural(r.jobs, 'role')}` : 'No company matches yet; it will hide any that gets imported'}
                    {r.names?.length > 0 && r.companies > 0 && <>: {r.names.join(', ')}{r.companies > r.names.length ? ` and ${r.companies - r.names.length} more` : ''}</>}
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={() => remove(r)} busy={busy === `del-${r.id}`} title="Show this company again"><X className="size-4" />Remove</Button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Drawer>
  );
}
