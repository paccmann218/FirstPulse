import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import CountUp from '@/components/CountUp';

interface Side { reports: number; lost: number; lostCritical: number; critical: number; duplicates: number; acceptP95: number | null; attempts: number }
interface Evidence {
  surge: { before: Side; after: Side };
  injection?: { before?: { hijacked: number; attacks: number }; after?: { hijacked: number; attacks: number; held: number } };
  scores?: { before: Record<string, number>; after?: Record<string, number>; overallBefore: number; overallAfter?: number };
  findings?: { before: { critical: number; high: number }; after?: { critical: number; high: number } };
}

const PILLARS: [string, string][] = [['OPS', 'Operational excellence'], ['SEC', 'Security'], ['REL', 'Reliability'], ['PERF', 'Performance'], ['COST', 'Cost'], ['SUS', 'Sustainability']];

/** "The review made us better": real numbers from evidence/ (Surge Lab runs + Well-Architected review scorecards). */
export default function ReviewImpact() {
  const [ev, setEv] = useState<Evidence | null>(null);
  useEffect(() => { fetch('/evidence.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(setEv).catch(() => undefined); }, []);
  if (!ev) return null;
  const { before, after } = ev.surge;
  const stats = [
    { label: 'reports lost in a Harvey-scale surge', from: before.lost, to: after.lost, of: before.reports },
    { label: 'life-threatening reports lost', from: before.lostCritical, to: after.lostCritical, of: before.critical },
    { label: 'duplicate reports from people re-tapping Send', from: before.duplicates, to: after.duplicates },
    ...(ev.injection?.before && ev.injection.after
      ? [{ label: 'prompt-injection attacks that faked a P1 rescue', from: ev.injection.before.hijacked, to: ev.injection.after.hijacked, of: ev.injection.before.attacks }]
      : []),
  ];
  return (
    <section id="review" className="relative overflow-hidden border-y border-line bg-card">
      <div className="absolute inset-0 dot-grid opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
      <div className="relative mx-auto max-w-7xl px-5 py-24 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-signal"><ShieldCheck className="size-4" /> The review made us better</p>
            <h2 className="mt-4 font-display text-4xl leading-[1.05] text-ink sm:text-5xl">We asked an AI architect to review FirstSignal. It found what we couldn’t see.</h2>
            <p className="mt-5 max-w-lg text-ink-2/85">
              The Agent Toolkit for AWS <b>Well-Architected Review</b> skill checked all 261 best practices plus the Generative AI Lens. Its top finding: our intake did every AI call
              <i> before</i> saving the report, so a disaster-sized surge hit the account’s limits and silently dropped people. We rebuilt intake to store first, queue, and triage critical reports first —
              then replayed the exact same surge.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-ink-2">
              {['REL01-BP03 · design around fixed quotas', 'REL04-BP02 · loosely coupled, storage-first intake', 'REL05-BP01 · graceful degradation (Nova Lite → Micro → rules)', 'OPS06-BP01 · alarms on the failure modes', 'GENSEC04-BP02 · guardrail on untrusted citizen text'].map(x => (
                <li key={x} className="flex items-center gap-2"><ArrowRight className="size-3.5 text-signal" /><span className="font-mono text-[12px]">{x}</span></li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {stats.map((s, i) => (
              <motion.div key={s.label} initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.08 }}
                className="rounded-3xl border border-line bg-paper/70 p-6 shadow-card">
                <div className="flex items-baseline gap-3 font-display leading-none">
                  <span className="text-4xl text-signal line-through decoration-2 tabular">{s.from.toLocaleString()}</span>
                  <ArrowRight className="size-5 self-center text-muted" />
                  <span className="text-6xl text-ok tabular"><CountUp to={s.to} from={s.from} duration={1.8} trigger="view" separator="," /></span>
                </div>
                <p className="mt-3 text-sm text-ink-2/85">{s.label}{s.of ? <span className="text-muted"> (of {s.of.toLocaleString()})</span> : null}</p>
              </motion.div>
            ))}
            {ev.scores && (
              <div className="rounded-3xl border border-line bg-paper/70 p-6 shadow-card sm:col-span-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-ink">Well-Architected pillar scores (1–5)</p>
                  <p className="font-mono text-xs text-muted">overall {ev.scores.overallBefore}{ev.scores.overallAfter ? ` → ${ev.scores.overallAfter}` : ''}</p>
                </div>
                <div className="mt-4 space-y-2.5">
                  {PILLARS.map(([k, label]) => {
                    const b = ev.scores!.before[k] ?? 0;
                    const a = ev.scores!.after?.[k];
                    return (
                      <div key={k} className="grid grid-cols-[120px_1fr_70px] items-center gap-3 text-xs">
                        <span className="text-ink-2">{label}</span>
                        <div className="relative h-2.5 rounded-full bg-paper-3">
                          {a !== undefined && <motion.div initial={{ width: `${(b / 5) * 100}%` }} whileInView={{ width: `${(a / 5) * 100}%` }} viewport={{ once: true }} transition={{ duration: 1.2, delay: 0.3 }} className="absolute inset-y-0 left-0 rounded-full bg-ok" />}
                          <div className="absolute inset-y-0 left-0 rounded-full bg-signal/70" style={{ width: `${(b / 5) * 100}%` }} />
                        </div>
                        <span className="text-right font-mono text-ink tabular">{b.toFixed(1)}{a !== undefined ? ` → ${a.toFixed(1)}` : ''}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
