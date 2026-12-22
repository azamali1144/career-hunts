# Career Hunts

A local-first job desk for software roles at companies in Pakistan, organised by country, city and
area (it started with Gulberg, Islamabad). It keeps every company's careers page, every matching role and every application in one PostgreSQL database,
re-checks the careers pages on a schedule, and gives each job an **Apply studio** that produces
an ATS-tailored resume, a cover letter and a short outreach email.

![stack](https://img.shields.io/badge/node-22-339933) ![db](https://img.shields.io/badge/db-PostgreSQL-336791) ![ui](https://img.shields.io/badge/ui-React%20%2B%20Tailwind-0ea5e9)

---

## Contents

1. [Features](#features)
2. [How it works](#how-it-works)
3. [Quick start (local)](#quick-start-local)
4. [Configuration (.env)](#configuration-env)
5. [Daily use](#daily-use)
6. [Commands](#commands)
7. [Deployment](#deployment)
8. [API reference](#api-reference)
9. [Project structure](#project-structure)
10. [Data, privacy and backups](#data-privacy-and-backups)
11. [Troubleshooting](#troubleshooting)
12. [Known limitations](#known-limitations)

---

## Features

**Locations**
- Every company has a **country, city and area** (for example Pakistan › Islamabad › Gulberg). The first 321 companies are tagged Pakistan › Islamabad › Gulberg.
- The **location switcher** in the top bar lists All locations › country › city › area with company, role and new-role counts; cities fold open to their areas, and you can type to find an area. The choice is remembered and applies to the Job Feed, KPIs, Tracker, Companies and **Sync Now** (which then syncs only that place).
- Cards under the switcher show the places one level down (cities of a country, areas of a city) with their counts; click one to drill in.
- The Job Feed and Companies lists are grouped by city or area with a count per section (turn grouping off in the feed with the checkbox).
- **Import list** (Companies) adds a CSV or Excel company list for a new city or area; see [Loading the Pakistan city lists](#loading-the-pakistan-city-lists) and [Adding a new country, city or area](#adding-a-new-country-city-or-area).

**Job Feed**
- KPI bar (Total matching roles, New today, Pending review, Applied, Emails sent, Interviews). Clicking a card filters the table.
- Filters: resume (AI/ML, Senior SDE, Both), fit (Strong/Good/Partial), application status, email status, work mode (Islamabad on-site, Hybrid, Remote), free-text search.
- Sorts: Newest ingested (default: `ingested_at DESC, fit`), Match % (high → low or low → high), Best fit, Company A–Z, Application status.
- **Source** under each role (and in the job and Apply drawers): the site of the posting link (LinkedIn, Indeed, Rozee.pk, an ATS board such as Workable, Pinpoint, JazzHR or Workday, the company's own careers page, or another site's domain), with how it was added (career sync, imported list, added by you) on hover and in the drawer.
- **Can't apply** tag and filter: jobs whose link is an aggregator ad (Jobz.pk, PaperPK and other newspaper-ad sites), a job-board search/category page, no link at all, or a page on a company website marked down/dead. The **Can't apply (N)** button lists them with a breakdown; tick the header box and Delete to remove them (deleted roles are never ingested again). Aggregator careers links are never synced. `npm run jobs:check-links` looks up the websites of companies with jobs (marks names that don't resolve as "Down (DNS: not found)", and skips saving when DNS itself looks broken) and prints the counts per reason and company.
- **Match %** next to Fit (and in the Apply and details drawers, with the matched and missing skills): the share of the job's skills that the matched resume already has. **Which resume:** when the job has a description (200+ characters), the resume that has more of its skills wins (a tie goes to what the description is about: 2+ AI skills → AI/ML, none → Senior SDE, otherwise the title). Without a description the title decides. The server re-checks this on every start and after a resume upload, and `npm run jobs:enrich` applies it as each description is saved; only jobs whose resume changes are updated (their fit is re-judged locally). Click the **Fit · Match** column header to sort by match % high → low, click again for low → high (same as the Sort menu). Jobs without a match % go last.
- Row colours: new rows get a warm tint, a 3px `#ff4f00` left edge and a `NEW` pill; opened rows turn plain; once the status moves past Pending the row takes that status's colour (blue Applied, amber Interviewing, violet Technical Test, green Offer, grey Rejected/Ghosted); a row waiting for delete confirmation turns light red.
- **Rows never move** when you open a job, change its status, toggle the email pill or confirm a delete: the row is updated where it is and only the KPI cards refresh. The list re-orders only when you change a filter, the sort or the location, or reload.
- Location column: the posting's location and work mode, plus the company's area, city and country.
- Status menu (Pending, Applied, Interviewing, Technical Test, Offer, Rejected, Ghosted; colour dot, short hint, keyboard arrows/Enter/Esc) and a one-click **Email: Sent / Not Sent** pill that records `email_sent_at`.
- Row checkboxes for bulk *Mark seen*, *Mark applied* and *Export CSV*.

**Apply studio** (slide-over with three tabs)
1. **ATS Resume**: keeps the look of the base resume it came from (the sans-serif AI/ML layout with bold keywords, or the serif Senior SDE layout with navy small caps, shaded section bars and page headers; fonts, colours and bold phrases are read from the base PDF). It pre-selects the AI/ML or Senior SDE base resume from the match (toggle for "Both"), tailors it, shows the ATS keyword score before → after with matched, re-worded and missing keywords, lets you **add (✓) or reject (✗) each missing keyword** (the *Apply keywords* button shows the score you'll reach, *Add all undecided* takes it to 100%), keeps a tailoring history, lets you edit the summary, and downloads it as `Resume.pdf` / `Resume.docx` (stored in the database with the application).
2. **Cover Letter**: a formal one-page letter with a centered name, address and phone/email header, a blue block with your name, current position and current company, an opening, a paragraph on your current role and matching experience, three real achievements from the resume as bullets, a closing and sign-off. No date. Set your address, current position and current company (as `Company, City`) in Settings → Cover letter details (or `APPLICANT_ADDRESS` / `APPLICANT_POSITION` / `APPLICANT_COMPANY` in `.env`); they stay in your local database. Editable inline (lines starting with `•` become bullets), PDF download as `Cover letter.pdf`, copy text.
3. **Outreach Email**: recipient from the company's HR email (preferred) or primary email, with an *Unverified* badge when the address was not seen on the company's site. Plain-English body under 110 words in 3 short paragraphs, with a live word count and banned-word check (no "delve", "thrilled", "leverage", ...). Copy, open in your mail app (`mailto:`), or send through SMTP with both files attached. Under Attachments, *Use my own* swaps the resume or the cover letter for your own PDF or Word (.docx) file, for that job only; *Undo* goes back to the app's version.

**Application Tracker**
- Kanban pipeline by status with drag and drop. Overdue follow-ups are outlined in orange.
- Detail panel per application: activity timeline (Ingested, Resume tailored, Cover letter, Applied, Email sent, Status changes, Follow-up set), markdown notes, follow-up date picker and re-download links for the exact files used.

**Companies directory**
- Every company for the chosen location, grouped by area, with scrape status (active / no matching roles / fetch error / not checked), last scrape time, HTTP status, SSL health, detected ATS, and published emails (verified or not).
- Add a company (with country, city, area), edit careers URLs and emails, sync one company on demand, or import a whole list.

**Careers sync (scraper)**
- Runs every 12 hours by default (editable in Settings) plus a **Sync Now** button with a live progress drawer.
- Every listing is screened before it is scored. It is skipped when the title is not a real engineering role (QA/testing, IT admin, support, sales, project/product management, page headings), when it is junior/intern level, when it is built on a stack neither resume covers (Java, C#/.NET, Ruby on Rails, C/C++, Rust, Kotlin, Swift/iOS, Android, Flutter, Salesforce, SAP, Microsoft Dynamics and similar), or when less than a third of its listed stack is on your resumes.
- **Delete** (trash icon on each row, or select rows → Delete) removes a job, its application and generated files. Deleted jobs are remembered and never re-added by a sync.
- **Re-check feed** runs the same screening over everything already in the database, lists what fails with the reason, and removes it after you confirm. Jobs you already applied to, emailed, or moved past Pending are kept. From a terminal: `npm run jobs:recheck -- --dry` to list, `npm run jobs:recheck` to remove.
- 3 concurrent requests with random jitter, timeouts and polite user agent.
- Structured adapters for Workable, JazzHR (applytojob.com), Pinpoint, Greenhouse, Lever and Frappe/ERPNext portals; schema.org `JobPosting` and heuristic HTML extraction for ordinary careers pages; optional headless Chromium for JS-only portals (SuccessFactors, PeopleSage and similar).
- De-duplication on `company_id + normalised title + job_url`. New roles are inserted with `is_new = true`. Roles that disappear from a structured ATS feed are marked inactive. A failed fetch is recorded as an error, never as "no roles".
- Every new role is scored against both resumes: `matched_resume` (AI / SDE / Both), `fit_score` (Strong / Good / Partial) and a short `fit_reasoning` with caveats (pay, location, seniority, stack gaps). Junior, intern, QA-only and non-engineering roles are skipped.

**No made-up achievements.** The tailoring engine reorders what is already on your resume and writes the job's
keywords (matched, re-worded, and the missing ones you accept) into two places: the skills section (a "Key skills for
this role" line, plus the matching skill group for accepted ones) and a "Technologies:" line under Professional
Experience. Each keyword goes on the role or project that already shows it; if none does, on the role where your
other base resume shows it; if neither does, on your current role, and the Apply drawer names those keywords so you
can check them. Bullet wording is never changed and no achievement or number is ever added. When Claude is enabled its
output is checked, and any summary that names a skill not on the resume is rejected. Rejected keywords stay off.
Accept only skills you really have.

---

## How it works

```
               ┌──────────────── web/ (React SPA, Vite) ─────────────────┐
               │ Job Feed · Apply studio · Tracker · Companies · Settings │
               └──────────────▲───────────────────────────┬───────────────┘
                              │ JSON + SSE (/api/*)       │
┌─────────────────────────────┴───────────────────────────▼───────────────────────────────┐
│ server/ (Node 22, Express 5)                                                            │
│  routes/      jobs · companies · studio · resumes · scrape · settings                  │
│  scraper/     node-cron scheduler → run.js → adapters (Workable, JazzHR, …, HTML)       │
│  services/    fit scoring · keyword dictionary · resume text (pdf.js) · mailer · ai     │
│  studio/      resume parser → tailor (ATS score) → PDF/DOCX render · cover letter · email│
│  db/          Drizzle ORM schema + migrations + seed importers                          │
└─────────────────────────────┬───────────────────────────────────────────────────────────┘
                              ▼
                     PostgreSQL (DATABASE_URL): every table, the base resume PDFs
                     and every generated PDF/DOCX (bytea). Nothing is written to disk.
```

**Database tables** (`server/src/db/schema.js`)

| Table | Purpose |
|---|---|
| `companies` | name, `country`, `city`, `area`, website, `careers_url`, `careers_checked_at`, `primary_email`, `email_verified`, `hr_email`, `last_scraped_at`, `scrape_status` (`active`/`no_roles`/`error`), `status_note`, HTTP/SSL health, ATS type |
| `jobs` | `company_id`, `title`, `title_key` + `canonical_url` (duplicate keys, unique per company), `tech_stack`, `matched_resume`, `fit_score`, `fit_reasoning`, `location`, `work_mode`, `job_url`, `job_description_raw`, `is_new`, `is_active`, `ingested_at`, `updated_at` |
| `applications` | `job_id`, `status`, `email_sent`, `email_sent_at`, `recipient_email`, `email_subject`, `email_body`, `applied_at`, `follow_up_date`, `notes`, ATS scores, `ats_accepted` / `ats_rejected` (your keyword decisions), `cover_letter_keywords` |
| `tailoring_runs` | One row per tailoring: `base_resume`, `engine`, `score_before`, `score_after`, `total_keywords`, and the keyword lists `matched`, `reworded`, `added`, `rejected`, `missing` |
| `documents` | generated files per application (`resume_pdf`, `resume_docx`, `cover_letter_pdf`) stored as `bytea` |
| `job_blocklist` | roles you deleted or applied to; a sync never ingests these again |
| `scrape_logs` | `run_at`, `companies_checked`, `new_jobs_found`, `errors_count`, `summary_json` |
| `activity` | timeline events per job/application |
| `resumes` | the two base resume PDFs (`bytea`) with their extracted text and line layout |
| `settings` | cron expression, schedule on/off, seed time |

**AI is optional.** Without `ANTHROPIC_API_KEY` everything runs on the built-in keyword engine. With it, Claude does
the AI work, each task on the model that suits it (structured JSON output everywhere); if a Claude call fails, the
keyword engine takes over for that request.

| Task | Model (default) | When |
|---|---|---|
| ATS keywords from the job description | Haiku 5.5 (`ANTHROPIC_MODEL_FAST`) | once per job with a description: on ingest, `jobs:enrich`, first open in the Apply drawer, `jobs:rescore`. Saved in `jobs.ai_keywords`; every term is checked to really appear in the posting. Match %, the ATS score, the add/reject keyword buttons and the resume choice use them (plus any dictionary skill Claude missed). |
| Reading careers pages / job pages | Haiku 5.5 | only when the built-in parsers find nothing. Links and titles must be on the page; a description must be copied from the page (80%+ of its lines found word for word). |
| Screening, fit and resume | Sonnet 5.5 (`ANTHROPIC_MODEL_MID`) | on ingest and `jobs:rescore`. Resumes are prompt-cached. For a job with a description the resume is still the one with more of its keywords (Claude judges the fit for that resume). |
| Outreach email | Sonnet 5.5 | Apply drawer |
| Resume tailoring, cover letter | Opus 5.5 (`ANTHROPIC_MODEL`) | Apply drawer. Output is checked: nothing that isn't on the resume or in your accepted keywords. |

Every call is logged in the `ai_usage` table (task, model, tokens, estimated cost; batch calls at half price), and
**Settings → Integrations** shows today's and this month's spend per task. Each job shows who judged its fit and where
its keywords came from. Rough cost: about $0.01 per ingested job and $0.13 per job you apply to (tailoring + letter + email).

`npm run jobs:rescore -- --claude` re-checks existing jobs through the Message Batches API (half price): keywords for
every job with a description, then fit and resume for every active job. Add `--dry` for the request count and a cost
estimate, `--ids 1,2` for some jobs, `--keywords-only` / `--fit-only`, `--all` to re-read current keywords. It waits for
the batch (usually under an hour) and writes `data/rescore-report.json`; jobs Claude thinks don't fit are listed there,
never deleted. If you stop it, collect the batch later with `--phase keywords|fit --batch-id <id>`.

---

## Quick start (local)

### 1. Prerequisites

- **Node.js 22.16+** (22 LTS recommended; 24 and 26 also work). Check with `node -v`. On Windows use the official installer from nodejs.org.
- **Git**.
- **PostgreSQL 14+** (17 recommended), either installed locally or run with Docker. See [Database](#database-postgresql) below.
- Nothing has to compile: the PostgreSQL driver (`pg`) is pure JavaScript, so no Python or Visual Studio build tools are needed.

### Database (PostgreSQL)

All data lives in PostgreSQL: companies, jobs, applications, the timeline, settings, your two base resume PDFs and
every generated resume and cover letter. Point the app at it with `DATABASE_URL` in `.env`.

**Windows, with the installer (no Docker):**

1. Download PostgreSQL 17 for Windows from <https://www.postgresql.org/download/windows/> (EDB installer) and run it. Keep port `5432`, set a password for the `postgres` user, and untick Stack Builder at the end.
2. Open **SQL Shell (psql)** from the Start menu, press Enter through the prompts, type that password, then run:
   ```sql
   CREATE USER career WITH PASSWORD 'career';
   CREATE DATABASE career_hunts OWNER career;
   ```
3. In `.env`: `DATABASE_URL=postgres://career:career@localhost:5432/career_hunts`

**Any OS, with Docker** (Docker Desktop on Windows):

```bash
docker compose up -d db        # starts only PostgreSQL, on 127.0.0.1:5432, data in the "pgdata" volume
```

The default `DATABASE_URL` in `.env.example` already matches this container.

**macOS**: `brew install postgresql@17 && brew services start postgresql@17`, then create the user and database as above.

The tables are created by `npm run db:migrate` (also run automatically when the server starts).

**Moving from the old SQLite version** (your statuses, notes, follow-ups, emails and generated files are kept):

```bash
git pull && npm install
npm run db:migrate
npm run db:import-sqlite              # reads data/jobs_tracker.db (+ data/generated, data/resumes)
# if the server already seeded PostgreSQL: npm run db:import-sqlite -- --replace
```

After that the SQLite file, `data/generated/` and `data/resumes/` are no longer used; keep them as a backup or delete them.

### 2. Install

```bash
git clone https://github.com/azamali1144/career-hunts.git
cd career-hunts
npm install
cp .env.example .env            # Windows PowerShell: Copy-Item .env.example .env
```

### 3. Add your data (kept out of git)

```
data/import/Gulberg_Matching_Jobs.html                    # the matching-jobs report
data/import/Gulberg_Companies_With_Careers_page.xlsx      # the companies sheet (any .xlsx name works)
```

Upload the two base resumes from **Settings** in the app (they are stored in the database). As a shortcut for the first
setup, `data/resumes/ai.pdf` and `data/resumes/sde.pdf` are imported into the database once on start if it has none yet.
The import files are only read by the seed.

### 4. Create and seed the database

```bash
npm run db:migrate
npm run db:seed
# Seed complete: {"sheetRows":322,"companies":321,"jobsInserted":47,"noMatch":66,...}
```

The seed is idempotent (run it again and nothing is duplicated). It needs PostgreSQL running and `DATABASE_URL` set. The server also seeds automatically on first boot
when the database is empty and the import files are present. Add `-- --mark-new` to flag the imported jobs as NEW:
`npm run db:seed -- --mark-new`.

### 5. Run

**Development** (API with auto-reload on :4000, Vite with hot reload on :5173):

```bash
npm run dev
```

Open <http://localhost:5173>.

**Production build on your machine** (one process serves the API and the built SPA):

```bash
npm start          # builds web/ then starts the server
# or, if already built:
npm run serve
```

Open <http://localhost:4000>.

### 6. Optional: Claude, SMTP, headless browser

Edit `.env`:

```ini
ANTHROPIC_API_KEY=sk-ant-...        # Claude for keywords, screening, page reading, tailoring, letters, emails
APPLICANT_NAME=Muhammad Azam        # name used in signatures and file names

SMTP_HOST=smtp.gmail.com            # Gmail: needs an App Password, not your normal password
SMTP_PORT=465                       # https://myaccount.google.com/apppasswords
SMTP_SECURE=true
SMTP_USER=you@gmail.com
SMTP_PASS=xxxx xxxx xxxx xxxx
SMTP_FROM=you@gmail.com

SCRAPE_HEADLESS=true                # then: npx playwright install chromium
```

Restart the server after changing `.env`.

---

## Configuration (.env)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address. `127.0.0.1` keeps the app private to your computer; `0.0.0.0` for Docker/servers |
| `APP_PASSWORD` | empty | When set, every request needs HTTP Basic auth (any username, this password). **Set it before exposing the app.** |
| `DATABASE_URL` | `postgres://career:career@localhost:5432/career_hunts` | PostgreSQL connection string; all data is stored there |
| `DATA_DIR` | `./data` | One-time inputs only: seed files (`import/`) and the old SQLite file for `db:import-sqlite` |
| `SCRAPE_CRON` | `0 */12 * * *` | Default sync schedule. The value saved in Settings overrides it |
| `SCRAPE_CONCURRENCY` | `3` | Parallel careers-page requests |
| `SCRAPE_TIMEOUT_MS` | `20000` | Per-request timeout |
| `SCRAPE_HEADLESS` | `false` | Use Playwright Chromium for JS-rendered portals |
| `ANTHROPIC_API_KEY` | empty | Enables Claude. Empty = local engine |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Model for resume tailoring and cover letters |
| `ANTHROPIC_MODEL_MID` | `claude-sonnet-5-5` | Model for screening/fit and outreach emails |
| `ANTHROPIC_MODEL_FAST` | `claude-haiku-5-5` | Model for ATS keywords and reading careers/job pages |
| `APPLICANT_NAME` / `_EMAIL` / `_PHONE` / `_LINKEDIN` | empty | Overrides for generated documents (otherwise taken from the resume header) |
| `APPLICANT_ADDRESS` / `APPLICANT_POSITION` / `APPLICANT_COMPANY` | empty | Defaults for the cover letter header address, current position and current employer; Settings → Cover letter details overrides them |
| `SMTP_HOST` / `_PORT` / `_SECURE` / `_USER` / `_PASS` / `_FROM` | empty | Direct email sending |

`.env` is git-ignored. Never commit API keys or SMTP passwords.

---

## Daily use

1. **Sync Now** (top right) or wait for the 12-hour run. New roles land at the top of the feed with the NEW marker.
2. Skim the **New today** KPI, open a role to read why it matched, then **Apply**.
3. In the Apply studio: *Tailor resume* → check the ATS score → add or reject each missing keyword → *Apply keywords* → download the PDF. Generate the cover letter (it names the keywords you added; a yellow note asks you to regenerate if they changed later), edit if needed, download. Write the email, check the word count, then send (SMTP) or open your mail app and attach the two PDFs.
4. Mark the email as sent; the status moves to **Applied**. Set a follow-up date.
5. Track progress in **Application Tracker**: drag cards to *Interviewing*, *Technical Test*, *Offer*… and keep interview notes in markdown.
6. Fix a broken careers link or add a new company in **Companies**, then sync that company only.

### Loading the Pakistan city lists

The five city sheets (`Islamabad_Companies_Careers.xlsx`, `Rawalpindi_…`, `Lahore_…`, `Karachi_…`, `Faisalabad_…`, about 3,650 companies) carry Country, City and Area columns, so they load in one step:

```bash
# put the five .xlsx files in data/import/cities/ (git-ignored), then from the repository root
npm run companies:import -- --dry   # preview: new vs already listed, per city
npm run companies:import            # import (reads data/import/cities by default)
```

Or in the app: **Companies → Import list**, one file at a time, leaving City and Area empty. Running it again adds nothing.
The location switcher then shows Pakistan › Islamabad / Karachi / Lahore / Faisalabad / Rawalpindi, each with its areas
(Islamabad sectors such as G-11 or F-7, Blue Area, NSTP; DHA, Clifton, Gulshan-e-Iqbal; Johar Town, Gulberg; …).
Towns in the Rawalpindi list (Taxila, Wah Cantt, Gujar Khan, Kahuta, Murree) are areas of Rawalpindi.

After importing, pick a city and press **Sync Now** to read its careers pages (about 700 own careers pages across the five cities;
a whole-country sync takes a while, so sync one city at a time if you like). Companies whose only jobs link is LinkedIn or
Facebook (about 600) keep that link, marked **Hires on LinkedIn**: those sites need a login and forbid scraping, so open the link yourself.

### Loading the city job hunts

Each city hunt produces `<City>_Matching_Jobs.json` (and a browsable `.html` with the same data): roles read from the
companies' careers pages, job boards (Workable, Zoho Recruit, BambooHR…) and public LinkedIn listings, already matched to
the two resumes. Put the files in `data/import/jobs/` (git-ignored) and run:

```bash
npm run jobs:import -- --dry   # preview per file
npm run jobs:import            # import (reads data/import/jobs by default; files or folders also work)
```

Roles pass the same screen and duplicate check as a sync, so re-running adds nothing and roles you deleted or applied to
stay out. Employers that are not in the city sheet yet (often found on LinkedIn) are added under that city.

To load a finished hunt in one go (company sheets first, then its job lists), put the `.xlsx` sheets and
`<City>_Matching_Jobs.json` files in one folder and run:

```bash
npm run import:all -- data/import/saudi --dry   # preview
npm run import:all -- data/import/saudi         # import companies, then jobs
```

Each sheet's Country and City columns are used (the Saudi sheets say Saudi Arabia, and the Eastern Province sheet has
Dammam, Al Khobar and Dhahran rows). Running it again adds nothing: companies are matched by website or by name in the
same city (Arabic names included), and saved roles are skipped.

### Filling in job descriptions

Imported roles often arrive with only a title. `npm run jobs:enrich` opens each job's posting URL and saves the full
text in `job_description_raw` (so match % and tailoring use the real requirements). It runs 8 workers at once, at most
two requests at a time per website, and reads LinkedIn through its public guest job page with pauses and back-off on
rate limits. Workday, Workable, Lever and Greenhouse are read from their JSON APIs, other careers pages from JSON-LD or
the section under the job's title (a page that lists several roles is never saved whole). A bot check (Indeed,
Cloudflare) is never bypassed: those jobs are listed in `data/enrich-report.json` and skipped.

```bash
npm run jobs:enrich -- --dry               # fetch and report, save nothing
npm run jobs:enrich                        # fill every empty description
npm run jobs:enrich -- --rescore           # also re-judge resume and fit from the full text (nothing is removed)
npm run jobs:enrich -- --source linkedin   # one source: linkedin, indeed, workday, workable, lever, greenhouse, site
npm run jobs:enrich -- --ids 247,251       # only these jobs; --all re-reads jobs that already have text
npm run jobs:enrich -- --from texts.json   # save descriptions collected elsewhere: [{ "id" or "url", "text" }]
```

Careers pages built entirely in JavaScript need Playwright's Chromium (`npx playwright install chromium`); without it
those few jobs are reported as not found.

### Adding a new country, city or area

1. Get the company list as CSV or Excel with a header row. Recognised columns (any order, loose names): **Business Name** (or Company / Name), **Website**, Careers Page, Category, Address, Phone, Email, Email Check, HR Email, Website Status, Relevance, and optionally **Country**, **City**, **Area**. A Google Maps export, the Gulberg sheet and the city sheets all work as is.
2. **Companies → Import list**, choose the file. Fill **Country** / **City** / **Area** only when the file has no such columns: a City you type wins over the file and other towns in the file become its areas; an empty Area is taken from the file or read from each address (Islamabad sectors such as F-7 or I-8, Blue Area, DHA, Bahria Town, Saddar, Johar Town, Clifton…); the rest go under "Other areas". Place names keep one spelling ("dha" joins "DHA").
3. **Preview** shows how many companies are new, per city and area, and which are already in the database. A company counts as already listed when its website (or careers page) has the same domain anywhere, or it has the same name (ignoring "Pvt Ltd", "Inc"…) in the same city and the websites don't disagree. Generic Maps names such as "Software House" must also share the phone or address. Already-listed companies are never added twice and keep their location; their blank fields (website, careers page, emails, phone) are filled from the new list.
4. **Import**. The app switches to the new city. Relevance labels such as "Non-IT (check)" or "Category unclear" become Non-IT / Unclear; Non-IT companies are left out of syncs.
5. Press **Sync Now**. For companies with a website but no careers page that were not researched in the sheet, the sync looks for one (a careers/jobs link on the home page, a hosted job board such as Workable or Lever, or `/careers`, `/jobs`), saves it, then reads the roles from it. A company where nothing is found is checked again after 14 days.

From a terminal: `npm run companies:import -- <file-or-folder>... [--country Pakistan] [--city Rawalpindi] [--area "Saddar"] [--dry]`.

### How duplicates are kept out

Every role gets two keys before it is stored:

- **`title_key`**: the title lower-cased, with abbreviations expanded (`Sr.` → senior, `NodeJS`/`Node.js`/`Node JS` → node, `Dev` → developer), filler words (remote, urgent, hiring, years of experience) dropped and the words sorted. "Sr. Node.js Developer (Remote)" and "Node JS Developer - Senior" get the same key.
- **`canonical_url`**: the posting link without `https://`, `www.`, trailing slash and tracking parameters (`utm_*`, `ref`, `source`…).

A new posting is treated as one you already have when, at the same company (same name ignoring "Pvt Ltd"/"Inc", or same website), it has the same posting link, the same title key, or a near-identical title (word overlap of at least 80% with no seniority or number difference, or a spelling distance of at most 10%). The database also has a unique index on `(company_id, title_key)`, so two parallel syncs cannot both insert it.

Roles you **delete** or **apply to** are written to `job_blocklist`. A later sync never adds them again, even if you delete the job row or the company re-posts the same role, so you won't apply twice. **Re-check feed** (or `npm run jobs:recheck`) also merges duplicates already in the database: it keeps the copy you acted on, or the oldest one.

---

## Commands

Run from the repository root.

| Command | What it does |
|---|---|
| `npm run dev` | API (`node --watch`) + Vite dev server together |
| `npm start` | Build the SPA, then serve API + SPA on `PORT` |
| `npm run serve` | Serve without rebuilding |
| `npm run build` | Build `web/dist` |
| `npm run db:migrate` | Create/upgrade the PostgreSQL tables |
| `npm run db:seed` | Import the HTML report and the companies sheet (idempotent) |
| `npm run companies:import -- data/import/cities [--dry]` | Import company lists (files or a folder; `--city`, `--area`, `--country` when the file has no such columns; `--dry` to preview) |
| `npm run jobs:import -- data/import/jobs [--dry]` | Import the per-city matching-job lists (`<City>_Matching_Jobs.json` or `.html`) |
| `npm run import:all -- <folder> [--dry]` | Import a whole hunt: every company sheet in the folder, then its matching-job lists |
| `npm run db:import-sqlite` | One-time copy of the old SQLite database into PostgreSQL (`-- --replace` to empty PostgreSQL first) |
| `npm run db:reset -- --yes` | Drop every table (then migrate + seed again) |
| `npm run scrape` | One sync from the terminal with a live log |
| `npm run scrape -- 27 84` | Sync only company ids 27 and 84 |
| `npm run jobs:enrich [-- --rescore]` | Fill empty job descriptions from each posting URL |
| `npm run jobs:rescore -- --claude [--dry]` | Re-check existing jobs with Claude via the Batch API (keywords, then fit and resume) |
| `npm run jobs:check-links [-- --no-dns]` | Look up company websites of active jobs and count jobs you probably can't apply to |
| `npm run jobs:rematch [-- --dry]` | Re-pick the best resume for every job with a description (`--dry` lists the changes only; the server also does this on start) |
| `npm run jobs:recheck` | Remove roles that don't fit your resumes (`-- --dry` to only list them) |
| `npm test` | Server unit tests (`node --test`); set `TEST_DATABASE_URL` to an empty test database to also run the PostgreSQL tests |
| `npm run db:generate --workspace server` | Generate a new migration after editing `schema.js` |

---

## Deployment

The app is a single Node process plus a PostgreSQL database, so any host that can run both works (or use a managed
PostgreSQL such as Neon, Supabase, Railway or RDS and set `DATABASE_URL`). It is a personal
tool: keep it bound to localhost, or set `APP_PASSWORD` and use HTTPS when it is reachable from the internet.

### Option A: Docker Compose (any VPS or your PC)

```bash
cp .env.example .env               # fill in what you need; set APP_PASSWORD and POSTGRES_PASSWORD if exposing
mkdir -p data/import               # copy the import files here (read once by the first-boot seed)
docker compose up -d --build       # starts PostgreSQL ("db") and the app
docker compose logs -f
```

- App: <http://localhost:4000>. The compose file publishes the port on `127.0.0.1` only; remove that prefix to expose it on the network (after setting `APP_PASSWORD`).
- All data lives in PostgreSQL, in the `pgdata` Docker volume. The tables are created and seeded on first start. `./data` is mounted read-only for the seed files and the one-time SQLite import (`docker compose exec career-hunts npm run db:import-sqlite --workspace server`).
- Update: `git pull && docker compose up -d --build`.

Plain Docker:

```bash
docker build -t career-hunts .
docker run -d --name career-hunts -p 127.0.0.1:4000:4000 --env-file .env -e DATABASE_URL=postgres://user:pass@host:5432/career_hunts career-hunts
```

The image does not include Chromium. For JS-rendered portals, run outside Docker with `SCRAPE_HEADLESS=true`, or extend
the image with `npx playwright install --with-deps chromium`.

### Option B: Ubuntu VPS with PM2 and Nginx (HTTPS)

```bash
# 1. Node 22 + tools
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs nginx postgresql
sudo -u postgres psql -c "CREATE USER career WITH PASSWORD 'change-me';" -c "CREATE DATABASE career_hunts OWNER career;"
sudo npm i -g pm2

# 2. App
git clone https://github.com/azamali1144/career-hunts.git && cd career-hunts
npm ci
cp .env.example .env && nano .env      # DATABASE_URL, HOST=127.0.0.1, APP_PASSWORD=..., keys...
# copy data/import/* (scp/rsync)
npm run db:migrate && npm run db:seed
npm run build

# 3. Keep it running
pm2 start "npm run serve" --name career-hunts
pm2 save && pm2 startup                 # follow the printed command
```

`/etc/nginx/sites-available/career-hunts`:

```nginx
server {
  server_name jobs.example.com;
  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    # Server-sent events for the live sync drawer
    proxy_buffering off;
    proxy_read_timeout 1h;
  }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/career-hunts /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt-get install -y certbot python3-certbot-nginx && sudo certbot --nginx -d jobs.example.com
```

### Option C: Railway / Render / Fly.io

Deploy the Dockerfile, add the platform's PostgreSQL (or any managed PostgreSQL) and set `DATABASE_URL` to it. No
volume is needed: everything is in the database. Set `HOST=0.0.0.0` and `APP_PASSWORD` too. Upload the resumes from
**Settings**; to seed, copy the import files to the instance and run `npm run db:seed` from a shell.

### Option D: Windows, always on

```powershell
npm i -g pm2 pm2-windows-startup
pm2-startup install
npm run build
pm2 start "npm run serve" --name career-hunts
pm2 save
```

---

## API reference

All endpoints are under `/api` and return JSON.

| Method & path | Description |
|---|---|
| `GET /health` | `{ ok, ai, smtp }` |
| `GET /jobs` | Feed. Query: `resume`, `fit`, `status`, `email=sent\|not_sent`, `workMode`, `new`, `newToday`, `applied`, `interviews`, `overdue`, `q`, `companyId`, `ids`, `includeInactive`, `country`, `city`, `area` (`__none` = not set), `sort=newest\|match\|match_asc\|fit\|company\|status\|followup\|location` (lists are comma-separated) |
| `GET /jobs/kpis` | KPI counts. Query: `country`, `city`, `area` |
| `GET /locations` | Country › city › area tree with `companies`, `withCareers`, `unsynced`, `jobs`, `newJobs` at every level |
| `GET /jobs/export.csv` | CSV of the same query |
| `GET /jobs/:id` | Job + application + timeline + description |
| `POST /jobs` | Add a job manually `{ companyId, title, jobUrl?, location?, techStack?, description? }` |
| `PATCH /jobs/:id/seen` | Mark seen |
| `POST /jobs/seen-all` | Mark all seen |
| `POST /jobs/bulk` | `{ ids, action: "seen"\|"applied"\|"status", status? }` |
| `PATCH /jobs/:id/application` | `{ status?, emailSent?, notes?, followUpDate?, recipientEmail? }` |
| `GET /studio/:jobId` | Apply studio state |
| `POST /studio/:jobId/resume` | Tailor `{ kind?: "AI"\|"SDE", summary?, headline?, accepted?: string[], rejected?: string[] }` → ATS scores, keyword buckets, history + files. Without `accepted`/`rejected` the saved decisions are reused |
| `POST /studio/:jobId/cover-letter` · `PUT` `{ text }` | Generate / save cover letter |
| `POST /studio/:jobId/email` · `PUT` `{ subject, body, recipientEmail }` | Generate / save email |
| `POST /studio/:jobId/email/send` | Send via SMTP with attachments |
| `POST /studio/:jobId/attachments/resume\|cover-letter/own` (multipart `file`) · `DELETE` | Attach your own PDF/DOCX for this job / go back to the app's version |
| `GET /studio/:jobId/files/resume.pdf\|resume.docx\|cover-letter.pdf` | Downloads, saved as `Resume.pdf`, `Resume.docx`, `Cover letter.pdf` (SMTP attachments use the same names) |
| `GET /resumes` · `GET /resumes/:kind` · `POST /resumes/:kind` (multipart `file`) | Base resumes |
| `GET /companies` | Query: `q`, `status=active\|no_roles\|error\|unchecked`, `careers=yes\|no`, `country`, `city`, `area` |
| `GET /companies/stats` | Counts (same location query) |
| `POST /companies` · `PATCH /companies/:id` | Add / edit (`country`, `city`, `area` included) |
| `POST /companies/import` | Multipart `file` (.csv/.xlsx) + `country`, `city`, `area`, `dryRun=1` to preview. Returns new / already listed / skipped counts per place |
| `POST /companies/:id/scrape` | Sync one company |
| `POST /scrape/run` | Start a sync (202), `409` if one is running. Body: `{ companyIds? }` or `{ country?, city?, area? }` |
| `GET /scrape/status` · `GET /scrape/stream` (SSE) · `GET /scrape/logs` | Progress and history |
| `GET /scrape/schedule` · `PUT /scrape/schedule` `{ cron?, enabled? }` | Cron settings |
| `GET /settings` | Schedule, AI, SMTP, resumes |

---

## Project structure

```
career-hunts/
├── server/
│   ├── drizzle/                 PostgreSQL migrations (generated by drizzle-kit)
│   ├── src/
│   │   ├── index.js             boot: migrate → first-boot seed → resumes → cron → HTTP
│   │   ├── app.js               Express app, optional Basic auth, static SPA
│   │   ├── config.js            env + paths
│   │   ├── db/                  schema, pg client, migrate, seed, importers (HTML + XLSX), SQLite import
│   │   ├── routes/              REST endpoints
│   │   ├── scraper/             fetcher, ATS adapters, run loop, scheduler, CLI
│   │   ├── services/            fit scoring, keywords, resumes, queries, mailer, Claude client
│   │   └── studio/              resume parser, tailoring + ATS score, renderers, cover letter, email
│   └── test/                    node:test unit tests
├── web/
│   └── src/                     React app (components/, lib/)
├── data/                        one-time inputs: seed files, old SQLite file (git-ignored)
├── Dockerfile · docker-compose.yml
└── .env.example
```

**Adding an ATS adapter**: add an object with `name`, `reliable`, `match(url, html)` and `list(url, html)` to
`server/src/scraper/adapters/index.js` and include it in `ADAPTERS`. `list` returns `[{ title, url, location?, description? }]`.

**Adding a skill keyword**: add a `K('Name', ['alias', ...], 'ai'|'sde'|'both')` entry in
`server/src/services/keywords.js`. Fit scoring, the ATS score and tailoring pick it up automatically.

---

## Data, privacy and backups

- Your resumes, applications and every generated document live in your PostgreSQL database; the seed files stay in `data/`, which git ignores.
- Emails shown in the app come only from the sheet or the companies' own pages. The app never guesses addresses.
- The scraper only requests the careers URLs in the database, three at a time with delays, and identifies itself as a personal job tracker.
- With Claude enabled, the job text and your resume text are sent to the Anthropic API for scoring and writing.
- **Backup**: `pg_dump -Fc "$DATABASE_URL" -f career-hunts.dump` (restore with `pg_restore -d "$DATABASE_URL" --clean career-hunts.dump`). With compose: `docker compose exec db pg_dump -U career -Fc career_hunts > career-hunts.dump`.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `[db] Could not connect to PostgreSQL` / `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL isn't running or `DATABASE_URL` is wrong. Windows: start the `postgresql-x64-17` service (services.msc). Docker: `docker compose up -d db`. |
| `password authentication failed for user "career"` | The user/password in `DATABASE_URL` doesn't match the one you created in psql. |
| `database "career_hunts" does not exist` | Run the `CREATE DATABASE` step in [Database](#database-postgresql). |
| `npm install` fails with `node-gyp` / Visual Studio errors | You have an old checkout. Run `git pull`, delete `node_modules`, then `npm install` again. |
| Feed is empty | Check `data/import/` has both files, then `npm run db:seed`. |
| "resume has not been uploaded" | Upload in **Settings** (stored in the database). |
| A company always shows *Fetch error* | Open the careers URL in a browser. Fix it in **Companies**. JS-only portals need `SCRAPE_HEADLESS=true` + `npx playwright install chromium`. |
| SMTP "Invalid login" | Gmail needs 2-Step Verification and an App Password. |
| Sync drawer does not update behind Nginx | Add `proxy_buffering off;` (see Nginx config above). |
| Port 4000 in use | Set `PORT=4010` in `.env` (and `API_URL=http://localhost:4010` when running `npm run dev`). |

---

## Known limitations

- Careers sites change often. The structured adapters (Workable, JazzHR, Pinpoint, Greenhouse, Lever, Frappe) are dependable; the generic HTML extraction is a heuristic and can miss roles or pick up a stray heading. Each new role is still checked by the fit engine before it reaches the feed.
- The tailored PDF reproduces the base resume's structure (section order, headings, bullet groups, header alignment) in a clean single-column ATS layout using Inter; it does not copy every visual detail of the original design.
- The local engine's tailoring and letters are template-based. Set `ANTHROPIC_API_KEY` for more natural writing.
- Single user, no accounts. Use `APP_PASSWORD` and HTTPS for remote access.
