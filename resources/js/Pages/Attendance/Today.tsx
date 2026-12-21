import { Head, Link, router } from '@inertiajs/react';
import { AlertTriangle, CalendarX2, ChevronRight, Clock, LogIn, LogOut, NotebookPen, RefreshCw, Search, UserX, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LocationLine } from '@/Components/attendance/LocationLine';
import { StatusBadge } from '@/Components/attendance/StatusBadge';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { Input, Select } from '@/Components/ui/input';
import { Avatar, EmptyState } from '@/Components/ui/misc';
import { adminLayout } from '@/Layouts/AdminLayout';
import { hoursMinutes, type AttendanceDayRow } from '@/lib/attendance';
import { date, relative, time } from '@/lib/format';
import { cn } from '@/lib/utils';

type State = 'in' | 'out' | 'leave' | 'off' | 'not_in';

interface Row {
    user: { id: number; name: string; initials: string; avatar_url: string | null; job_title: string | null; team: string | null; roles: string[] };
    state: State;
    day: AttendanceDayRow | null;
    leave: { type: string | null; half_day: string } | null;
    logs_count: number;
    missing_count: number;
    last_log: { logged_at: string | null; summary: string; is_late: boolean } | null;
}

interface TodayProps {
    date: string;
    rows: Row[];
    totals: { expected: number; in: number; out: number; late: number; leave: number; not_in: number; missing_logs: number };
    roles: string[];
}

const STATE_META: Record<State, { label: string; className: string }> = {
    in: { label: 'Checked in', className: 'bg-success/10 text-success' },
    out: { label: 'Checked out', className: 'bg-muted text-muted-foreground' },
    leave: { label: 'On leave', className: 'bg-primary/10 text-primary' },
    off: { label: 'Day off', className: 'bg-muted text-muted-foreground' },
    not_in: { label: 'Not in yet', className: 'bg-destructive/10 text-destructive' },
};

/**
 * Who is at work right now, where they checked in, and whether they are
 * keeping up with their hourly logs.
 */
export default function AttendanceToday({ date: day, rows, totals, roles }: TodayProps) {
    const [filter, setFilter] = useState<State | 'late' | 'missing' | 'all'>('all');
    const [role, setRole] = useState('');
    const [query, setQuery] = useState('');
    const isToday = day === new Date().toISOString().slice(0, 10);

    // A live board: refresh every two minutes while it is open on today.
    useEffect(() => {
        if (!isToday) return;
        const id = window.setInterval(() => router.reload({ only: ['rows', 'totals'] }), 120_000);
        return () => window.clearInterval(id);
    }, [isToday]);

    const visible = useMemo(
        () =>
            rows.filter((row) => {
                if (role && !row.user.roles.includes(role)) return false;
                if (query && !row.user.name.toLowerCase().includes(query.toLowerCase())) return false;
                if (filter === 'all') return true;
                if (filter === 'late') return (row.day?.late_minutes ?? 0) > 0;
                if (filter === 'missing') return row.missing_count > 0;
                return row.state === filter;
            }),
        [rows, filter, role, query],
    );

    const tiles: Array<{ key: typeof filter; label: string; value: number; icon: typeof Users; tone: string }> = [
        { key: 'all', label: 'Expected', value: totals.expected, icon: Users, tone: 'text-foreground' },
        { key: 'in', label: 'Checked in', value: totals.in, icon: LogIn, tone: 'text-success' },
        { key: 'late', label: 'Late', value: totals.late, icon: Clock, tone: 'text-warning' },
        { key: 'not_in', label: 'Not in yet', value: totals.not_in, icon: UserX, tone: 'text-destructive' },
        { key: 'leave', label: 'On leave', value: totals.leave, icon: CalendarX2, tone: 'text-primary' },
        { key: 'out', label: 'Checked out', value: totals.out, icon: LogOut, tone: 'text-muted-foreground' },
        { key: 'missing', label: 'Missed logs', value: totals.missing_logs, icon: AlertTriangle, tone: 'text-warning' },
    ];

    return (
        <div className="space-y-6">
            <Head title="Team today" />

            <PageHeader
                title={isToday ? 'Team today' : `Team on ${date(day)}`}
                subtitle="Who is in, where they checked in, and whether their hourly logs are up to date."
                actions={
                    <div className="flex items-center gap-2">
                        <Input
                            type="date"
                            value={day}
                            max={new Date().toISOString().slice(0, 10)}
                            onChange={(e) => router.get('/attendance/today', { date: e.target.value }, { preserveState: true })}
                            className="w-40"
                            aria-label="Day"
                        />
                        <Button variant="outline" onClick={() => router.reload()} aria-label="Refresh">
                            <RefreshCw />
                        </Button>
                    </div>
                }
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
                {tiles.map((tile) => (
                    <button
                        key={tile.key}
                        type="button"
                        onClick={() => setFilter(filter === tile.key ? 'all' : tile.key)}
                        className={cn(
                            'rounded-xl border bg-card px-4 py-3 text-left shadow-card transition-all hover:border-primary/40',
                            filter === tile.key && tile.key !== 'all' ? 'border-primary ring-2 ring-primary/20' : 'border-border',
                        )}
                    >
                        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <tile.icon className={cn('size-3.5', tile.tone)} aria-hidden="true" />
                            {tile.label}
                        </p>
                        <p className={cn('mt-1 text-2xl font-bold tracking-tight', tile.tone)}>{tile.value}</p>
                    </button>
                ))}
            </div>

            <Card>
                <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center">
                    <div className="sm:max-w-xs sm:flex-1">
                        <Input icon={<Search />} placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
                    </div>
                    <Select value={role} onChange={(e) => setRole(e.target.value)} className="sm:w-52" aria-label="Role">
                        <option value="">All roles</option>
                        {roles.map((r) => (
                            <option key={r} value={r}>
                                {r}
                            </option>
                        ))}
                    </Select>
                    {filter !== 'all' && (
                        <Button variant="ghost" size="sm" onClick={() => setFilter('all')}>
                            Clear filter
                        </Button>
                    )}
                    <p className="text-xs text-muted-foreground sm:ml-auto">
                        Showing {visible.length} of {rows.length}
                    </p>
                </div>

                {visible.length === 0 ? (
                    <EmptyState icon={Users} title="Nobody matches" description="Try another filter." />
                ) : (
                    <ul className="divide-y divide-border">
                        {visible.map((row) => (
                            <li key={row.user.id}>
                                <Link
                                    href={`/attendance/people/${row.user.id}`}
                                    className="grid gap-3 px-5 py-4 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,16rem)_auto] md:items-center"
                                >
                                    <div className="flex min-w-0 items-center gap-3">
                                        <Avatar name={row.user.name} initials={row.user.initials} src={row.user.avatar_url} />
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-semibold">{row.user.name}</p>
                                            <p className="truncate text-xs text-muted-foreground">{row.user.roles[0] ?? row.user.job_title}</p>
                                        </div>
                                    </div>

                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium', STATE_META[row.state].className)}>
                                                {STATE_META[row.state].label}
                                            </span>
                                            {row.day?.status && row.state !== 'not_in' && <StatusBadge status={row.day.status} />}
                                            {row.day?.check_in_at && (
                                                <span className="text-xs text-muted-foreground">
                                                    {time(row.day.check_in_at)}
                                                    {row.day.check_out_at && ` – ${time(row.day.check_out_at)}`}
                                                    {' · '}
                                                    {hoursMinutes(row.day.worked_minutes)}
                                                </span>
                                            )}
                                            {row.leave && <Badge tone="primary">{row.leave.type}{row.leave.half_day !== 'none' && ' (half day)'}</Badge>}
                                        </div>
                                        {row.day?.check_in && <LocationLine point={row.day.check_in} compact />}
                                    </div>

                                    <div className="min-w-0 text-xs">
                                        {row.last_log ? (
                                            <>
                                                <p className="flex items-center gap-1 text-muted-foreground">
                                                    <NotebookPen className="size-3.5" aria-hidden="true" />
                                                    Last log {relative(row.last_log.logged_at)}
                                                </p>
                                                <p className="line-clamp-2 text-foreground/80">{row.last_log.summary}</p>
                                            </>
                                        ) : (
                                            row.day?.check_in_at && <p className="text-muted-foreground">No logs yet</p>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-2 md:justify-end">
                                        {row.day?.check_in_at && <Badge tone="outline">{row.logs_count} logged</Badge>}
                                        {row.missing_count > 0 && <Badge tone="danger">{row.missing_count} missed</Badge>}
                                        <ChevronRight className="hidden size-4 text-muted-foreground md:block" aria-hidden="true" />
                                    </div>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </div>
    );
}

AttendanceToday.layout = adminLayout;
