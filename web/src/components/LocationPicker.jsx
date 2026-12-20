import { useEffect, useRef, useState } from 'react';
import { MapPin, ChevronDown, ChevronRight, Check } from 'lucide-react';
import { cx, inputCls } from './ui.jsx';
import { NONE, locLabel, findNode, withOpenings } from '../lib/location.js';

const same = (a = {}, b = {}) => ['country', 'city', 'area'].every((k) => (a[k] || '') === (b[k] || ''));

function Row({ depth, name, node, sel, value, onPick, expanded, onToggle }) {
  const on = same(sel, value);
  return (
    <div className={cx('flex items-center rounded-md hover:bg-sunk', on && 'bg-sunk')} style={{ paddingLeft: depth * 16 }}>
      {onToggle ? (
        <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} areas of ${name}`} className="flex size-7 shrink-0 items-center justify-center rounded text-mut hover:text-ink">
          <ChevronRight className={cx('size-3.5 transition-transform', expanded && 'rotate-90')} aria-hidden />
        </button>
      ) : <span className="w-7 shrink-0" />}
      <button
        type="button"
        onClick={() => onPick(value)}
        aria-current={on ? 'true' : undefined}
        className={cx('flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2 text-left text-[13.5px]', on && 'font-medium')}
      >
        <span className={cx('flex-1 truncate', depth === 0 && 'font-medium')}>{name}</span>
        {on && <Check className="size-3.5 shrink-0 text-acc" aria-hidden />}
        <span className="shrink-0 text-[12px] text-mut tabular-nums">
          {node.companies} co · {node.jobs} role{node.jobs === 1 ? '' : 's'}
          {node.newJobs ? <b className="ml-1 text-acc">+{node.newJobs}</b> : null}
        </span>
      </button>
    </div>
  );
}

const EMPTY_KEY = 'ch-location-show-empty';
const cityKey = (country, city) => `${country ?? NONE}|${city ?? NONE}`;

/** Country > city > area switcher with counts. The choice filters every view. */
export function LocationPicker({ tree: fullTree, sel, setSel }) {
  const [open, setOpen] = useState(false);
  // Off by default: only places with at least one open role are listed.
  const [showEmpty, setShowEmpty] = useState(() => localStorage.getItem(EMPTY_KEY) === '1');
  useEffect(() => { localStorage.setItem(EMPTY_KEY, showEmpty ? '1' : '0'); }, [showEmpty]);
  const tree = showEmpty ? fullTree : withOpenings(fullTree, sel);
  const [find, setFind] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    // Open with the selected city's areas showing.
    if (sel.city) setExpanded((e) => new Set([...e, cityKey(sel.country, sel.city)]));
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const pick = (v) => { setSel(v); setOpen(false); setFind(''); };
  const toggle = (k) => setExpanded((e) => { const n = new Set(e); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const node = findNode(fullTree, sel);
  const crumbs = [sel.country, sel.city, sel.area].filter(Boolean);
  const q = find.trim().toLowerCase();
  const hit = (v) => !q || String(v || '').toLowerCase().includes(q);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className="inline-flex h-8 max-w-[360px] items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-[13.5px] hover:border-ink"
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
        <div className="absolute left-0 z-40 mt-1 w-[min(440px,92vw)] rounded-lg border border-line bg-card p-1.5 shadow-lg" role="dialog" aria-label={`Location: ${locLabel(sel)}`}>
          {!tree ? <div className="p-3 text-sm text-mut">Loading…</div> : (
            <>
              <input
                autoFocus
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Find a city or area (e.g. Blue Area, DHA, Clifton)"
                aria-label="Find a city or area"
                className={cx(inputCls, 'mb-1 h-8 w-full text-[13px]')}
              />
              <div className="max-h-[60vh] overflow-auto">
                {!q && <Row depth={0} name="All locations" node={tree} sel={sel} value={{}} onPick={pick} />}
                {tree.countries.map((co) => {
                  const cv = co.country ?? NONE;
                  const cities = co.cities.filter((ci) => hit(ci.city) || hit(co.country) || ci.areas.some((a) => hit(a.area)));
                  if (!cities.length) return null;
                  return (
                    <div key={cv}>
                      <Row depth={0} name={co.country || 'No country'} node={co} sel={sel} value={{ country: cv }} onPick={pick} />
                      {cities.map((ci) => {
                        const tv = ci.city ?? NONE;
                        const k = cityKey(co.country, ci.city);
                        const hasAreas = ci.areas.length > 1 || Boolean(ci.areas[0]?.area);
                        const areas = q && !hit(ci.city) && !hit(co.country) ? ci.areas.filter((a) => hit(a.area)) : ci.areas;
                        const show = hasAreas && (expanded.has(k) || Boolean(q));
                        return (
                          <div key={tv}>
                            <Row depth={1} name={ci.city || 'Unknown city'} node={ci} sel={sel} value={{ country: cv, city: tv }} onPick={pick} expanded={show} onToggle={hasAreas ? () => toggle(k) : null} />
                            {show && areas.map((a) => (
                              <Row key={a.area ?? NONE} depth={2} name={a.area || 'Other areas'} node={a} sel={sel} value={{ country: cv, city: tv, area: a.area ?? NONE }} onPick={pick} />
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <label className="flex items-center gap-2 border-t border-line px-2 pt-2 text-[12.5px]">
            <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} className="size-4 accent-acc" />
            Show places with no open roles
          </label>
          <p className="px-2 pt-1 pb-1 text-[12px] text-mut">To add a city, area or country, import its company list under Companies → Import list.</p>
        </div>
      )}
    </div>
  );
}

/** The places one level below the selection (cities of a country, areas of a city), as clickable cards. */
export function PlaceStrip({ tree: fullTree, sel, setSel, minItems = 1, openingsOnly = false }) {
  const tree = openingsOnly ? withOpenings(fullTree, sel) : fullTree;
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
          <div className="text-[12px] text-mut tabular-nums">
            {it.n.onLinkedIn ? `${it.n.onLinkedIn} hire on LinkedIn` : ' '}
          </div>
        </button>
      ))}
    </div>
  );
}
