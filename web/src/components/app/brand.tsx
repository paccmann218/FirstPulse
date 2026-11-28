import { Link } from 'react-router-dom';
import {
  Building2, Flame, HeartPulse, LifeBuoy, MapPin, Package, Search, Tent, TriangleAlert, Waves, Zap, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { PENDING, PRIORITY } from '@/lib/meta';
import type { Priority } from '@/lib/api';

export function SignalMark({ className, live = true }: { className?: string; live?: boolean }) {
  return (
    <span className={cn('relative inline-flex size-7 items-center justify-center', className)} aria-hidden>
      {live && <span className="absolute inset-0 rounded-full bg-signal/30 animate-ping-slow" />}
      <span className="absolute inset-[3px] rounded-full border-2 border-signal/35" />
      <span className="relative size-2.5 rounded-full bg-signal shadow-[0_0_0_3px_rgb(229_55_43/0.15)]" />
    </span>
  );
}

export function Wordmark({ to = '/', className }: { to?: string; className?: string }) {
  return (
    <Link to={to} className={cn('group inline-flex items-center gap-2.5', className)}>
      <SignalMark />
      <span className="font-display text-[26px] leading-none text-ink">
        First<span className="italic text-signal">Signal</span>
      </span>
    </Link>
  );
}

const CATEGORY_ICON: Record<string, LucideIcon> = {
  trapped: LifeBuoy, medical: HeartPulse, fire: Flame, rising_water: Waves, structural_collapse: Building2,
  missing_person: Search, downed_power_line: Zap, shelter_needed: Tent, supplies_needed: Package,
  hazard_report: TriangleAlert, other: MapPin,
};

export function CategoryIcon({ category, className }: { category?: string; className?: string }) {
  const Icon = CATEGORY_ICON[category || 'other'] || MapPin;
  return <Icon className={cn('size-4', className)} strokeWidth={2} />;
}

export function PriorityChip({ priority, size = 'md', long = false }: { priority?: Priority; size?: 'sm' | 'md' | 'lg'; long?: boolean }) {
  const meta = priority ? PRIORITY[priority] : null;
  const color = meta?.color ?? PENDING.color;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-mono font-semibold tracking-tight',
        size === 'sm' && 'px-2 py-0.5 text-[11px]',
        size === 'md' && 'px-2.5 py-1 text-xs',
        size === 'lg' && 'px-3.5 py-1.5 text-sm',
      )}
      style={{ background: meta?.soft ?? PENDING.soft, color: meta?.text ?? PENDING.text }}
    >
      <span className="relative flex size-2">
        {priority === 'P1' && <span className="absolute inset-0 rounded-full animate-ping-slow" style={{ background: color }} />}
        <span className="relative size-2 rounded-full" style={{ background: color }} />
      </span>
      {meta ? (long ? `${meta.label} · ${meta.long}` : meta.label) : 'Triaging'}
    </span>
  );
}

export function ServiceChip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full border border-line bg-card/70 px-2.5 py-1 font-mono text-[11px] text-ink-2', className)}>
      {children}
    </span>
  );
}
