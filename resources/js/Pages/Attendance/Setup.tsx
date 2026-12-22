import { Head, router } from '@inertiajs/react';
import { CalendarHeart, Clock, Pencil, Plus, Tags, Trash2, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { LEAVE_TONES } from '@/Components/attendance/LeaveForm';
import { WorkingHoursDialog, hoursLabel, type ShiftOption } from '@/Components/attendance/WorkingHours';
import type { WorkingHours } from '@/Components/attendance/WorkingHours';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card, CardHeader, CardTitle } from '@/Components/ui/card';
import { Switch } from '@/Components/ui/checkbox';
import { ConfirmDialog, Dialog } from '@/Components/ui/dialog';
import { Field, Input, Select } from '@/Components/ui/input';
import { Avatar, EmptyState } from '@/Components/ui/misc';
import { adminLayout } from '@/Layouts/AdminLayout';
import { WEEKDAYS, hoursMinutes } from '@/lib/attendance';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Shift {
    id: number;
    name: string;
    start_time: string;
    end_time: string;
    grace_minutes: number;
    half_day_minutes: number;
    full_day_minutes: number;
    week_offs: number[];
    is_default: boolean;
    users_count: number;
}

interface LeaveType {
    id: number;
    name: string;
    code: string;
    annual_days: number | null;
    is_paid: boolean;
    color: string;
    is_active: boolean;
    requests_count: number;
}

interface Person {
    id: number;
    name: string;
    initials: string;
    avatar_url: string | null;
    job_title: string | null;
    shift_id: number | null;
    hours: WorkingHours;
    allocations: Record<string, number>;
}

interface Props {
    year: number;
    shifts: Shift[];
    holidays: Array<{ id: number; date: string; name: string }>;
    leaveTypes: LeaveType[];
    people: Person[];
    can: { setup: boolean; leave: boolean };
}

type Tab = 'shifts' | 'holidays' | 'leave' | 'people';

/** What attendance is measured against: shifts, holidays, leave types, and who works what. */
export default function AttendanceSetup({ year, shifts, holidays, leaveTypes, people, can }: Props) {
    const [tab, setTab] = useState<Tab>(can.setup ? 'shifts' : 'leave');

    const tabs: Array<{ key: Tab; label: string; icon: typeof Clock; show: boolean }> = [
        { key: 'shifts', label: 'Shifts & week-offs', icon: Clock, show: can.setup },
        { key: 'holidays', label: 'Holidays', icon: CalendarHeart, show: can.setup },
        { key: 'leave', label: 'Leave types', icon: Tags, show: can.leave },
        { key: 'people', label: 'People', icon: Users, show: can.setup || can.leave },
    ];

    return (
        <div className="space-y-6">
            <Head title="Attendance setup" />

            <PageHeader title="Attendance setup" subtitle="Working hours, holidays and leave rules. Changes apply from now on; past days keep what they were." />

            <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
                {tabs
                    .filter((t) => t.show)
                    .map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            onClick={() => setTab(t.key)}
                            className={cn(
                                'inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors',
                                tab === t.key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                        >
                            <t.icon className="size-4" aria-hidden="true" />
                            {t.label}
                        </button>
                    ))}
            </div>

            {tab === 'shifts' && <Shifts shifts={shifts} />}
            {tab === 'holidays' && <Holidays year={year} holidays={holidays} />}
            {tab === 'leave' && <LeaveTypes types={leaveTypes} />}
            {tab === 'people' && <People year={year} people={people} shifts={shifts} types={leaveTypes} can={can} />}
        </div>
    );
}

// ── Shifts ──────────────────────────────────────────────────────────────────

function Shifts({ shifts }: { shifts: Shift[] }) {
    const [editing, setEditing] = useState<Shift | 'new' | null>(null);
    const [deleting, setDeleting] = useState<Shift | null>(null);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Shifts</CardTitle>
                <Button onClick={() => setEditing('new')}>
                    <Plus />
                    Add shift
                </Button>
            </CardHeader>
            <ul className="divide-y divide-border">
                {shifts.map((s) => (
                    <li key={s.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold">{s.name}</p>
                                {s.is_default && <Badge tone="primary">Default</Badge>}
                                <Badge tone="outline">
                                    {s.is_default ? `${s.users_count} assigned + everyone without a shift` : `${s.users_count} ${s.users_count === 1 ? 'person' : 'people'}`}
                                </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground">
                                {s.start_time} – {s.end_time} · late after {s.grace_minutes} min · half day under {hoursMinutes(s.full_day_minutes)}, absent under{' '}
                                {hoursMinutes(s.half_day_minutes)}
                            </p>
                            <div className="flex gap-1">
                                {WEEKDAYS.map((day, index) => (
                                    <span
                                        key={day}
                                        className={cn(
                                            'inline-flex h-6 w-9 items-center justify-center rounded text-[11px] font-semibold',
                                            s.week_offs.includes(index) ? 'bg-muted text-muted-foreground line-through' : 'bg-success/10 text-success',
                                        )}
                                    >
                                        {day}
                                    </span>
                                ))}
                            </div>
                        </div>
                        <RowActions onEdit={() => setEditing(s)} onDelete={s.is_default ? undefined : () => setDeleting(s)} />
                    </li>
                ))}
            </ul>

            {editing && <ShiftDialog shift={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
            <ConfirmDialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && router.delete(`/attendance/setup/shifts/${deleting.id}`, { preserveScroll: true, onFinish: () => setDeleting(null) })}
                title={`Delete ${deleting?.name}?`}
                description="People on this shift move to the default shift. Days already recorded keep their hours."
                confirmLabel="Delete shift"
            />
        </Card>
    );
}

function ShiftDialog({ shift, onClose }: { shift: Shift | null; onClose: () => void }) {
    const [form, setForm] = useState({
        name: shift?.name ?? '',
        start_time: shift?.start_time ?? '09:30',
        end_time: shift?.end_time ?? '18:30',
        grace_minutes: shift?.grace_minutes ?? 15,
        half_day_minutes: shift?.half_day_minutes ?? 240,
        full_day_minutes: shift?.full_day_minutes ?? 480,
        week_offs: shift?.week_offs ?? [0],
        is_default: shift?.is_default ?? false,
    });

    const toggleDay = (day: number) =>
        setForm({ ...form, week_offs: form.week_offs.includes(day) ? form.week_offs.filter((d) => d !== day) : [...form.week_offs, day] });

    return (
        <FormDialog
            title={shift ? `Edit ${shift.name}` : 'Add a shift'}
            onClose={onClose}
            submit={(options) =>
                shift ? router.patch(`/attendance/setup/shifts/${shift.id}`, form, options) : router.post('/attendance/setup/shifts', form, options)
            }
        >
            {(errors) => (
                <>
                    <Field label="Name" required error={errors.name} htmlFor="s-name">
                        <Input id="s-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Morning, Field team" />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Starts" required error={errors.start_time} htmlFor="s-start">
                            <Input id="s-start" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
                        </Field>
                        <Field label="Ends" required error={errors.end_time} htmlFor="s-end">
                            <Input id="s-end" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
                        </Field>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Late after (min)" error={errors.grace_minutes} htmlFor="s-grace">
                            <Input id="s-grace" type="number" min={0} value={form.grace_minutes} onChange={(e) => setForm({ ...form, grace_minutes: Number(e.target.value) })} />
                        </Field>
                        <Field label="Half day (min)" error={errors.half_day_minutes} htmlFor="s-half" hint="Less = absent">
                            <Input id="s-half" type="number" min={30} value={form.half_day_minutes} onChange={(e) => setForm({ ...form, half_day_minutes: Number(e.target.value) })} />
                        </Field>
                        <Field label="Full day (min)" error={errors.full_day_minutes} htmlFor="s-full" hint="Less = half day">
                            <Input id="s-full" type="number" min={30} value={form.full_day_minutes} onChange={(e) => setForm({ ...form, full_day_minutes: Number(e.target.value) })} />
                        </Field>
                    </div>
                    <Field label="Week-offs" error={errors.week_offs} hint="Tap the days that are off.">
                        <div className="flex flex-wrap gap-1.5">
                            {WEEKDAYS.map((day, index) => (
                                <button
                                    key={day}
                                    type="button"
                                    onClick={() => toggleDay(index)}
                                    className={cn(
                                        'h-9 w-12 rounded-lg border text-sm font-medium transition-colors',
                                        form.week_offs.includes(index)
                                            ? 'border-primary bg-primary text-primary-foreground'
                                            : 'border-border bg-card text-muted-foreground hover:border-primary/40',
                                    )}
                                >
                                    {day}
                                </button>
                            ))}
                        </div>
                    </Field>
                    <Switch
                        label="Default shift"
                        description="Everybody without a shift of their own works this one."
                        checked={form.is_default}
                        onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                    />
                </>
            )}
        </FormDialog>
    );
}

// ── Holidays ────────────────────────────────────────────────────────────────

function Holidays({ year, holidays }: { year: number; holidays: Props['holidays'] }) {
    const [editing, setEditing] = useState<Props['holidays'][number] | 'new' | null>(null);
    const [deleting, setDeleting] = useState<Props['holidays'][number] | null>(null);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Holidays in {year}</CardTitle>
                <div className="flex items-center gap-2">
                    <Select value={year} onChange={(e) => router.get('/attendance/setup', { year: e.target.value }, { preserveState: false })} className="w-28" aria-label="Year">
                        {[year - 1, year, year + 1].map((y) => (
                            <option key={y} value={y}>
                                {y}
                            </option>
                        ))}
                    </Select>
                    <Button onClick={() => setEditing('new')}>
                        <Plus />
                        Add holiday
                    </Button>
                </div>
            </CardHeader>
            {holidays.length === 0 ? (
                <EmptyState icon={CalendarHeart} title="No holidays yet" description="Nobody is marked absent on a holiday, and it is not counted as leave." />
            ) : (
                <ul className="divide-y divide-border">
                    {holidays.map((h) => (
                        <li key={h.id} className="flex items-center gap-3 px-5 py-3">
                            <span className="flex size-11 shrink-0 flex-col items-center justify-center rounded-lg bg-primary/10 text-primary">
                                <span className="text-[10px] font-semibold uppercase leading-none">
                                    {new Intl.DateTimeFormat('en-IN', { month: 'short' }).format(new Date(`${h.date}T00:00:00`))}
                                </span>
                                <span className="text-base font-bold leading-tight">{Number(h.date.slice(8, 10))}</span>
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold">{h.name}</p>
                                <p className="text-xs text-muted-foreground">{date(h.date)}</p>
                            </div>
                            <RowActions onEdit={() => setEditing(h)} onDelete={() => setDeleting(h)} />
                        </li>
                    ))}
                </ul>
            )}

            {editing && <HolidayDialog holiday={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
            <ConfirmDialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && router.delete(`/attendance/setup/holidays/${deleting.id}`, { preserveScroll: true, onFinish: () => setDeleting(null) })}
                title={`Remove ${deleting?.name}?`}
                description="That date becomes a normal working day."
                confirmLabel="Remove holiday"
            />
        </Card>
    );
}

function HolidayDialog({ holiday, onClose }: { holiday: Props['holidays'][number] | null; onClose: () => void }) {
    const [form, setForm] = useState({ date: holiday?.date ?? '', name: holiday?.name ?? '' });

    return (
        <FormDialog
            title={holiday ? 'Edit holiday' : 'Add a holiday'}
            onClose={onClose}
            submit={(options) =>
                holiday ? router.patch(`/attendance/setup/holidays/${holiday.id}`, form, options) : router.post('/attendance/setup/holidays', form, options)
            }
        >
            {(errors) => (
                <>
                    <Field label="Date" required error={errors.date} htmlFor="h-date">
                        <Input id="h-date" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                    </Field>
                    <Field label="Name" required error={errors.name} htmlFor="h-name">
                        <Input id="h-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Pongal" />
                    </Field>
                </>
            )}
        </FormDialog>
    );
}

// ── Leave types ─────────────────────────────────────────────────────────────

function LeaveTypes({ types }: { types: LeaveType[] }) {
    const [editing, setEditing] = useState<LeaveType | 'new' | null>(null);
    const [deleting, setDeleting] = useState<LeaveType | null>(null);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Leave types</CardTitle>
                <Button onClick={() => setEditing('new')}>
                    <Plus />
                    Add leave type
                </Button>
            </CardHeader>
            <ul className="divide-y divide-border">
                {types.map((t) => (
                    <li key={t.id} className={cn('flex items-center gap-3 px-5 py-3', !t.is_active && 'opacity-60')}>
                        <span className={cn('inline-flex h-8 min-w-10 items-center justify-center rounded-md px-1.5 text-xs font-bold', LEAVE_TONES[t.color] ?? LEAVE_TONES.default)}>
                            {t.code}
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold">
                                {t.name} {!t.is_active && <Badge>Switched off</Badge>}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {t.annual_days === null ? 'No yearly limit' : `${t.annual_days} days a year`} · {t.is_paid ? 'Paid' : 'Unpaid'} · used {t.requests_count} times
                            </p>
                        </div>
                        <RowActions onEdit={() => setEditing(t)} onDelete={t.requests_count === 0 ? () => setDeleting(t) : undefined} />
                    </li>
                ))}
            </ul>

            {editing && <LeaveTypeDialog type={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
            <ConfirmDialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && router.delete(`/attendance/setup/leave-types/${deleting.id}`, { preserveScroll: true, onFinish: () => setDeleting(null) })}
                title={`Delete ${deleting?.name}?`}
                description="It has never been used, so nothing else changes."
                confirmLabel="Delete leave type"
            />
        </Card>
    );
}

function LeaveTypeDialog({ type, onClose }: { type: LeaveType | null; onClose: () => void }) {
    const [form, setForm] = useState({
        name: type?.name ?? '',
        code: type?.code ?? '',
        annual_days: type?.annual_days === null || type?.annual_days === undefined ? '' : String(type.annual_days),
        is_paid: type?.is_paid ?? true,
        color: type?.color ?? 'primary',
        is_active: type?.is_active ?? true,
    });

    const payload = { ...form, annual_days: form.annual_days === '' ? null : Number(form.annual_days) };

    return (
        <FormDialog
            title={type ? `Edit ${type.name}` : 'Add a leave type'}
            onClose={onClose}
            submit={(options) =>
                type ? router.patch(`/attendance/setup/leave-types/${type.id}`, payload, options) : router.post('/attendance/setup/leave-types', payload, options)
            }
        >
            {(errors) => (
                <>
                    <div className="grid grid-cols-[1fr_7rem] gap-3">
                        <Field label="Name" required error={errors.name} htmlFor="t-name">
                            <Input id="t-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Maternity leave" />
                        </Field>
                        <Field label="Code" required error={errors.code} htmlFor="t-code">
                            <Input id="t-code" value={form.code} maxLength={10} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="ML" />
                        </Field>
                    </div>
                    <Field label="Days a year" error={errors.annual_days} hint="Leave blank for no limit." htmlFor="t-days">
                        <Input id="t-days" type="number" min={0} step="0.5" value={form.annual_days} onChange={(e) => setForm({ ...form, annual_days: e.target.value })} />
                    </Field>
                    <Field label="Colour" error={errors.color}>
                        <div className="flex flex-wrap gap-2">
                            {Object.keys(LEAVE_TONES).map((color) => (
                                <button
                                    key={color}
                                    type="button"
                                    onClick={() => setForm({ ...form, color })}
                                    className={cn(
                                        'inline-flex h-8 min-w-12 items-center justify-center rounded-md px-2 text-xs font-bold capitalize',
                                        LEAVE_TONES[color],
                                        form.color === color && 'ring-2 ring-foreground/50 ring-offset-2 ring-offset-card',
                                    )}
                                >
                                    {form.code || 'AB'}
                                </button>
                            ))}
                        </div>
                    </Field>
                    <Switch label="Paid leave" checked={form.is_paid} onChange={(e) => setForm({ ...form, is_paid: e.target.checked })} />
                    <Switch
                        label="Available to request"
                        description="Switch off to retire a type without losing its history."
                        checked={form.is_active}
                        onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                    />
                </>
            )}
        </FormDialog>
    );
}

// ── People ──────────────────────────────────────────────────────────────────

function People({ year, people, shifts, types, can }: { year: number; people: Person[]; shifts: Shift[]; types: LeaveType[]; can: Props['can'] }) {
    const [editing, setEditing] = useState<Person | null>(null);
    const [editingHours, setEditingHours] = useState<Person | null>(null);
    const active = types.filter((t) => t.is_active);
    const shiftOptions: ShiftOption[] = shifts.map((s) => ({ id: s.id, name: s.name, start: s.start_time, end: s.end_time, is_default: s.is_default }));

    return (
        <Card>
            <CardHeader>
                <CardTitle>People</CardTitle>
                <span className="text-xs text-muted-foreground">Working time applies from the next check-in. Leave balance is for {year}.</span>
            </CardHeader>
            <ul className="divide-y divide-border">
                {people.map((p) => (
                    <li key={p.id} className="flex flex-col gap-3 px-5 py-3 lg:flex-row lg:items-center">
                        <div className="flex min-w-0 items-center gap-3 lg:w-64">
                            <Avatar name={p.name} initials={p.initials} src={p.avatar_url} />
                            <div className="min-w-0">
                                <p className="truncate text-sm font-semibold">{p.name}</p>
                                <p className="truncate text-xs text-muted-foreground">{p.job_title}</p>
                            </div>
                        </div>
                        {can.setup && (
                            <button
                                type="button"
                                onClick={() => setEditingHours(p)}
                                className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/5 lg:w-72"
                                aria-label={`Working time for ${p.name}`}
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{hoursLabel(p.hours)}</span>
                                    <span className="block truncate text-[11px] text-muted-foreground">
                                        {p.hours.own ? 'Own hours' : `${p.hours.shift_name} shift`}
                                    </span>
                                </span>
                                <Pencil className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </button>
                        )}
                        {can.leave && (
                            <div className="flex flex-1 flex-wrap items-center gap-1.5">
                                {active.map((t) => {
                                    const custom = p.allocations[t.id];
                                    return (
                                        <span
                                            key={t.id}
                                            className={cn('inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-semibold', LEAVE_TONES[t.color] ?? LEAVE_TONES.default)}
                                            title={custom !== undefined ? 'Set for this person' : 'Default for the type'}
                                        >
                                            {t.code} {custom ?? t.annual_days ?? '∞'}
                                            {custom !== undefined && '*'}
                                        </span>
                                    );
                                })}
                                <Button variant="ghost" size="sm" onClick={() => setEditing(p)} className="ml-auto">
                                    <Pencil />
                                    Balance
                                </Button>
                            </div>
                        )}
                    </li>
                ))}
            </ul>

            {editingHours && (
                <WorkingHoursDialog person={editingHours} hours={editingHours.hours} shifts={shiftOptions} onClose={() => setEditingHours(null)} />
            )}
            {editing && <AllocationDialog year={year} person={editing} types={active} onClose={() => setEditing(null)} />}
        </Card>
    );
}

function AllocationDialog({ year, person, types, onClose }: { year: number; person: Person; types: LeaveType[]; onClose: () => void }) {
    const [values, setValues] = useState<Record<string, string>>(
        Object.fromEntries(types.map((t) => [t.id, person.allocations[t.id] !== undefined ? String(person.allocations[t.id]) : ''])),
    );

    return (
        <FormDialog
            title={`${person.name}'s leave for ${year}`}
            description="Leave a box blank to use the type's default."
            onClose={onClose}
            submit={(options) =>
                router.put(
                    `/attendance/setup/people/${person.id}/allocations`,
                    { year, allocations: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === '' ? null : Number(v)])) },
                    options,
                )
            }
        >
            {() => (
                <div className="space-y-3">
                    {types.map((t) => (
                        <div key={t.id} className="flex items-center gap-3">
                            <span className={cn('inline-flex h-8 min-w-10 items-center justify-center rounded-md px-1.5 text-xs font-bold', LEAVE_TONES[t.color] ?? LEAVE_TONES.default)}>
                                {t.code}
                            </span>
                            <span className="flex-1 text-sm">{t.name}</span>
                            <Input
                                type="number"
                                min={0}
                                step="0.5"
                                className="w-28"
                                placeholder={t.annual_days === null ? 'No limit' : String(t.annual_days)}
                                value={values[t.id] ?? ''}
                                onChange={(e) => setValues({ ...values, [t.id]: e.target.value })}
                                aria-label={`${t.name} days`}
                            />
                        </div>
                    ))}
                </div>
            )}
        </FormDialog>
    );
}

// ── Shared ──────────────────────────────────────────────────────────────────

type VisitOptions = { preserveScroll: boolean; onSuccess: () => void; onError: (errors: Record<string, string>) => void; onFinish: () => void };

function FormDialog({
    title,
    description,
    onClose,
    submit,
    children,
}: {
    title: string;
    description?: string;
    onClose: () => void;
    submit: (options: VisitOptions) => void;
    children: (errors: Record<string, string>) => ReactNode;
}) {
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    return (
        <Dialog
            open
            onClose={onClose}
            title={title}
            description={description}
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        loading={busy}
                        onClick={() => {
                            setBusy(true);
                            submit({ preserveScroll: true, onSuccess: onClose, onError: setErrors, onFinish: () => setBusy(false) });
                        }}
                    >
                        Save
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                {children(errors)}
                {(errors.shift || errors.type) && <p className="text-sm font-medium text-destructive">{errors.shift ?? errors.type}</p>}
            </div>
        </Dialog>
    );
}

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete?: () => void }) {
    return (
        <div className="flex shrink-0 items-center gap-0.5">
            <Button variant="ghost" size="icon" onClick={onEdit} aria-label="Edit">
                <Pencil />
            </Button>
            {onDelete && (
                <Button variant="ghost" size="icon" onClick={onDelete} aria-label="Delete" className="hover:text-destructive">
                    <Trash2 />
                </Button>
            )}
        </div>
    );
}

AttendanceSetup.layout = adminLayout;
