import { Head, Link } from '@inertiajs/react';
import { Download } from 'lucide-react';
import { MonthSwitcher } from '@/Components/attendance/MonthCalendar';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { Avatar } from '@/Components/ui/misc';
import { usePermissions } from '@/hooks/usePermissions';
import { adminLayout } from '@/Layouts/AdminLayout';
import { STATUS_META, STATUSES, hoursMinutes, type AttendanceStatus } from '@/lib/attendance';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Cell {
    date: string;
    status: AttendanceStatus | null;
    id: number | null;
    late_minutes: number;
    worked_minutes: number;
    check_in_at: string | null;
    check_out_at: string | null;
    holiday: string | null;
}

interface RegisterProps {
    month: string;
    dates: Array<{ date: string; day: number; weekday: string }>;
    rows: Array<{
        user: { id: number; name: string; initials: string; avatar_url: string | null; role: string | null };
        cells: Cell[];
        totals: Record<string, number>;
    }>;
}

/**
 * The month on one screen: everybody down the side, every day across, one
 * coloured code per cell. The CSV is the same grid, for payroll.
 */
export default function AttendanceRegister({ month, dates, rows }: RegisterProps) {
    const { can } = usePermissions();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const sum = (key: string) => rows.reduce((total, row) => total + (row.totals[key] ?? 0), 0);
    const summary: Array<{ key: string; label: string; short: string; tone: string }> = [
        { key: 'present', label: 'Present', short: 'Present', tone: 'text-success' },
        { key: 'late', label: 'Late', short: 'Late', tone: 'text-warning' },
        { key: 'half_day', label: 'Half day', short: 'Half day', tone: 'text-info' },
        { key: 'absent', label: 'Absent', short: 'Absent', tone: 'text-destructive' },
        { key: 'on_leave', label: 'On leave', short: 'Leave', tone: 'text-primary' },
    ];

    return (
        <div className="space-y-6">
            <Head title="Attendance register" />

            <PageHeader
                title="Attendance register"
                subtitle="Everyone's month on one screen: one square per person per day."
                actions={
                    can('attendance.export') && (
                        <Button variant="outline" asChild>
                            <a href={`/attendance/register/export?month=${month}`}>
                                <Download />
                                Download for payroll (CSV)
                            </a>
                        </Button>
                    )
                }
            />

            <Card>
                <div className="space-y-3 border-b border-border px-5 py-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <MonthSwitcher month={month} href={(m) => `/attendance/register?month=${m}`} />
                        <p className="text-xs text-muted-foreground">
                            Month totals first, then one square per day (scroll sideways for later days). Point at or tap a square for its times; click a name to open that person's month.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="text-xs font-semibold text-muted-foreground">Key:</span>
                        {STATUSES.map((status) => (
                            <span key={status} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                <span className={cn('inline-flex h-5 min-w-6 items-center justify-center rounded px-1 text-[10px] font-bold', STATUS_META[status].cell)}>
                                    {STATUS_META[status].code}
                                </span>
                                {STATUS_META[status].label}
                            </span>
                        ))}
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="inline-flex h-5 min-w-6 items-center justify-center rounded border border-dashed border-border text-[10px]">·</span>
                            Not yet
                        </span>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full border-separate border-spacing-0 text-xs">
                        <thead>
                            <tr>
                                <th className="sticky left-0 z-10 min-w-36 border-b border-border bg-card px-4 py-2 text-left font-semibold sm:min-w-48">
                                    Person
                                </th>
                                {summary.map((h) => (
                                    <th key={h.key} className={cn('min-w-14 border-b border-l border-border bg-muted/40 px-2 py-2 text-center font-semibold', h.tone)} title={`Days ${h.label.toLowerCase()} this month`}>
                                        {h.short}
                                    </th>
                                ))}
                                <th className="min-w-20 border-b border-x border-border bg-muted/40 px-2 py-2 text-center font-semibold" title="Hours worked this month">
                                    Hours worked
                                </th>
                                {dates.map((d) => (
                                    <th
                                        key={d.date}
                                        className={cn(
                                            'min-w-9 border-b border-border px-0.5 py-2 text-center font-medium text-muted-foreground',
                                            d.date === today && 'bg-primary/10 text-primary',
                                        )}
                                    >
                                        <span className="block text-[10px] uppercase">{d.weekday.slice(0, 2)}</span>
                                        <span className={cn('block text-sm font-semibold', d.date === today ? 'text-primary' : 'text-foreground')}>{d.day}</span>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row.user.id} className="group">
                                    <td className="sticky left-0 z-10 border-b border-border bg-card px-4 py-2 group-hover:bg-muted/60">
                                        <Link href={`/attendance/people/${row.user.id}?month=${month}`} className="flex items-center gap-2 hover:text-primary">
                                            <Avatar name={row.user.name} initials={row.user.initials} src={row.user.avatar_url} size="sm" />
                                            <span className="min-w-0">
                                                <span className="block truncate font-semibold">{row.user.name}</span>
                                                <span className="block truncate text-[11px] text-muted-foreground">{row.user.role}</span>
                                            </span>
                                        </Link>
                                    </td>
                                    {summary.map((h) => (
                                        <td key={h.key} className={cn('border-b border-l border-border bg-muted/20 px-2 text-center text-sm font-bold', h.tone)}>
                                            {row.totals[h.key] ?? 0}
                                        </td>
                                    ))}
                                    <td className="whitespace-nowrap border-b border-x border-border bg-muted/20 px-2 text-center text-sm font-semibold">
                                        {hoursMinutes(row.totals.worked_minutes ?? 0)}
                                    </td>
                                    {row.cells.map((cell) => {
                                        const meta = cell.status ? STATUS_META[cell.status] : null;
                                        const title = [
                                            `${row.user.name}, ${longDate(cell.date)}`,
                                            cell.holiday ?? meta?.label ?? (cell.date > today ? 'Not yet' : 'Nothing recorded'),
                                            cell.check_in_at && `In ${time(cell.check_in_at)}`,
                                            cell.check_out_at ? `Out ${time(cell.check_out_at)}` : cell.check_in_at ? 'Not checked out' : null,
                                            cell.worked_minutes ? `Worked ${hoursMinutes(cell.worked_minutes)}` : null,
                                            cell.late_minutes ? `Came ${hoursMinutes(cell.late_minutes)} late` : null,
                                        ]
                                            .filter(Boolean)
                                            .join('\n');

                                        return (
                                            <td key={cell.date} className={cn('border-b border-border p-0.5 text-center group-hover:bg-muted/30', cell.date === today && 'bg-primary/5')} title={title}>
                                                {meta ? (
                                                    <Link
                                                        href={`/attendance/people/${row.user.id}?month=${month}`}
                                                        aria-label={title.replace(/\n/g, ', ')}
                                                        className={cn('inline-flex h-7 w-full min-w-7 items-center justify-center rounded text-[10px] font-bold transition-shadow hover:ring-2 hover:ring-primary/40', meta.cell)}
                                                    >
                                                        {meta.code}
                                                    </Link>
                                                ) : (
                                                    <span className="inline-flex h-7 w-full items-center justify-center text-muted-foreground/40">·</span>
                                                )}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                        {rows.length > 1 && (
                            <tfoot>
                                <tr>
                                    <td className="sticky left-0 z-10 bg-muted/60 px-4 py-2 text-left text-xs font-semibold">Whole team</td>
                                    {summary.map((h) => (
                                        <td key={h.key} className={cn('border-l border-border bg-muted/60 px-2 text-center text-sm font-bold', h.tone)}>
                                            {sum(h.key)}
                                        </td>
                                    ))}
                                    <td className="whitespace-nowrap border-l border-border bg-muted/60 px-2 text-center text-sm font-semibold">{hoursMinutes(sum('worked_minutes'))}</td>
                                    <td colSpan={dates.length} className="border-l border-border bg-muted/40" />
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </Card>
        </div>
    );
}

function longDate(iso: string): string {
    return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${iso}T00:00:00`));
}

AttendanceRegister.layout = adminLayout;
