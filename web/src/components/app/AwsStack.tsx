import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity, ArrowRight, BellRing, Boxes, BrainCircuit, CalendarClock, Cloud, Database, Eye, FileCode2, Globe,
  KeyRound, Layers, ListOrdered, MapPinned, Network, Radar, Route, Smartphone, UserCheck, Volume2, Watch, Workflow,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type Detail = { label: string; added?: boolean };
type Service = { name: string; icon: LucideIcon; details: Detail[]; added?: boolean };
type Proof = { value: string; label: string };
type Lane = { id: string; title: string; blurb: string; tone: string; soft: string; services: Service[]; proof: { before: Proof; after: Proof } };

// Every service below is deployed in the live FirstSignal-After stack (infra/lib/firstsignal-stack.ts).
// `added` marks what the Well-Architected review introduced (absent at tag v1.0-before-review).
const FLOW: Lane[] = [
  {
    id: 'edge', title: 'Edge & intake', blurb: 'Where a citizen’s report arrives', tone: '#2F6FEB', soft: '#E3ECFD',
    proof: { before: { value: '82%', label: 'of citizens failed on the first try' }, after: { value: '0.72 s', label: 'p95 to accept, all 1,200 on the first try' } },
    services: [
      { name: 'Amazon CloudFront', icon: Globe, details: [{ label: 'OAC' }, { label: 'security headers' }] },
      { name: 'Amazon S3', icon: Boxes, details: [{ label: 'site + media' }, { label: 'versioning', added: true }, { label: 'lifecycle', added: true }] },
      { name: 'Amazon API Gateway', icon: Network, details: [{ label: 'REST' }, { label: 'direct to DynamoDB', added: true }, { label: 'schema validation', added: true }, { label: 'throttling', added: true }] },
      { name: 'Amazon Cognito', icon: UserCheck, details: [{ label: 'responder sign-in' }, { label: 'JWT authorizer' }] },
    ],
  },
  {
    id: 'core', title: 'Durable backbone', blurb: 'Saved first, processed at a safe pace', tone: '#0E1A2B', soft: '#ECEEF1',
    proof: { before: { value: '772 lost', label: 'of 1,200 reports never stored' }, after: { value: '0 lost', label: 'of 1,200 reports, no duplicates' } },
    services: [
      { name: 'Amazon DynamoDB', icon: Database, details: [{ label: 'on-demand' }, { label: 'Streams', added: true }, { label: 'PITR', added: true }, { label: 'GSI', added: true }] },
      { name: 'Amazon EventBridge Pipes', icon: Workflow, added: true, details: [{ label: 'stream → priority lanes' }] },
      { name: 'Amazon SQS', icon: ListOrdered, added: true, details: [{ label: 'critical + standard' }, { label: 'DLQs' }] },
      { name: 'AWS Lambda', icon: Layers, details: [{ label: 'Python + Node' }, { label: 'arm64', added: true }, { label: 'partial batches', added: true }] },
      { name: 'Amazon EventBridge Scheduler', icon: CalendarClock, added: true, details: [{ label: 're-triage every 2 min' }] },
    ],
  },
  {
    id: 'ai', title: 'Understanding', blurb: 'Read, triage and reply in any language', tone: '#7A5AF8', soft: '#EFEBFE',
    proof: { before: { value: '3 of 12', label: 'prompt injections fooled the triage' }, after: { value: '1 of 12', label: 'prompt injections fooled the triage' } },
    services: [
      { name: 'Amazon Bedrock', icon: BrainCircuit, details: [{ label: 'Nova Lite' }, { label: 'Nova Micro' }, { label: 'Nova Pro' }, { label: 'Guardrails', added: true }, { label: 'fallback chain', added: true }] },
      { name: 'Amazon Rekognition', icon: Eye, details: [{ label: 'scene labels' }, { label: 'moderation' }] },
      { name: 'Amazon Polly', icon: Volume2, details: [{ label: 'neural voice replies' }] },
    ],
  },
  {
    id: 'geo', title: 'Route & alert', blurb: 'The right team, the right wrist', tone: '#1F9D6B', soft: '#DDF3EA',
    proof: { before: { value: '107 of 288', label: 'critical reports stored and triaged' }, after: { value: '288 of 288', label: 'critical reports stored and triaged' } },
    services: [
      { name: 'Amazon Location Service', icon: MapPinned, details: [{ label: 'Maps' }, { label: 'Places' }, { label: 'Geofences' }] },
      { name: 'Amazon EventBridge', icon: Route, details: [{ label: 'geofence ENTER rules' }] },
      { name: 'Amazon SNS', icon: BellRing, details: [{ label: 'P1 email' }, { label: 'ops alarms', added: true }] },
    ],
  },
];

const OPS: Lane = {
  id: 'ops', title: 'Operate & guard', blurb: 'Watching every lane, blocking regressions at build time', tone: '#B86D0C', soft: '#FDF0DC',
  proof: { before: { value: '0 alarms', label: 'while 3,555 Lambda throttles hit' }, after: { value: '6 alarms', label: 'plus 4 build-time guardrails' } },
  services: [
    { name: 'Amazon CloudWatch', icon: Activity, details: [{ label: 'logs' }, { label: '6 alarms', added: true }, { label: 'dashboard', added: true }, { label: 'EMF metrics', added: true }] },
    { name: 'AWS X-Ray', icon: Radar, added: true, details: [{ label: 'end-to-end traces' }] },
    { name: 'AWS IAM', icon: KeyRound, details: [{ label: 'per-function roles' }, { label: 'scoped model ARNs', added: true }] },
    { name: 'AWS CloudFormation', icon: Cloud, details: [{ label: 'before + after stacks' }] },
    { name: 'AWS CDK', icon: FileCode2, details: [{ label: 'TypeScript' }, { label: 'Aspects guardrails', added: true }] },
  ],
};

const ALL = [...FLOW.flatMap(l => l.services), ...OPS.services];
const TOTAL = ALL.length;
const BEFORE = ALL.filter(s => !s.added).length;
const ADDED = TOTAL - BEFORE;

export default function AwsStack() {
  const [mode, setMode] = useState<'after' | 'before'>('after');
  const before = mode === 'before';
  const count = before ? BEFORE : TOTAL;

  return (
    <section id="stack" className="relative border-y border-line bg-paper-2/60">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Running on</p>
            <h2 className="mt-4 max-w-2xl font-display text-4xl leading-[1.05] text-ink sm:text-5xl">
              <span className="relative inline-block tabular-nums">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={count}
                    initial={{ y: '0.5em', opacity: 0, filter: 'blur(6px)' }}
                    animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
                    exit={{ y: '-0.5em', opacity: 0, filter: 'blur(6px)' }}
                    transition={{ duration: 0.35 }}
                    className="inline-block text-signal"
                  >
                    {count}
                  </motion.span>
                </AnimatePresence>
              </span>{' '}
              AWS services. <span className="italic">Zero servers.</span>
            </h2>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">
              Laid out in the order a report travels through them. Every one is managed, so nobody patches anything at 3 a.m. while the water is rising.
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 sm:items-end">
            <div role="tablist" aria-label="Show the stack before or after the Well-Architected review" className="relative inline-flex rounded-full border border-line bg-card p-1 shadow-card">
              {(['before', 'after'] as const).map(m => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn('relative z-10 flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors', mode === m ? 'text-paper' : 'text-muted hover:text-ink')}
                >
                  {mode === m && (
                    <motion.span layoutId="stack-pill" className="absolute inset-0 -z-10 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
                  )}
                  {m === 'before' ? 'Before review' : 'After review'}
                  <span className={cn('rounded-full px-1.5 font-mono text-[11px]', mode === m ? 'bg-paper/15' : 'bg-paper-2')}>
                    {m === 'before' ? BEFORE : TOTAL}
                  </span>
                </button>
              ))}
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted">
              <NewDot /> {ADDED} new services
              <span className="text-line">/</span>
              <span className="rounded-md bg-signal-soft px-1.5 py-0.5 text-signal-deep">red tags</span> new features
              <span className="text-line">/</span> both from the review
            </p>
          </div>
        </div>

        <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {FLOW.map((lane, i) => (
            <motion.div
              key={lane.id}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ delay: i * 0.08, duration: 0.6 }}
              className="relative"
            >
              <LaneCard lane={lane} index={i + 1} before={before} />
              {i < FLOW.length - 1 && (
                <span aria-hidden className="absolute -right-[18px] top-9 z-10 hidden size-7 items-center justify-center rounded-full border border-line bg-card text-muted shadow-card lg:flex">
                  <ArrowRight className="size-3.5" />
                </span>
              )}
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-60px' }}
          transition={{ delay: 0.32, duration: 0.6 }}
          className="mt-4 rounded-3xl border border-line bg-card p-5 shadow-card"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <LaneHeader lane={OPS} index={5} />
            <ProofLine proof={before ? OPS.proof.before : OPS.proof.after} before={before} className="sm:text-right" />
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {OPS.services.map(s => <ServiceTile key={s.name} s={s} lane={OPS} before={before} />)}
          </div>
        </motion.div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 font-mono text-[11px] text-muted">
          <span>Last hop:</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1"><Smartphone className="size-3" /> Web Push to the phone</span>
          <ArrowRight className="size-3" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1"><Watch className="size-3" /> Galaxy Watch on the responder’s wrist</span>
        </div>
      </div>
    </section>
  );
}

function LaneCard({ lane, index, before }: { lane: Lane; index: number; before: boolean }) {
  return (
    <div className="flex h-full flex-col rounded-3xl border border-line bg-card p-5 shadow-card">
      <LaneHeader lane={lane} index={index} />
      <div className="mt-4 flex flex-1 flex-col gap-2">
        {lane.services.map(s => <ServiceTile key={s.name} s={s} lane={lane} before={before} />)}
      </div>
      <ProofLine proof={before ? lane.proof.before : lane.proof.after} before={before} className="mt-4 border-t border-dashed border-line pt-4" />
    </div>
  );
}

function ProofLine({ proof, before, className }: { proof: Proof; before: boolean; className?: string }) {
  return (
    <div className={className}>
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Surge test · {before ? 'v1' : 'v2'}</p>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={proof.value}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22 }}
          className="mt-1 flex flex-wrap items-baseline gap-x-2"
        >
          <span className={cn('font-display text-[28px] leading-none', before ? 'text-signal' : 'text-ok')}>{proof.value}</span>
          <span className="text-xs text-muted">{proof.label}</span>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function LaneHeader({ lane, index, note }: { lane: Lane; index: number; note?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: lane.tone }} />
          <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">0{index} · {lane.title}</span>
        </div>
        <p className="mt-1.5 text-sm text-ink-2/80">{lane.blurb}</p>
      </div>
      {note && <span className="hidden rounded-full bg-paper px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-muted sm:inline">{note}</span>}
    </div>
  );
}

function ServiceTile({ s, lane, before }: { s: Service; lane: Lane; before: boolean }) {
  const missing = before && s.added;
  const details = before ? s.details.filter(d => !d.added) : s.details;
  return (
    <motion.div
      layout
      transition={{ duration: 0.3 }}
      className={cn(
        'group relative flex items-start gap-3 rounded-2xl border p-3 transition-[background-color,border-color,opacity] duration-300',
        missing ? 'border-dashed border-line bg-transparent opacity-45' : 'border-line/70 bg-paper/50 hover:border-line hover:bg-card',
      )}
    >
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-300"
        style={missing ? { background: 'transparent', color: '#8A919C', boxShadow: 'inset 0 0 0 1px #E3DDD2' } : { background: lane.soft, color: lane.tone }}
      >
        <s.icon className="size-[18px]" strokeWidth={1.9} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className={cn('text-[13.5px] font-semibold leading-snug tracking-tight', missing ? 'text-faint line-through decoration-faint/50' : 'text-ink')}>{s.name}</p>
          {s.added && !before && <span className="mt-[5px]"><NewDot title="Added after the Well-Architected review" /></span>}
        </div>
        {missing ? (
          <p className="mt-1 font-mono text-[10.5px] text-faint">not in v1</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {details.map(d => (
              <span
                key={d.label}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] leading-tight',
                  d.added ? 'bg-signal-soft text-signal-deep' : 'bg-paper-2/80 text-ink-2/75',
                )}
              >
                {d.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function NewDot({ title }: { title?: string }) {
  return (
    <span className="relative inline-flex size-2 shrink-0" title={title} aria-label={title}>
      <span className="absolute inset-0 rounded-full bg-signal/40 animate-ping-slow" />
      <span className="relative size-2 rounded-full bg-signal" />
    </span>
  );
}
