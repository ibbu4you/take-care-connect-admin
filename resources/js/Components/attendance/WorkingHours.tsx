import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/Components/ui/button';
import { Switch } from '@/Components/ui/checkbox';
import { Dialog } from '@/Components/ui/dialog';
import { Field, Input, Select } from '@/Components/ui/input';
import { WEEKDAYS, hoursMinutes } from '@/lib/attendance';
import { cn } from '@/lib/utils';

/** Somebody's regular working time — see Present::hours(). */
export interface WorkingHours {
    shift_id: number | null;
    shift_name: string;
    own: boolean;
    start: string;
    end: string;
    week_offs: number[];
    grace_minutes: number;
    full_day_minutes: number;
    half_day_minutes: number;
}

export interface ShiftOption {
    id: number;
    name: string;
    start: string;
    end: string;
    is_default: boolean;
}

/** "9:30 am – 6:30 pm" from "09:30", "18:30". */
export function clock(value: string): string {
    const [h, m] = value.split(':').map(Number);
    const suffix = h >= 12 ? 'pm' : 'am';
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function hoursLabel(hours: WorkingHours): string {
    const offs = hours.week_offs.length ? ` · ${hours.week_offs.map((d) => WEEKDAYS[d]).join(', ')} off` : ' · no week-off';
    return `${clock(hours.start)} – ${clock(hours.end)}${offs}`;
}

function minutesBetween(start: string, end: string): number {
    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);
    return eh * 60 + em - (sh * 60 + sm);
}

/**
 * Set one person's regular working time: which shift, and optionally their
 * own start, end and week-offs on top of it.
 */
export function WorkingHoursDialog({
    person,
    hours,
    shifts,
    onClose,
}: {
    person: { id: number; name: string };
    hours: WorkingHours;
    shifts: ShiftOption[];
    onClose: () => void;
}) {
    const [form, setForm] = useState({
        shift_id: hours.shift_id ? String(hours.shift_id) : '',
        own_hours: hours.own,
        start_time: hours.start,
        end_time: hours.end,
        week_offs: hours.week_offs,
    });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    const length = minutesBetween(form.start_time, form.end_time);
    const fallback = shifts.find((s) => s.is_default);
    const base = shifts.find((s) => String(s.id) === form.shift_id) ?? fallback;

    const toggleDay = (day: number) =>
        setForm({ ...form, week_offs: form.week_offs.includes(day) ? form.week_offs.filter((d) => d !== day) : [...form.week_offs, day].sort() });

    const submit = () => {
        setBusy(true);
        router.patch(
            `/attendance/setup/people/${person.id}/hours`,
            { ...form, shift_id: form.shift_id || null },
            { preserveScroll: true, onSuccess: onClose, onError: setErrors, onFinish: () => setBusy(false) },
        );
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={`${person.name}'s working time`}
            description="Used for late marks, half days, week-offs and leave. Applies from the next check-in."
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={busy} disabled={form.own_hours && length <= 0}>
                        Save
                    </Button>
                </>
            }
        >
            <div className="space-y-5">
                <Field label="Shift" error={errors.shift_id} htmlFor="wh-shift" hint="Supplies the grace time and the half-day rules.">
                    <Select id="wh-shift" value={form.shift_id} onChange={(e) => setForm({ ...form, shift_id: e.target.value })}>
                        <option value="">Default{fallback ? ` (${fallback.name}, ${clock(fallback.start)} – ${clock(fallback.end)})` : ''}</option>
                        {shifts.map((s) => (
                            <option key={s.id} value={s.id}>
                                {s.name} · {clock(s.start)} – {clock(s.end)}
                            </option>
                        ))}
                    </Select>
                </Field>

                <Switch
                    label="Own working hours"
                    description={`Set this person's own start, end and days off instead of the ${base?.name ?? 'shift'} hours.`}
                    checked={form.own_hours}
                    onChange={(e) =>
                        setForm({
                            ...form,
                            own_hours: e.target.checked,
                            ...(e.target.checked && !hours.own && base ? { start_time: base.start, end_time: base.end } : {}),
                        })
                    }
                />

                {form.own_hours && (
                    <div className="space-y-4 rounded-xl border border-border bg-muted/30 p-4">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Starts at" required error={errors.start_time} htmlFor="wh-start">
                                <Input id="wh-start" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
                            </Field>
                            <Field label="Ends at" required error={errors.end_time} htmlFor="wh-end">
                                <Input id="wh-end" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
                            </Field>
                        </div>
                        <p className={cn('text-sm', length > 0 ? 'text-muted-foreground' : 'font-medium text-destructive')}>
                            {length > 0 ? `${hoursMinutes(length)} a day` : 'The day has to end after it starts.'}
                        </p>

                        <Field label="Days off" error={errors.week_offs} hint="Tap the days this person does not work.">
                            <div className="flex flex-wrap gap-1.5">
                                {WEEKDAYS.map((day, index) => (
                                    <button
                                        key={day}
                                        type="button"
                                        onClick={() => toggleDay(index)}
                                        className={cn(
                                            'h-10 w-12 rounded-lg border text-sm font-medium transition-colors',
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
                    </div>
                )}
            </div>
        </Dialog>
    );
}
