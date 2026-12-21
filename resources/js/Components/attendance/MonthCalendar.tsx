import { Link } from '@inertiajs/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { STATUS_META, STATUSES, WEEKDAYS, monthLabel, shiftMonth, type AttendanceDayRow } from '@/lib/attendance';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';

/** "← December 2026 →", as links that keep the rest of the query. */
export function MonthSwitcher({ month, href }: { month: string; href: (month: string) => string }) {
    const current = new Date();
    const thisMonth = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}`;

    return (
        <div className="flex items-center gap-1">
            <Link
                href={href(shiftMonth(month, -1))}
                preserveScroll
                className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Previous month"
            >
                <ChevronLeft className="size-4" />
            </Link>
            <span className="min-w-36 text-center text-sm font-semibold">{monthLabel(month)}</span>
            <Link
                href={href(shiftMonth(month, 1))}
                preserveScroll
                className={cn(
                    'inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                    month >= thisMonth && 'pointer-events-none opacity-40',
                )}
                aria-label="Next month"
            >
                <ChevronRight className="size-4" />
            </Link>
            {month !== thisMonth && (
                <Link href={href(thisMonth)} preserveScroll className="ml-1 text-xs font-medium text-primary hover:underline">
                    This month
                </Link>
            )}
        </div>
    );
}

/** The month as a grid of days coloured by status. */
export function MonthCalendar({
    days,
    onSelect,
    selected,
}: {
    days: AttendanceDayRow[];
    onSelect?: (day: AttendanceDayRow) => void;
    selected?: string | null;
}) {
    if (days.length === 0) return null;

    const first = new Date(`${days[0].date}T00:00:00`);
    const blanks = first.getDay();
    const today = new Date().toISOString().slice(0, 10);

    return (
        <div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {WEEKDAYS.map((day) => (
                    <div key={day} className="pb-1">
                        {day}
                    </div>
                ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: blanks }).map((_, index) => (
                    <div key={`blank-${index}`} />
                ))}
                {days.map((day) => {
                    const meta = day.status ? STATUS_META[day.status] : null;
                    const date = Number(day.date.slice(8, 10));
                    const isToday = day.date === today;

                    return (
                        <button
                            key={day.date}
                            type="button"
                            onClick={() => onSelect?.(day)}
                            disabled={!onSelect || (!day.status && !day.check_in_at)}
                            className={cn(
                                'group flex aspect-square min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm transition-all sm:aspect-auto sm:h-16',
                                meta ? cn(meta.cell, 'border-transparent') : 'border-border bg-card text-muted-foreground',
                                onSelect && day.status && 'hover:ring-2 hover:ring-primary/30',
                                isToday && 'ring-2 ring-primary',
                                selected === day.date && 'ring-2 ring-foreground/60',
                                'disabled:cursor-default',
                            )}
                            title={day.holiday ?? meta?.label}
                        >
                            <span className="font-semibold">{date}</span>
                            {meta && <span className="hidden text-[10px] font-medium sm:block">{meta.code}</span>}
                            {day.check_in_at && (
                                <span className="hidden text-[10px] opacity-80 lg:block">{time(day.check_in_at)}</span>
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

/** The colour key, with this month's count of each status. */
export function StatusLegend({ days }: { days: AttendanceDayRow[] }) {
    return (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
            {STATUSES.map((status) => {
                const count = days.filter((day) => day.status === status).length;

                return (
                    <span key={status} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={cn('size-2.5 rounded-full', STATUS_META[status].dot)} aria-hidden="true" />
                        {STATUS_META[status].label}
                        <span className="font-semibold text-foreground">{count}</span>
                    </span>
                );
            })}
        </div>
    );
}
