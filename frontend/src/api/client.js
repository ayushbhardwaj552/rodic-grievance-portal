const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

function resolveUrl(url) {
  return url.startsWith('/') ? `${API_BASE}${url}` : url;
}

export async function apiFetch(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData
    ? { ...(options.headers || {}) }
    : { 'Content-Type': 'application/json', ...(options.headers || {}) };

  const res = await fetch(resolveUrl(url), {
    ...options,
    headers,
    credentials: 'include'
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body?.error?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.details = body?.error?.details;
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  return res;
}

export async function downloadFile(url, fallbackName) {
  const res = await fetch(resolveUrl(url), { credentials: 'include' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}

const ALLOWED_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'csv']);
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function validateSelectedFiles(files) {
  if (files.length > 5) {
    return 'Maximum 5 files allowed per upload.';
  }
  for (const f of files) {
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return `File "${f.name}" has unsupported extension .${ext || 'unknown'}.`;
    }
    if (f.size > MAX_FILE_BYTES) {
      return `File "${f.name}" exceeds the 10 MB size limit.`;
    }
  }
  return null;
}

export function formatIst(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d) + ' IST'
  );
}

export function getUrgency(deadlineIso, status, nowIso) {
  if (['Resolved', 'Closed'].includes(status)) {
    return { label: 'Completed', tone: 'slate' };
  }
  if (status === 'Breached') {
    return { label: 'Breached', tone: 'red' };
  }
  if (status === 'Awaiting contractor') {
    return { label: 'Clock Paused', tone: 'amber' };
  }
  const nowMs = nowIso ? new Date(nowIso).getTime() : new Date().getTime();
  const diffHours = (new Date(deadlineIso).getTime() - nowMs) / 3600_000;
  if (diffHours < 0) return { label: 'Overdue', tone: 'red' };
  if (diffHours <= 24) return { label: `${Math.ceil(diffHours)}h left`, tone: 'amber' };
  const days = Math.ceil(diffHours / 24);
  return { label: `~${days}d left`, tone: 'green' };
}
