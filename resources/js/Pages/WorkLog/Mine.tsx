import { Head, Link, router } from '@inertiajs/react';
import { NotebookPen, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { Field, Input } from '@/Components/ui/input';
import { EmptyState } from '@/Components/ui/misc';
import { Pagination } from '@/Components/ui/pagination';
import { adminLayout } from '@/Layouts/AdminLayout';
import type { WorkLogRow } from '@/lib/attendance';
import type { Paginated } from '@/types';
import { LogRow } from './Index';

interface Props {
    logs: Paginated<WorkLogRow>;
    filters: { from: string | null; to: string | null; q: string };
}

/** Everything I have posted, newest first, grouped by day. */
export default function WorkLogMine({ logs, filters }: Props) {
    const [form, setForm] = useState({ from: filters.from ?? '', to: filters.to ?? '', q: filters.q });

    const apply = (event: FormEvent) => {
        event.preventDefault();
        router.get('/work-log/mine', Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '')), {
            preserveState: true,
            preserveScroll: true,
        });
    };

    // Group by calendar day, in the order they arrive (newest first).
    const groups: Array<{ day: string; logs: WorkLogRow[] }> = [];
    for (const log of logs.data) {
        const day = log.period_start.slice(0, 10);
        const last = groups[groups.length - 1];
        if (last?.day === day) last.logs.push(log);
        else groups.push({ day, logs: [log] });
    }

    return (
        <div className="space-y-6">
            <Head title="My logs" />

            <PageHeader
                title="My logs"
                subtitle="Every work update you have posted."
                actions={
                    <Button asChild>
                        <Link href="/work-log">
                            <NotebookPen />
                            Log my work
                        </Link>
                    </Button>
                }
            />

            <Card>
                <form onSubmit={apply} className="grid gap-3 border-b border-border px-5 py-4 sm:grid-cols-[1fr_10rem_10rem_auto] sm:items-end">
                    <Field label="Search">
                        <Input icon={<Search />} placeholder="Words in your updates" value={form.q} onChange={(e) => setForm({ ...form, q: e.target.value })} />
                    </Field>
                    <Field label="From">
                        <Input type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
                    </Field>
                    <Field label="To">
                        <Input type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
                    </Field>
                    <Button type="submit">Apply</Button>
                </form>

                {groups.length === 0 ? (
                    <EmptyState icon={NotebookPen} title="No updates yet" description="Updates you post from Log my work appear here." />
                ) : (
                    groups.map((group) => (
                        <section key={group.day}>
                            <h2 className="sticky top-0 z-10 border-b border-border bg-muted/60 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">
                                {new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(
                                    new Date(`${group.day}T00:00:00`),
                                )}
                                <span className="ml-2 font-normal normal-case">
                                    · {group.logs.length} {group.logs.length === 1 ? 'update' : 'updates'}
                                </span>
                            </h2>
                            <ul className="divide-y divide-border">
                                {group.logs.map((log) => (
                                    <LogRow key={log.id} log={log} />
                                ))}
                            </ul>
                        </section>
                    ))
                )}

                <div className="border-t border-border px-5 py-3">
                    <Pagination paginator={logs} />
                </div>
            </Card>
        </div>
    );
}

WorkLogMine.layout = adminLayout;
