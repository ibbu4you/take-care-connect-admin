import { Link } from '@inertiajs/react';
import { cn } from '@/lib/utils';

/** "Waiting (3) | Decided" — the two halves of an approval queue. */
export function QueueTabs({ tab, pendingCount, base }: { tab: 'pending' | 'history'; pendingCount: number; base: string }) {
    return (
        <div className="inline-flex rounded-lg border border-border bg-card p-1">
            {(['pending', 'history'] as const).map((t) => (
                <Link
                    key={t}
                    href={t === 'pending' ? base : `${base}?tab=history`}
                    preserveScroll
                    className={cn(
                        'inline-flex h-8 items-center gap-2 rounded-md px-4 text-sm font-medium transition-colors',
                        tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                >
                    {t === 'pending' ? 'Waiting' : 'Decided'}
                    {t === 'pending' && pendingCount > 0 && (
                        <span className={cn('rounded-full px-1.5 text-xs font-bold', tab === t ? 'bg-white/25' : 'bg-warning/15 text-warning')}>
                            {pendingCount}
                        </span>
                    )}
                </Link>
            ))}
        </div>
    );
}
