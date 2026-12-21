import { Head, router } from '@inertiajs/react';
import { CalendarClock, Clock, FilePenLine, LogIn, LogOut, MapPin, NotebookPen, Sunrise, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAttendance } from '@/Components/attendance/AttendanceProvider';
import { DayTimeline } from '@/Components/attendance/DayTimeline';
import { LocationLine } from '@/Components/attendance/LocationLine';
import { MonthCalendar, MonthSwitcher, StatusLegend } from '@/Components/attendance/MonthCalendar';
import { StatusBadge } from '@/Components/attendance/StatusBadge';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/Components/ui/card';
import { ConfirmDialog, Dialog } from '@/Components/ui/dialog';
import { Field, Input, Textarea } from '@/Components/ui/input';
import { EmptyState } from '@/Components/ui/misc';
import { adminLayout } from '@/Layouts/AdminLayout';
import { hoursMinutes, timeInput, type AttendanceDayRow, type AttendanceState, type WorkLogRow } from '@/lib/attendance';
import { date, time } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Correction {
    id: number;
    date: string;
    check_in_at: string | null;
    check_out_at: string | null;
    reason: string;
    status: 'pending' | 'approved' | 'rejected';
    review_note: string | null;
}

interface IndexProps {
    month: string;
    calendar: AttendanceDayRow[];
    today: AttendanceState | null;
    todayLogs: WorkLogRow[];
    corrections: Correction[];
    canMark: boolean;
}

/**
 * My attendance: today at the top — check in, log the hour, check out — then
 * the month at a glance, and any corrections asked for.
 */
export default function AttendanceIndex({ month, calendar, todayLogs, corrections, canMark }: IndexProps) {
    const { state, now, checkIn, checkOut, logWork } = useAttendance();
    const [selected, setSelected] = useState<AttendanceDayRow | null>(null);
    const [correcting, setCorrecting] = useState<{ date: string; in: string; out: string } | null>(null);

    // Opened from the bell ("/attendance?log=3"): go straight to that hour.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const slot = Number(params.get('log'));

        if (slot && state?.missing) {
            const target = state.missing.find((m) => m.slot === slot);
            if (target) logWork(target);
            params.delete('log');
            const query = params.toString();
            window.history.replaceState(window.history.state, '', `/attendance${query ? `?${query}` : ''}`);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const day = state?.day ?? null;
    const worked = day?.check_in_at
        ? day.is_open
            ? Math.max(0, Math.floor((now - new Date(day.check_in_at).getTime()) / 60_000))
            : (day.worked_minutes ?? 0)
        : 0;

    return (
        <div className="space-y-6">
            <Head title="My attendance" />

            <PageHeader
                title="My attendance"
                subtitle="Check in, log each hour, check out. Your location is recorded each time."
                actions={
                    canMark && (
                        <Button variant="outline" onClick={() => setCorrecting({ date: new Date().toISOString().slice(0, 10), in: '', out: '' })}>
                            <FilePenLine />
                            Request a correction
                        </Button>
                    )
                }
            />

            {canMark && state && (
                <Card className="overflow-hidden">
                    <div className="grid gap-0 lg:grid-cols-[1.1fr_1fr]">
                        {/* Today */}
                        <div className="space-y-5 p-5 sm:p-6">
                            <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium text-muted-foreground">
                                    {new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(now))}
                                </p>
                                {day?.status && <StatusBadge status={day.status} />}
                                {day?.shift_start && (
                                    <Badge tone="outline">
                                        Shift {day.shift_start} – {day.shift_end}
                                    </Badge>
                                )}
                            </div>

                            {state.status === 'out' && (
                                <div className="space-y-4">
                                    <div className="flex items-center gap-4">
                                        <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                                            <Sunrise className="size-7" aria-hidden="true" />
                                        </span>
                                        <div>
                                            <h2 className="text-xl font-bold tracking-tight">You have not checked in yet</h2>
                                            <p className="text-sm text-muted-foreground">
                                                Check in when you start work. Allow location when your browser asks.
                                            </p>
                                        </div>
                                    </div>
                                    <Button onClick={checkIn} className="h-12 w-full text-base sm:w-auto sm:px-8">
                                        <LogIn />
                                        Check in
                                    </Button>
                                </div>
                            )}

                            {state.status !== 'out' && day && (
                                <div className="space-y-5">
                                    <div>
                                        <h2 className="text-xl font-bold tracking-tight">
                                            {state.status === 'in' ? 'You are checked in' : 'Day complete — well done'}
                                        </h2>
                                        <div className="mt-1.5">
                                            <LocationLine point={day.check_in} />
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                                        <Tile icon={LogIn} label="Checked in" value={time(day.check_in_at)} note={day.late_minutes ? `${day.late_minutes} min late` : 'On time'} warn={Boolean(day.late_minutes)} />
                                        <Tile icon={Clock} label="Worked" value={hoursMinutes(worked)} note={state.status === 'in' ? 'and counting' : `out at ${time(day.check_out_at)}`} />
                                        {state.status === 'in' ? (
                                            <Tile
                                                icon={CalendarClock}
                                                label="Next log"
                                                value={time(state.next_log_due_at)}
                                                note={state.missing.length ? `${state.missing.length} waiting` : 'all caught up'}
                                                warn={state.missing.length > 0}
                                            />
                                        ) : (
                                            <Tile icon={NotebookPen} label="Logs" value={String(todayLogs.length)} note="hours logged" />
                                        )}
                                    </div>

                                    {state.status === 'in' && (
                                        <div className="flex flex-col gap-2 sm:flex-row">
                                            {state.missing.length > 0 && (
                                                <Button onClick={() => logWork()} className="h-12 flex-1 bg-warning text-base text-warning-foreground hover:bg-warning/90">
                                                    <NotebookPen />
                                                    Log work ({state.missing.length})
                                                </Button>
                                            )}
                                            <Button onClick={checkOut} variant="outline" className="h-12 flex-1 text-base">
                                                <LogOut />
                                                Check out
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Today's log */}
                        <div className="border-t border-border bg-muted/30 p-5 sm:p-6 lg:border-l lg:border-t-0">
                            <h3 className="mb-4 flex items-center gap-2 text-sm font-bold">
                                <NotebookPen className="size-4 text-primary" aria-hidden="true" />
                                Today&apos;s work log
                            </h3>
                            <div className="max-h-[28rem] overflow-y-auto pr-1">
                                <DayTimeline
                                    day={day}
                                    logs={todayLogs}
                                    missing={state.missing}
                                    onFill={state.status === 'in' ? (slot) => logWork(slot) : undefined}
                                    emptyText="Your check-in and hourly logs will appear here."
                                />
                            </div>
                        </div>
                    </div>
                </Card>
            )}

            <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
                <Card>
                    <CardHeader>
                        <CardTitle>My month</CardTitle>
                        <MonthSwitcher month={month} href={(m) => `/attendance?month=${m}`} />
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <MonthCalendar days={calendar} onSelect={setSelected} selected={selected?.date} />
                        <StatusLegend days={calendar} />
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Correction requests</CardTitle>
                    </CardHeader>
                    {corrections.length === 0 ? (
                        <EmptyState
                            icon={FilePenLine}
                            title="None yet"
                            description="Forgot to check in or out? Ask for a correction and Admin will fix the day."
                        />
                    ) : (
                        <ul className="divide-y divide-border">
                            {corrections.map((c) => (
                                <CorrectionRow key={c.id} correction={c} />
                            ))}
                        </ul>
                    )}
                </Card>
            </div>

            {selected && (
                <Dialog
                    open
                    onClose={() => setSelected(null)}
                    title={date(selected.date)}
                    description={selected.holiday ?? selected.status_label ?? undefined}
                    size="lg"
                    footer={
                        canMark && (
                            <Button
                                variant="outline"
                                onClick={() => {
                                    setCorrecting({ date: selected.date, in: timeInput(selected.check_in_at), out: timeInput(selected.check_out_at) });
                                    setSelected(null);
                                }}
                            >
                                <FilePenLine />
                                Request a correction for this day
                            </Button>
                        )
                    }
                >
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={selected.status} />
                            {selected.worked_minutes ? <Badge tone="outline">Worked {hoursMinutes(selected.worked_minutes)}</Badge> : null}
                            {selected.overtime_minutes ? <Badge tone="success">Overtime {hoursMinutes(selected.overtime_minutes)}</Badge> : null}
                            {selected.admin_note && <Badge tone="info">Note: {selected.admin_note}</Badge>}
                        </div>
                        <DayTimeline
                            day={selected}
                            logs={selected.logs ?? []}
                            missing={selected.is_open ? [] : (selected.missing ?? [])}
                            emptyText={selected.status === 'absent' ? 'No check-in on this day.' : 'Nothing recorded for this day.'}
                        />
                    </div>
                </Dialog>
            )}

            {correcting && <CorrectionDialog initial={correcting} onClose={() => setCorrecting(null)} />}
        </div>
    );
}

function Tile({
    icon: Icon,
    label,
    value,
    note,
    warn = false,
}: {
    icon: typeof Clock;
    label: string;
    value: string;
    note?: string;
    warn?: boolean;
}) {
    return (
        <div className="rounded-xl border border-border bg-card px-3 py-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
            </p>
            <p className="mt-1 text-lg font-bold tracking-tight sm:text-2xl">{value}</p>
            {note && <p className={cn('text-xs', warn ? 'font-medium text-warning' : 'text-muted-foreground')}>{note}</p>}
        </div>
    );
}

const CORRECTION_TONE = { pending: 'warning', approved: 'success', rejected: 'danger' } as const;

function CorrectionRow({ correction }: { correction: Correction }) {
    const [confirming, setConfirming] = useState(false);

    return (
        <li className="space-y-1 px-5 py-3">
            <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{date(correction.date)}</span>
                <div className="flex items-center gap-1">
                    <Badge tone={CORRECTION_TONE[correction.status]} className="capitalize">
                        {correction.status}
                    </Badge>
                    {correction.status === 'pending' && (
                        <button
                            type="button"
                            onClick={() => setConfirming(true)}
                            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
                            aria-label="Withdraw request"
                        >
                            <Trash2 className="size-3.5" />
                        </button>
                    )}
                </div>
            </div>
            <p className="text-xs text-muted-foreground">
                {correction.check_in_at ? `In ${time(correction.check_in_at)}` : ''}
                {correction.check_in_at && correction.check_out_at ? ' · ' : ''}
                {correction.check_out_at ? `Out ${time(correction.check_out_at)}` : ''}
            </p>
            <p className="line-clamp-2 text-sm">{correction.reason}</p>
            {correction.review_note && <p className="text-xs italic text-muted-foreground">Admin: {correction.review_note}</p>}

            <ConfirmDialog
                open={confirming}
                onClose={() => setConfirming(false)}
                onConfirm={() =>
                    router.delete(`/attendance/corrections/${correction.id}`, {
                        preserveScroll: true,
                        onFinish: () => setConfirming(false),
                    })
                }
                title="Withdraw this request?"
                description="Admin will no longer see it. You can ask again later."
                confirmLabel="Withdraw"
            />
        </li>
    );
}

function CorrectionDialog({ initial, onClose }: { initial: { date: string; in: string; out: string }; onClose: () => void }) {
    const [form, setForm] = useState({ date: initial.date, check_in: initial.in, check_out: initial.out, reason: '' });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    const submit = () => {
        setBusy(true);
        router.post('/attendance/corrections', form, {
            preserveScroll: true,
            onSuccess: onClose,
            onError: setErrors,
            onFinish: () => setBusy(false),
        });
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title="Request a correction"
            description="Give the times you actually worked. Admin reviews it and fixes the day."
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={busy}>
                        Send request
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <Field label="Day" error={errors.date} required htmlFor="c-date">
                    <Input
                        id="c-date"
                        type="date"
                        value={form.date}
                        max={new Date().toISOString().slice(0, 10)}
                        onChange={(e) => setForm({ ...form, date: e.target.value })}
                        invalid={Boolean(errors.date)}
                    />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Checked in at" error={errors.check_in} htmlFor="c-in">
                        <Input id="c-in" type="time" value={form.check_in} onChange={(e) => setForm({ ...form, check_in: e.target.value })} invalid={Boolean(errors.check_in)} />
                    </Field>
                    <Field label="Checked out at" error={errors.check_out} htmlFor="c-out">
                        <Input id="c-out" type="time" value={form.check_out} onChange={(e) => setForm({ ...form, check_out: e.target.value })} invalid={Boolean(errors.check_out)} />
                    </Field>
                </div>
                <Field label="Why" error={errors.reason} required hint="e.g. Phone battery died at the client's office." htmlFor="c-reason">
                    <Textarea id="c-reason" rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} invalid={Boolean(errors.reason)} />
                </Field>
                <p className="flex items-start gap-2 text-xs text-muted-foreground">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    A corrected time has no location attached — only real check-ins record where you were.
                </p>
            </div>
        </Dialog>
    );
}

AttendanceIndex.layout = adminLayout;
