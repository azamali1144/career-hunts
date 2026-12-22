/** Thin fetch wrapper for the career-hunts API. */
async function request(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}

const qs = (params = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  jobs: (params) => request('GET', `/api/jobs${qs(params)}`),
  kpis: (params) => request('GET', `/api/jobs/kpis${qs(params)}`),
  healthSummary: (params) => request('GET', `/api/jobs/health-summary${qs(params)}`),
  locations: () => request('GET', '/api/locations'),
  job: (id) => request('GET', `/api/jobs/${id}`),
  exportUrl: (params) => `/api/jobs/export.csv${qs(params)}`,
  markSeen: (id) => request('PATCH', `/api/jobs/${id}/seen`, { isNew: false }),
  markAllSeen: () => request('POST', '/api/jobs/seen-all'),
  deleteJob: (id) => request('DELETE', `/api/jobs/${id}`),
  recheck: (dryRun) => request('POST', `/api/jobs/recheck${dryRun ? '?dryRun=1' : ''}`),
  bulk: (ids, action, status) => request('POST', '/api/jobs/bulk', { ids, action, status }),
  updateApplication: (id, patch) => request('PATCH', `/api/jobs/${id}/application`, patch),
  addJob: (data) => request('POST', '/api/jobs', data),

  studio: (id) => request('GET', `/api/studio/${id}`),
  tailor: (id, body) => request('POST', `/api/studio/${id}/resume`, body),
  coverLetter: (id, body) => request('POST', `/api/studio/${id}/cover-letter`, body),
  saveCoverLetter: (id, text) => request('PUT', `/api/studio/${id}/cover-letter`, { text }),
  email: (id, body) => request('POST', `/api/studio/${id}/email`, body),
  saveEmail: (id, body) => request('PUT', `/api/studio/${id}/email`, body),
  sendEmail: (id) => request('POST', `/api/studio/${id}/email/send`),
  attachments: (id) => request('GET', `/api/studio/${id}/attachments`),
  prepareAttachments: (id) => request('POST', `/api/studio/${id}/attachments`),
  // part: resume | cover-letter
  uploadAttachment: (id, part, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('POST', `/api/studio/${id}/attachments/${part}/own`, fd);
  },
  removeAttachment: (id, part) => request('DELETE', `/api/studio/${id}/attachments/${part}/own`),
  attachmentUrl: (id, name) => `/api/studio/${id}/attachments/${name}`,
  fileUrl: (id, name) => `/api/studio/${id}/files/${name}`,

  companies: (params) => request('GET', `/api/companies${qs(params)}`),
  companyStats: (params) => request('GET', `/api/companies/stats${qs(params)}`),
  addCompany: (data) => request('POST', '/api/companies', data),
  updateCompany: (id, data) => request('PATCH', `/api/companies/${id}`, data),
  scrapeCompany: (id) => request('POST', `/api/companies/${id}/scrape`),
  importCompanies: (file, fields) => {
    const fd = new FormData();
    fd.append('file', file);
    for (const [k, v] of Object.entries(fields)) if (v) fd.append(k, v);
    return request('POST', '/api/companies/import', fd);
  },

  scrapeRun: (body = {}) => request('POST', '/api/scrape/run', body),
  scrapeStatus: () => request('GET', '/api/scrape/status'),
  scrapeLogs: () => request('GET', '/api/scrape/logs'),
  schedule: (body) => request('PUT', '/api/scrape/schedule', body),

  exclusions: () => request('GET', '/api/exclusions'),
  addExclusions: (body) => request('POST', '/api/exclusions', body),
  removeExclusion: (id) => request('DELETE', `/api/exclusions/${id}`),

  settings: () => request('GET', '/api/settings'),
  aiUsage: () => request('GET', '/api/settings/ai-usage'),
  saveProfile: (body) => request('PUT', '/api/settings/profile', body),
  uploadResume: (kind, file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('POST', `/api/resumes/${kind}`, fd);
  },
};
