import { Head, Link } from '@inertiajs/react';
import { BellRing, Camera, CheckCircle2, LogIn, MapPin, NotebookPen, NotebookTabs } from 'lucide-react';
import { useEffect } from 'react';
import { useAttendance } from '@/Components/attendance/AttendanceProvider';
import { LocationLine } from '@/Components/attendance/LocationLine';
import { LogPhoto } from '@/Components/attendance/LogPhoto';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card, CardHeader, CardTitle } from '@/Components/ui/card';
import { EmptyState } from '@/Components/ui/misc';
import { adminLayout } from '@/Layouts/AdminLayout';
import type { AttendanceDayRow, WorkLogRow } from '@/lib/attendance';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Props {
    today: AttendanceDayRow | null;
    interval: number;
    stats: { week: number; late_week: number };
}

/**
 * Log my work: the one button most people press most often, and what they
 * have posted today.
 */
export default function WorkLogIndex({ today, interval, stats }: Props) {
    const { state, checkIn, logWork, postUpdate } = useAttendance();
    const logs = [...(today?.logs ?? [])].sort((a, b) => new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime());
    const missing = state?.missing ?? [];

    // Opened from the bell ("/work-log?log=3"): go straight to that hour.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const slot = Number(params.get('log'));

        if (slot && state) {
            const target = state.missing.find((m) => m.slot === slot);
            if (target) logWork(target);
            else if (state.status === 'in') postUpdate();
            params.delete('log');
            const query = params.toString();
            window.history.replaceState(window.history.state, '', `/work-log${query ? `?${query}` : ''}`);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <div className="space-y-6">
            <Head title="Log my work" />

            <PageHeader
                title="Log my work"
                subtitle="Post an update whenever you like. Each one carries a photo and your location."
                actions={
                    <Button variant="outline" asChild>
                        <Link href="/work-log/mine">
                            <NotebookTabs />
                            My logs
                        </Link>
                    </Button>
                }
            />

            <Card className="overflow-hidden">
                {state?.status === 'in' ? (
                    <div className="space-y-4 p-5">
                        <Button onClick={postUpdate} className="h-14 w-full text-base">
                            <Camera className="size-5" />
                            Post a work update
                        </Button>

                        <div className="grid grid-cols-3 gap-2 text-center">
                            <Tile label="Today" value={String(logs.length)} hint={logs.length === 1 ? 'update' : 'updates'} />
                            <Tile
                                label="This hour"
                                value={state.current ? String(state.current.updates) : '—'}
                                hint={state.current ? `${time(state.current.start)} – ${time(state.current.end)}` : ''}
                            />
                            <Tile
                                label="Next reminder"
                                value={state.next_log_due_at ? time(state.next_log_due_at) : '—'}
                                hint={`every ${interval} min`}
                            />
                        </div>

                        {missing.length > 0 && (
                            <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3">
                                <p className="flex items-center gap-2 text-sm font-semibold">
                                    <BellRing className="size-4 text-warning" aria-hidden="true" />
                                    {missing.length === 1 ? 'One hour has' : `${missing.length} hours have`} no update yet
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">Tap an hour to fill it in. Ones filled in late are marked late.</p>
                                <div className="mt-2.5 flex flex-wrap gap-2">
                                    {missing.map((slot) => (
                                        <button
                                            key={slot.slot}
                                            type="button"
                                            onClick={() => logWork(slot)}
                                            className="h-9 rounded-full bg-card px-4 text-sm font-medium text-warning ring-1 ring-warning/40 hover:bg-warning/10"
                                        >
                                            {time(slot.start)} – {time(slot.end)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                ) : state?.status === 'done' ? (
                    <div className="flex items-center gap-4 p-5">
                        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
                            <CheckCircle2 className="size-6" aria-hidden="true" />
                        </span>
                        <div>
                            <p className="font-semibold">You have checked out for today</p>
                            <p className="text-sm text-muted-foreground">
                                {logs.length} {logs.length === 1 ? 'update' : 'updates'} posted. See you tomorrow.
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center">
                        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <LogIn className="size-6" aria-hidden="true" />
                        </span>
                        <div className="flex-1">
                            <p className="font-semibold">Check in to start logging</p>
                            <p className="text-sm text-muted-foreground">Updates are posted while you are checked in.</p>
                        </div>
                        <Button onClick={checkIn} className="h-11 w-full sm:w-auto">
                            <LogIn />
                            Check in
                        </Button>
                    </div>
                )}
            </Card>

            <div className="grid grid-cols-2 gap-3">
                <Card className="p-4">
                    <p className="text-xs font-medium text-muted-foreground">Updates this week</p>
                    <p className="mt-1 text-2xl font-bold">{stats.week}</p>
                </Card>
                <Card className="p-4">
                    <p className="text-xs font-medium text-muted-foreground">Posted late this week</p>
                    <p className={cn('mt-1 text-2xl font-bold', stats.late_week > 0 && 'text-warning')}>{stats.late_week}</p>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle>Today's updates</CardTitle>
                </CardHeader>
                {logs.length === 0 ? (
                    <EmptyState
                        icon={NotebookPen}
                        title="Nothing posted yet today"
                        description="Your updates appear here, newest first, with their photo and where you were."
                    />
                ) : (
                    <ul className="divide-y divide-border">
                        {logs.map((log) => (
                            <LogRow key={log.id} log={log} />
                        ))}
                    </ul>
                )}
            </Card>
        </div>
    );
}

export function LogRow({ log, showDate }: { log: WorkLogRow; showDate?: boolean }) {
    const caption = `${time(log.period_start)} – ${time(log.period_end)}`;

    return (
        <li className="flex gap-3 px-5 py-4">
            {log.photo_url ? (
                <LogPhoto url={log.photo_url} caption={caption} className="size-20 sm:size-24" />
            ) : (
                <span className="inline-flex size-20 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:size-24">
                    <MapPin className="size-5" aria-hidden="true" />
                </span>
            )}
            <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold">
                        {showDate &&
                            `${new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(log.period_start))} · `}
                        {caption}
                    </span>
                    {log.is_late && <Badge tone="warning">Posted late</Badge>}
                    {log.edited && <Badge tone="info">Edited{log.editor ? ` by ${log.editor}` : ''}</Badge>}
                </div>
                <p className="whitespace-pre-line text-sm text-foreground/90">{log.summary}</p>
                <p className="text-[11px] text-muted-foreground">Posted at {time(log.logged_at)}</p>
                <LocationLine point={log.location} />
            </div>
        </li>
    );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
    return (
        <div className="rounded-lg bg-muted/50 px-2 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="mt-0.5 text-lg font-bold tracking-tight">{value}</p>
            <p className="truncate text-[11px] text-muted-foreground">{hint}</p>
        </div>
    );
}

WorkLogIndex.layout = adminLayout;
