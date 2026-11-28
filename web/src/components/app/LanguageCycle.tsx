import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** Cycles through phrases; width is fixed to the widest phrase so surrounding text never jumps. */
export default function LanguageCycle({ items, interval = 2200, className }: { items: string[]; interval?: number; className?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI(x => (x + 1) % items.length), interval);
    return () => window.clearInterval(id);
  }, [items.length, interval]);
  return (
    <span className={cn('relative inline-grid overflow-hidden align-bottom', className)}>
      {items.map(t => (
        <span key={`w-${t}`} aria-hidden className="invisible col-start-1 row-start-1 whitespace-nowrap">{t}</span>
      ))}
      <span key={i} dir="auto" className="col-start-1 row-start-1 whitespace-nowrap text-center animate-rise">{items[i]}</span>
    </span>
  );
}
