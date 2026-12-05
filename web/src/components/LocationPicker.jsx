import { useEffect, useRef, useState } from 'react';
import { MapPin, ChevronDown, Check } from 'lucide-react';
import { cx } from './ui.jsx';
import { NONE, locLabel, findNode } from '../lib/location.js';

const same = (a = {}, b = {}) => ['country', 'city', 'area'].every((k) => (a[k] || '') === (b[k] || ''));

function Row({ depth, name, node, sel, value, onPick }) {
  const on = same(sel, value);
  return (
    <button
      type="button"
      onClick={() => onPick(value)}
      aria-current={on ? 'true' : undefined}
      className={cx('flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-[13.5px] hover:bg-sunk', on && 'bg-sunk font-medium')}
      style={{ paddingLeft: 8 + depth * 16 }}
    >
      <Check className={cx('size-3.5 shrink-0', on ? 'text-acc' : 'invisible')} aria-hidden />
      <span className={cx('flex-1 truncate', depth === 0 && 'font-medium')}>{name}</span>
      <span className="shrink-0 text-[12px] text-mut tabular-nums">
        {node.companies} co · {node.jobs} role{node.jobs === 1 ? '' : 's'}
        {node.newJobs ? <b className="ml-1 text-acc">+{node.newJobs}</b> : null}
      </span>
    </button>
  );
}

/** Country > city > area switcher with counts. The choice filters every view. */
export function LocationPicker({ tree, sel, setSel }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const pick = (v) => { setSel(v); setOpen(false); };
  const node = findNode(tree, sel);
  const crumbs = [sel.country, sel.city, sel.area].filter(Boolean);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className="inline-flex h-8 max-w-[320px] items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-[13.5px] hover:border-ink"
        title="Choose a country, city or area"
      >
        <MapPin className="size-4 shrink-0 text-acc" aria-hidden />
        <span className="truncate">
          {crumbs.length
            ? crumbs.map((c, i) => <span key={i} className={cx(i < crumbs.length - 1 && 'text-mut')}>{i > 0 && <span className="mx-1 text-mut">›</span>}{c === NONE ? 'Other' : c}</span>)
            : 'All locations'}
        </span>
        {node && <span className="shrink-0 text-[12px] text-mut tabular-nums">{node.companies}</span>}
        <ChevronDown className="size-3.5 shrink-0 text-mut" aria-hidden />
      </button>
      {open && (
        <div className="absolute left-0 z-40 mt-1 w-[min(420px,90vw)] rounded-lg border border-line bg-card p-1.5 shadow-lg" role="menu" aria-label={`Location: ${locLabel(sel)}`}>
          {!tree ? <div className="p-3 text-sm text-mut">Loading…</div> : (
            <div className="max-h-[60vh] overflow-auto">
              <Row depth={0} name="All locations" node={tree} sel={sel} value={{}} onPick={pick} />
              {tree.countries.map((co) => {
                const cv = co.country ?? NONE;
                return (
                  <div key={cv}>
                    <Row depth={0} name={co.country || 'No country'} node={co} sel={sel} value={{ country: cv }} onPick={pick} />
                    {co.cities.map((ci) => {
                      const tv = ci.city ?? NONE;
                      return (
                        <div key={tv}>
                          <Row depth={1} name={ci.city || 'Unknown city'} node={ci} sel={sel} value={{ country: cv, city: tv }} onPick={pick} />
                          {(ci.areas.length > 1 || ci.areas[0]?.area) && ci.areas.map((a) => (
                            <Row key={a.area ?? NONE} depth={2} name={a.area || 'Other areas'} node={a} sel={sel} value={{ country: cv, city: tv, area: a.area ?? NONE }} onPick={pick} />
                          ))}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
          <p className="border-t border-line px-2 pt-2 pb-1 text-[12px] text-mut">To add a city or area, import its company list under Companies → Import list.</p>
        </div>
      )}
    </div>
  );
}

/** The places one level below the selection (cities of a country, areas of a city), as clickable cards. */
export function PlaceStrip({ tree, sel, setSel, minItems = 1 }) {
  const node = findNode(tree, sel);
  if (!node || sel.area) return null;
  let items;
  if (!sel.country) items = node.countries.map((c) => ({ name: c.country || 'No country', n: c, v: { country: c.country ?? NONE } }));
  else if (!sel.city) items = node.cities.map((c) => ({ name: c.city || 'Unknown city', n: c, v: { ...sel, city: c.city ?? NONE } }));
  else items = node.areas.map((a) => ({ name: a.area || 'Other areas', n: a, v: { ...sel, area: a.area ?? NONE } }));
  // At the top level with one country, show its cities instead.
  if (!sel.country && items.length === 1 && node.countries[0]) {
    const co = node.countries[0];
    items = co.cities.map((c) => ({ name: c.city || 'Unknown city', n: c, v: { country: co.country ?? NONE, city: c.city ?? NONE } }));
  }
  if (items.length < minItems) return null;
  return (
    <div className="flex gap-2 overflow-x-auto pb-1" role="list" aria-label="Places">
      {items.map((it) => (
        <button
          key={JSON.stringify(it.v)}
          role="listitem"
          onClick={() => setSel(it.v)}
          className="min-w-[150px] shrink-0 rounded-lg border border-line bg-card px-3 py-2 text-left hover:border-ink"
          title={`Show ${it.name}`}
        >
          <div className="flex items-center gap-1 text-[13.5px] font-medium"><MapPin className="size-3.5 text-acc" aria-hidden />{it.name}</div>
          <div className="mt-0.5 text-[12px] text-mut tabular-nums">
            {it.n.companies} compan{it.n.companies === 1 ? 'y' : 'ies'} · {it.n.withCareers} careers page{it.n.withCareers === 1 ? '' : 's'}
          </div>
          <div className="text-[12px] tabular-nums">
            {it.n.jobs} role{it.n.jobs === 1 ? '' : 's'}{it.n.newJobs ? <b className="ml-1 text-acc">+{it.n.newJobs} new</b> : null}
            {it.n.unsynced ? <span className="ml-1 text-mut">· {it.n.unsynced} not synced yet</span> : null}
          </div>
        </button>
      ))}
    </div>
  );
}
