import { Head, Link, router } from '@inertiajs/react';
import { NotebookPen, Pencil, Search, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { LocationLine } from '@/Components/attendance/LocationLine';
import { LogPhoto } from '@/Components/attendance/LogPhoto';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { ConfirmDialog, Dialog } from '@/Components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/Components/ui/input';
import { Switch } from '@/Components/ui/checkbox';
import { Avatar, EmptyState } from '@/Components/ui/misc';
import { Pagination } from '@/Components/ui/pagination';
import { usePermissions } from '@/hooks/usePermissions';
import { adminLayout } from '@/Layouts/AdminLayout';
import type { WorkLogRow } from '@/lib/attendance';
import { date, time } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types';

type Row = WorkLogRow & { user: { id: number; name: string; initials: string; avatar_url: string | null; job_title: string | null } };

interface LogsProps {
    logs: Paginated<Row>;
    filters: { user: number | null; from: string | null; to: string | null; q: string; late: boolean };
    people: Array<{ id: number; name: string }>;
}

/** Every work update, newest first, grouped by day — what the team did, the photo, and where they were. */
export default function AttendanceLogs({ logs, filters, people }: LogsProps) {
    const { can } = usePermissions();
    const manage = can('attendance.manage');
    const [form, setForm] = useState({
        user: filters.user ? String(filters.user) : '',
        from: filters.from ?? '',
        to: filters.to ?? '',
        q: filters.q,
        late: filters.late,
    });
    const [editing, setEditing] = useState<Row | null>(null);
    const [deleting, setDeleting] = useState<Row | null>(null);

    const apply = (event?: FormEvent, next = form) => {
        event?.preventDefault();
        setForm(next);
        router.get(
            '/attendance/logs',
            Object.fromEntries(Object.entries({ ...next, late: next.late ? 1 : '' }).filter(([, v]) => v !== '')),
            { preserveState: true, preserveScroll: true },
        );
    };

    const today = iso(new Date());
    const yesterday = iso(new Date(Date.now() - 86_400_000));
    const weekStart = (() => {
        const d = new Date();
        d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
        return iso(d);
    })();
    const presets = [
        { label: 'Today', from: today, to: today },
        { label: 'Yesterday', from: yesterday, to: yesterday },
        { label: 'This week', from: weekStart, to: today },
        { label: 'Any day', from: '', to: '' },
    ];
    const filtered = Boolean(form.user || form.from || form.to || form.q || form.late);

    const groups: Array<{ day: string; logs: Row[] }> = [];
    for (const log of logs.data) {
        const day = log.period_start.slice(0, 10);
        const last = groups[groups.length - 1];
        if (last && last.day === day) last.logs.push(log);
        else groups.push({ day, logs: [log] });
    }

    return (
        <div className="space-y-6">
            <Head title="Team logs" />

            <PageHeader
                title="Team logs"
                subtitle="Every work update the team posts, newest first: what they did, the photo they took, and where they were."
            />

            <Card>
                <form onSubmit={apply} className="space-y-3 border-b border-border px-5 py-4">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_10rem_10rem_auto] lg:items-end">
                        <Field label="Search the text">
                            <Input icon={<Search />} placeholder="e.g. client name, interview" value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} />
                        </Field>
                        <Field label="Person">
                            <Select value={form.user} onChange={(e) => apply(undefined, { ...form, user: e.target.value })}>
                                <option value="">Everyone</option>
                                {people.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Field label="From day">
                            <Input type="date" value={form.from} max={today} onChange={(e) => setForm({ ...form, from: e.target.value })} />
                        </Field>
                        <Field label="To day">
                            <Input type="date" value={form.to} max={today} onChange={(e) => setForm({ ...form, to: e.target.value })} />
                        </Field>
                        <Button type="submit">Search</Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {presets.map((preset) => {
                            const active = form.from === preset.from && form.to === preset.to;
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => apply(undefined, { ...form, from: preset.from, to: preset.to })}
                                    className={cn(
                                        'h-8 rounded-full border px-3 text-xs font-medium transition-colors',
                                        active ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted',
                                    )}
                                >
                                    {preset.label}
                                </button>
                            );
                        })}
                        <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
                        <Switch label="Only updates posted late" checked={form.late} onChange={(e) => apply(undefined, { ...form, late: e.target.checked })} />
                        {filtered && (
                            <Button type="button" variant="ghost" size="sm" onClick={() => apply(undefined, { user: '', from: '', to: '', q: '', late: false })} className="sm:ml-auto">
                                Clear all filters
                            </Button>
                        )}
                    </div>
                </form>

                {logs.data.length === 0 ? (
                    <EmptyState
                        icon={NotebookPen}
                        title={filtered ? 'No updates match' : 'No work updates yet'}
                        description={filtered ? 'Try another day, person or search.' : 'Updates appear here as people post them through the day.'}
                    />
                ) : (
                    groups.map((group) => (
                        <section key={group.day}>
                            <h2 className="sticky top-0 z-10 border-b border-border bg-muted/70 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">
                                {group.day === today ? 'Today · ' : group.day === yesterday ? 'Yesterday · ' : ''}
                                {new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${group.day}T00:00:00`))}
                                {' · '}
                                {group.logs.length} {group.logs.length === 1 ? 'update' : 'updates'}
                            </h2>
                            <ul className="divide-y divide-border">
                                {group.logs.map((log) => (
                                    <li key={log.id} className="space-y-3 px-5 py-4">
                                        <div className="flex items-start gap-3">
                                            <Avatar name={log.user.name} initials={log.user.initials} src={log.user.avatar_url} size="sm" />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                    <Link href={`/attendance/people/${log.user.id}`} className="text-sm font-semibold hover:text-primary">
                                                        {log.user.name}
                                                    </Link>
                                                    {log.is_late && <Badge tone="warning">Posted late</Badge>}
                                                    {log.edited && <Badge tone="info">Edited{log.editor ? ` by ${log.editor}` : ''}</Badge>}
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    Covers {time(log.period_start)} – {time(log.period_end)} · posted at {time(log.logged_at)}
                                                </p>
                                            </div>
                                            {manage && (
                                                <div className="flex shrink-0 items-center gap-0.5">
                                                    <button type="button" onClick={() => setEditing(log)} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Edit update" title="Edit update">
                                                        <Pencil className="size-4" />
                                                    </button>
                                                    <button type="button" onClick={() => setDeleting(log)} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive" aria-label="Delete update" title="Delete update">
                                                        <Trash2 className="size-4" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex gap-3 sm:pl-11">
                                            {log.photo_url ? (
                                                <LogPhoto url={log.photo_url} caption={`${log.user.name} · ${date(log.period_start)}, ${time(log.period_start)} – ${time(log.period_end)}`} className="size-24 shrink-0 sm:size-28" />
                                            ) : (
                                                <div className="flex size-24 shrink-0 items-center justify-center rounded-lg border border-dashed border-border px-2 text-center text-[11px] text-muted-foreground sm:size-28">
                                                    No photo
                                                </div>
                                            )}
                                            <div className="min-w-0 flex-1 space-y-2">
                                                <p className="whitespace-pre-line text-sm">{log.summary}</p>
                                                <LocationLine point={log.location} />
                                            </div>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))
                )}

                <div className="border-t border-border px-5 py-3">
                    <Pagination paginator={logs} />
                </div>
            </Card>

            {editing && <EditDialog log={editing} onClose={() => setEditing(null)} />}

            <ConfirmDialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && router.delete(`/attendance/logs/${deleting.id}`, { preserveScroll: true, onFinish: () => setDeleting(null) })}
                title="Delete this work update?"
                description="Its photo is deleted too, and the hour shows as having no update. The audit log keeps a record of what was deleted."
                confirmLabel="Delete update"
            />
        </div>
    );
}

function iso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function EditDialog({ log, onClose }: { log: Row; onClose: () => void }) {
    const [summary, setSummary] = useState(log.summary);
    const [late, setLate] = useState(log.is_late);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);

    return (
        <Dialog
            open
            onClose={onClose}
            title="Edit work update"
            description={`${log.user.name} · ${date(log.period_start)}, ${time(log.period_start)} – ${time(log.period_end)}`}
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        loading={busy}
                        onClick={() => {
                            setBusy(true);
                            router.patch(`/attendance/logs/${log.id}`, { summary, is_late: late }, {
                                preserveScroll: true,
                                onSuccess: onClose,
                                onError: setErrors,
                                onFinish: () => setBusy(false),
                            });
                        }}
                    >
                        Save
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <Field label="What was done" error={errors.summary} htmlFor="edit-summary">
                    <Textarea id="edit-summary" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} />
                </Field>
                <Switch label="Posted late" description="Clear this if the late flag was unfair — for example, the app was down." checked={late} onChange={(e) => setLate(e.target.checked)} />
            </div>
        </Dialog>
    );
}

AttendanceLogs.layout = adminLayout;
