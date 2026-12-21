import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/Components/ui/button';
import { Dialog } from '@/Components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/Components/ui/input';
import { cn } from '@/lib/utils';

export interface LeaveTypeOption {
    id: number;
    name: string;
    code: string;
    color: string;
    is_paid: boolean;
}

export interface LeaveRow {
    id: number;
    type: { id: number; name: string; color: string } | null;
    leave_type_id: number;
    start_date: string;
    end_date: string;
    half_day: 'none' | 'first' | 'second';
    days: number;
    reason: string | null;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled';
    review_note: string | null;
    reviewer: string | null;
    reviewed_at: string | null;
    created_at: string;
}

export const LEAVE_TONES: Record<string, string> = {
    primary: 'bg-primary/10 text-primary',
    success: 'bg-success/10 text-success',
    info: 'bg-info/10 text-info',
    warning: 'bg-warning/10 text-warning',
    danger: 'bg-destructive/10 text-destructive',
    default: 'bg-muted text-muted-foreground',
};

export const LEAVE_STATUS_TONE = { pending: 'warning', approved: 'success', rejected: 'danger', cancelled: 'default' } as const;

/**
 * Apply for leave — or, for Admin with a person chosen, record it (approved at
 * once). The same form edits an existing request for Admin.
 */
export function LeaveDialog({
    types,
    people,
    editing,
    onClose,
}: {
    types: LeaveTypeOption[];
    /** Admin recording leave for somebody: pass the people to choose from. */
    people?: Array<{ id: number; name: string }>;
    editing?: LeaveRow | null;
    onClose: () => void;
}) {
    const today = new Date().toISOString().slice(0, 10);
    const [form, setForm] = useState({
        user_id: '',
        leave_type_id: String(editing?.leave_type_id ?? types[0]?.id ?? ''),
        start_date: editing?.start_date ?? today,
        end_date: editing?.end_date ?? today,
        half_day: editing?.half_day ?? 'none',
        reason: editing?.reason ?? '',
    });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const single = form.start_date === form.end_date;

    const submit = () => {
        setBusy(true);
        const { user_id, ...rest } = form;
        const options = { preserveScroll: true, onSuccess: onClose, onError: setErrors, onFinish: () => setBusy(false) };

        if (editing) {
            router.patch(`/leave/${editing.id}`, rest, options);
        } else {
            router.post('/leave', people ? form : rest, options);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={editing ? 'Edit leave' : people ? 'Record leave for someone' : 'Apply for leave'}
            description={
                editing
                    ? 'Changes rewrite the attendance days this leave covers.'
                    : people
                      ? 'Recorded leave is approved straight away.'
                      : 'Holidays and your week-offs inside the dates are not counted.'
            }
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={busy} disabled={people && !editing && !form.user_id}>
                        {editing ? 'Save' : people ? 'Record leave' : 'Send request'}
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                {people && !editing && (
                    <Field label="Person" required error={errors.user_id} htmlFor="lv-user">
                        <Select id="lv-user" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })}>
                            <option value="">Choose…</option>
                            {people.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </Select>
                    </Field>
                )}

                <Field label="Type of leave" required error={errors.leave_type_id}>
                    <div className="grid grid-cols-2 gap-2">
                        {types.map((type) => (
                            <button
                                key={type.id}
                                type="button"
                                onClick={() => setForm({ ...form, leave_type_id: String(type.id) })}
                                className={cn(
                                    'flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition-all',
                                    form.leave_type_id === String(type.id)
                                        ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                        : 'border-border bg-card hover:border-primary/40',
                                )}
                            >
                                <span className={cn('inline-flex h-6 min-w-8 items-center justify-center rounded px-1 text-[11px] font-bold', LEAVE_TONES[type.color] ?? LEAVE_TONES.default)}>
                                    {type.code}
                                </span>
                                <span className="min-w-0">
                                    <span className="block truncate font-medium">{type.name}</span>
                                    {!type.is_paid && <span className="block text-[11px] text-muted-foreground">Unpaid</span>}
                                </span>
                            </button>
                        ))}
                    </div>
                </Field>

                <div className="grid grid-cols-2 gap-3">
                    <Field label="From" required error={errors.start_date} htmlFor="lv-from">
                        <Input
                            id="lv-from"
                            type="date"
                            value={form.start_date}
                            onChange={(e) =>
                                setForm({
                                    ...form,
                                    start_date: e.target.value,
                                    end_date: form.end_date < e.target.value ? e.target.value : form.end_date,
                                })
                            }
                            invalid={Boolean(errors.start_date)}
                        />
                    </Field>
                    <Field label="To" required error={errors.end_date} htmlFor="lv-to">
                        <Input
                            id="lv-to"
                            type="date"
                            value={form.end_date}
                            min={form.start_date}
                            onChange={(e) => setForm({ ...form, end_date: e.target.value, half_day: e.target.value === form.start_date ? form.half_day : 'none' })}
                            invalid={Boolean(errors.end_date)}
                        />
                    </Field>
                </div>

                {single && (
                    <Field label="How much of the day" error={errors.half_day}>
                        <div className="inline-flex rounded-lg border border-border bg-card p-1">
                            {(
                                [
                                    ['none', 'Full day'],
                                    ['first', 'First half'],
                                    ['second', 'Second half'],
                                ] as const
                            ).map(([value, label]) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => setForm({ ...form, half_day: value })}
                                    className={cn(
                                        'h-8 rounded-md px-3 text-sm font-medium transition-colors',
                                        form.half_day === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </Field>
                )}

                <Field label="Reason" error={errors.reason} htmlFor="lv-reason" hint="Optional, but it helps it get approved quickly.">
                    <Textarea id="lv-reason" rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                </Field>
            </div>
        </Dialog>
    );
}
