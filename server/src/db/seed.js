import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';
import { db, one, q1, migrate, nowIso, closeDb } from './client.js';
import { companies, settings } from './schema.js';
import { config } from '../config.js';
import { parseMatchingJobsHtml, parseCompaniesXlsx, findImportFiles } from './importers.js';
import { normalizeCompanyName, normalizeUrl, hostOf, detectWorkMode } from '../services/normalize.js';
import { isPlaceholderName, nameFromWebsite } from '../services/screen.js';
import { upsertJob } from '../services/jobs.js';
import { SEED_LOCATION } from '../services/locations.js';

const RESUME_LABEL = { AI: 'the AI/ML resume', SDE: 'the Senior SDE resume', Both: 'both resumes' };

/** Builds an index so report rows (cleaned names) can be matched to sheet rows. */
async function companyIndex(tx) {
  const all = await tx.select().from(companies);
  const byName = new Map();
  const byHost = new Map();
  for (const c of all) {
    byName.set(normalizeCompanyName(c.name), c);
    for (const u of [c.careersUrl, c.website]) {
      const h = hostOf(u);
      if (h && !byHost.has(h)) byHost.set(h, c);
    }
  }
  return {
    find(name, ...urls) {
      const n = normalizeCompanyName(name);
      if (byName.has(n)) return byName.get(n);
      for (const [k, c] of byName) {
        if (n.length > 3 && (k.startsWith(n + ' ') || n.startsWith(k + ' '))) return c;
      }
      for (const u of urls) {
        const h = hostOf(u);
        if (h && byHost.has(h)) return byHost.get(h);
      }
      return null;
    },
    add(c) {
      byName.set(normalizeCompanyName(c.name), c);
    },
  };
}

async function upsertCompany(tx, row, source) {
  row = { ...row, nameKey: normalizeCompanyName(row.name) };
  const existing = await one(tx.select().from(companies).where(eq(companies.name, row.name)));
  if (existing) {
    // Merge duplicates: keep existing values, fill blanks.
    const patch = {};
    for (const [k, v] of Object.entries(row)) {
      if (v != null && v !== '' && (existing[k] == null || existing[k] === '')) patch[k] = v;
    }
    if (Object.keys(patch).length) {
      await tx.update(companies).set({ ...patch, updatedAt: nowIso() }).where(eq(companies.id, existing.id));
    }
    return { ...existing, ...patch };
  }
  return one(tx.insert(companies).values({ ...row, source }).returning());
}

export async function seed({ markNew = false, log = console.log } = {}) {
  migrate();
  const { html, xlsx } = findImportFiles(config.importDir);
  if (!html && !xlsx) {
    throw new Error(`No import files in ${config.importDir}. Copy Gulberg_Matching_Jobs.html and the companies .xlsx there.`);
  }
  const stats = { sheetRows: 0, companies: 0, jobsInserted: 0, jobsExisting: 0, noMatch: 0, createdFromReport: 0 };


  let sheet = [];
  if (xlsx) {
    sheet = await parseCompaniesXlsx(xlsx);
    stats.sheetRows = sheet.length;
  }

  let report = { jobs: [], noMatch: [] };
  if (html) report = parseMatchingJobsHtml(html);

  await db.transaction(async (tx) => {
    for (const r of sheet) {
      await upsertCompany(tx, {
        name: isPlaceholderName(r.name) ? nameFromWebsite(r.website) || r.name : r.name,
        website: r.website,
        careersUrl: r.careersUrl,
        primaryEmail: r.primaryEmail,
        emailVerified: r.emailVerified,
        hrEmail: r.hrEmail,
        category: r.category,
        address: r.address,
        phone: r.phone,
        relevance: r.relevance,
        websiteStatus: r.websiteStatus,
        statusNote: r.careersNote || null,
        ...SEED_LOCATION, // the bundled sheet and report cover Gulberg, Islamabad
        // The sheet's careers column was researched by hand; don't search those websites again right away.
        careersCheckedAt: r.careersUrl ? null : nowIso(),
      }, 'sheet');
    }

    const idx = await companyIndex(tx);
    const resolveCompany = async (name, careers, extra = {}) => {
      let c = idx.find(name, careers);
      if (!c) {
        c = await upsertCompany(tx, { name, careersUrl: normalizeUrl(careers), ...SEED_LOCATION, ...extra }, 'report');
        idx.add(c);
        stats.createdFromReport += 1;
      }
      return c;
    };

    for (const j of report.jobs) {
      const c = await resolveCompany(j.c, j.careers || j.job);
      const patch = { scrapeStatus: 'active', lastScrapedAt: '2026-12-05T04:20:00.000Z' };
      if (!c.careersUrl && normalizeUrl(j.careers)) patch.careersUrl = normalizeUrl(j.careers);
      if (!c.hrEmail && j.hr) patch.hrEmail = j.hr;
      if (j.pe && (!c.primaryEmail || (j.pev && !c.emailVerified))) {
        patch.primaryEmail = j.pe;
        patch.emailVerified = Boolean(j.pev);
      }
      await tx.update(companies).set(patch).where(eq(companies.id, c.id));

      const reasoning = [
        `Matched to ${RESUME_LABEL[j.m] || j.m} on ${j.stack}.`,
        j.note ? `Caveat: ${j.note}.` : null,
      ].filter(Boolean).join(' ');
      const { created } = await upsertJob({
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
        ingestedAt: '2026-12-05T04:20:00.000Z',
      }, { markNew, source: 'Gulberg_Matching_Jobs.html', tx });
      if (created) stats.jobsInserted += 1; else stats.jobsExisting += 1;
    }

    for (const n of report.noMatch) {
      const c = await resolveCompany(n.c, n.careers);
      const patch = { scrapeStatus: 'no_roles', statusNote: n.why, lastScrapedAt: '2026-12-05T04:20:00.000Z' };
      if (!c.careersUrl && normalizeUrl(n.careers)) patch.careersUrl = normalizeUrl(n.careers);
      await tx.update(companies).set(patch).where(eq(companies.id, c.id));
      stats.noMatch += 1;
    }

    await tx.insert(settings).values({ key: 'seeded_at', value: nowIso() })
      .onConflictDoUpdate({ target: settings.key, set: { value: nowIso() } });
  });

  stats.companies = (await q1('SELECT COUNT(*)::int n FROM companies')).n;
  stats.jobsTotal = (await q1('SELECT COUNT(*)::int n FROM jobs')).n;
  log(`Seed complete: ${JSON.stringify(stats)}`);
  return stats;
}

/** Seed on first boot only (when the companies table is empty and import files exist). */
export async function seedIfEmpty(log = console.log) {
  await migrate();
  if ((await q1('SELECT COUNT(*)::int n FROM companies')).n > 0) return null;
  const { html, xlsx } = findImportFiles(config.importDir);
  if (!html && !xlsx) {
    log(`[seed] Database is empty and no import files found in ${config.importDir}; skipping first-boot seed.`);
    return null;
  }
  return seed({ log });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  migrate()
    .then(() => seed({ markNew: process.argv.includes('--mark-new') }))
    .then(() => closeDb())
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
