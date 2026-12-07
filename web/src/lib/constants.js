export const STATUSES = ['Pending', 'Applied', 'Interviewing', 'Technical Test', 'Offer', 'Rejected', 'Ghosted'];

// Status colours: neutral, blue, amber, purple, emerald, muted red, gray.
export const STATUS_STYLE = {
  Pending: 'bg-sunk text-ink border-line',
  Applied: 'bg-blue-600/10 text-blue-700 border-blue-600/30 dark:text-blue-300',
  Interviewing: 'bg-amber-500/15 text-amber-800 border-amber-500/40 dark:text-amber-300',
  'Technical Test': 'bg-violet-600/10 text-violet-700 border-violet-600/30 dark:text-violet-300',
  Offer: 'bg-emerald-600/12 text-emerald-700 border-emerald-600/35 dark:text-emerald-300',
  Rejected: 'bg-red-700/10 text-red-800/80 border-red-700/25 dark:text-red-300/80',
  Ghosted: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/25',
};
export const STATUS_DOT = {
  Pending: 'bg-zinc-400', Applied: 'bg-blue-600', Interviewing: 'bg-amber-500', 'Technical Test': 'bg-violet-600',
  Offer: 'bg-emerald-600', Rejected: 'bg-red-700/70', Ghosted: 'bg-zinc-500',
};

export const RESUME_LABEL = { AI: 'AI/ML', SDE: 'Senior SDE', Both: 'Both' };
export const FITS = ['Strong', 'Good', 'Partial'];
export const WORK_MODES = [
  { value: 'On-site', label: 'Islamabad On-site' },
  { value: 'Hybrid', label: 'Hybrid' },
  { value: 'Remote', label: 'Remote' },
];
export const SORTS = [
  { value: 'newest', label: 'Newest ingested' },
  { value: 'match', label: 'Match % (high → low)' },
  { value: 'match_asc', label: 'Match % (low → high)' },
  { value: 'fit', label: 'Best fit (Strong → Partial)' },
  { value: 'company', label: 'Company (A–Z)' },
  { value: 'status', label: 'Application status' },
];
