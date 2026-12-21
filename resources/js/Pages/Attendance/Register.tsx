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
    const today = new Date().toISOString().slice(0, 10);

    return (
        <div className="space-y-6">
            <Head title="Attendance register" />

            <PageHeader
                title="Attendance register"
                subtitle="Everybody's month at a glance. Hover a cell for times; click a name for the detail."
                actions={
                    can('attendance.export') && (
                        <Button variant="outline" asChild>
                            <a href={`/attendance/register/export?month=${month}`}>
                                <Download />
                                Export CSV
                            </a>
                        </Button>
                    )
                }
            />

            <Card>
                <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                    <MonthSwitcher month={month} href={(m) => `/attendance/register?month=${m}`} />
                    <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                        {STATUSES.map((status) => (
                            <span key={status} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                <span className={cn('inline-flex h-5 min-w-6 items-center justify-center rounded px-1 text-[10px] font-bold', STATUS_META[status].cell)}>
                                    {STATUS_META[status].code}
                                </span>
                                {STATUS_META[status].label}
                            </span>
                        ))}
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full border-separate border-spacing-0 text-xs">
                        <thead>
                            <tr>
                                <th className="sticky left-0 z-10 min-w-48 border-b border-border bg-card px-4 py-2 text-left font-semibold">
                                    Person
                                </th>
                                {dates.map((d) => (
                                    <th
                                        key={d.date}
                                        className={cn(
                                            'min-w-9 border-b border-border px-0.5 py-2 text-center font-medium text-muted-foreground',
                                            d.date === today && 'text-primary',
                                        )}
                                    >
                                        <span className="block text-[10px] uppercase">{d.weekday.slice(0, 2)}</span>
                                        <span className="block text-sm font-semibold text-foreground">{d.day}</span>
                                    </th>
                                ))}
                                {['P', 'L', 'HD', 'A', 'LV', 'Hours'].map((h) => (
                                    <th key={h} className="min-w-12 border-b border-l border-border bg-muted/40 px-2 py-2 text-center font-semibold">
                                        {h}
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
                                    {row.cells.map((cell) => {
                                        const meta = cell.status ? STATUS_META[cell.status] : null;
                                        const title = [
                                            cell.date,
                                            cell.holiday ?? meta?.label,
                                            cell.check_in_at && `In ${time(cell.check_in_at)}`,
                                            cell.check_out_at && `Out ${time(cell.check_out_at)}`,
                                            cell.worked_minutes ? `Worked ${hoursMinutes(cell.worked_minutes)}` : null,
                                            cell.late_minutes ? `${cell.late_minutes} min late` : null,
                                        ]
                                            .filter(Boolean)
                                            .join(' · ');

                                        return (
                                            <td key={cell.date} className="border-b border-border p-0.5 text-center group-hover:bg-muted/30" title={title}>
                                                {meta ? (
                                                    <span className={cn('inline-flex h-7 w-full min-w-7 items-center justify-center rounded text-[10px] font-bold', meta.cell)}>
                                                        {meta.code}
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex h-7 w-full items-center justify-center text-muted-foreground/40">·</span>
                                                )}
                                            </td>
                                        );
                                    })}
                                    {[
                                        [row.totals.present, 'text-success'],
                                        [row.totals.late, 'text-warning'],
                                        [row.totals.half_day, 'text-info'],
                                        [row.totals.absent, 'text-destructive'],
                                        [row.totals.on_leave, 'text-primary'],
                                    ].map(([value, tone], index) => (
                                        <td key={index} className={cn('border-b border-l border-border bg-muted/20 px-2 text-center text-sm font-bold', tone as string)}>
                                            {value}
                                        </td>
                                    ))}
                                    <td className="border-b border-l border-border bg-muted/20 px-2 text-center text-sm font-semibold">
                                        {Math.round((row.totals.worked_minutes ?? 0) / 6) / 10}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
        </div>
    );
}

AttendanceRegister.layout = adminLayout;
