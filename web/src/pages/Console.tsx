import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight, CheckCircle2, ClipboardList, Clock, Languages, LogOut, MapPin, Radio, Sparkles, Truck, Users, X,
} from 'lucide-react';
import AnimatedList from '@/components/AnimatedList';
import BellToggle from '@/components/BellToggle';
import SwipeToast from '@/components/SwipeToast';
import SloshGauge from '@/components/SloshGauge';
import Grainient from '@/components/Grainient';
import MapView from '@/components/app/MapView';
import { CategoryIcon, PriorityChip, SignalMark, Wordmark } from '@/components/app/brand';
import { loadConfig, type AppConfig, type Team } from '@/lib/config';
import { api, ApiError, getToken, signIn, signOut, tokenClaims, type Priority, type ReportDetail, type ReportSummary, type Status } from '@/lib/api';
import { CATEGORY, LANGUAGE_LABEL, PRIORITY, UNIT_LABEL, shortId, timeAgo } from '@/lib/meta';
import { cn } from '@/lib/utils';

const POLL_MS = 4000;
const RANK: Record<string, number> = { P1: 0, P2: 1, P3: 2, P4: 3 };

export default function Console() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [authed, setAuthed] = useState<boolean>(() => !!getToken());
  useEffect(() => { loadConfig().then(setCfg); }, []);
  if (!cfg) return <div className="grain flex min-h-screen items-center justify-center bg-paper"><SignalMark /></div>;
  return authed ? <Dashboard cfg={cfg} onSignOut={() => { signOut(); setAuthed(false); }} /> : <Login cfg={cfg} onDone={() => setAuthed(true)} />;
}

// ---------------------------------------------------------------- login
function Login({ cfg, onDone }: { cfg: AppConfig; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<false | 'form' | 'demo'>(false);
  const [err, setErr] = useState<string | null>(null);
  async function go(kind: 'form' | 'demo', user: string, pass: string) {
    setBusy(kind); setErr(null);
    try { await signIn(user.trim(), pass); onDone(); } catch (x: any) { setErr(x.message); setBusy(false); }
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    go('form', email, password);
  }
  function demoSignIn() {
    if (!cfg.demo) return;
    // Fill the form so it's visible what happens, then sign in with the public demo responder.
    setEmail(cfg.demo.email); setPassword(cfg.demo.password);
    go('demo', cfg.demo.email, cfg.demo.password);
  }
  return (
    <div className="grain grid min-h-screen bg-paper lg:grid-cols-2">
      <div className="relative hidden overflow-hidden lg:block">
        <Grainient colors={['#F7F4EE', '#F9D3C4', '#F8E5C2', '#D9E5F7']} speed={0.2} grainAmount={0.05} softness={0.85} contrast={0.9} style={{ width: '100%', height: '100%', position: 'absolute', inset: 0 }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <Wordmark />
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Responder console</p>
            <h1 className="mt-4 max-w-md font-display text-6xl leading-[1.02] text-ink">Every cry for help, on one map.</h1>
            <p className="mt-5 max-w-md text-ink-2/80">Triaged by AI, routed by zone, pushed to the right team’s wrist.</p>
          </div>
          <p className="text-xs text-muted">Synthetic incident · Houston, TX</p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm">
          <div className="lg:hidden"><Wordmark /></div>
          <h2 className="mt-8 font-display text-4xl text-ink lg:mt-0">Sign in</h2>
          <p className="mt-1 text-sm text-muted">Emergency operations staff only.</p>
          {cfg.demo && (
            <>
              <div className="mt-8 rounded-[22px] border border-line bg-card p-4 shadow-card">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-sky-soft text-sky">
                    <Sparkles className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">Just looking around?</p>
                    <p className="mt-0.5 text-sm leading-snug text-muted">Sign in as a demo responder. Every report here is synthetic.</p>
                  </div>
                </div>
                <button type="button" onClick={demoSignIn} disabled={!!busy}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-signal py-3 font-semibold text-white shadow-card transition hover:bg-signal-deep disabled:opacity-60">
                  {busy === 'demo' ? 'Signing in…' : <>Use demo login <ArrowRight className="size-4" /></>}
                </button>
                <p className="mt-2.5 text-center font-mono text-[11px] text-faint">{cfg.demo.email}</p>
              </div>
              <div className="mt-6 flex items-center gap-3 text-xs text-faint">
                <span className="h-px flex-1 bg-line" />or use your own account<span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}
          <label className={cn('block text-xs font-medium text-ink-2', cfg.demo ? 'mt-5' : 'mt-8')}>Email</label>
          <input value={email} onChange={e => setEmail(e.target.value)} type="email" autoComplete="username" required
            className="mt-1.5 w-full rounded-2xl border border-line bg-card px-4 py-3 text-ink shadow-card outline-none focus:border-ink/30" />
          <label className="mt-4 block text-xs font-medium text-ink-2">Password</label>
          <input value={password} onChange={e => setPassword(e.target.value)} type="password" autoComplete="current-password" required
            className="mt-1.5 w-full rounded-2xl border border-line bg-card px-4 py-3 text-ink shadow-card outline-none focus:border-ink/30" />
          {err && <p className="mt-3 text-sm text-signal-deep">{err}</p>}
          <button disabled={!!busy} className="mt-6 w-full rounded-full bg-ink py-3.5 font-semibold text-paper shadow-card transition hover:bg-ink-2 disabled:opacity-60">
            {busy === 'form' ? 'Signing in…' : 'Sign in'}
          </button>
          <p className="mt-6 text-xs text-muted">Secured by Amazon Cognito.</p>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- dashboard
function Dashboard({ cfg, onSignOut }: { cfg: AppConfig; onSignOut: () => void }) {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [filter, setFilter] = useState<'ALL' | Priority>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('report');
  const [toast, setToast] = useState<ReportSummary | null>(null);
  const [sitrepOpen, setSitrepOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const known = useRef<Set<string> | null>(null);
  const claims = tokenClaims();
  const teamsById = useMemo(() => Object.fromEntries(cfg.teams.map(t => [t.id, t])), [cfg.teams]);

  const select = useCallback((id: string | null) => {
    setParams(p => { const n = new URLSearchParams(p); if (id) n.set('report', id); else n.delete('report'); return n; }, { replace: true });
  }, [setParams]);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const res = await api.listReports();
        if (stop) return;
        const fresh = res.reports;
        if (known.current) {
          const newP1 = fresh.find(r => r.priority === 'P1' && !known.current!.has(r.reportId));
          if (newP1) setToast(newP1);
        }
        known.current = new Set(fresh.map(r => r.reportId));
        setReports(fresh);
        setLastSync(Date.now());
        setSyncError(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) { onSignOut(); return; }
        setSyncError((e as Error).message);
      }
    }
    tick();
    const id = window.setInterval(tick, POLL_MS);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { stop = true; window.clearInterval(id); window.clearInterval(clock); };
  }, [onSignOut]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { P1: 0, P2: 0, P3: 0, P4: 0, total: reports.length, open: 0, people: 0, backlog: 0, provisional: 0, review: 0 };
    for (const r of reports) {
      if (r.priority) c[r.priority]++;
      if (r.status !== 'RESOLVED') c.open++;
      if (r.status === 'RECEIVED') c.backlog++;
      if (r.status === 'PROVISIONAL') c.provisional++;
      if (r.status === 'REVIEW') c.review++;
      c.people += r.peopleCount || 0;
    }
    return c;
  }, [reports]);

  const visible = useMemo(() => reports
    .filter(r => (filter === 'ALL' || r.priority === filter) && (teamFilter === 'all' || r.assignedTeam === teamFilter))
    .sort((a, b) => (RANK[a.priority ?? ''] ?? 9) - (RANK[b.priority ?? ''] ?? 9) || b.createdAtMs - a.createdAtMs)
    .slice(0, 200), [reports, filter, teamFilter]);

  return (
    <div className="grain flex h-[100dvh] flex-col bg-paper">
      {/* top bar */}
      <header className="z-20 flex h-16 shrink-0 items-center gap-4 border-b border-line bg-paper/90 px-4 backdrop-blur-md">
        <Wordmark to="/" />
        <div className="hidden h-8 w-px bg-line md:block" />
        <div className="hidden md:block">
          <div className="text-sm font-semibold leading-tight text-ink">Hurricane response · Houston</div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted">
            <span className={cn('size-1.5 rounded-full', syncError ? 'bg-signal' : 'bg-ok')} />
            {syncError ? `sync error: ${syncError}` : lastSync ? `live · synced ${timeAgo(lastSync, now)}` : 'connecting…'}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden items-center gap-1.5 lg:flex">
            {(['P1', 'P2', 'P3', 'P4'] as Priority[]).map(p => (
              <span key={p} className="flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 font-mono text-xs" style={{ color: PRIORITY[p].text }}>
                <span className="size-2 rounded-full" style={{ background: PRIORITY[p].color }} />{p}
                <b className="tabular text-ink">{counts[p]}</b>
              </span>
            ))}
          </div>
          <WristAlerts cfg={cfg} />
          <button onClick={() => setSitrepOpen(true)} className="inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-card hover:bg-ink-2">
            <Sparkles className="size-4" /> <span className="hidden sm:inline">Sitrep</span>
          </button>
          <button onClick={onSignOut} title={`Signed in as ${claims?.email ?? ''}`} className="rounded-full border border-line bg-card p-2 text-muted hover:text-ink">
            <LogOut className="size-4" />
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* feed */}
        <aside className="z-10 flex w-full max-w-[420px] shrink-0 flex-col border-r border-line bg-paper/95 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:max-w-[88%] max-md:shadow-float">
          <div className="grid grid-cols-3 gap-2 p-4 pb-2">
            <Kpi label="Open reports" value={counts.open} icon={ClipboardList} />
            <Kpi label="People" value={counts.people} icon={Users} />
            <Kpi label="Immediate" value={counts.P1} icon={Radio} accent />
          </div>
          {(counts.backlog > 0 || counts.provisional > 0 || counts.review > 0) && (
            <div className="mx-4 mb-1 flex items-center gap-3 rounded-2xl border border-line bg-card px-3 py-2 shadow-card">
              <SloshGauge value={Math.min(100, Math.round((counts.backlog / Math.max(1, counts.total)) * 100))} width={34} height={46}
                liquidColor="#F2A33A" interactive={false} showValue={false} ariaLabel="Triage backlog" />
              <div className="min-w-0 text-xs leading-tight">
                <div className="font-semibold text-ink"><span className="tabular">{counts.backlog}</span> safely received, awaiting AI triage</div>
                <div className="text-muted">
                  {counts.provisional > 0 && <><span className="tabular">{counts.provisional}</span> provisional (rules) · </>}
                  {counts.review > 0 && <><span className="tabular text-amber-deep">{counts.review}</span> held for human review · </>}
                  life-threat lane first
                </div>
              </div>
            </div>
          )}
          <div className="flex items-center gap-1.5 overflow-x-auto px-4 py-2">
            {(['ALL', 'P1', 'P2', 'P3', 'P4'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={cn('rounded-full px-3 py-1.5 text-xs font-medium transition', filter === f ? 'bg-ink text-paper' : 'bg-card text-ink-2 border border-line hover:bg-paper-2')}>
                {f === 'ALL' ? 'All' : f}
              </button>
            ))}
            <select value={teamFilter} onChange={e => setTeamFilter(e.target.value)}
              className="ml-auto rounded-full border border-line bg-card px-3 py-1.5 text-xs text-ink-2 outline-none">
              <option value="all">All teams</option>
              {cfg.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="min-h-0 flex-1 px-2 pb-2">
            {visible.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <SignalMark className="size-10" />
                <p className="mt-4 font-display text-2xl text-ink">Quiet for now.</p>
                <p className="mt-1 text-sm text-muted">New reports appear here the moment they are triaged.</p>
              </div>
            ) : (
              <AnimatedList
                items={visible.map(r => ({ id: r.reportId, title: r.summary || '' }))}
                renderItem={(_, i) => <FeedItem r={visible[i]} team={teamsById[visible[i].assignedTeam ?? '']} now={now} selected={visible[i].reportId === selectedId} />}
                onItemSelect={(_, i) => select(visible[i].reportId)}
                theme="light"
                frame={false}
                selectOnHover={false}
                showGradients
                displayScrollbar={false}
                animation="slide"
                animateOnce
                gap={8}
                radius={20}
                width="100%"
                maxHeight="100%"
                className="h-full"
                itemClassName="p-0! [background:transparent]! [box-shadow:none]!"
              />
            )}
          </div>
        </aside>

        {/* map */}
        <main className="relative min-w-0 flex-1">
          <div className="absolute inset-0">
            <MapView cfg={cfg} reports={reports} teams={cfg.teams} selectedId={selectedId} onSelect={select} className="h-full w-full" />
          </div>
          <TeamLegend teams={cfg.teams} reports={reports} />
          <AnimatePresence>
            {selectedId && <Drawer key={selectedId} id={selectedId} teams={teamsById} onClose={() => select(null)} />}
          </AnimatePresence>
          <AnimatePresence>
            {sitrepOpen && <SitrepPanel onClose={() => setSitrepOpen(false)} />}
          </AnimatePresence>
          <div className="pointer-events-none absolute right-4 top-4 z-30">
            <div className="pointer-events-auto">
              <SwipeToast
                open={!!toast}
                inline
                title={toast ? `${toast.priority} · ${CATEGORY[toast.category ?? 'other']?.label ?? 'Report'}` : ''}
                description={toast ? `${(toast.address || '').split(',')[0]} — ${toast.summary ?? ''}` : ''}
                icon={<span className="flex size-8 items-center justify-center rounded-full bg-signal text-white"><Radio className="size-4" /></span>}
                actionLabel="Open"
                onAction={() => { if (toast) select(toast.reportId); setToast(null); }}
                onClose={() => setToast(null)}
                background="#FFFFFF"
                color="#0E1A2B"
                fuseColor="#E5372B"
                duration={7000}
                width={360}
              />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function Kpi({ label, value, icon: Icon, accent }: { label: string; value: number; icon: any; accent?: boolean }) {
  return (
    <div className={cn('rounded-2xl border p-3 shadow-card', accent ? 'border-signal/25 bg-signal-soft' : 'border-line bg-card')}>
      <div className={cn('flex items-center gap-1.5 text-[11px]', accent ? 'text-signal-deep' : 'text-muted')}><Icon className="size-3.5" />{label}</div>
      <div className={cn('mt-1 font-display text-3xl leading-none tabular', accent ? 'text-signal-deep' : 'text-ink')}>{value}</div>
    </div>
  );
}

function FeedItem({ r, team, now, selected }: { r: ReportSummary; team?: Team; now: number; selected: boolean }) {
  const meta = r.priority ? PRIORITY[r.priority] : null;
  return (
    <div className={cn(
      'group relative cursor-pointer overflow-hidden rounded-[20px] border bg-card p-3.5 pl-4 transition',
      selected ? 'border-ink/30 shadow-float' : 'border-line shadow-card hover:border-ink/15',
      r.status === 'RESOLVED' && 'opacity-60',
    )}>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: meta?.color ?? '#B5AC9C' }} />
      <div className="flex items-center gap-2">
        <PriorityChip priority={r.priority} size="sm" />
        <span className="flex items-center gap-1 text-xs font-medium text-ink-2"><CategoryIcon category={r.category} className="size-3.5" />{CATEGORY[r.category ?? 'other']?.label}</span>
        {!!r.peopleCount && <span className="flex items-center gap-1 text-xs text-muted"><Users className="size-3" />{r.peopleCount}</span>}
        <span className="ml-auto font-mono text-[11px] text-faint">{timeAgo(r.createdAtMs, now)}</span>
      </div>
      <p className="mt-2 line-clamp-2 text-[14px] leading-snug text-ink">{r.summary || 'Awaiting triage…'}</p>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
        <MapPin className="size-3" /><span className="truncate">{(r.address || '').split(',').slice(0, 2).join(',') || `${r.location.lat.toFixed(3)}, ${r.location.lon.toFixed(3)}`}</span>
        {r.language && r.language !== 'en' && <span className="rounded bg-sky-soft px-1.5 py-0.5 font-mono text-sky">{r.language}</span>}
        {team && <span className="ml-auto flex shrink-0 items-center gap-1"><span className="size-1.5 rounded-full" style={{ background: team.color }} />{team.name}</span>}
        {r.status === 'REVIEW' && <span className="shrink-0 rounded bg-amber-soft px-1.5 py-0.5 font-mono text-amber-deep">⚠ review</span>}
        {r.status !== 'TRIAGED' && r.status !== 'REVIEW' && <span className="shrink-0 rounded bg-paper-2 px-1.5 py-0.5 font-mono">{r.status.toLowerCase()}</span>}
      </div>
    </div>
  );
}

function TeamLegend({ teams, reports }: { teams: Team[]; reports: ReportSummary[] }) {
  const byTeam = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of reports) if (r.assignedTeam && (r.priority === 'P1' || r.priority === 'P2') && r.status !== 'RESOLVED') m[r.assignedTeam] = (m[r.assignedTeam] || 0) + 1;
    return m;
  }, [reports]);
  return (
    <div className="absolute bottom-4 left-4 z-10 hidden rounded-2xl border border-line bg-card/90 p-3 shadow-card backdrop-blur md:block">
      <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted">Rescue zones · urgent open</div>
      <ul className="grid grid-cols-2 gap-x-5 gap-y-1.5">
        {teams.map(t => (
          <li key={t.id} className="flex items-center gap-2 text-xs text-ink-2">
            <span className="size-2.5 rounded-sm" style={{ background: t.color, opacity: 0.8 }} />
            <span className="truncate">{t.name}</span>
            <b className="ml-auto tabular text-ink">{byTeam[t.id] || 0}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- report drawer
function Drawer({ id, teams, onClose }: { id: string; teams: Record<string, Team>; onClose: () => void }) {
  const [r, setR] = useState<ReportDetail | null>(null);
  const [busy, setBusy] = useState<Status | null>(null);
  useEffect(() => { api.getReport(id).then(setR).catch(() => undefined); }, [id]);
  async function setStatus(s: Status) {
    setBusy(s);
    try { await api.setStatus(id, s); setR(x => (x ? { ...x, status: s } : x)); } finally { setBusy(null); }
  }
  const team = r?.assignedTeam ? teams[r.assignedTeam] : undefined;
  return (
    <motion.aside
      initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}
      transition={{ type: 'spring', bounce: 0.15, duration: 0.45 }}
      className="absolute bottom-3 right-3 top-3 z-20 flex w-[min(440px,calc(100%-24px))] flex-col overflow-hidden rounded-3xl border border-line bg-card shadow-float"
    >
      <div className="flex items-center gap-2 border-b border-line p-4">
        {r && <PriorityChip priority={r.priority} long />}
        <span className="font-mono text-xs text-muted">#{shortId(id)}</span>
        <button onClick={onClose} className="ml-auto rounded-full p-1.5 text-muted hover:bg-paper-2 hover:text-ink"><X className="size-4" /></button>
      </div>
      {!r ? (
        <div className="flex flex-1 items-center justify-center"><SignalMark /></div>
      ) : (
        <div className="flex-1 overflow-y-auto p-5">
          <h3 className="font-display text-3xl leading-tight text-ink">{CATEGORY[r.category ?? 'other']?.label}{r.peopleCount ? ` · ${r.peopleCount} ${r.peopleCount === 1 ? 'person' : 'people'}` : ''}</h3>
          <p className="mt-1 text-[15px] text-ink-2">{r.summary}</p>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {r.vulnerable?.map(v => <span key={v} className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-medium text-amber-deep">{v.replace('_', ' ')}</span>)}
            {r.hazards?.map(h => <span key={h} className="rounded-full bg-signal-soft px-2.5 py-1 text-xs text-signal-deep">{h}</span>)}
          </div>

          {r.photoUrl && <img src={r.photoUrl} alt="Citizen photo" className="mt-5 max-h-60 w-full rounded-2xl object-cover" />}
          {!!r.photoLabels?.length && (
            <div className="mt-2 flex flex-wrap gap-1">
              {r.photoLabels.slice(0, 10).map(l => <span key={l} className="rounded-md bg-paper-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-2">{l}</span>)}
              <span className="px-1 font-mono text-[10px] text-faint">Rekognition</span>
            </div>
          )}

          <Section title="Why this priority" icon={Sparkles}>
            <p className="text-sm leading-relaxed text-ink-2">{r.rationale}</p>
            <p className="mt-2 font-mono text-[11px] text-faint">{r.triageModel} · {r.triageLatencyMs} ms · confidence {Math.round((r.confidence ?? 0) * 100)}%</p>
          </Section>

          <Section title={`Original message · ${LANGUAGE_LABEL[r.language ?? 'en'] ?? r.language}`} icon={Languages}>
            <p dir="auto" className="text-sm leading-relaxed text-ink">{r.originalText || r.transcript || '—'}</p>
            {r.language !== 'en' && r.textEn && <p className="mt-2 border-t border-line pt-2 text-sm text-muted">{r.textEn}</p>}
            {r.audioUrl && <audio src={r.audioUrl} controls className="mt-3 h-9 w-full" />}
          </Section>

          <Section title="Location & routing" icon={MapPin}>
            <p className="text-sm text-ink">{r.address || `${r.location.lat.toFixed(5)}, ${r.location.lon.toFixed(5)}`}</p>
            <div className="mt-2 flex items-center gap-2 text-sm text-ink-2">
              {team ? <><span className="size-2.5 rounded-full" style={{ background: team.color }} /><b>{team.name}</b><span className="text-muted">· {team.area}</span></> : <span className="text-muted">Outside all rescue zones</span>}
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted"><Truck className="size-3.5" /> Suggested unit: {UNIT_LABEL[r.recommendedUnit ?? 'none']}</div>
            {r.alertedDevices !== undefined && <div className="mt-1 text-xs text-muted">Wrist alerts sent to {r.alertedDevices} device{r.alertedDevices === 1 ? '' : 's'}</div>}
          </Section>
          <p className="mt-4 flex items-center gap-1.5 font-mono text-[11px] text-faint"><Clock className="size-3" /> {new Date(r.createdAtMs).toLocaleString()}</p>
        </div>
      )}
      {r && (
        <div className="grid grid-cols-3 gap-2 border-t border-line p-3">
          {([['ACKNOWLEDGED', 'Acknowledge'], ['DISPATCHED', 'Dispatch'], ['RESOLVED', 'Resolve']] as [Status, string][]).map(([s, label]) => (
            <button key={s} onClick={() => setStatus(s)} disabled={!!busy}
              className={cn('rounded-full py-2.5 text-sm font-medium transition',
                r.status === s ? 'bg-ok text-white' : s === 'DISPATCHED' ? 'bg-ink text-paper hover:bg-ink-2' : 'border border-line bg-paper text-ink hover:bg-paper-2')}>
              {r.status === s ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-4" />{label}d</span> : busy === s ? '…' : label}
            </button>
          ))}
        </div>
      )}
    </motion.aside>
  );
}

function Section({ title, icon: Icon, children }: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <section className="mt-5 rounded-2xl border border-line bg-paper/50 p-4">
      <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted"><Icon className="size-3.5" />{title}</div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- sitrep
function SitrepPanel({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<{ sitrep: string; basedOn: number; model: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.sitrep().then(setData).catch(e => setErr(e.message)); }, []);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-40 flex items-start justify-center bg-ink/20 p-4 pt-16 backdrop-blur-sm" onClick={onClose}>
      <motion.div initial={{ y: 20, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, scale: 0.98 }} onClick={e => e.stopPropagation()}
        className="w-full max-w-2xl overflow-hidden rounded-3xl border border-line bg-card shadow-float">
        <div className="flex items-center gap-2 border-b border-line px-6 py-4">
          <Sparkles className="size-4 text-signal" />
          <h3 className="font-display text-2xl text-ink">Situation report</h3>
          <button onClick={onClose} className="ml-auto rounded-full p-1.5 text-muted hover:bg-paper-2"><X className="size-4" /></button>
        </div>
        <div className="max-h-[65vh] overflow-y-auto px-6 py-5">
          {err ? <p className="text-sm text-signal-deep">{err}</p> : !data ? (
            <div className="space-y-3">{[90, 70, 80, 55, 75].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-paper-2" style={{ width: `${w}%` }} />)}</div>
          ) : (
            <>
              <Markdown text={data.sitrep} />
              <p className="mt-5 font-mono text-[11px] text-faint">Generated by {data.model} from {data.basedOn} reports · verify before acting</p>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => p.startsWith('**') ? <b key={i} className="font-semibold text-ink">{p.slice(2, -2)}</b> : <span key={i}>{p}</span>);
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-ink-2">
      {lines.map((l, i) => {
        const t = l.trim();
        if (!t) return null;
        if (/^#{1,4}\s/.test(t)) return <h4 key={i} className="pt-2 font-semibold text-ink">{inline(t.replace(/^#+\s/, ''))}</h4>;
        if (/^[-*•]\s/.test(t)) return <div key={i} className="flex gap-2 pl-1"><span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-signal/70" /><span>{inline(t.replace(/^[-*•]\s/, ''))}</span></div>;
        return <p key={i}>{inline(t)}</p>;
      })}
    </div>
  );
}

// ---------------------------------------------------------------- wrist alerts (web push -> Galaxy Watch)
function urlB64ToUint8Array(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

function WristAlerts({ cfg }: { cfg: AppConfig }) {
  const [on, setOn] = useState<boolean>(() => { try { return localStorage.getItem('fs.push') === '1'; } catch { return false; } });
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;

  async function enable(team: string) {
    setPicking(false);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notifications are blocked for this site.');
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(cfg.vapidPublicKey) }));
      await api.subscribePush(team, sub.toJSON(), navigator.userAgent.includes('Android') ? 'Android phone → watch' : 'Browser');
      localStorage.setItem('fs.push', '1');
      setOn(true);
      setMsg(`Wrist alerts on for ${team === 'all' ? 'all teams' : cfg.teams.find(t => t.id === team)?.name}`);
    } catch (e: any) {
      setOn(false);
      setMsg(e.message);
    }
    window.setTimeout(() => setMsg(null), 4000);
  }

  return (
    <div className="relative">
      <BellToggle
        size="sm"
        pressed={on}
        onChange={p => { if (p) setPicking(true); else { setOn(false); localStorage.removeItem('fs.push'); } }}
        offLabel="Wrist alerts"
        onLabel="Wrist on"
        color="#0E1A2B"
        background="#FFFFFF"
        onColor="#FFFFFF"
        onBackground="#E5372B"
        disabled={!supported}
      />
      <AnimatePresence>
        {picking && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
            className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-line bg-card p-3 shadow-float">
            <p className="px-1 pb-2 text-xs text-muted">Buzz this device for P1/P2 reports in…</p>
            {[{ id: 'all', name: 'All zones', color: '#0E1A2B', area: 'Incident command' }, ...cfg.teams].map(t => (
              <button key={t.id} onClick={() => enable(t.id)} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-sm hover:bg-paper">
                <span className="size-2.5 rounded-full" style={{ background: t.color }} />
                <span className="font-medium text-ink">{t.name}</span>
                <span className="ml-auto truncate text-[11px] text-muted">{t.area}</span>
              </button>
            ))}
            <button onClick={() => setPicking(false)} className="mt-1 w-full rounded-xl py-1.5 text-xs text-muted hover:bg-paper">Cancel</button>
          </motion.div>
        )}
      </AnimatePresence>
      {msg && <div className="absolute right-0 top-12 z-50 w-64 rounded-xl bg-ink px-3 py-2 text-xs text-paper shadow-float">{msg}</div>}
    </div>
  );
}
