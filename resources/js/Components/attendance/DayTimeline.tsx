import { LogIn, LogOut, NotebookPen, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { LocationLine } from '@/Components/attendance/LocationLine';
import { LogPhoto } from '@/Components/attendance/LogPhoto';
import { Badge } from '@/Components/ui/badge';
import { hoursMinutes, type AttendanceDayRow, type MissingSlot, type WorkLogRow } from '@/lib/attendance';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * One day as a vertical timeline: check-in, each hour's log (or the gap where
 * one is missing), check-out — each with where it was recorded.
 *
 * Shared by the employee's own page and Admin's view of a person, so both read
 * the day the same way. Admin passes `onEditLog` / `onDeleteLog`.
 */
export function DayTimeline({
    day,
    logs,
    missing = [],
    onFill,
    onEditLog,
    onDeleteLog,
    emptyText = 'Nothing recorded for this day.',
}: {
    day: AttendanceDayRow | null;
    logs: WorkLogRow[];
    missing?: MissingSlot[];
    onFill?: (slot: MissingSlot) => void;
    onEditLog?: (log: WorkLogRow) => void;
    onDeleteLog?: (log: WorkLogRow) => void;
    emptyText?: string;
}) {
    if (!day?.check_in_at && logs.length === 0) {
        return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
    }

    type Entry = { at: number; node: ReactNode; key: string };
    const entries: Entry[] = [];

    if (day?.check_in_at) {
        entries.push({
            key: 'in',
            at: new Date(day.check_in_at).getTime(),
            node: (
                <Item icon={<LogIn className="size-3.5" />} tone="success" title={`Checked in at ${time(day.check_in_at)}`}
                    meta={day.late_minutes ? <Badge tone="warning">{hoursMinutes(day.late_minutes)} late</Badge> : null}
                >
                    <LocationLine point={day.check_in} />
                </Item>
            ),
        });
    }

    for (const log of logs) {
        entries.push({
            key: `log-${log.id}`,
            at: new Date(log.period_start).getTime(),
            node: (
                <Item
                    icon={<NotebookPen className="size-3.5" />}
                    tone="primary"
                    title={`Work update · ${time(log.period_start)} – ${time(log.period_end)}`}
                    meta={
                        <>
                            {log.is_late && <Badge tone="warning">Posted late</Badge>}
                            {log.edited && <Badge tone="info">Edited{log.editor ? ` by ${log.editor}` : ''}</Badge>}
                            {(onEditLog || onDeleteLog) && (
                                <span className="ml-auto flex items-center gap-0.5">
                                    {onEditLog && (
                                        <IconButton label="Edit update" onClick={() => onEditLog(log)}>
                                            <Pencil className="size-3.5" />
                                        </IconButton>
                                    )}
                                    {onDeleteLog && (
                                        <IconButton label="Delete update" onClick={() => onDeleteLog(log)} danger>
                                            <Trash2 className="size-3.5" />
                                        </IconButton>
                                    )}
                                </span>
                            )}
                        </>
                    }
                >
                    <div className="flex gap-3">
                        <LogPhoto url={log.photo_url} caption={`${time(log.period_start)} – ${time(log.period_end)}`} />
                        <div className="min-w-0 flex-1 space-y-1">
                            <p className="whitespace-pre-line text-sm text-foreground">{log.summary}</p>
                            <p className="text-[11px] text-muted-foreground">Posted at {time(log.logged_at)}</p>
                            <LocationLine point={log.location} />
                        </div>
                    </div>
                </Item>
            ),
        });
    }

    for (const slot of missing) {
        entries.push({
            key: `missing-${slot.slot}`,
            at: new Date(slot.start).getTime(),
            node: (
                <Item icon={<NotebookPen className="size-3.5" />} tone="muted" dashed title={`${time(slot.start)} – ${time(slot.end)}`}
                    meta={<Badge tone="danger">No update</Badge>}
                >
                    {onFill ? (
                        <button
                            type="button"
                            onClick={() => onFill(slot)}
                            className="text-sm font-medium text-primary hover:underline"
                        >
                            Fill in this hour →
                        </button>
                    ) : (
                        <p className="text-sm text-muted-foreground">Nothing was posted for this hour.</p>
                    )}
                </Item>
            ),
        });
    }

    if (day?.check_out_at) {
        entries.push({
            key: 'out',
            at: new Date(day.check_out_at).getTime() + 1,
            node: (
                <Item icon={<LogOut className="size-3.5" />} tone="muted" title={`Checked out at ${time(day.check_out_at)}`}
                    meta={
                        <>
                            {day.auto_closed && <Badge tone="danger">Checked out by the system</Badge>}
                            {day.early_leave_minutes ? <Badge tone="warning">Left {hoursMinutes(day.early_leave_minutes)} early</Badge> : null}
                        </>
                    }
                >
                    <LocationLine point={day.check_out} />
                </Item>
            ),
        });
    }

    entries.sort((a, b) => a.at - b.at);

    return (
        <ol className="relative space-y-0">
            {entries.map((entry, index) => (
                <li key={entry.key} className="relative pb-5 pl-9 last:pb-0">
                    {index < entries.length - 1 && (
                        <span className="absolute left-[13px] top-7 h-[calc(100%-1.25rem)] w-px bg-border" aria-hidden="true" />
                    )}
                    {entry.node}
                </li>
            ))}
        </ol>
    );
}

const TONES = {
    success: 'bg-success/15 text-success',
    primary: 'bg-primary/10 text-primary',
    muted: 'bg-muted text-muted-foreground',
} as const;

function Item({
    icon,
    tone,
    title,
    meta,
    dashed = false,
    children,
}: {
    icon: ReactNode;
    tone: keyof typeof TONES;
    title: string;
    meta?: ReactNode;
    dashed?: boolean;
    children?: ReactNode;
}) {
    return (
        <>
            <span
                className={cn(
                    'absolute left-0 top-0 inline-flex size-7 items-center justify-center rounded-full ring-4 ring-card',
                    TONES[tone],
                    dashed && 'border border-dashed border-muted-foreground/40 bg-card',
                )}
                aria-hidden="true"
            >
                {icon}
            </span>
            <div className={cn('space-y-1', dashed && 'rounded-lg border border-dashed border-border px-3 py-2')}>
                <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{title}</p>
                    {meta}
                </div>
                {children}
            </div>
        </>
    );
}

function IconButton({
    label,
    onClick,
    danger = false,
    children,
}: {
    label: string;
    onClick: () => void;
    danger?: boolean;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            title={label}
            className={cn(
                'inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted',
                danger ? 'hover:text-destructive' : 'hover:text-foreground',
            )}
        >
            {children}
        </button>
    );
}
