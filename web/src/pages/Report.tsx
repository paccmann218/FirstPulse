import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, Check, ChevronDown, LocateFixed, Minus, Phone, Plus, RotateCcw, Volume2, X } from 'lucide-react';
import HoldButton from '@/components/HoldButton';
import VoicePill from '@/components/VoicePill';
import StatusMark from '@/components/StatusMark';
import MapView from '@/components/app/MapView';
import { PriorityChip, SignalMark, Wordmark } from '@/components/app/brand';
import { loadConfig, type AppConfig } from '@/lib/config';
import { api, uploadFile, type CitizenStatus, type Priority, type SubmitResult } from '@/lib/api';
import { CATEGORY, LANGUAGE_LABEL, PRIORITY, uuid } from '@/lib/meta';
import { cn } from '@/lib/utils';

const QUICK = ['Water is rising', 'Someone is trapped', 'Someone is injured', 'We need to evacuate', 'Fire', 'Need medicine'];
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

  return (
    <div className="grain min-h-screen bg-paper">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
          <Wordmark />
          <a href="tel:911" className="inline-flex items-center gap-1.5 rounded-full border border-signal/25 bg-signal-soft px-3 py-1.5 text-xs font-semibold text-signal-deep">
            <Phone className="size-3.5" /> Call 911 if you can
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 pb-40 pt-6">
        <AnimatePresence mode="wait">
          {phase === 'form' || phase === 'error' ? (
            <motion.div key="form" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <h1 className="font-display text-[42px] leading-[1.02] text-ink">Tell us what’s happening.</h1>
              <p className="mt-2 text-[15px] text-muted">Write or speak in any language. We’ll translate it for responders.</p>

              {/* message */}
              <section className="mt-6 rounded-3xl border border-line bg-card p-4 shadow-card">
                <div className="relative">
                  <textarea
                    value={interim ? `${text}${text ? ' ' : ''}${interim}` : text}
                    onChange={e => setText(e.target.value)}
                    rows={5}
                    placeholder="e.g. Water is coming into the house, my grandmother can’t walk…"
                    className="w-full resize-none rounded-2xl bg-paper/60 p-4 pr-4 text-[17px] leading-relaxed text-ink outline-none placeholder:text-faint focus:bg-paper"
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <VoicePill
                      mode="toggle"
                      reactive="mic"
                      accentColor="#E5372B"
                      background="#0E1A2B"
                      iconColor="#F7F4EE"
                      size={52}
                      ariaLabel="Record a voice note"
                      onStart={() => startVoice()}
                      onStop={() => stopVoice()}
                    />
                    <div className="text-xs leading-tight text-muted">
                      {audio ? <span className="font-medium text-ok">Voice note attached ✓</span> : <>Tap to speak<br />in your language</>}
                    </div>
                  </div>
                  <button
                    onClick={() => fileInput.current?.click()}
                    className="inline-flex items-center gap-2 rounded-full border border-line bg-paper px-4 py-2.5 text-sm font-medium text-ink hover:bg-paper-2"
                  >
                    <Camera className="size-4" /> {photo ? 'Change photo' : 'Add photo'}
                  </button>
                  <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={e => setPhoto(e.target.files?.[0] ?? null)} />
                </div>
                {photoUrl && (
                  <div className="relative mt-3 overflow-hidden rounded-2xl">
                    <img src={photoUrl} alt="Your photo" className="max-h-56 w-full object-cover" />
                    <button onClick={() => setPhoto(null)} className="absolute right-2 top-2 rounded-full bg-ink/70 p-1.5 text-paper"><X className="size-4" /></button>
                  </div>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {QUICK.map(q => (
                    <button key={q} onClick={() => setText(t => (t ? `${t.trim()} ${q}.` : `${q}.`))}
                      className="rounded-full bg-paper-2 px-3 py-1.5 text-[13px] text-ink-2 transition hover:bg-paper-3">
                      {q}
                    </button>
                  ))}
                </div>
              </section>

              {/* life threat + people */}
              <section className="mt-4 grid gap-4 sm:grid-cols-[1fr_auto]">
                <button
                  onClick={() => setLifeThreat(v => !v)}
                  className={cn(
                    'flex items-center gap-4 rounded-3xl border p-4 text-left shadow-card transition',
                    lifeThreat ? 'border-signal/40 bg-signal-soft' : 'border-line bg-card',
                  )}
                  aria-pressed={lifeThreat}
                >
                  <span className={cn('relative inline-flex h-8 w-14 shrink-0 rounded-full transition', lifeThreat ? 'bg-signal' : 'bg-paper-3')}>
                    <span className={cn('absolute top-1 size-6 rounded-full bg-white shadow transition-all', lifeThreat ? 'left-7' : 'left-1')} />
                  </span>
                  <span>
                    <span className={cn('block font-semibold', lifeThreat ? 'text-signal-deep' : 'text-ink')}>Someone is trapped or injured</span>
                    <span className="block text-xs text-muted">Turn on if a life is in danger right now</span>
                  </span>
                </button>
                <div className="flex items-center justify-between gap-3 rounded-3xl border border-line bg-card p-4 shadow-card">
                  <span className="text-sm font-medium text-ink">People</span>
                  <div className="flex items-center gap-2">
                    <button onClick={() => setPeople(p => Math.max(1, p - 1))} className="flex size-9 items-center justify-center rounded-full bg-paper-2"><Minus className="size-4" /></button>
                    <span className="w-6 text-center font-mono text-lg tabular">{people}</span>
                    <button onClick={() => setPeople(p => Math.min(50, p + 1))} className="flex size-9 items-center justify-center rounded-full bg-paper-2"><Plus className="size-4" /></button>
                  </div>
                </div>
              </section>

              {/* location */}
              <section className="mt-4 overflow-hidden rounded-3xl border border-line bg-card shadow-card">
                <div className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <div className="text-sm font-semibold text-ink">Your location</div>
                    <div className="text-xs text-muted">
                      {posSource === 'gps' && `From your phone’s GPS · ±${accuracy ?? '?'} m`}
                      {posSource === 'map' && 'Pinned on the map'}
                      {posSource === 'preset' && 'Demo location — tap the map to move the pin'}
                      {!posSource && 'Finding you…'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={locate} className="rounded-full bg-paper-2 p-2 text-ink" title="Use my GPS"><LocateFixed className="size-4" /></button>
                    <label className="relative">
                      <select
                        className="appearance-none rounded-full bg-paper-2 py-2 pl-3 pr-8 text-xs font-medium text-ink outline-none"
                        value=""
                        onChange={e => { const p = PRESETS.find(x => x.name === e.target.value); if (p) { setPos(p.at); setPosSource('preset'); } }}
                      >
                        <option value="" disabled>Demo area</option>
                        {PRESETS.map(p => <option key={p.name}>{p.name}</option>)}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 size-3.5 text-muted" />
                    </label>
                  </div>
                </div>
                {cfg && (
                  <MapView
                    cfg={cfg}
                    style="Standard"
                    className="h-48 w-full"
                    pin={pos}
                    zoom={12}
                    center={pos ?? undefined}
                    onPinMove={ll => { setPos(ll); setPosSource('map'); }}
                  />
                )}
              </section>

              {error && <p className="mt-4 rounded-2xl bg-signal-soft px-4 py-3 text-sm text-signal-deep">{error}</p>}
              <p className="mt-6 text-center text-xs text-muted">Demo system with synthetic data. Not monitored by emergency services.</p>
            </motion.div>
          ) : phase === 'sending' ? (
            <motion.div key="sending" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pt-10">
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
            </motion.div>
          ) : (
            <motion.div key="done" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
              {result && <ResultCard r={result} onReset={reset} />}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {(phase === 'form' || phase === 'error') && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-paper/90 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
          <div className="mx-auto max-w-xl">
            <HoldButton
              size="lg"
              holdTime={1100}
              backgroundColor="#E5372B"
              fillColor="#9E1E15"
              textColor="#FFFFFF"
              fillTextColor="#FFFFFF"
              radius={999}
              glow
              wave
              doneLabel="Sending…"
              onHold={send}
              className="w-full"
            >
              Hold to send SOS
            </HoldButton>
            <p className="mt-2 text-center text-[11px] text-muted">Holding for a second prevents accidental sends</p>
          </div>
        </div>
      )}
    </div>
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
