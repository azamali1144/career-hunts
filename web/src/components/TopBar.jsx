import { RefreshCw, Settings, Sun, Moon, Monitor } from 'lucide-react';
import { Button, cx } from './ui.jsx';
import { LocationPicker } from './LocationPicker.jsx';
import { locLabel } from '../lib/location.js';

const VIEWS = [
  { value: 'feed', label: 'Job Feed' },
  { value: 'tracker', label: 'Application Tracker' },
  { value: 'companies', label: 'Companies' },
];

const THEME_NEXT = { system: 'light', light: 'dark', dark: 'system' };
const THEME_ICON = { system: Monitor, light: Sun, dark: Moon };

export function TopBar({ view, setView, onSync, syncing, progress, onSettings, theme, setTheme, companyCount, tree, loc, setLoc }) {
  const ThemeIcon = THEME_ICON[theme];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="text-[17px] font-semibold tracking-tight">Career Hunts</span>
          <LocationPicker tree={tree} sel={loc} setSel={setLoc} />
        </div>
        <nav className="order-3 flex w-full overflow-x-auto rounded-md border border-line bg-sunk p-0.5 sm:order-none sm:w-auto" aria-label="Views">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              onClick={() => setView(v.value)}
              aria-current={view === v.value ? 'page' : undefined}
              className={cx('h-8 flex-1 rounded-[5px] px-3 text-[13.5px] font-medium whitespace-nowrap sm:flex-none', view === v.value ? 'bg-ink text-bg' : 'text-mut hover:text-ink')}
            >
              {v.label}{v.value === 'companies' && companyCount ? <span className="ml-1 opacity-60">{companyCount}</span> : null}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="accent" onClick={onSync} aria-label={`Sync careers pages in ${locLabel(loc)} now`} title={`Sync careers pages in ${locLabel(loc)}`}>
            <RefreshCw className={cx('size-4', syncing && 'animate-spin')} />
            {syncing ? `Syncing ${progress}` : 'Sync Now'}
          </Button>
          <Button variant="ghost" size="icon" onClick={() => setTheme(THEME_NEXT[theme])} aria-label={`Theme: ${theme}`} title={`Theme: ${theme}`}>
            <ThemeIcon className="size-[18px]" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onSettings} aria-label="Settings"><Settings className="size-[18px]" /></Button>
        </div>
      </div>
    </header>
  );
}
