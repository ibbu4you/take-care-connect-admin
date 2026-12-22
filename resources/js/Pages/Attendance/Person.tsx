import { Head, Link, router } from '@inertiajs/react';
import { ArrowLeft, ChevronDown, Clock, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DayTimeline } from '@/Components/attendance/DayTimeline';
import { MonthCalendar, MonthSwitcher, StatusLegend } from '@/Components/attendance/MonthCalendar';
import { StatusBadge } from '@/Components/attendance/StatusBadge';
import { WorkingHoursDialog, hoursLabel, type ShiftOption, type WorkingHours } from '@/Components/attendance/WorkingHours';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card, CardHeader, CardTitle } from '@/Components/ui/card';
import { ConfirmDialog, Dialog } from '@/Components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/Components/ui/input';
import { Switch } from '@/Components/ui/checkbox';
import { Avatar } from '@/Components/ui/misc';
import { usePermissions } from '@/hooks/usePermissions';
import { adminLayout } from '@/Layouts/AdminLayout';
import { hoursMinutes, monthLabel, timeInput, type AttendanceDayRow, type WorkLogRow } from '@/lib/attendance';
import { date, dateTime, time } from '@/lib/format';
import { cn } from '@/lib/utils';

interface PersonProps {
    person: { id: number; name: string; initials: string; avatar_url: string | null; job_title: string | null; roles: string[]; shift: string };
    month: string;
    days: AttendanceDayRow[];
    totals: Record<string, number>;
    history: Array<{ id: number; event: string; what: string; by: string | null; at: string; changes: string[] }>;
    statuses: Array<{ value: string; label: string }>;
    hours: WorkingHours;
    shifts: ShiftOption[];
    canSetHours: boolean;
}

/**
 * One person's month, day by day — and full control over it for Admin: add a
 * missing day, rewrite times, override the status, add, edit or delete any
 * work log, delete a day. Every change is in the history below.
 */
export default function AttendancePerson({ person, month, days, totals, history, statuses, hours, shifts, canSetHours }: PersonProps) {
    const { can } = usePermissions();
    const manage = can('attendance.manage');
    const [open, setOpen] = useState<string | null>(null);
    const [editingDay, setEditingDay] = useState<AttendanceDayRow | 'new' | null>(null);
    const [deletingDay, setDeletingDay] = useState<AttendanceDayRow | null>(null);
    const [editingLog, setEditingLog] = useState<{ day: AttendanceDayRow; log: WorkLogRow | null } | null>(null);
    const [deletingLog, setDeletingLog] = useState<WorkLogRow | null>(null);
    const [editingHours, setEditingHours] = useState(false);

    const today = localDate(new Date());
    // Days up to today, newest first. Future holidays and days off are on the calendar.
    const recorded = days.filter((d) => d.date <= today && (d.status || d.check_in_at)).slice().reverse();
    const updates = days.reduce((sum, d) => sum + (d.logs?.length ?? 0), 0);
    const notLogged = days.reduce((sum, d) => sum + (d.missing?.length ?? 0), 0);
    const lateFrom = addMinutes(hours.start, hours.grace_minutes);

    const showDay = (day: AttendanceDayRow) => {
        setOpen(day.date);
        requestAnimationFrame(() => document.getElementById(`day-${day.date}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };

    const tiles: Array<{ label: string; value: string | number; help: string; tone: string }> = [
        { label: 'Present', value: totals.present ?? 0, help: 'Full day, on time', tone: 'text-success' },
        { label: 'Late', value: totals.late ?? 0, help: `Full day, but in after ${lateFrom}`, tone: 'text-warning' },
        { label: 'Half day', value: totals.half_day ?? 0, help: `Worked ${hoursMinutes(hours.half_day_minutes)} – ${hoursMinutes(hours.full_day_minutes)}`, tone: 'text-info' },
        { label: 'Absent', value: totals.absent ?? 0, help: `No check-in, or under ${hoursMinutes(hours.half_day_minutes)}`, tone: 'text-destructive' },
        { label: 'On leave', value: totals.on_leave ?? 0, help: 'Approved leave', tone: 'text-primary' },
        { label: 'Hours worked', value: hoursMinutes(totals.worked_minutes ?? 0), help: 'Check-in to check-out', tone: 'text-foreground' },
        { label: 'Work updates', value: updates, help: 'Posted with photo and location', tone: 'text-foreground' },
        { label: 'Hours not logged', value: notLogged, help: 'Hours with no update', tone: notLogged > 0 ? 'text-destructive' : 'text-foreground' },
    ];

    return (
        <div className="space-y-6">
            <Head title={`${person.name} · Attendance`} />

            <PageHeader
                title={`${person.name}'s attendance`}
                subtitle={[person.job_title ?? person.roles[0], monthLabel(month)].filter(Boolean).join(' · ')}
                actions={
                    <>
                        <Button variant="outline" asChild>
                            <Link href="/attendance/today">
                                <ArrowLeft />
                                Team today
                            </Link>
                        </Button>
                        {manage && (
                            <Button onClick={() => setEditingDay('new')}>
                                <Plus />
                                Record a missed day
                            </Button>
                        )}
                    </>
                }
            />

            {/* Who, and the rules their days are judged by. */}
            <Card>
                <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3">
                        <Avatar name={person.name} initials={person.initials} src={person.avatar_url} size="lg" />
                        <div>
                            <p className="font-semibold">{person.name}</p>
                            <p className="text-sm text-muted-foreground">{person.job_title ?? person.roles[0]}</p>
                        </div>
                    </div>
                    <div className="sm:ml-auto">
                        <MonthSwitcher month={month} href={(m) => `/attendance/people/${person.id}?month=${m}`} />
                    </div>
                </div>
                <div className="space-y-3 border-t border-border bg-muted/30 px-5 py-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span className="text-sm">
                            <span className="text-muted-foreground">Works </span>
                            <span className="font-semibold">{hoursLabel(hours)}</span>
                        </span>
                        <Badge tone={hours.own ? 'primary' : 'outline'}>{hours.own ? 'Own hours' : `${hours.shift_name} shift`}</Badge>
                        {canSetHours && (
                            <Button variant="outline" size="sm" onClick={() => setEditingHours(true)} className="sm:ml-auto">
                                <Pencil />
                                Change working time
                            </Button>
                        )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <Rule tone="warning" title="Late" text={`Checks in after ${lateFrom}`} />
                        <Rule tone="success" title="Full day" text={`Works ${hoursMinutes(hours.full_day_minutes)} or more`} />
                        <Rule tone="info" title="Half day" text={`Works ${hoursMinutes(hours.half_day_minutes)} to ${hoursMinutes(hours.full_day_minutes)}`} />
                        <Rule tone="destructive" title="Absent" text={`No check-in, or under ${hoursMinutes(hours.half_day_minutes)}`} />
                    </div>
                </div>
            </Card>

            {/* The month at a glance. */}
            <Card>
                <CardHeader>
                    <CardTitle>{monthLabel(month)} at a glance</CardTitle>
                    <span className="text-xs text-muted-foreground">Tap a day on the calendar to open it</span>
                </CardHeader>
                <div className="grid gap-6 p-5 pt-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                    <div className="grid grid-cols-2 content-start gap-3">
                        {tiles.map((tile) => (
                            <div key={tile.label} className="rounded-xl border border-border bg-card px-4 py-3">
                                <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
                                <p className={cn('text-2xl font-bold tabular-nums', tile.tone)}>{tile.value}</p>
                                <p className="text-[11px] leading-snug text-muted-foreground">{tile.help}</p>
                            </div>
                        ))}
                    </div>
                    <div className="space-y-3">
                        <MonthCalendar days={days} selected={open} onSelect={showDay} />
                        <StatusLegend days={days} />
                    </div>
                </div>
            </Card>

            {/* Day by day. */}
            <Card>
                <CardHeader>
                    <CardTitle>Day by day</CardTitle>
                    <span className="text-xs text-muted-foreground">Newest first · open a day to see its updates, photos and locations</span>
                </CardHeader>
                <div className="hidden grid-cols-[8rem_8.5rem_minmax(0,1fr)_6rem_7rem_1.25rem] gap-4 border-y border-border bg-muted/40 px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground md:grid">
                    <span>Day</span>
                    <span>Status</span>
                    <span>Checked in → out</span>
                    <span>Worked</span>
                    <span>Updates</span>
                    <span />
                </div>
                {recorded.length === 0 && <p className="px-5 py-10 text-center text-sm text-muted-foreground">Nothing recorded this month yet.</p>}
                <ul className="divide-y divide-border">
                    {recorded.map((day) => {
                        const expanded = open === day.date;
                        const logs = day.logs ?? [];
                        const missed = day.missing?.length ?? 0;
                        const offDay = !day.check_in_at && (day.status === 'week_off' || day.status === 'holiday');

                        return (
                            <li key={day.date} id={`day-${day.date}`} className="scroll-mt-20">
                                <button
                                    type="button"
                                    onClick={() => setOpen(expanded ? null : day.date)}
                                    className={cn('w-full px-5 py-3 text-left transition-colors hover:bg-muted/40', expanded && 'bg-muted/30')}
                                    aria-expanded={expanded}
                                >
                                    <span className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[8rem_8.5rem_minmax(0,1fr)_6rem_7rem_1.25rem]">
                                        <span>
                                            <span className="block text-sm font-semibold">{date(day.date)}</span>
                                            <span className="block text-xs text-muted-foreground">
                                                {day.date === today ? 'Today' : weekday(day.date)}
                                            </span>
                                        </span>
                                        <span className="flex flex-wrap items-center gap-1.5 justify-self-end md:justify-self-start">
                                            <StatusBadge status={day.status} label={day.holiday ?? undefined} />
                                            {day.is_open && (day.date < today ? <Badge tone="danger">Never checked out</Badge> : <Badge tone="success">Still in</Badge>)}
                                        </span>
                                        <span className="col-span-2 text-sm md:col-span-1">
                                            {day.check_in_at ? (
                                                <>
                                                    <span className="font-medium">{time(day.check_in_at)}</span>
                                                    <span className="text-muted-foreground"> → </span>
                                                    <span className="font-medium">{day.check_out_at ? time(day.check_out_at) : day.date < today ? 'no check-out' : 'still working'}</span>
                                                </>
                                            ) : (
                                                <span className="text-muted-foreground">{offDay ? 'Not a working day' : 'No check-in'}</span>
                                            )}
                                        </span>
                                        <span className={cn('text-sm', !day.check_in_at && 'hidden md:block')}>
                                            <span className="text-muted-foreground md:hidden">Worked </span>
                                            {day.is_open && day.date < today ? (
                                                <span className="text-muted-foreground">Not known</span>
                                            ) : day.check_in_at ? (
                                                <span className="font-medium">{hoursMinutes(day.worked_minutes ?? 0)}</span>
                                            ) : (
                                                <span className="text-muted-foreground">—</span>
                                            )}
                                        </span>
                                        <span className={cn('text-sm', !day.check_in_at && 'hidden md:block')}>
                                            {logs.length > 0 ? `${logs.length} ${logs.length === 1 ? 'update' : 'updates'}` : <span className="text-muted-foreground">{day.check_in_at ? 'None' : '—'}</span>}
                                        </span>
                                        <ChevronDown className={cn('hidden size-4 text-muted-foreground transition-transform md:block', expanded && 'rotate-180')} aria-hidden="true" />
                                    </span>

                                    {(day.reason || day.late_minutes || missed > 0 || day.auto_closed || day.status_locked || day.early_leave_minutes) && (
                                        <span className="mt-2 flex flex-wrap items-center gap-1.5 md:pl-[calc(8rem+1rem)]">
                                            {day.late_minutes ? <Badge tone="warning">Came {hoursMinutes(day.late_minutes)} late</Badge> : null}
                                            {day.early_leave_minutes && day.check_out_at && !offDay ? <Badge tone="warning">Left {hoursMinutes(day.early_leave_minutes)} early</Badge> : null}
                                            {missed > 0 && <Badge tone="danger">{missed} {missed === 1 ? 'hour' : 'hours'} with no update</Badge>}
                                            {day.auto_closed && <Badge tone="danger">Forgot to check out</Badge>}
                                            {day.status_locked && <Badge tone="info">Status set by Admin</Badge>}
                                            {day.reason && <span className="text-xs text-muted-foreground">{day.reason}</span>}
                                        </span>
                                    )}
                                </button>

                                {expanded && (
                                    <div className="space-y-4 border-t border-dashed border-border bg-muted/20 px-5 py-4">
                                        {manage && (
                                            <div className="flex flex-wrap gap-2">
                                                <Button size="sm" variant="outline" onClick={() => setEditingDay(day)}>
                                                    <Pencil />
                                                    {day.id ? 'Change times or status' : 'Record this day'}
                                                </Button>
                                                {day.id && (
                                                    <Button size="sm" variant="outline" onClick={() => setEditingLog({ day, log: null })}>
                                                        <Plus />
                                                        Add a work update
                                                    </Button>
                                                )}
                                                {day.id && (
                                                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDeletingDay(day)}>
                                                        <Trash2 />
                                                        Delete this day
                                                    </Button>
                                                )}
                                            </div>
                                        )}
                                        {day.admin_note && (
                                            <p className="rounded-lg bg-info/10 px-3 py-2 text-sm text-info">Admin note: {day.admin_note}</p>
                                        )}
                                        <DayTimeline
                                            day={day}
                                            logs={logs}
                                            missing={day.missing ?? []}
                                            onEditLog={manage ? (log) => setEditingLog({ day, log }) : undefined}
                                            onDeleteLog={manage ? setDeletingLog : undefined}
                                            emptyText={offDay ? 'Not a working day, and nothing was recorded.' : 'No check-in on this day.'}
                                        />
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </Card>

            {history.length > 0 && (
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <History className="size-4 text-muted-foreground" aria-hidden="true" />
                            Changes made by others this month
                        </CardTitle>
                        <Link href="/audit" className="text-xs font-medium text-primary hover:underline">
                            Full audit log
                        </Link>
                    </CardHeader>
                    <ul className="divide-y divide-border">
                        {history.map((entry) => (
                            <li key={entry.id} className="flex flex-wrap items-center gap-2 px-5 py-2.5 text-sm">
                                <span className="font-medium">{entry.by ?? 'The system'}</span>
                                <span className="text-muted-foreground">{describeChange(entry)}</span>
                                <span className="ml-auto text-xs text-muted-foreground">{dateTime(entry.at)}</span>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}

            {editingDay && (
                <DayDialog personId={person.id} day={editingDay === 'new' ? null : editingDay} statuses={statuses} onClose={() => setEditingDay(null)} />
            )}
            {editingLog && <LogDialog day={editingLog.day} log={editingLog.log} onClose={() => setEditingLog(null)} />}

            <ConfirmDialog
                open={deletingDay !== null}
                onClose={() => setDeletingDay(null)}
                onConfirm={() =>
                    deletingDay?.id &&
                    router.delete(`/attendance/days/${deletingDay.id}`, { preserveScroll: true, onFinish: () => setDeletingDay(null) })
                }
                title={`Delete ${deletingDay ? date(deletingDay.date) : ''}?`}
                description="The check-in, check-out, locations, photos and every work update of this day are removed. The audit log keeps a record of what was deleted."
                confirmLabel="Delete day"
            />
            <ConfirmDialog
                open={deletingLog !== null}
                onClose={() => setDeletingLog(null)}
                onConfirm={() =>
                    deletingLog && router.delete(`/attendance/logs/${deletingLog.id}`, { preserveScroll: true, onFinish: () => setDeletingLog(null) })
                }
                title="Delete this work update?"
                description="Its photo is deleted too, and the hour shows as having no update. The audit log keeps a record of what was deleted."
                confirmLabel="Delete update"
            />

            {editingHours && <WorkingHoursDialog person={person} hours={hours} shifts={shifts} onClose={() => setEditingHours(false)} />}
        </div>
    );
}

const RULE_TONES = {
    warning: 'bg-warning',
    success: 'bg-success',
    info: 'bg-info',
    destructive: 'bg-destructive',
} as const;

/** One of the rules a day is judged by, in words. */
function Rule({ tone, title, text }: { tone: keyof typeof RULE_TONES; title: string; text: string }) {
    return (
        <div className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', RULE_TONES[tone])} aria-hidden="true" />
            <p className="text-xs leading-snug">
                <span className="font-semibold">{title}:</span> <span className="text-muted-foreground">{text}</span>
            </p>
        </div>
    );
}

const FIELD_WORDS: Record<string, string> = {
    check_in_at: 'check-in time',
    check_out_at: 'check-out time',
    status: 'status',
    status_locked: 'status',
    admin_note: 'note',
    summary: 'text',
    period_start: 'start time',
    period_end: 'end time',
    is_late: 'late flag',
    worked_minutes: 'hours worked',
    photo_path: 'photo',
};

function describeChange(entry: PersonProps['history'][number]): string {
    const what = entry.what === 'work log' ? 'a work update' : 'the day';
    const verb = { created: 'added', updated: 'changed', deleted: 'deleted' }[entry.event] ?? entry.event;
    const fields = [...new Set(entry.changes.map((c) => FIELD_WORDS[c]).filter(Boolean))];

    if (entry.event === 'updated' && fields.length > 0) {
        return `changed the ${fields.slice(0, 3).join(', ')} of ${what}`;
    }

    return `${verb} ${what}`;
}

function localDate(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function weekday(iso: string): string {
    return new Intl.DateTimeFormat('en-IN', { weekday: 'long' }).format(new Date(`${iso}T00:00:00`));
}

/** "9:45 am" from "09:30" plus 15 minutes. */
function addMinutes(hhmm: string | null, minutes: number): string {
    if (!hhmm) return 'the grace time';
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date(2000, 0, 1, h, m + minutes);
    return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d).toLowerCase();
}

function DayDialog({
    personId,
    day,
    statuses,
    onClose,
}: {
    personId: number;
    day: AttendanceDayRow | null;
    statuses: Array<{ value: string; label: string }>;
    onClose: () => void;
}) {
    const creating = !day?.id;
    const [form, setForm] = useState({
        date: day?.date ?? new Date().toISOString().slice(0, 10),
        check_in: timeInput(day?.check_in_at),
        check_out: timeInput(day?.check_out_at),
        status: day?.status_locked ? (day.status ?? 'auto') : 'auto',
        admin_note: day?.admin_note ?? '',
    });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    const submit = () => {
        setBusy(true);
        const options = { preserveScroll: true, onSuccess: onClose, onError: setErrors, onFinish: () => setBusy(false) };

        if (creating) {
            router.post(`/attendance/people/${personId}/days`, form, options);
        } else {
            const { date: _date, ...rest } = form;
            router.patch(`/attendance/days/${day!.id}`, rest, options);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={creating ? 'Record a missed day' : `Change ${date(day!.date)}`}
            description="Set the check-in and check-out times. The status is worked out from them and the working time, unless you choose one."
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={busy}>
                        Save
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                {creating && (
                    <Field label="Day" error={errors.date} required htmlFor="d-date">
                        <Input id="d-date" type="date" value={form.date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm({ ...form, date: e.target.value })} invalid={Boolean(errors.date)} />
                    </Field>
                )}
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Check-in" error={errors.check_in} htmlFor="d-in">
                        <Input id="d-in" type="time" value={form.check_in} onChange={(e) => setForm({ ...form, check_in: e.target.value })} invalid={Boolean(errors.check_in)} />
                    </Field>
                    <Field label="Check-out" error={errors.check_out} htmlFor="d-out">
                        <Input id="d-out" type="time" value={form.check_out} onChange={(e) => setForm({ ...form, check_out: e.target.value })} invalid={Boolean(errors.check_out)} />
                    </Field>
                </div>
                <Field label="Status" error={errors.status} htmlFor="d-status" hint="Leave on automatic unless you need to override it.">
                    <Select id="d-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                        <option value="auto">Automatic (from times, shift and leave)</option>
                        {statuses.map((s) => (
                            <option key={s.value} value={s.value}>
                                {s.label}
                            </option>
                        ))}
                    </Select>
                </Field>
                <Field label="Note" error={errors.admin_note} htmlFor="d-note" hint="Shown to the employee on their calendar.">
                    <Textarea id="d-note" rows={2} value={form.admin_note} onChange={(e) => setForm({ ...form, admin_note: e.target.value })} />
                </Field>
            </div>
        </Dialog>
    );
}

function LogDialog({ day, log, onClose }: { day: AttendanceDayRow; log: WorkLogRow | null; onClose: () => void }) {
    const [form, setForm] = useState({
        start: timeInput(log?.period_start) || timeInput(day.check_in_at),
        end: timeInput(log?.period_end),
        summary: log?.summary ?? '',
        is_late: log?.is_late ?? false,
    });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    const submit = () => {
        setBusy(true);
        const payload = {
            period_start: `${day.date} ${form.start}`,
            period_end: `${day.date} ${form.end}`,
            summary: form.summary,
        };
        const options = { preserveScroll: true, onSuccess: onClose, onError: setErrors, onFinish: () => setBusy(false) };

        if (log) {
            router.patch(`/attendance/logs/${log.id}`, { ...payload, is_late: form.is_late }, options);
        } else {
            router.post(`/attendance/days/${day.id}/logs`, payload, options);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={log ? 'Edit work update' : 'Add a work update'}
            description={`${date(day.date)}${log ? '' : ' · added by Admin, without a photo or location'}`}
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={busy} disabled={!form.start || !form.end || form.summary.trim().length < 3}>
                        Save
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                    <Field label="From" error={errors.period_start} required htmlFor="l-start">
                        <Input id="l-start" type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
                    </Field>
                    <Field label="To" error={errors.period_end} required htmlFor="l-end">
                        <Input id="l-end" type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
                    </Field>
                </div>
                <Field label="What was done" error={errors.summary} required htmlFor="l-summary">
                    <Textarea id="l-summary" rows={5} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
                </Field>
                {log && (
                    <Switch
                        label="Posted late"
                        description="Clear this if the late flag was unfair — for example, the app was down."
                        checked={form.is_late}
                        onChange={(e) => setForm({ ...form, is_late: e.target.checked })}
                    />
                )}
            </div>
        </Dialog>
    );
}

AttendancePerson.layout = adminLayout;
