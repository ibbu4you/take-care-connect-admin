/*
 | Attendance: the shapes the server sends, and how each status looks.
 |
 | One status table for the whole module, so "late" is the same amber on the
 | employee's calendar, the live board and the register.
 */

export type AttendanceStatus = 'present' | 'late' | 'half_day' | 'absent' | 'on_leave' | 'holiday' | 'week_off';

export interface GeoPoint {
    lat: number;
    lng: number;
    accuracy: number | null;
    address: string | null;
    /** Where to send a place name found in the browser, while none is stored. */
    fill_url?: string | null;
    approximate: boolean;
    ip?: string | null;
    device?: string | null;
}

export interface WorkLogRow {
    id: number;
    slot: number;
    period_start: string;
    period_end: string;
    summary: string;
    photo_url: string | null;
    logged_at: string;
    is_late: boolean;
    location: GeoPoint | null;
    edited: boolean;
    editor: string | null;
}

export interface MissingSlot {
    slot: number;
    start: string;
    end: string;
}

export interface AttendanceDayRow {
    id: number | null;
    date: string;
    status: AttendanceStatus | null;
    status_label: string | null;
    status_locked?: boolean;
    holiday?: string | null;
    shift_start?: string | null;
    shift_end?: string | null;
    check_in_at?: string | null;
    check_out_at?: string | null;
    check_in?: GeoPoint | null;
    check_out?: GeoPoint | null;
    late_minutes?: number;
    early_leave_minutes?: number;
    worked_minutes?: number;
    overtime_minutes?: number;
    auto_closed?: boolean;
    admin_note?: string | null;
    /** Why the day has its status, in a sentence. */
    reason?: string | null;
    is_open?: boolean;
    interval?: number;
    logs?: WorkLogRow[] | null;
    missing?: MissingSlot[];
}

/** Shared on every page as `attendance` — see Present::state(). */
export interface AttendanceState {
    status: 'out' | 'in' | 'done';
    day: AttendanceDayRow | null;
    next_log_due_at: string | null;
    missing: MissingSlot[];
    /** The hour under way: posting an update now goes into it. */
    current: { slot: number; start: string; end: string; updates: number } | null;
    final: { slot: number; start: string; minutes: number; required: boolean } | null;
}

export const STATUS_META: Record<
    AttendanceStatus,
    { label: string; code: string; chip: string; cell: string; dot: string }
> = {
    present: {
        label: 'Present',
        code: 'P',
        chip: 'bg-success/10 text-success',
        cell: 'bg-success/15 text-success',
        dot: 'bg-success',
    },
    late: {
        label: 'Late',
        code: 'L',
        chip: 'bg-warning/10 text-warning',
        cell: 'bg-warning/15 text-warning',
        dot: 'bg-warning',
    },
    half_day: {
        label: 'Half day',
        code: 'HD',
        chip: 'bg-info/10 text-info',
        cell: 'bg-info/15 text-info',
        dot: 'bg-info',
    },
    absent: {
        label: 'Absent',
        code: 'A',
        chip: 'bg-destructive/10 text-destructive',
        cell: 'bg-destructive/15 text-destructive',
        dot: 'bg-destructive',
    },
    on_leave: {
        label: 'On leave',
        code: 'LV',
        chip: 'bg-primary/10 text-primary',
        cell: 'bg-primary/15 text-primary',
        dot: 'bg-primary',
    },
    holiday: {
        label: 'Holiday',
        code: 'H',
        chip: 'bg-muted text-muted-foreground',
        cell: 'bg-muted text-muted-foreground',
        dot: 'bg-muted-foreground/60',
    },
    week_off: {
        label: 'Week off',
        code: 'WO',
        chip: 'bg-muted text-muted-foreground',
        cell: 'bg-muted/60 text-muted-foreground',
        dot: 'bg-muted-foreground/40',
    },
};

export const STATUSES = Object.keys(STATUS_META) as AttendanceStatus[];

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "7h 32m", or "45 min" under an hour, from minutes. */
export function hoursMinutes(minutes: number | null | undefined): string {
    const total = Math.max(0, Math.round(Number(minutes ?? 0)));
    const h = Math.floor(total / 60);
    const m = total % 60;

    if (h === 0) return `${m} min`;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function mapsUrl(point: Pick<GeoPoint, 'lat' | 'lng'>): string {
    return `https://www.google.com/maps?q=${point.lat},${point.lng}`;
}

/** "09:30" from an ISO moment, for a time input. */
export function timeInput(value: string | null | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Months either side of `month` ("2026-12"), for a month switcher. */
export function shiftMonth(month: string, by: number): string {
    const [y, m] = month.split('-').map(Number);
    const date = new Date(y, m - 1 + by, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}
