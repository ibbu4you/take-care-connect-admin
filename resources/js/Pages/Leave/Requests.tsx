import { Head, router } from '@inertiajs/react';
import { CalendarCheck, Check, Pencil, Plus, Trash2, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { LEAVE_STATUS_TONE, LEAVE_TONES, LeaveDialog, type LeaveRow, type LeaveTypeOption } from '@/Components/attendance/LeaveForm';
import { QueueTabs } from '@/Components/attendance/QueueTabs';
import { ReviewDialog } from '@/Components/attendance/ReviewDialog';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { ConfirmDialog } from '@/Components/ui/dialog';
import { Avatar, EmptyState } from '@/Components/ui/misc';
import { Pagination } from '@/Components/ui/pagination';
import { usePermissions } from '@/hooks/usePermissions';
import { adminLayout } from '@/Layouts/AdminLayout';
import { date, relative } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types';

type Row = LeaveRow & {
    user: { id: number; name: string; initials: string; avatar_url: string | null; job_title: string | null };
    balance: number | null;
};

interface Props {
    tab: 'pending' | 'history';
    requests: Paginated<Row>;
    pendingCount: number;
    types: LeaveTypeOption[];
    people: Array<{ id: number; name: string }>;
}

/** Leave waiting for a decision, and everything decided before. */
export default function LeaveRequests({ tab, requests, pendingCount, types, people }: Props) {
    const { can, user } = usePermissions();
    const manage = can('leave.manage');
    const [review, setReview] = useState<{ row: Row; decision: 'approve' | 'reject' } | null>(null);
    const [recording, setRecording] = useState(false);
    const [editing, setEditing] = useState<Row | null>(null);
    const [cancelling, setCancelling] = useState<Row | null>(null);
    const [deleting, setDeleting] = useState<Row | null>(null);

    return (
        <div className="space-y-6">
            <Head title="Leave requests" />

            <PageHeader
                title="Leave requests"
                subtitle="Approving leave marks those days as on leave in the register."
                actions={
                    manage && (
                        <Button onClick={() => setRecording(true)}>
                            <Plus />
                            Record leave
                        </Button>
                    )
                }
            />

            <QueueTabs tab={tab} pendingCount={pendingCount} base="/leave/requests" />

            <Card>
                {requests.data.length === 0 ? (
                    <EmptyState
                        icon={CalendarCheck}
                        title={tab === 'pending' ? 'Nothing waiting' : 'No decisions yet'}
                        description={tab === 'pending' ? 'New leave requests appear here, and you are notified.' : undefined}
                    />
                ) : (
                    <ul className="divide-y divide-border">
                        {requests.data.map((row) => (
                            <li key={row.id} className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-center">
                                <div className="flex min-w-0 items-center gap-3 lg:w-60">
                                    <Avatar name={row.user.name} initials={row.user.initials} src={row.user.avatar_url} />
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold">{row.user.name}</p>
                                        <p className="text-xs text-muted-foreground">Asked {relative(row.created_at)}</p>
                                    </div>
                                </div>

                                <div className="min-w-0 flex-1 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className={cn('inline-flex h-6 items-center rounded px-2 text-xs font-semibold', LEAVE_TONES[row.type?.color ?? 'default'])}>
                                            {row.type?.name}
                                        </span>
                                        <span className="text-sm font-semibold">
                                            {row.start_date === row.end_date ? date(row.start_date) : `${date(row.start_date)} – ${date(row.end_date)}`}
                                        </span>
                                        <Badge tone="outline">
                                            {row.half_day !== 'none' ? `${row.half_day} half` : `${row.days} day${row.days === 1 ? '' : 's'}`}
                                        </Badge>
                                        {row.status === 'pending' && row.balance !== null && (
                                            <span className={cn('text-xs', row.balance < row.days ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                                                {row.balance} left after other requests
                                            </span>
                                        )}
                                    </div>
                                    {row.reason && <p className="text-sm text-foreground/80">“{row.reason}”</p>}
                                    {row.status !== 'pending' && (
                                        <p className="text-xs text-muted-foreground">
                                            <Badge tone={LEAVE_STATUS_TONE[row.status]} className="mr-1.5 capitalize">
                                                {row.status}
                                            </Badge>
                                            {row.reviewer && `by ${row.reviewer} `}
                                            {relative(row.reviewed_at)}
                                            {row.review_note && ` — ${row.review_note}`}
                                        </p>
                                    )}
                                </div>

                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                    {row.status === 'pending' && can('leave.approve') && (row.user.id !== user?.id || manage) && (
                                        <>
                                            <Button variant="outline" onClick={() => setReview({ row, decision: 'reject' })}>
                                                <X />
                                                Reject
                                            </Button>
                                            <Button onClick={() => setReview({ row, decision: 'approve' })}>
                                                <Check />
                                                Approve
                                            </Button>
                                        </>
                                    )}
                                    {manage && (
                                        <>
                                            <Button variant="ghost" size="icon" onClick={() => setEditing(row)} aria-label="Edit leave">
                                                <Pencil />
                                            </Button>
                                            {row.status === 'approved' && (
                                                <Button variant="ghost" size="icon" onClick={() => setCancelling(row)} aria-label="Cancel leave">
                                                    <Undo2 />
                                                </Button>
                                            )}
                                            <Button variant="ghost" size="icon" onClick={() => setDeleting(row)} aria-label="Delete leave">
                                                <Trash2 />
                                            </Button>
                                        </>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="border-t border-border px-5 py-3">
                    <Pagination paginator={requests} />
                </div>
            </Card>

            {review && (
                <ReviewDialog
                    title={review.decision === 'approve' ? 'Approve this leave?' : 'Reject this leave?'}
                    decision={review.decision}
                    url={`/leave/${review.row.id}`}
                    onClose={() => setReview(null)}
                    summary={
                        <>
                            <span className="font-semibold">{review.row.user.name}</span> — {review.row.type?.name},{' '}
                            {review.row.start_date === review.row.end_date
                                ? date(review.row.start_date)
                                : `${date(review.row.start_date)} – ${date(review.row.end_date)}`}{' '}
                            ({review.row.days} day{review.row.days === 1 ? '' : 's'})
                        </>
                    }
                />
            )}

            {recording && <LeaveDialog types={types} people={people} onClose={() => setRecording(false)} />}
            {editing && <LeaveDialog types={types} people={people} editing={editing} onClose={() => setEditing(null)} />}

            <ConfirmDialog
                open={cancelling !== null}
                onClose={() => setCancelling(null)}
                onConfirm={() => cancelling && router.post(`/leave/${cancelling.id}/cancel`, {}, { preserveScroll: true, onFinish: () => setCancelling(null) })}
                title="Cancel this approved leave?"
                description="The days go back to the balance, and attendance for any past days is recalculated."
                confirmLabel="Cancel leave"
            />
            <ConfirmDialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && router.delete(`/leave/${deleting.id}`, { preserveScroll: true, onFinish: () => setDeleting(null) })}
                title="Delete this leave record?"
                description="It is removed entirely. The audit log keeps a record of what was deleted."
                confirmLabel="Delete"
            />
        </div>
    );
}

LeaveRequests.layout = adminLayout;
