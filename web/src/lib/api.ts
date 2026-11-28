import { loadConfig } from './config';

export type Priority = 'P1' | 'P2' | 'P3' | 'P4';
export type Status = 'RECEIVED' | 'PROVISIONAL' | 'REVIEW' | 'TRIAGED' | 'ACKNOWLEDGED' | 'DISPATCHED' | 'RESOLVED';

export interface ReportSummary {
  reportId: string;
  createdAt: string;
  createdAtMs: number;
  status: Status;
  priority?: Priority;
  category?: string;
  peopleCount?: number;
  summary?: string;
  location: { lat: number; lon: number };
  address?: string;
  assignedTeam?: string;
  language?: string;
  lifeThreat?: boolean;
  photoKey?: string;
  audioKey?: string;
  vulnerable?: string[];
  recommendedUnit?: string;
  source?: string;
  needsReview?: boolean;
  triageEngine?: string;
}

export interface ReportDetail extends ReportSummary {
  originalText?: string;
  transcript?: string;
  textEn?: string;
  rationale?: string;
  hazards?: string[];
  photoLabels?: string[];
  confidence?: number;
  triageModel?: string;
  triageLatencyMs?: number;
  languageEngine?: string;
  photoUrl?: string;
  audioUrl?: string;
  replyAudioUrl?: string;
  alertedDevices?: number;
}

export interface SubmitPayload {
  text: string;
  clientTranscript?: string;
  location: { lat: number; lon: number };
  lifeThreat: boolean;
  peopleCount?: number;
  photoKey?: string;
  audioKey?: string;
  clientReportId: string;
  contact?: string;
  source?: string;
}

export interface CitizenStatus {
  reportId: string;
  status: string;
  priority?: Priority | '';
  category?: string;
  summary?: string;
  reply?: string;
  replyEn?: string;
  language?: string;
  replyAudio?: string;
  assignedTeam?: string;
  needsReview?: boolean;
}

export interface SubmitResult {
  reportId: string;
  accepted?: boolean;
  duplicate?: boolean;
  priority?: Priority;
  category?: string;
  summary?: string;
  language?: string;
  reply?: string;
  replyEn?: string;
  replyAudioUrl?: string | null;
  address?: string;
  elapsedMs?: number;
  status?: string;
}

// ---------------- auth (Cognito user pool, USER_PASSWORD_AUTH) ----------------
const TOKEN_KEY = 'fs.idToken';

export function getToken(): string | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const { token, exp } = JSON.parse(raw);
    return exp * 1000 > Date.now() + 30_000 ? token : null;
  } catch {
    return null;
  }
}

export function tokenClaims(): Record<string, string> | null {
  const t = getToken();
  if (!t) return null;
  try {
    return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

export function signOut() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

export async function signIn(email: string, password: string) {
  const cfg = await loadConfig();
  const r = await fetch(`https://cognito-idp.${cfg.region}.amazonaws.com/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.1',
      'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth',
    },
    body: JSON.stringify({
      AuthFlow: 'USER_PASSWORD_AUTH',
      ClientId: cfg.userPoolClientId,
      AuthParameters: { USERNAME: email, PASSWORD: password },
    }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.message || 'Sign-in failed');
  const token = data.AuthenticationResult?.IdToken as string;
  if (!token) throw new Error('This account needs a password reset first.');
  const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: claims.exp }));
  return claims;
}

// ---------------- HTTP ----------------
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(path: string, init: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const cfg = await loadConfig();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (init.auth) {
    const t = getToken();
    if (!t) throw new ApiError(401, 'Not signed in');
    headers.Authorization = t;
  }
  const r = await fetch(`${cfg.apiUrl}${path}`, { ...init, headers: { ...headers, ...(init.headers as object) } });
  const text = await r.text();
  let body: any = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { message: text }; }
  if (!r.ok) throw new ApiError(r.status, body.message || body.Message || `HTTP ${r.status}`);
  return body as T;
}

export const api = {
  submitReport: (p: SubmitPayload) => call<SubmitResult>('/reports', { method: 'POST', body: JSON.stringify(p) }),
  reportStatus: (id: string) => call<CitizenStatus>(`/reports/${encodeURIComponent(id)}/status`),
  presignUpload: (contentType: string) =>
    call<{ key: string; url: string; contentType: string }>('/uploads', { method: 'POST', body: JSON.stringify({ contentType }) }),
  listReports: () => call<{ reports: ReportSummary[]; count: number; serverTimeMs: number }>('/reports', { auth: true }),
  getReport: (id: string) => call<ReportDetail>(`/reports/${id}`, { auth: true }),
  setStatus: (id: string, status: Status) =>
    call<{ status: Status }>(`/reports/${id}`, { method: 'PATCH', auth: true, body: JSON.stringify({ status }) }),
  sitrep: () => call<{ sitrep: string; counts: Record<string, number>; basedOn: number; model: string }>('/sitrep', { method: 'POST', auth: true }),
  subscribePush: (team: string, subscription: PushSubscriptionJSON, label: string) =>
    call<{ subscribed: boolean }>('/push/subscribe', { method: 'POST', auth: true, body: JSON.stringify({ team, subscription, label }) }),
};

export async function uploadFile(file: Blob, contentType: string): Promise<string> {
  const { key, url } = await api.presignUpload(contentType);
  const r = await fetch(url, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } });
  if (!r.ok) throw new Error(`Upload failed (${r.status})`);
  return key;
}
