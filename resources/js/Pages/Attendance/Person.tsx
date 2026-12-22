import { Head, Link, router } from '@inertiajs/react';
import { ArrowLeft, ChevronDown, Clock, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DayTimeline } from '@/Components/attendance/DayTimeline';
import { MonthSwitcher } from '@/Components/attendance/MonthCalendar';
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
import { hoursMinutes, timeInput, type AttendanceDayRow, type WorkLogRow } from '@/lib/attendance';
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

    const recorded = days.filter((d) => d.status || d.check_in_at).slice().reverse();

    return (
        <div className="space-y-6">
            <Head title={`${person.name} · Attendance`} />

            <PageHeader
                title={person.name}
                subtitle={`${person.roles[0] ?? person.job_title ?? ''} · ${hours.own ? 'Own hours' : `${hours.shift_name} shift`}`}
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
                                Add a day
                            </Button>
                        )}
                    </>
                }
            />

            <Card>
                <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center">
                    <div className="flex items-center gap-3">
                        <Avatar name={person.name} initials={person.initials} src={person.avatar_url} size="lg" />
                        <div>
                            <p className="font-semibold">{person.name}</p>
                            <p className="text-sm text-muted-foreground">{person.job_title}</p>
                        </div>
                    </div>
                    <div className="lg:ml-auto">
                        <MonthSwitcher month={month} href={(m) => `/attendance/people/${person.id}?month=${m}`} />
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border bg-muted/30 px-5 py-3">
                    <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span className="text-sm">
                        <span className="font-medium">Working time:</span> {hoursLabel(hours)}
                    </span>
                    <Badge tone={hours.own ? 'primary' : 'outline'}>{hours.own ? 'Own hours' : `${hours.shift_name} shift`}</Badge>
                    <span className="text-xs text-muted-foreground">
                        late after {hours.grace_minutes} min · half day under {hoursMinutes(hours.full_day_minutes)}
                    </span>
                    {canSetHours && (
                        <Button variant="outline" size="sm" onClick={() => setEditingHours(true)} className="sm:ml-auto">
                            <Pencil />
                            Set working time
                        </Button>
                    )}
                </div>
                <div className="grid grid-cols-3 gap-px border-t border-border bg-border sm:grid-cols-6">
                    {[
                        ['Present', totals.present, 'text-success'],
                        ['Late', totals.late, 'text-warning'],
                        ['Half day', totals.half_day, 'text-info'],
                        ['Absent', totals.absent, 'text-destructive'],
                        ['On leave', totals.on_leave, 'text-primary'],
                        ['Hours', Math.round((totals.worked_minutes ?? 0) / 6) / 10, 'text-foreground'],
                    ].map(([label, value, tone]) => (
                        <div key={label as string} className="bg-card px-4 py-3">
                            <p className="text-xs text-muted-foreground">{label}</p>
                            <p className={cn('text-xl font-bold', tone as string)}>{value}</p>
                        </div>
                    ))}
                </div>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Days</CardTitle>
                    <span className="text-xs text-muted-foreground">Newest first · click a day to see its logs</span>
                </CardHeader>
                <ul className="divide-y divide-border">
                    {recorded.map((day) => {
                        const expanded = open === day.date;
                        const logs = day.logs ?? [];

                        return (
                            <li key={day.date}>
                                <button
                                    type="button"
                                    onClick={() => setOpen(expanded ? null : day.date)}
                                    className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-left transition-colors hover:bg-muted/40"
                                    aria-expanded={expanded}
                                >
                                    <span className="w-28 shrink-0">
                                        <span className="block text-sm font-semibold">{date(day.date)}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {new Intl.DateTimeFormat('en-IN', { weekday: 'long' }).format(new Date(`${day.date}T00:00:00`))}
                                        </span>
                                    </span>
                                    <StatusBadge status={day.status} label={day.holiday ?? undefined} />
                                    {day.status_locked && <Badge tone="info">Set by Admin</Badge>}
                                    <span className="text-sm text-muted-foreground">
                                        {day.check_in_at ? `${time(day.check_in_at)} – ${day.check_out_at ? time(day.check_out_at) : 'still in'}` : ''}
                                    </span>
                                    {day.worked_minutes ? <span className="text-sm">{hoursMinutes(day.worked_minutes)}</span> : null}
                                    <span className="ml-auto flex items-center gap-2">
                                        {day.late_minutes ? <Badge tone="warning">{day.late_minutes}m late</Badge> : null}
                                        {logs.length > 0 && <Badge tone="outline">{logs.length} logs</Badge>}
                                        {(day.missing?.length ?? 0) > 0 && <Badge tone="danger">{day.missing?.length} missed</Badge>}
                                        {day.auto_closed && <Badge tone="danger">Auto check-out</Badge>}
                                        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                                    </span>
                                </button>

                                {expanded && (
                                    <div className="space-y-4 border-t border-dashed border-border bg-muted/20 px-5 py-4">
                                        {manage && (
                                            <div className="flex flex-wrap gap-2">
                                                <Button size="sm" variant="outline" onClick={() => setEditingDay(day)}>
                                                    <Pencil />
                                                    {day.id ? 'Edit day' : 'Record this day'}
                                                </Button>
                                                {day.id && (
                                                    <Button size="sm" variant="outline" onClick={() => setEditingLog({ day, log: null })}>
                                                        <Plus />
                                                        Add a log
                                                    </Button>
                                                )}
                                                {day.id && (
                                                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDeletingDay(day)}>
                                                        <Trash2 />
                                                        Delete day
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
                                            emptyText={day.status === 'absent' ? 'No check-in on this day.' : 'Nothing recorded.'}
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
                                <span className="font-medium">{entry.by ?? 'System'}</span>
                                <span className="text-muted-foreground">
                                    {entry.event} a {entry.what}
                                    {entry.changes.length > 0 && ` (${entry.changes.slice(0, 4).join(', ')})`}
                                </span>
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
                description="The check-in, check-out, locations and every work log of this day are removed. The audit log keeps a record of what was deleted."
                confirmLabel="Delete day"
            />
            <ConfirmDialog
                open={deletingLog !== null}
                onClose={() => setDeletingLog(null)}
                onConfirm={() =>
                    deletingLog && router.delete(`/attendance/logs/${deletingLog.id}`, { preserveScroll: true, onFinish: () => setDeletingLog(null) })
                }
                title="Delete this work log?"
                description="The hour will show as not logged. The audit log keeps a record of what was deleted."
                confirmLabel="Delete log"
            />

            {editingHours && <WorkingHoursDialog person={person} hours={hours} shifts={shifts} onClose={() => setEditingHours(false)} />}
        </div>
    );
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
            title={creating ? 'Record a day' : `Edit ${date(day!.date)}`}
            description="Times are on the day itself. The status is worked out from the shift unless you set it."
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
            title={log ? 'Edit work log' : 'Add a work log'}
            description={`${date(day.date)}${log ? '' : ' · added by Admin, without a location'}`}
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
                        label="Logged late"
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
