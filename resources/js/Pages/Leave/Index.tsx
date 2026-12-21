import { Head, router } from '@inertiajs/react';
import { CalendarHeart, CalendarX2, Plus, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { LEAVE_STATUS_TONE, LEAVE_TONES, LeaveDialog, type LeaveRow, type LeaveTypeOption } from '@/Components/attendance/LeaveForm';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card, CardHeader, CardTitle } from '@/Components/ui/card';
import { ConfirmDialog } from '@/Components/ui/dialog';
import { EmptyState } from '@/Components/ui/misc';
import { adminLayout } from '@/Layouts/AdminLayout';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Balance {
    id: number;
    name: string;
    code: string;
    color: string;
    is_paid: boolean;
    allowed: number | null;
    used: number;
    pending: number;
    remaining: number | null;
}

interface Props {
    year: number;
    balances: Balance[];
    requests: LeaveRow[];
    types: LeaveTypeOption[];
    holidays: Array<{ id: number; date: string; name: string }>;
}

/** My leave: what is left, what I have asked for, and the holidays coming up. */
export default function LeaveIndex({ year, balances, requests, types, holidays }: Props) {
    const [applying, setApplying] = useState(false);
    const [cancelling, setCancelling] = useState<LeaveRow | null>(null);

    return (
        <div className="space-y-6">
            <Head title="My leave" />

            <PageHeader
                title="My leave"
                subtitle={`Your balance for ${year}, and every request you have made.`}
                actions={
                    <Button onClick={() => setApplying(true)}>
                        <Plus />
                        Apply for leave
                    </Button>
                }
            />

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {balances.map((b) => {
                    const used = b.allowed ? Math.min(100, ((b.used + b.pending) / b.allowed) * 100) : 0;

                    return (
                        <Card key={b.id} className="p-4">
                            <div className="flex items-center justify-between gap-2">
                                <span className={cn('inline-flex h-6 items-center rounded px-1.5 text-[11px] font-bold', LEAVE_TONES[b.color] ?? LEAVE_TONES.default)}>
                                    {b.code}
                                </span>
                                {!b.is_paid && <span className="text-[11px] text-muted-foreground">Unpaid</span>}
                            </div>
                            <p className="mt-2 truncate text-sm font-medium text-muted-foreground">{b.name}</p>
                            <p className="mt-0.5 text-3xl font-bold tracking-tight">
                                {b.remaining === null ? '∞' : b.remaining}
                                {b.allowed !== null && <span className="text-base font-medium text-muted-foreground"> / {b.allowed}</span>}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                {b.used} used{b.pending > 0 && ` · ${b.pending} pending`}
                            </p>
                            {b.allowed !== null && (
                                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${used}%` }} />
                                </div>
                            )}
                        </Card>
                    );
                })}
            </div>

            <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
                <Card>
                    <CardHeader>
                        <CardTitle>My requests</CardTitle>
                    </CardHeader>
                    {requests.length === 0 ? (
                        <EmptyState
                            icon={CalendarX2}
                            title="No leave requested yet"
                            action={
                                <Button variant="outline" onClick={() => setApplying(true)}>
                                    <Plus />
                                    Apply for leave
                                </Button>
                            }
                        />
                    ) : (
                        <ul className="divide-y divide-border">
                            {requests.map((r) => (
                                <li key={r.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center">
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className={cn('inline-flex h-6 items-center rounded px-2 text-xs font-semibold', LEAVE_TONES[r.type?.color ?? 'default'])}>
                                                {r.type?.name}
                                            </span>
                                            <span className="text-sm font-semibold">
                                                {r.start_date === r.end_date ? date(r.start_date) : `${date(r.start_date)} – ${date(r.end_date)}`}
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {r.half_day !== 'none' ? `${r.half_day} half` : `${r.days} day${r.days === 1 ? '' : 's'}`}
                                            </span>
                                        </div>
                                        {r.reason && <p className="text-sm text-muted-foreground">{r.reason}</p>}
                                        {r.review_note && (
                                            <p className="text-xs italic text-muted-foreground">
                                                {r.reviewer}: {r.review_note}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Badge tone={LEAVE_STATUS_TONE[r.status]} className="capitalize">
                                            {r.status}
                                        </Badge>
                                        {r.status === 'pending' && (
                                            <Button variant="ghost" size="sm" onClick={() => setCancelling(r)}>
                                                <Undo2 />
                                                Withdraw
                                            </Button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <CalendarHeart className="size-4 text-primary" aria-hidden="true" />
                            Coming holidays
                        </CardTitle>
                    </CardHeader>
                    {holidays.length === 0 ? (
                        <p className="px-5 py-6 text-sm text-muted-foreground">No holidays added yet.</p>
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
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-medium">{h.name}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {new Intl.DateTimeFormat('en-IN', { weekday: 'long' }).format(new Date(`${h.date}T00:00:00`))}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>

            {applying && <LeaveDialog types={types} onClose={() => setApplying(false)} />}

            <ConfirmDialog
                open={cancelling !== null}
                onClose={() => setCancelling(null)}
                onConfirm={() => cancelling && router.post(`/leave/${cancelling.id}/cancel`, {}, { preserveScroll: true, onFinish: () => setCancelling(null) })}
                title="Withdraw this request?"
                description="It is cancelled and no longer counts against your balance."
                confirmLabel="Withdraw"
            />
        </div>
    );
}

LeaveIndex.layout = adminLayout;
