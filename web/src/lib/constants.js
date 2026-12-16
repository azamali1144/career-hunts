/** The application pipeline. Keep in step with server/src/db/schema.js. */
export const PIPELINE_STATUSES = ['Pending', 'Applied', 'Interviewing', 'Technical Test', 'Offer', 'Rejected', 'Ghosted'];
/** Your own labels for a job you haven't applied to. */
export const MY_STATUSES = ['Shortlisted', 'Hold', 'Skip', 'Unable to apply', 'Ignore', 'Irrelevant', 'Expired'];
export const STATUSES = [...PIPELINE_STATUSES, ...MY_STATUSES];
/** Hidden from the feed (and its counts) unless you filter for them. */
export const SET_ASIDE_STATUSES = ['Skip', 'Unable to apply', 'Ignore', 'Irrelevant', 'Expired'];
/** Applied (or further along); Pending and your own labels are not. */
export const hasApplied = (status) => !['Pending', ...MY_STATUSES].includes(status || 'Pending');

// Status colours: neutral, blue, amber, purple, emerald, muted red, gray;
// your labels: lime, cyan, orange, fuchsia, dark slate, pink, brown.
export const STATUS_STYLE = {
  Pending: 'bg-sunk text-ink border-line',
  Applied: 'bg-blue-600/10 text-blue-700 border-blue-600/30 dark:text-blue-300',
  Interviewing: 'bg-amber-500/15 text-amber-800 border-amber-500/40 dark:text-amber-300',
  'Technical Test': 'bg-violet-600/10 text-violet-700 border-violet-600/30 dark:text-violet-300',
  Offer: 'bg-emerald-600/12 text-emerald-700 border-emerald-600/35 dark:text-emerald-300',
  Rejected: 'bg-red-700/10 text-red-800/80 border-red-700/25 dark:text-red-300/80',
  Ghosted: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/25',
  Shortlisted: 'bg-lime-600/12 text-lime-800 border-lime-600/35 dark:text-lime-300',
  Hold: 'bg-cyan-600/10 text-cyan-800 border-cyan-600/30 dark:text-cyan-300',
  Skip: 'bg-orange-600/10 text-orange-800 border-orange-600/30 dark:text-orange-300',
  'Unable to apply': 'bg-fuchsia-600/10 text-fuchsia-800 border-fuchsia-600/30 dark:text-fuchsia-300',
  Ignore: 'bg-slate-700/10 text-slate-700 border-slate-700/30 dark:bg-slate-400/10 dark:text-slate-300 dark:border-slate-400/30',
  Irrelevant: 'bg-pink-600/10 text-pink-800 border-pink-600/30 dark:text-pink-300',
  Expired: 'bg-yellow-700/10 text-yellow-800 border-yellow-700/30 dark:text-yellow-300',
};
export const STATUS_DOT = {
  Pending: 'bg-zinc-400', Applied: 'bg-blue-600', Interviewing: 'bg-amber-500', 'Technical Test': 'bg-violet-600',
  Offer: 'bg-emerald-600', Rejected: 'bg-red-700/70', Ghosted: 'bg-zinc-500',
  Shortlisted: 'bg-lime-600', Hold: 'bg-cyan-600', Skip: 'bg-orange-600', 'Unable to apply': 'bg-fuchsia-600', Ignore: 'bg-slate-700 dark:bg-slate-400', Irrelevant: 'bg-pink-600', Expired: 'bg-yellow-700',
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
