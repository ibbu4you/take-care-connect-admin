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
import type { Paginated } from '@/types';

type Row = WorkLogRow & { user: { id: number; name: string; initials: string; avatar_url: string | null; job_title: string | null } };

interface LogsProps {
    logs: Paginated<Row>;
    filters: { user: number | null; from: string | null; to: string | null; q: string; late: boolean };
    people: Array<{ id: number; name: string }>;
}

/** Every hourly work log, newest first — what the team did, and where they were. */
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
        router.get(
            '/attendance/logs',
            Object.fromEntries(Object.entries({ ...next, late: next.late ? 1 : '' }).filter(([, v]) => v !== '')),
            { preserveState: true, preserveScroll: true },
        );
    };

    return (
        <div className="space-y-6">
            <Head title="Team logs" />

            <PageHeader title="Team logs" subtitle="Every work update, newest first — what was done, the photo taken, and where." />

            <Card>
                <form onSubmit={apply} className="grid gap-3 border-b border-border px-5 py-4 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_10rem_10rem_auto_auto] lg:items-end">
                    <Field label="Search">
                        <Input icon={<Search />} placeholder="Words in the log" value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} />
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
                    <Field label="From">
                        <Input type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
                    </Field>
                    <Field label="To">
                        <Input type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
                    </Field>
                    <div className="pb-2">
                        <Switch label="Late only" checked={form.late} onChange={(e) => apply(undefined, { ...form, late: e.target.checked })} />
                    </div>
                    <Button type="submit">Apply</Button>
                </form>

                {logs.data.length === 0 ? (
                    <EmptyState icon={NotebookPen} title="No work logs" description="Logs appear here as people write them through the day." />
                ) : (
                    <ul className="divide-y divide-border">
                        {logs.data.map((log) => (
                            <li key={log.id} className="flex gap-3 px-5 py-4">
                                <Avatar name={log.user.name} initials={log.user.initials} src={log.user.avatar_url} />
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <Link href={`/attendance/people/${log.user.id}`} className="text-sm font-semibold hover:text-primary">
                                            {log.user.name}
                                        </Link>
                                        <span className="text-xs text-muted-foreground">
                                            {date(log.period_start)} · {time(log.period_start)} – {time(log.period_end)}
                                        </span>
                                        {log.is_late && <Badge tone="warning">Logged late, at {time(log.logged_at)}</Badge>}
                                        {log.edited && <Badge tone="info">Edited{log.editor ? ` by ${log.editor}` : ''}</Badge>}
                                    </div>
                                    <p className="whitespace-pre-line text-sm">{log.summary}</p>
                                    <LocationLine point={log.location} />
                                </div>
                                <LogPhoto url={log.photo_url} caption={`${log.user.name} · ${date(log.period_start)}, ${time(log.period_start)} – ${time(log.period_end)}`} className="size-20" />
                                {manage && (
                                    <div className="flex shrink-0 items-start gap-0.5">
                                        <button type="button" onClick={() => setEditing(log)} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Edit log">
                                            <Pencil className="size-4" />
                                        </button>
                                        <button type="button" onClick={() => setDeleting(log)} className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive" aria-label="Delete log">
                                            <Trash2 className="size-4" />
                                        </button>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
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
                title="Delete this work log?"
                description="The hour will show as not logged. The audit log keeps a record of what was deleted."
                confirmLabel="Delete log"
            />
        </div>
    );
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
            title="Edit work log"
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
                <Switch label="Logged late" checked={late} onChange={(e) => setLate(e.target.checked)} />
            </div>
        </Dialog>
    );
}

AttendanceLogs.layout = adminLayout;
