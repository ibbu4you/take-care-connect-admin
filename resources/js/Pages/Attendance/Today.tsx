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
    reason: string | null;
    starts_at: string | null;
    off_reason: string | null;
    leave: { type: string | null; half_day: string } | null;
    logs_count: number;
    missing_count: number;
    last_log: { logged_at: string | null; summary: string; is_late: boolean } | null;
}

interface TodayProps {
    date: string;
    rows: Row[];
    totals: { expected: number; in: number; out: number; late: number; leave: number; not_in: number; off: number; missing_logs: number };
    roles: string[];
}

type Filter = State | 'late' | 'missing' | 'all';

/**
 * Who is at work right now, where they checked in, and whether they are
 * posting their updates — grouped so what needs Admin comes first.
 */
export default function AttendanceToday({ date: day, rows, totals, roles }: TodayProps) {
    const [filter, setFilter] = useState<Filter>('all');
    const [role, setRole] = useState('');
    const [query, setQuery] = useState('');
    const today = localDate(new Date());
    const isToday = day === today;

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

    const needsYou = (row: Row) => row.state === 'not_in' || row.missing_count > 0 || (row.state === 'in' && !isToday);
    const groups: Array<{ key: string; title: string; help: string; rows: Row[] }> = [
        { key: 'attention', title: 'Needs your attention', help: isToday ? 'Not checked in yet, or hours with no update' : 'Did not check in, never checked out, or hours with no update', rows: visible.filter(needsYou) },
        { key: 'in', title: isToday ? 'At work now' : 'Never checked out', help: 'Checked in and not yet checked out', rows: visible.filter((r) => r.state === 'in' && !needsYou(r)) },
        { key: 'out', title: 'Finished for the day', help: 'Checked in and checked out', rows: visible.filter((r) => r.state === 'out' && !needsYou(r)) },
        { key: 'away', title: 'On leave or day off', help: 'Not expected at work', rows: visible.filter((r) => r.state === 'leave' || r.state === 'off') },
    ].filter((g) => g.rows.length > 0);

    const working = totals.expected - totals.leave - totals.off;
    const tiles: Array<{ key: Filter; label: string; value: number; help: string; icon: typeof Users; tone: string }> = [
        { key: 'all', label: 'Should be working', value: working, help: `${totals.expected} people, less leave and days off`, icon: Users, tone: 'text-foreground' },
        { key: 'in', label: isToday ? 'At work now' : 'Never checked out', value: totals.in, help: 'Checked in, not out', icon: LogIn, tone: 'text-success' },
        { key: 'out', label: 'Finished', value: totals.out, help: 'Checked out', icon: LogOut, tone: 'text-muted-foreground' },
        { key: 'late', label: 'Came late', value: totals.late, help: 'In after the grace time', icon: Clock, tone: 'text-warning' },
        { key: 'not_in', label: isToday ? 'Not checked in' : 'Did not come', value: totals.not_in, help: 'Working day, no check-in', icon: UserX, tone: 'text-destructive' },
        { key: 'leave', label: 'On leave', value: totals.leave, help: 'Approved leave', icon: CalendarX2, tone: 'text-primary' },
        { key: 'missing', label: 'Hours with no update', value: totals.missing_logs, help: 'Across everyone', icon: AlertTriangle, tone: totals.missing_logs > 0 ? 'text-destructive' : 'text-muted-foreground' },
    ];

    return (
        <div className="space-y-6">
            <Head title="Team today" />

            <PageHeader
                title={isToday ? 'Team today' : `Team on ${date(day)}`}
                subtitle={isToday ? 'Who is at work, where they checked in, and whether they are posting updates. Updates itself every 2 minutes.' : 'Who worked that day, where they checked in, and the updates they posted.'}
                actions={
                    <div className="flex items-center gap-2">
                        {!isToday && (
                            <Button variant="outline" onClick={() => router.get('/attendance/today')}>
                                Back to today
                            </Button>
                        )}
                        <Input
                            type="date"
                            value={day}
                            max={today}
                            onChange={(e) => router.get('/attendance/today', { date: e.target.value }, { preserveState: true })}
                            className="w-40"
                            aria-label="Show another day"
                            title="Show another day"
                        />
                        <Button variant="outline" onClick={() => router.reload()} aria-label="Refresh now" title="Refresh now">
                            <RefreshCw />
                        </Button>
                    </div>
                }
            />

            <div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:grid-cols-7">
                    {tiles.map((tile) => (
                        <button
                            key={tile.key}
                            type="button"
                            onClick={() => setFilter(filter === tile.key ? 'all' : tile.key)}
                            aria-pressed={filter === tile.key && tile.key !== 'all'}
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
                            <p className="text-[11px] leading-snug text-muted-foreground">{tile.help}</p>
                        </button>
                    ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Tap a box to show only those people; tap it again to show everyone.</p>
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
                            Show everyone
                        </Button>
                    )}
                    <p className="text-xs text-muted-foreground sm:ml-auto">
                        Showing {visible.length} of {rows.length} · click a person to see their month
                    </p>
                </div>

                {visible.length === 0 ? (
                    <EmptyState icon={Users} title="Nobody matches" description="Try another filter." />
                ) : (
                    groups.map((group) => (
                        <section key={group.key}>
                            <h2 className="flex flex-wrap items-baseline gap-x-2 border-b border-border bg-muted/50 px-5 py-2">
                                <span className="text-xs font-semibold uppercase tracking-wide text-foreground">
                                    {group.title} · {group.rows.length}
                                </span>
                                <span className="text-[11px] text-muted-foreground">{group.help}</span>
                            </h2>
                            <ul className="divide-y divide-border">
                                {group.rows.map((row) => (
                                    <PersonRow key={row.user.id} row={row} isToday={isToday} />
                                ))}
                            </ul>
                        </section>
                    ))
                )}
            </Card>
        </div>
    );
}

function PersonRow({ row, isToday }: { row: Row; isToday: boolean }) {
    const d = row.day;
    const late = d?.late_minutes ?? 0;

    let headline: string;
    switch (row.state) {
        case 'in':
            headline = isToday
                ? `At work since ${time(d!.check_in_at!)} · ${hoursMinutes(d!.worked_minutes)} so far`
                : `Checked in at ${time(d!.check_in_at!)} and never checked out`;
            break;
        case 'out':
            headline = `Worked ${time(d!.check_in_at!)} – ${time(d!.check_out_at!)} · ${hoursMinutes(d!.worked_minutes)}`;
            break;
        case 'leave':
            headline = `On leave${row.leave?.type ? ` · ${row.leave.type}` : ''}`;
            break;
        case 'off':
            headline = row.off_reason ?? 'Day off';
            break;
        default:
            headline = !isToday
                ? 'Did not check in'
                : row.starts_at && minutesNow() > toMinutes(row.starts_at)
                  ? `Not checked in yet · was due at ${clock(row.starts_at)}`
                  : `Not checked in yet · starts at ${row.starts_at ? clock(row.starts_at) : 'their start time'}`;
    }

    return (
        <li>
            <Link
                href={`/attendance/people/${row.user.id}`}
                className="grid gap-3 px-5 py-4 transition-colors hover:bg-muted/40 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_minmax(0,17rem)_1rem] md:items-start"
            >
                <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={row.user.name} initials={row.user.initials} src={row.user.avatar_url} />
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{row.user.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{row.user.job_title ?? row.user.roles[0]}</p>
                    </div>
                </div>

                <div className="min-w-0 space-y-1.5">
                    <p className={cn('text-sm font-medium', row.state === 'not_in' && 'text-destructive')}>{headline}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {d?.status && row.state !== 'not_in' && row.state !== 'off' && <StatusBadge status={d.status} />}
                        {late > 0 && <Badge tone="warning">Came {hoursMinutes(late)} late</Badge>}
                        {row.leave && row.leave.half_day !== 'none' && <Badge tone="primary">Half-day leave</Badge>}
                        {row.state === 'out' && row.reason && <span className="text-xs text-muted-foreground">{row.reason}</span>}
                    </div>
                    {d?.check_in && (
                        <div className="text-xs">
                            <span className="text-muted-foreground">Checked in from </span>
                            <LocationLine point={d.check_in} compact className="mt-0.5" />
                        </div>
                    )}
                </div>

                <div className="min-w-0 space-y-1.5 text-xs">
                    {d?.check_in_at && (
                        <div className="flex flex-wrap gap-1.5">
                            <Badge tone={row.logs_count > 0 ? 'outline' : 'warning'}>
                                {row.logs_count === 0 ? 'No updates yet' : `${row.logs_count} ${row.logs_count === 1 ? 'update' : 'updates'}`}
                            </Badge>
                            {row.missing_count > 0 && (
                                <Badge tone="danger">
                                    {row.missing_count} {row.missing_count === 1 ? 'hour' : 'hours'} with no update
                                </Badge>
                            )}
                        </div>
                    )}
                    {row.last_log && (
                        <div>
                            <p className="flex items-center gap-1 text-muted-foreground">
                                <NotebookPen className="size-3.5" aria-hidden="true" />
                                Latest update, {isToday ? relative(row.last_log.logged_at) : `at ${time(row.last_log.logged_at!)}`}:
                            </p>
                            <p className="line-clamp-2 text-foreground/80">{row.last_log.summary}</p>
                        </div>
                    )}
                </div>

                <ChevronRight className="hidden size-4 self-center text-muted-foreground md:block" aria-hidden="true" />
            </Link>
        </li>
    );
}

function localDate(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toMinutes(hhmm: string): number {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
}

function minutesNow(): number {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
}

/** "9:30 am" from "09:30". */
function clock(hhmm: string): string {
    const [h, m] = hhmm.split(':').map(Number);
    return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(2000, 0, 1, h, m)).toLowerCase();
}

AttendanceToday.layout = adminLayout;
