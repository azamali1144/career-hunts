import { config } from '../config.js';

const UA = 'Mozilla/5.0 (compatible; career-hunts/0.1; personal job tracker)';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const jitter = (min = 400, max = 1800) => sleep(min + Math.random() * (max - min));

const SSL_CODES = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/i;

/**
 * GET/POST a URL with a timeout. Never throws for HTTP errors; returns
 * { ok, status, url, text, json, sslOk, error }.
 */
export async function httpFetch(url, { method = 'GET', body, headers = {}, timeoutMs = config.scrape.timeoutMs, as = 'text' } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      body: body && typeof body !== 'string' ? JSON.stringify(body) : body,
      headers: {
        'user-agent': UA,
        accept: as === 'json' ? 'application/json' : 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    if (as === 'json') {
      try { json = JSON.parse(text); } catch { /* not json */ }
    }
    return { ok: res.ok, status: res.status, url: res.url || url, text, json, sslOk: url.startsWith('https') ? true : null };
  } catch (err) {
    const code = err.cause?.code || err.code || err.name;
    const msg = err.name === 'AbortError' ? `timeout after ${timeoutMs}ms` : `${code || ''} ${err.cause?.message || err.message}`.trim();
    return { ok: false, status: 0, url, text: '', json: null, sslOk: SSL_CODES.test(`${code} ${msg}`) ? false : null, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

let browserPromise = null;

/** Render a JS-heavy page with headless Chromium (optional Playwright dependency). */
export async function renderWithBrowser(url, { force = false } = {}) {
  if (!config.scrape.headless && !force) return null;
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    if (!force) console.warn('[scraper] SCRAPE_HEADLESS=true but playwright is not installed (npm i playwright && npx playwright install chromium).');
    return null;
  }
  browserPromise ||= playwright.chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
  const browser = await browserPromise;
  const page = await browser.newPage({ userAgent: UA });
  try {
    const res = await page.goto(url, { waitUntil: 'networkidle', timeout: config.scrape.timeoutMs * 2 });
    await page.waitForTimeout(1500);
    return { ok: true, status: res?.status() || 200, url: page.url(), text: await page.content(), sslOk: true };
  } catch (err) {
    return { ok: false, status: 0, url, text: '', error: err.message };
  } finally {
    await page.close();
  }
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise;
  browserPromise = null;
  await b.close();
}
