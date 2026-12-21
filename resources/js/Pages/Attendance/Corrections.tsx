import { Head, Link, router } from '@inertiajs/react';
import { ArrowRight, Check, ClipboardCheck, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { QueueTabs } from '@/Components/attendance/QueueTabs';
import { ReviewDialog } from '@/Components/attendance/ReviewDialog';
import { StatusBadge } from '@/Components/attendance/StatusBadge';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { ConfirmDialog } from '@/Components/ui/dialog';
import { Avatar, EmptyState } from '@/Components/ui/misc';
import { Pagination } from '@/Components/ui/pagination';
import { usePermissions } from '@/hooks/usePermissions';
import { adminLayout } from '@/Layouts/AdminLayout';
import type { AttendanceStatus } from '@/lib/attendance';
import { date, relative, time } from '@/lib/format';
import type { Paginated } from '@/types';

interface Row {
    id: number;
    date: string;
    check_in_at: string | null;
    check_out_at: string | null;
    reason: string;
    status: 'pending' | 'approved' | 'rejected';
    review_note: string | null;
    reviewer: string | null;
    reviewed_at: string | null;
    created_at: string;
    recorded: { check_in_at: string | null; check_out_at: string | null; status: AttendanceStatus; auto_closed: boolean } | null;
    user: { id: number; name: string; initials: string; avatar_url: string | null; job_title: string | null };
}

interface Props {
    tab: 'pending' | 'history';
    pendingCount: number;
    corrections: Paginated<Row>;
}

/** Forgotten check-ins and check-outs, waiting for Admin to put right. */
export default function AttendanceCorrections({ tab, pendingCount, corrections }: Props) {
    const { can } = usePermissions();
    const [review, setReview] = useState<{ row: Row; decision: 'approve' | 'reject' } | null>(null);
    const [deleting, setDeleting] = useState<Row | null>(null);

    return (
        <div className="space-y-6">
            <Head title="Attendance corrections" />

            <PageHeader title="Attendance corrections" subtitle="Approving one rewrites that day's times and recalculates its status." />

            <QueueTabs tab={tab} pendingCount={pendingCount} base="/attendance/corrections" />

            <Card>
                {corrections.data.length === 0 ? (
                    <EmptyState
                        icon={ClipboardCheck}
                        title={tab === 'pending' ? 'Nothing waiting' : 'No decisions yet'}
                        description={tab === 'pending' ? 'When somebody asks to fix a day, it appears here.' : undefined}
                    />
                ) : (
                    <ul className="divide-y divide-border">
                        {corrections.data.map((row) => (
                            <li key={row.id} className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-center">
                                <div className="flex min-w-0 items-center gap-3 lg:w-60">
                                    <Avatar name={row.user.name} initials={row.user.initials} src={row.user.avatar_url} />
                                    <div className="min-w-0">
                                        <Link href={`/attendance/people/${row.user.id}?month=${row.date.slice(0, 7)}`} className="block truncate text-sm font-semibold hover:text-primary">
                                            {row.user.name}
                                        </Link>
                                        <p className="text-xs text-muted-foreground">Asked {relative(row.created_at)}</p>
                                    </div>
                                </div>

                                <div className="min-w-0 flex-1 space-y-2">
                                    <div className="flex flex-wrap items-center gap-2 text-sm">
                                        <span className="font-semibold">{date(row.date)}</span>
                                        <span className="text-muted-foreground">Recorded:</span>
                                        <span>
                                            {row.recorded?.check_in_at ? time(row.recorded.check_in_at) : '—'} – {row.recorded?.check_out_at ? time(row.recorded.check_out_at) : '—'}
                                        </span>
                                        {row.recorded && <StatusBadge status={row.recorded.status} />}
                                        {row.recorded?.auto_closed && <Badge tone="danger">Auto check-out</Badge>}
                                        <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
                                        <span className="font-semibold text-primary">
                                            {row.check_in_at ? time(row.check_in_at) : 'same'} – {row.check_out_at ? time(row.check_out_at) : 'same'}
                                        </span>
                                    </div>
                                    <p className="text-sm text-foreground/80">“{row.reason}”</p>
                                    {row.status !== 'pending' && (
                                        <p className="text-xs text-muted-foreground">
                                            <Badge tone={row.status === 'approved' ? 'success' : 'danger'} className="mr-1.5 capitalize">
                                                {row.status}
                                            </Badge>
                                            by {row.reviewer} {relative(row.reviewed_at)}
                                            {row.review_note && ` — ${row.review_note}`}
                                        </p>
                                    )}
                                </div>

                                <div className="flex shrink-0 gap-2">
                                    {row.status === 'pending' && can('attendance.approve') && (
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
                                    {can('attendance.manage') && (
                                        <Button variant="ghost" size="icon" onClick={() => setDeleting(row)} aria-label="Delete request">
                                            <Trash2 />
                                        </Button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="border-t border-border px-5 py-3">
                    <Pagination paginator={corrections} />
                </div>
            </Card>

            {review && (
                <ReviewDialog
                    title={review.decision === 'approve' ? 'Approve this correction?' : 'Reject this correction?'}
                    decision={review.decision}
                    url={`/attendance/corrections/${review.row.id}`}
                    onClose={() => setReview(null)}
                    summary={
                        <>
                            <span className="font-semibold">{review.row.user.name}</span>, {date(review.row.date)}: in{' '}
                            {review.row.check_in_at ? time(review.row.check_in_at) : '(unchanged)'}, out{' '}
                            {review.row.check_out_at ? time(review.row.check_out_at) : '(unchanged)'}.
                        </>
                    }
                />
            )}

            <ConfirmDialog
                open={deleting !== null}
                onClose={() => setDeleting(null)}
                onConfirm={() => deleting && router.delete(`/attendance/corrections/${deleting.id}`, { preserveScroll: true, onFinish: () => setDeleting(null) })}
                title="Delete this request?"
                description="The request is removed. An approved correction's changes to the day stay in place."
                confirmLabel="Delete request"
            />
        </div>
    );
}

AttendanceCorrections.layout = adminLayout;
