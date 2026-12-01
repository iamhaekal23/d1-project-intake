// public/js/api.js - Layanan Klien API Modul D1 & Integrasi F1/F2/F6 + Jejak Audit
const API_BASE = '/api/v1';

async function request(path, options = {}) {
  const token = localStorage.getItem('token');
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
  const { headers: customHeaders = {}, ...restOptions } = options;

  const response = await fetch(`${API_BASE}${path}`, {
    ...restOptions,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authHeaders,
      ...customHeaders
    }
  });

  const correlationId = response.headers.get('X-Correlation-Id') || null;
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const corr = data.correlationId || correlationId;
    const baseMsg = data.message || `Permintaan gagal (${response.status})`;
    const error = new Error(corr ? `${baseMsg} [${corr}]` : baseMsg);
    error.status = response.status;
    error.code = data.code || null;
    error.correlationId = corr;
    error.body = data;
    throw error;
  }

  return data;
}

// ============================================================================
// 1. AUTENTIKASI F-1 LIVE VS MODE DEMO LOKAL
// ============================================================================
export async function loginF1(emailOrUsername = 'account.manager', password = 'Password123!') {
  return request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ emailOrUsername, password })
  });
}

export async function loginF1Strict(emailOrUsername, password) {
  return request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ emailOrUsername, password, strictF1: true })
  });
}

export async function demoSwitchAccount(payload = { role: 'AM' }) {
  return request('/auth/demo-switch', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function fetchAuthSession() {
  return request('/auth/session');
}

// ============================================================================
// 2. PROYEK KANONIS (MODUL D1)
// ============================================================================
export async function fetchProjects(params = {}) {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.status && params.status !== 'ALL') query.set('status', params.status);
  if (params.q) query.set('q', params.q);
  if (params.pmEmployeeId) query.set('pmEmployeeId', params.pmEmployeeId);
  const qs = query.toString();
  return request(`/projects${qs ? `?${qs}` : ''}`);
}

export async function fetchProjectById(projectId) {
  return request(`/projects/${encodeURIComponent(projectId)}`);
}

export async function fetchProjectIntakeDetail(projectId) {
  return request(`/projects/${encodeURIComponent(projectId)}/intake-detail`);
}

export async function createProject(payload, idempotencyKey = null) {
  return request('/projects', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: JSON.stringify(payload)
  });
}

export async function updateProject(projectId, payload) {
  return request(`/projects/${encodeURIComponent(projectId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload)
  });
}

export async function updateDocumentStatus(projectId, payload) {
  return request(`/projects/${encodeURIComponent(projectId)}/documents-status`, {
    method: 'PATCH',
    body: JSON.stringify(payload)
  });
}

export async function handoverProject(projectId, notes = '', idempotencyKey = null) {
  return request(`/projects/${encodeURIComponent(projectId)}/handover`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: JSON.stringify({ notes })
  });
}

export async function approveProject(projectId, payload = {}, idempotencyKey = null) {
  return request(`/projects/${encodeURIComponent(projectId)}/approve`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: JSON.stringify(payload || {})
  });
}

export async function rejectProject(projectId, notes, idempotencyKey = null) {
  return request(`/projects/${encodeURIComponent(projectId)}/reject`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: JSON.stringify({
      notes,
      reason: notes
    })
  });
}

export async function deleteProject(projectId) {
  return request(`/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE'
  });
}

export function getProjectCharterUrl(projectId) {
  return `${API_BASE}/projects/${encodeURIComponent(projectId)}/charter`;
}

// ============================================================================
// 3. JEJAK AUDIT (APPEND-ONLY / HANYA BACA)
// ============================================================================
export async function fetchAuditLogs(params = {}) {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.order) query.set('order', params.order);
  if (params.objectId) query.set('objectId', params.objectId);
  if (params.action) query.set('action', params.action);
  if (params.outcome) query.set('outcome', params.outcome);
  if (params.correlationId) query.set('correlationId', params.correlationId);
  const qs = query.toString();
  return request(`/audit-logs${qs ? `?${qs}` : ''}`);
}

// ============================================================================
// 4. INTEGRASI REFERENSI HULU (F6 CRM & F2 MASTER SDM)
// ============================================================================
export async function fetchClients() {
  return request('/clients');
}

export async function createTemporaryClient(companyName) {
  return request('/temporary-clients', {
    method: 'POST',
    body: JSON.stringify({ companyName })
  });
}

export async function fetchEmployees() {
  return request('/referensi/sdm');
}