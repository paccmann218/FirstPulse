import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check, DoorOpen, Flame, HeartPulse, ImagePlus, Languages, LifeBuoy, LocateFixed, MapPin, Mic, Minus, Phone, Pill, Plus, RotateCcw,
  Siren, Users, Volume2, Waves, X, Zap,
} from 'lucide-react';
import HoldButton from '@/components/HoldButton';
import VoicePill from '@/components/VoicePill';
import StatusMark from '@/components/StatusMark';
import MapView from '@/components/app/MapView';
import { PriorityChip, SignalMark, Wordmark } from '@/components/app/brand';
import { loadConfig, type AppConfig } from '@/lib/config';
import { api, uploadFile, type CitizenStatus, type Priority, type SubmitResult } from '@/lib/api';
import { CATEGORY, LANGUAGE_LABEL, PRIORITY, uuid } from '@/lib/meta';
import { cn } from '@/lib/utils';

const QUICK = [
  { label: 'Water is rising', icon: Waves, tone: 'text-sky' },
  { label: 'Someone is trapped', icon: LifeBuoy, tone: 'text-signal' },
  { label: 'Someone is injured', icon: HeartPulse, tone: 'text-signal' },
  { label: 'We need to evacuate', icon: DoorOpen, tone: 'text-amber-deep' },
  { label: 'Fire', icon: Flame, tone: 'text-amber-deep' },
  { label: 'Need medicine', icon: Pill, tone: 'text-ok' },
];
const PRESETS: { name: string; at: [number, number] }[] = [
  { name: 'Meyerland', at: [-95.4655, 29.6879] },
  { name: 'Fifth Ward', at: [-95.3349, 29.7995] },
  { name: 'Kingwood', at: [-95.2036, 30.0441] },
  { name: 'East End', at: [-95.2581, 29.7087] },
  { name: 'Memorial', at: [-95.5807, 29.7712] },
  { name: 'Midtown', at: [-95.3738, 29.7449] },
];

type Phase = 'form' | 'sending' | 'done' | 'error';

const SEND_STEPS = ['Sending your report', 'Reading the photo', 'Understanding the message', 'Triage', 'Alerting rescue teams'];

export default function Report() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [lifeThreat, setLifeThreat] = useState(false);
  const [people, setPeople] = useState(1);
  const [photo, setPhoto] = useState<File | null>(null);
  const [audio, setAudio] = useState<Blob | null>(null);
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [posSource, setPosSource] = useState<'gps' | 'map' | 'preset' | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>('form');
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clientReportId = useRef(uuid());
  const recog = useRef<any>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoUrl = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);

  useEffect(() => { loadConfig().then(setCfg).catch(() => setError('Could not load configuration.')); }, []);
  useEffect(() => { locate(); }, []);

  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      p => {
        const here: [number, number] = [p.coords.longitude, p.coords.latitude];
        // Outside the Houston demo area? keep the user's choice of a demo neighbourhood instead.
        const inDemo = here[1] > 29.4 && here[1] < 30.3 && here[0] > -95.9 && here[0] < -94.9;
        if (inDemo) { setPos(here); setPosSource('gps'); setAccuracy(Math.round(p.coords.accuracy)); }
        else if (!pos) { setPos(PRESETS[0].at); setPosSource('preset'); }
      },
      () => { if (!pos) { setPos(PRESETS[0].at); setPosSource('preset'); } },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  // ---- voice: on-device dictation (Web Speech API) + the raw clip for responders ----
  async function startVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SR) {
      const r = new SR();
      r.continuous = true;
      r.interimResults = true;
      r.lang = navigator.language || 'en-US';
      r.onresult = (e: any) => {
        let fin = '';
        let tmp = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) fin += t; else tmp += t;
        }
        if (fin) setText(prev => (prev ? `${prev.trim()} ${fin.trim()}` : fin.trim()));
        setInterim(tmp);
      };
      r.onerror = () => undefined;
      try { r.start(); recog.current = r; } catch { /* ignore */ }
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunks.current = [];
      mr.ondataavailable = ev => ev.data.size && chunks.current.push(ev.data);
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks.current, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 2000) setAudio(blob);
      };
      mr.start();
      recorder.current = mr;
    } catch { /* mic denied: dictation may still work */ }
  }
  function stopVoice() {
    recog.current?.stop?.();
    recog.current = null;
    setInterim('');
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recorder.current = null;
  }

  async function send() {
    if (!pos) { setError('We need your location to send help.'); return; }
    if (!text.trim() && !photo && !audio) { setError('Tell us what is happening, record a voice note, or add a photo.'); return; }
    setError(null);
    setPhase('sending');
    setStep(0);
    const ticker = window.setInterval(() => setStep(s => Math.min(s + 1, SEND_STEPS.length - 1)), 900);
    try {
      const [photoKey, audioKey] = await Promise.all([
        photo ? uploadFile(photo, photo.type || 'image/jpeg') : Promise.resolve(undefined),
        audio ? uploadFile(audio, (audio.type || 'audio/webm').split(';')[0]) : Promise.resolve(undefined),
      ]);
      const t0 = performance.now();
      const res = await api.submitReport({
        text: text.trim(),
        location: { lat: pos[1], lon: pos[0] },
        lifeThreat,
        peopleCount: people,
        photoKey,
        audioKey,
        clientReportId: clientReportId.current,
        source: 'web',
      });
      // v2 accepts in milliseconds (202) and triages asynchronously; v1 answered with the triage inline.
      setResult(res.priority ? res : { ...res, reportId: clientReportId.current, status: 'RECEIVED', elapsedMs: Math.round(performance.now() - t0) });
      setPhase('done');
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
      setPhase('error');
    } finally {
      window.clearInterval(ticker);
    }
  }

  function reset() {
    setText(''); setPhoto(null); setAudio(null); setLifeThreat(false); setPeople(1);
    setResult(null); setError(null); setPhase('form'); clientReportId.current = uuid();
  }

  function toggleQuick(q: string) {
    const token = `${q}.`;
    setText(t => (t.includes(token) ? t.replace(token, '').replace(/\s{2,}/g, ' ').trim() : t ? `${t.trim()} ${token}` : token));
  }

  const area = posSource === 'preset' && pos ? PRESETS.find(p => p.at[0] === pos[0] && p.at[1] === pos[1])?.name ?? null : null;
  const where = posSource === 'gps' ? `GPS ±${accuracy ?? '?'} m` : posSource === 'map' ? 'Pinned on map' : area ?? 'Finding you…';
  const hasContent = !!(text.trim() || photo || audio);

  return (
    <div className="grain min-h-screen bg-paper">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4 lg:h-16 lg:max-w-6xl lg:px-8">
          <Wordmark />
          <a href="tel:911" className="inline-flex items-center gap-1.5 rounded-full border border-signal/25 bg-signal-soft px-3 py-1.5 text-xs font-semibold text-signal-deep">
            <Phone className="size-3.5" /> Call 911 if you can
          </a>
        </div>
      </header>

      <AnimatePresence mode="wait">
        {phase === 'form' || phase === 'error' ? (
          <motion.main
            key="form"
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
            className="mx-auto max-w-xl px-4 pb-56 pt-6 lg:max-w-6xl lg:px-8 lg:pb-20 lg:pt-12"
          >
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
              <div>
                <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-signal">
                  <SignalMark className="size-4" /> Emergency report
                </p>
                <h1 className="mt-3 font-display text-[42px] leading-[1.02] text-ink lg:text-[64px]">Tell us what’s happening.</h1>
                <p className="mt-2 text-[15px] text-muted lg:text-base">Write or speak in any language. Responders read it in theirs.</p>
              </div>
              <ul className="hidden gap-2 lg:flex">
                {[
                  { icon: Languages, t: 'Any language' },
                  { icon: Zap, t: 'Saved in under a second' },
                  { icon: Users, t: 'Sent to your area’s team' },
                ].map(x => (
                  <li key={x.t} className="inline-flex items-center gap-2 rounded-full border border-line bg-card/70 px-3.5 py-2 text-xs font-medium text-ink-2">
                    <x.icon className="size-3.5 text-muted" /> {x.t}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7 grid gap-4 lg:mt-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-6">
              {/* ---------- the report sheet ---------- */}
              <div className="min-w-0">
                <div className="overflow-hidden rounded-[28px] border border-line bg-card shadow-card">
                  <section className="p-5 sm:p-6">
                    <SectionLabel n="01" title="What’s happening" hint="Any language" />
                    <div className="mt-4 rounded-2xl border border-line bg-paper/50 transition focus-within:border-ink/25 focus-within:bg-card focus-within:shadow-[0_0_0_4px_rgb(14_26_43/0.04)]">
                      <textarea
                        value={interim ? `${text}${text ? ' ' : ''}${interim}` : text}
                        onChange={e => setText(e.target.value)}
                        rows={4}
                        placeholder="Water is coming into the house and my grandmother can’t walk…"
                        className="block w-full resize-none bg-transparent px-4 pb-2 pt-4 text-[17px] leading-relaxed text-ink outline-none placeholder:text-faint"
                      />
                      <div className="flex items-center gap-2 border-t border-dashed border-line px-2.5 py-2.5">
                        <VoicePill
                          mode="toggle"
                          reactive="mic"
                          accentColor="#E5372B"
                          background="#0E1A2B"
                          iconColor="#F7F4EE"
                          size={40}
                          ariaLabel="Record a voice note"
                          slideToCancel={false}
                          onStart={() => startVoice()}
                          onStop={() => stopVoice()}
                        />
                        <span className="mr-auto pl-1 text-xs leading-tight text-muted">
                          {audio
                            ? <span className="inline-flex items-center gap-1 font-medium text-ok"><Check className="size-3.5" strokeWidth={3} /> Voice note attached</span>
                            : 'Tap to speak'}
                        </span>
                        {photoUrl && (
                          <span className="relative">
                            <img src={photoUrl} alt="Your photo" className="size-10 rounded-xl object-cover ring-2 ring-card" />
                            <button onClick={() => setPhoto(null)} aria-label="Remove photo" className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-paper">
                              <X className="size-3" />
                            </button>
                          </span>
                        )}
                        <button
                          onClick={() => fileInput.current?.click()}
                          className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3.5 py-2 text-[13px] font-medium text-ink transition hover:border-ink/20 hover:bg-paper"
                        >
                          <ImagePlus className="size-4" /> {photo ? 'Change' : 'Photo'}
                        </button>
                        <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={e => setPhoto(e.target.files?.[0] ?? null)} />
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {QUICK.map(q => {
                        const on = text.includes(`${q.label}.`);
                        return (
                          <button
                            key={q.label}
                            onClick={() => toggleQuick(q.label)}
                            aria-pressed={on}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition',
                              on ? 'border-ink bg-ink text-paper' : 'border-line bg-paper/60 text-ink-2 hover:border-ink/20 hover:bg-card',
                            )}
                          >
                            <q.icon className={cn('size-3.5', on ? 'text-paper' : q.tone)} /> {q.label}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="border-t border-line p-5 sm:p-6">
                    <SectionLabel n="02" title="Who needs help" />
                    <button
                      onClick={() => setLifeThreat(v => !v)}
                      aria-pressed={lifeThreat}
                      className={cn(
                        'mt-4 flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition',
                        lifeThreat ? 'border-signal/50 bg-signal-soft shadow-[0_0_0_4px_rgb(229_55_43/0.08)]' : 'border-line bg-paper/50 hover:border-ink/20',
                      )}
                    >
                      <span className={cn('relative flex size-11 shrink-0 items-center justify-center rounded-xl transition', lifeThreat ? 'bg-signal text-white shadow-[0_0_0_4px_rgb(229_55_43/0.18)]' : 'bg-signal-soft text-signal')}>
                        <LifeBuoy className="relative size-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn('block font-semibold', lifeThreat ? 'text-signal-deep' : 'text-ink')}>Someone is trapped or injured</span>
                        <span className="block text-[13px] text-muted">A life is in danger right now. These reports go first.</span>
                      </span>
                      <span className={cn('relative inline-flex h-7 w-12 shrink-0 rounded-full transition', lifeThreat ? 'bg-signal' : 'bg-paper-3')}>
                        <span className={cn('absolute top-1 size-5 rounded-full bg-white shadow transition-all', lifeThreat ? 'left-6' : 'left-1')} />
                      </span>
                    </button>
                    <div className="mt-3 flex items-center gap-4 rounded-2xl border border-line bg-paper/50 p-4">
                      <span className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-paper-2 text-ink sm:flex"><Users className="size-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-ink">People with you</span>
                        <span className="block text-[13px] text-muted">Including yourself</span>
                      </span>
                      <div className="flex items-center rounded-full border border-line bg-card p-1">
                        <button
                          onClick={() => setPeople(p => Math.max(1, p - 1))}
                          disabled={people <= 1}
                          aria-label="Fewer people"
                          className="flex size-8 items-center justify-center rounded-full text-ink transition hover:bg-paper-2 disabled:opacity-30"
                        >
                          <Minus className="size-4" />
                        </button>
                        <span className="w-8 text-center font-mono text-base font-semibold tabular-nums text-ink">{people}</span>
                        <button
                          onClick={() => setPeople(p => Math.min(50, p + 1))}
                          aria-label="More people"
                          className="flex size-8 items-center justify-center rounded-full text-ink transition hover:bg-paper-2"
                        >
                          <Plus className="size-4" />
                        </button>
                      </div>
                    </div>
                  </section>
                </div>
                <p className="mt-4 hidden text-center text-xs text-muted lg:block">Demo system with synthetic data. Not monitored by emergency services.</p>
              </div>

              {/* ---------- where + send ---------- */}
              <div className="min-w-0 lg:sticky lg:top-[88px] lg:self-start">
                <section className="overflow-hidden rounded-[28px] border border-line bg-card shadow-card">
                  <div className="flex items-start justify-between gap-3 p-5 pb-4 sm:px-6">
                    <div>
                      <SectionLabel n="03" title="Where you are" />
                      <p className="mt-2 text-[13px] text-muted">Drag the pin or tap the map if it’s not quite right.</p>
                    </div>
                    <button
                      onClick={locate}
                      title="Use my GPS"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper/60 px-3 py-2 text-xs font-medium text-ink transition hover:bg-card"
                    >
                      <LocateFixed className="size-3.5" /> Locate me
                    </button>
                  </div>
                  <div className="relative">
                    {cfg ? (
                      <MapView
                        cfg={cfg}
                        style="Standard"
                        className="h-60 w-full lg:h-[340px]"
                        pin={pos}
                        zoom={12}
                        center={pos ?? undefined}
                        onPinMove={ll => { setPos(ll); setPosSource('map'); }}
                      />
                    ) : <div className="h-60 w-full animate-pulse bg-paper-2 lg:h-[340px]" />}
                    <div className="pointer-events-none absolute inset-x-0 top-0 flex gap-1.5 overflow-x-auto p-3 [mask-image:linear-gradient(to_right,black_82%,transparent)] [scrollbar-width:none]">
                      {PRESETS.map(p => (
                        <button
                          key={p.name}
                          onClick={() => { setPos(p.at); setPosSource('preset'); }}
                          className={cn(
                            'pointer-events-auto shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur-md transition',
                            area === p.name ? 'border-ink bg-ink text-paper' : 'border-white/70 bg-card/85 text-ink-2 hover:bg-card',
                          )}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {error && <p className="mt-4 rounded-2xl border border-signal/20 bg-signal-soft px-4 py-3 text-sm text-signal-deep">{error}</p>}
                <p className="mt-4 text-center text-xs text-muted lg:hidden">Demo system with synthetic data. Not monitored by emergency services.</p>

                {/* send dock: floating on phones, inline under the map on desktop */}
                <div className="fixed inset-x-3 bottom-3 z-30 pb-[env(safe-area-inset-bottom)] lg:static lg:mt-4 lg:pb-0">
                  <div className="mx-auto max-w-xl rounded-[26px] border border-line bg-card/90 p-2.5 shadow-[0_24px_60px_-24px_rgb(14_26_43/0.5)] backdrop-blur-xl lg:max-w-none lg:bg-card lg:p-3">
                    <div className="flex flex-wrap items-center gap-1.5 px-1.5 pb-2.5 pt-0.5">
                      <DockChip tone={lifeThreat ? 'red' : 'plain'}>{lifeThreat ? 'Life in danger' : 'No one hurt'}</DockChip>
                      <DockChip>{people} {people === 1 ? 'person' : 'people'}</DockChip>
                      <DockChip><MapPin className="size-3" /> {where}</DockChip>
                      {audio && <DockChip tone="ok"><Mic className="size-3" /> voice</DockChip>}
                      {photo && <DockChip tone="ok"><ImagePlus className="size-3" /> photo</DockChip>}
                      {!hasContent && <span className="ml-auto hidden text-[11px] text-faint sm:inline">Add a message, voice note or photo</span>}
                    </div>
                    <HoldButton
                      size="lg"
                      holdTime={1100}
                      backgroundColor="#E5372B"
                      fillColor="#9E1E15"
                      textColor="#FFFFFF"
                      fillTextColor="#FFFFFF"
                      radius={18}
                      glow
                      wave
                      doneLabel="Sending…"
                      onHold={send}
                      icon={<Siren className="size-5" />}
                      className="h-14! w-full text-[17px]! font-semibold!"
                    >
                      Hold to send SOS
                    </HoldButton>
                    <p className="pt-2 text-center text-[11px] text-muted">Hold for a second. It stops accidental sends.</p>
                  </div>
                </div>
              </div>
            </div>
          </motion.main>
        ) : (
          <motion.main
            key={phase}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mx-auto max-w-xl px-4 pb-20 pt-6 lg:pt-12"
          >
            {phase === 'sending' ? (
              <div className="pt-10">
                <div className="flex flex-col items-center text-center">
                  <span className="relative flex size-28 items-center justify-center">
                    <span className="absolute inset-0 rounded-full bg-signal/20 animate-ping-slow" />
                    <span className="absolute inset-4 rounded-full bg-signal/25 animate-ping-slow [animation-delay:600ms]" />
                    <span className="relative size-10 rounded-full bg-signal shadow-[0_0_0_10px_rgb(229_55_43/0.12)]" />
                  </span>
                  <h2 className="mt-8 font-display text-4xl text-ink">Sending your signal…</h2>
                  <p className="mt-2 text-muted">Stay where you are if it’s safe.</p>
                </div>
                <ul className="mx-auto mt-10 max-w-sm space-y-3">
                  {SEND_STEPS.map((s, i) => (
                    <li key={s} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 shadow-card">
                      <StatusMark status={i < step ? 'done' : i === step ? 'running' : 'pending'} size={22} color="#0E1A2B" doneColor="#1F9D6B" />
                      <span className={cn('text-sm', i <= step ? 'text-ink' : 'text-faint')}>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              result && <ResultCard r={result} onReset={reset} />
            )}
          </motion.main>
        )}
      </AnimatePresence>
    </div>
  );
}

function SectionLabel({ n, title, hint }: { n: string; title: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-baseline gap-2.5">
        <span className="font-mono text-[11px] text-signal">{n}</span>
        <span className="text-[15px] font-semibold tracking-tight text-ink">{title}</span>
      </h2>
      {hint && <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-faint">{hint}</span>}
    </div>
  );
}

function DockChip({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'red' | 'ok' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[10.5px] leading-none',
        tone === 'red' && 'bg-signal-soft text-signal-deep',
        tone === 'ok' && 'bg-ok-soft text-ok',
        tone === 'plain' && 'bg-paper-2 text-ink-2',
      )}
    >
      {tone === 'red' && <span className="size-1.5 rounded-full bg-signal" />}
      {children}
    </span>
  );
}

function ResultCard({ r: initial, onReset }: { r: SubmitResult; onReset: () => void }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [live, setLive] = useState<CitizenStatus | null>(null);
  const asyncMode = !initial.priority;
  // v2: the report is already safe; poll the public status endpoint until triage lands.
  useEffect(() => {
    if (!asyncMode) return;
    let stop = false;
    const started = Date.now();
    const tick = async () => {
      try {
        const s = await api.reportStatus(initial.reportId);
        if (!stop) setLive(s);
        if (s.priority && s.status !== 'RECEIVED' && (s.reply || s.status === 'REVIEW')) return;
      } catch { /* keep polling */ }
      if (!stop && Date.now() - started < 180_000) window.setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; };
  }, [asyncMode, initial.reportId]);
  const r: SubmitResult = live?.priority && live.status !== 'RECEIVED'
    ? { ...initial, priority: live.priority as Priority, category: live.category, summary: live.summary, reply: live.reply,
        replyEn: live.replyEn, language: live.language, replyAudioUrl: live.replyAudio ? `/${live.replyAudio}` : null, status: live.status }
    : initial;
  const triaged = !!r.priority;
  const meta = r.priority ? PRIORITY[r.priority] : null;
  useEffect(() => { if (r.replyAudioUrl) audioRef.current?.play().catch(() => undefined); }, [r.replyAudioUrl]);
  return (
    <div>
      <div className="flex flex-col items-center pt-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-ok text-white shadow-[0_0_0_10px_rgb(31_157_107/0.12)]">
          <Check className="size-8" strokeWidth={3} />
        </span>
        <h1 className="mt-6 font-display text-[40px] leading-tight text-ink">Your signal got through.</h1>
        <p className="mt-1 font-mono text-xs text-muted">
          Report {r.reportId.slice(-6)} · {asyncMode ? `safely stored in ${initial.elapsedMs ?? '–'} ms` : r.elapsedMs ? `${(r.elapsedMs / 1000).toFixed(1)} s` : ''}
        </p>
      </div>

      <section className="mt-8 rounded-3xl border border-line bg-card p-5 shadow-card" style={{ borderColor: meta ? `${meta.color}55` : undefined }}>
        <div className="flex items-center justify-between">
          {r.priority ? <PriorityChip priority={r.priority} long size="lg" /> : <PriorityChip size="lg" />}
          {r.category && <span className="text-sm text-muted">{CATEGORY[r.category]?.label}</span>}
        </div>
        {triaged ? (
          <p className="mt-4 text-[19px] leading-relaxed text-ink" dir="auto">{r.reply}</p>
        ) : (
          <div className="mt-4 flex items-start gap-3">
            <StatusMark status="running" size={22} color="#0E1A2B" />
            <p className="text-[17px] leading-relaxed text-ink">
              Your report is saved and already on the responders’ map. Our AI is assessing it now — reports where someone is trapped or hurt go first.
            </p>
          </div>
        )}
        {live?.status === 'REVIEW' && (
          <p className="mt-3 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber-deep">A responder is reviewing your report personally.</p>
        )}
        {r.language && r.language !== 'en' && (
          <p className="mt-3 border-t border-line pt-3 text-sm text-muted">{r.replyEn}</p>
        )}
        {r.replyAudioUrl && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl bg-paper px-3 py-2">
            <Volume2 className="size-4 text-ink" />
            <audio ref={audioRef} src={r.replyAudioUrl} controls className="h-9 w-full" />
          </div>
        )}
      </section>

      <section className="mt-4 rounded-3xl border border-line bg-card p-5 shadow-card">
        <ol className="space-y-4">
          {[
            { t: 'Received', d: 'Stored and visible to responders', done: true },
            { t: 'Triaged', d: r.summary || 'Assessing…', done: triaged },
            { t: r.priority === 'P1' || r.priority === 'P2' ? 'Rescue teams alerted' : 'Queued for responders', d: r.address ? `Near ${r.address.split(',').slice(0, 2).join(',')}` : 'Routed by zone', done: triaged },
          ].map((s, i) => (
            <li key={s.t} className="flex gap-3">
              {s.done
                ? <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-ok-soft text-ok"><Check className="size-3.5" strokeWidth={3} /></span>
                : <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center"><StatusMark status="running" size={20} color="#0E1A2B" /></span>}
              <div>
                <div className="text-sm font-semibold text-ink">{s.t}</div>
                <div className="text-sm text-muted">{s.d}</div>
              </div>
              {i === 2 && <SignalMark className="ml-auto size-5" />}
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-6 flex items-center justify-center gap-3">
        <button onClick={onReset} className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-5 py-3 text-sm font-medium text-ink">
          <RotateCcw className="size-4" /> Send another report
        </button>
        <Link to="/" className="text-sm text-muted underline-offset-2 hover:underline">Home</Link>
      </div>
      <p className="mt-6 text-center text-xs text-muted">{LANGUAGE_LABEL[r.language || 'en'] ?? r.language} detected · Demo system — call 911 in a real emergency</p>
    </div>
  );
}
