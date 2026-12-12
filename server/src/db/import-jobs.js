// Import matching-job lists from the terminal: the per-city job hunts (<City>_Matching_Jobs.json or
// A list's "country" (top level or per job) is used for employers it creates; Pakistan otherwise.
// .html) and the Gulberg report all work. Give files and/or folders (every .json/.html inside is read).
//   npm run jobs:import -- [<file-or-folder>...]   (default: data/import/jobs)
//   npm run jobs:import -- <file-or-folder>... [--dry]
// Companies are matched by name or website/careers host; an unknown employer is created under the
// list's city. Roles go through the same screen and de-duplication as a sync, so re-running an
// import never adds a role twice, and roles you deleted or applied to are never brought back.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { db, migrate, closeDb, nowIso } from './client.js';
import { companies } from './schema.js';
import { config, ROOT } from '../config.js';
import { parseMatchingJobsHtml } from './importers.js';
import { normalizeCompanyName, normalizeUrl, hostOf, detectWorkMode } from '../services/normalize.js';
import { screenJob } from '../services/screen.js';
import { upsertJob } from '../services/jobs.js';
import { DEFAULT_COUNTRY } from '../services/locations.js';

const RESUME_LABEL = { AI: 'the AI/ML resume', SDE: 'the Senior SDE resume', Both: 'both resumes' };
const LINK_HOSTS = /(^|\.)(linkedin\.com|workable\.com|zohorecruit\.com|bamboohr\.com|greenhouse\.io|lever\.co|sapsf\.eu|applytojob\.com)$/;

/** Reads one list: { city, jobs: [...], noMatch: [...] } from .json, or the R/N arrays from .html. */
export function readJobList(file) {
  if (/\.json$/i.test(file)) {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { city: d.city || null, country: d.country || null, jobs: d.jobs || [], noMatch: d.noMatch || [] };
  }
  const { jobs, noMatch } = parseMatchingJobsHtml(file);
  const m = path.basename(file).match(/^([A-Za-z ]+?)_Matching_Jobs/);
  return { city: m && m[1] !== 'Gulberg' ? m[1] : 'Islamabad', jobs, noMatch };
}

async function companyIndex() {
  const all = await db.select().from(companies);
  const byName = new Map();
  const byHost = new Map();
  for (const c of all) {
    byName.set(normalizeCompanyName(c.name), c);
    for (const u of [c.website, c.careersUrl]) {
      const h = hostOf(u);
      if (h && !LINK_HOSTS.test(h) && !byHost.has(h)) byHost.set(h, c);
    }
  }
  return {
    find(name, urls) {
      const n = normalizeCompanyName(name);
      if (byName.has(n)) return byName.get(n);
      for (const [k, c] of byName) {
        if (n.length > 3 && (k.startsWith(`${n} `) || n.startsWith(`${k} `))) return c;
      }
      for (const u of urls) {
        const h = hostOf(u);
        if (h && !LINK_HOSTS.test(h) && byHost.has(h)) return byHost.get(h);
      }
      return null;
    },
    add(c) { byName.set(normalizeCompanyName(c.name), c); },
  };
}

export async function importJobLists(files, { dry = false, log = console.log } = {}) {
  await migrate();
  const idx = await companyIndex();
  const total = { files: 0, jobsInserted: 0, jobsExisting: 0, blocked: 0, screenedOut: 0, companiesCreated: 0, noMatch: 0 };
  for (const file of files) {
    const list = readJobList(file);
    const stats = { inserted: 0, existing: 0, blocked: 0, screened: 0, created: 0 };
    const ts = nowIso();
    const resolve = async (name, urls, loc) => {
      let c = idx.find(name, urls);
      if (c || dry) return c;
      [c] = await db.insert(companies).values({
        name,
        nameKey: normalizeCompanyName(name),
        careersUrl: normalizeUrl(urls[0]) || null,
        country: loc.country || list.country || DEFAULT_COUNTRY,
        city: loc.city || list.city || null,
        area: loc.area || null,
        source: 'report',
      }).returning();
      idx.add(c);
      stats.created += 1;
      return c;
    };
    for (const j of list.jobs) {
      const verdict = screenJob({ title: j.title, techStack: j.stack });
      if (!verdict.ok) { stats.screened += 1; log(`  skip "${j.title}" at ${j.c}: ${verdict.reason}`); continue; }
      const c = await resolve(j.c, [j.careers, j.job].filter(Boolean), j);
      if (!c) { stats.inserted += 1; continue; } // dry run, unknown company
      if (dry) { stats.inserted += 1; continue; } // dry run does not check which roles are already saved
      const patch = { scrapeStatus: 'active', lastScrapedAt: ts };
      if (!c.careersUrl && normalizeUrl(j.careers)) patch.careersUrl = normalizeUrl(j.careers);
      if (!c.hrEmail && j.hr) patch.hrEmail = j.hr;
      if (!c.area && j.area) patch.area = j.area;
      await db.update(companies).set(patch).where(eq(companies.id, c.id));
      const reasoning = [`Matched to ${RESUME_LABEL[j.m] || j.m} on ${j.stack}.`, j.note ? `Caveat: ${j.note}.` : null].filter(Boolean).join(' ');
      const res = await upsertJob({
        company: c,
        companyId: c.id,
        title: j.title,
        techStack: j.stack,
        matchedResume: j.m,
        fitScore: j.fit,
        fitReasoning: reasoning,
        location: j.loc,
        workMode: detectWorkMode(j.loc),
        jobUrl: j.job,
        ingestedAt: ts,
      }, { markNew: true, source: path.basename(file) });
      if (res.blocked) stats.blocked += 1;
      else if (res.created) stats.inserted += 1;
      else stats.existing += 1;
    }
    for (const n of list.noMatch) {
      const c = idx.find(n.c, [n.careers].filter(Boolean));
      if (!c || dry || c.scrapeStatus === 'active') continue;
      await db.update(companies).set({ scrapeStatus: 'no_roles', statusNote: n.why || null, lastScrapedAt: ts }).where(eq(companies.id, c.id));
      total.noMatch += 1;
    }
    log(`${path.basename(file)} (${list.city || 'no city'}): ${list.jobs.length} roles -> ${stats.inserted} ${dry ? 'to check' : 'new'}, ${stats.existing} already known, ${stats.blocked} blocked (deleted/applied), ${stats.screened} screened out; ${stats.created} new companies${dry ? ' [dry run]' : ''}`);
    total.files += 1;
    total.jobsInserted += stats.inserted;
    total.jobsExisting += stats.existing;
    total.blocked += stats.blocked;
    total.screenedOut += stats.screened;
    total.companiesCreated += stats.created;
  }
  return total;
}

// fileURLToPath, not URL.pathname: on Windows the pathname is "/D:/..." and never matched argv[1],
// so the command used to exit silently without importing anything.
const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const inputs = args.filter((a) => !a.startsWith('--'));
  // Relative paths resolve from where you ran npm (INIT_CWD), then the repository root, then server/.
  const bases = [...new Set([process.env.INIT_CWD, ROOT, process.cwd()].filter(Boolean))];
  const find = (p) => (path.isAbsolute(p) ? [p] : bases.map((b) => path.resolve(b, p))).find((x) => fs.existsSync(x));
  const defaultDir = path.join(config.importDir, 'jobs');
  const wanted = inputs.length ? inputs : [defaultDir];
  console.log(`Job lists from: ${wanted.map((p) => find(p) || p).join(', ')}${dry ? ' (dry run, nothing is saved)' : ''}`);
  const files = [];
  for (const p of wanted) {
    const f = find(p);
    if (!f) { console.error(`Not found: ${p} (looked in ${bases.join(', ')})`); continue; }
    if (fs.statSync(f).isDirectory()) {
      const inDir = fs.readdirSync(f).filter((x) => /_Matching_Jobs\.(json|html?)$/i.test(x)).sort();
      // Same city as .json and .html: read the .json only, so a list is not counted twice.
      const keep = inDir.filter((x) => /\.json$/i.test(x) || !inDir.includes(x.replace(/\.html?$/i, '.json')));
      if (!keep.length) console.error(`No <City>_Matching_Jobs.json or .html files in ${f}`);
      files.push(...keep.map((x) => path.join(f, x)));
    } else files.push(f);
  }
  if (!files.length) {
    console.error('Nothing to import.');
    console.error('Usage: npm run jobs:import -- [<City>_Matching_Jobs.json|.html|folder>...] [--dry]');
    console.error(`With no path it reads ${defaultDir}.`);
    process.exitCode = 1;
  } else {
    console.log(`Found ${files.length} list(s): ${files.map((f) => path.basename(f)).join(', ')}`);
    importJobLists(files, { dry })
      .then((t) => console.log(`Done${dry ? ' (dry run)' : ''}: ${t.files} lists, ${t.jobsInserted} new roles, ${t.jobsExisting} already known, ${t.blocked} blocked, ${t.screenedOut} screened out, ${t.companiesCreated} new companies, ${t.noMatch} companies marked no roles`))
      .catch((e) => { console.error(e); process.exitCode = 1; })
      .finally(() => closeDb());
  }
}
