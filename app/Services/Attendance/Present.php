<?php

namespace App\Services\Attendance;

use App\Models\AttendanceDay;
use App\Models\Shift;
use App\Models\User;
use App\Models\WorkLog;
use App\Support\Settings;
use Illuminate\Database\Eloquent\Model;

/**
 * Attendance records as the pages receive them.
 *
 * One shape for a day, a log and a position wherever they appear — the
 * employee's own page, the live board and Admin's month view all read the same
 * keys, so one React component can draw a location everywhere.
 */
final class Present
{
    public const STATUS_LABELS = [
        'present' => 'Present',
        'late' => 'Late',
        'half_day' => 'Half day',
        'absent' => 'Absent',
        'on_leave' => 'On leave',
        'holiday' => 'Holiday',
        'week_off' => 'Week off',
    ];

    public const STATUS_CODES = [
        'present' => 'P',
        'late' => 'L',
        'half_day' => 'HD',
        'absent' => 'A',
        'on_leave' => 'LV',
        'holiday' => 'H',
        'week_off' => 'WO',
    ];

    /**
     * @return array{lat: float, lng: float, accuracy: int|null, address: string|null, approximate: bool, ip: string|null, device: string|null}|null
     */
    public static function location(Model $record, string $prefix = ''): ?array
    {
        $lat = $record->getAttribute("{$prefix}lat");
        $lng = $record->getAttribute("{$prefix}lng");

        if ($lat === null || $lng === null) {
            return null;
        }

        $accuracy = $record->getAttribute("{$prefix}accuracy");

        return [
            'lat' => (float) $lat,
            'lng' => (float) $lng,
            'accuracy' => $accuracy !== null ? (int) $accuracy : null,
            'address' => $record->getAttribute("{$prefix}address"),
            // Where the browser sends the place name it finds, while none is stored.
            'fill_url' => $record->getAttribute("{$prefix}address") === null && $record->getKey()
                ? '/attendance/places/'.($record instanceof WorkLog ? 'log' : 'day').'/'.$record->getKey().'/'.match ($prefix) {
                    'check_in_' => 'in', 'check_out_' => 'out', default => 'log',
                }
                : null,
            'approximate' => $accuracy !== null && (int) $accuracy > Settings::int('attendance.low_accuracy_meters'),
            'ip' => $record->getAttribute("{$prefix}ip"),
            'device' => $record->getAttribute("{$prefix}device"),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function log(WorkLog $log): array
    {
        return [
            'id' => $log->id,
            'slot' => $log->slot,
            'period_start' => $log->period_start?->toIso8601String(),
            'period_end' => $log->period_end?->toIso8601String(),
            'summary' => $log->summary,
            'photo_url' => $log->photo_path ? '/attendance/logs/'.$log->id.'/photo' : null,
            'logged_at' => $log->logged_at?->toIso8601String(),
            'is_late' => $log->is_late,
            'location' => self::location($log),
            'edited' => $log->edited_by !== null,
            'editor' => $log->relationLoaded('editor') ? $log->editor?->name : null,
        ];
    }

    /**
     * @param  bool  $withLogs  include the work logs (they must be loaded)
     * @return array<string, mixed>
     */
    public static function day(AttendanceDay $day, bool $withLogs = false): array
    {
        $data = [
            'id' => $day->id,
            'date' => $day->date?->toDateString(),
            'status' => $day->status,
            'status_label' => self::STATUS_LABELS[$day->status] ?? $day->status,
            'status_locked' => $day->status_locked,
            'shift_start' => $day->shift_start ? substr((string) $day->shift_start, 0, 5) : null,
            'shift_end' => $day->shift_end ? substr((string) $day->shift_end, 0, 5) : null,
            'check_in_at' => $day->check_in_at?->toIso8601String(),
            'check_out_at' => $day->check_out_at?->toIso8601String(),
            'check_in' => self::location($day, 'check_in_'),
            'check_out' => self::location($day, 'check_out_'),
            'late_minutes' => $day->late_minutes,
            'early_leave_minutes' => $day->early_leave_minutes,
            'worked_minutes' => $day->isOpen()
                ? max(0, (int) floor((now()->getTimestamp() - $day->check_in_at->getTimestamp()) / 60))
                : $day->worked_minutes,
            'overtime_minutes' => $day->overtime_minutes,
            'auto_closed' => $day->auto_closed,
            'admin_note' => $day->admin_note,
            'is_open' => $day->isOpen(),
            'interval' => WorkLogSlots::interval($day),
        ];

        if ($withLogs) {
            $logs = $day->workLogs;
            $data['logs'] = $logs->map(fn (WorkLog $log) => self::log($log))->values()->all();
            $data['missing'] = self::missing($day, $logs->pluck('slot')->map(fn ($s) => (int) $s)->all());
        }

        return $data;
    }

    /**
     * @param  list<int>  $logged
     * @return list<array{slot: int, start: string, end: string}>
     */
    public static function missing(AttendanceDay $day, array $logged): array
    {
        return array_map(function (int $slot) use ($day) {
            [$start, $end] = WorkLogSlots::period($day, $slot);

            return ['slot' => $slot, 'start' => $start->toIso8601String(), 'end' => $end->toIso8601String()];
        }, WorkLogSlots::missing($day, now(), $logged));
    }

    /**
     * Why a day has the status it has, in one plain sentence for Admin and the
     * employee: what was worked against what the day needed.
     */
    public static function reason(AttendanceDay $day, Shift $shift, ?string $holiday = null): string
    {
        $worked = (int) $day->worked_minutes;
        $full = (int) $shift->full_day_minutes;
        $half = (int) $shift->half_day_minutes;
        $start = $day->shiftStartAt();
        $lateAfter = $start?->copy()->addMinutes((int) $day->grace_minutes);
        $in = $day->check_in_at?->format('g:i a');

        if ($day->status_locked) {
            return 'Status set by Admin by hand, so it is not worked out from the times.';
        }

        if ($day->isOpen() && $day->date?->isBefore(today())) {
            return "Checked in at {$in} and never checked out. Set the check-out time to settle this day.";
        }

        if ($day->isOpen()) {
            return "Checked in at {$in} and still working. The final status is decided at check-out.";
        }

        $extra = $worked > 0 ? ' Worked '.self::duration($worked).', counted as overtime.' : '';

        return match ($day->status) {
            'holiday' => 'Company holiday'.($holiday ? " ({$holiday})" : '').'.'.$extra,
            'week_off' => 'Weekly day off.'.$extra,
            'on_leave' => 'On approved leave for the whole day.',
            'absent' => $day->check_in_at === null
                ? 'Did not check in on a working day.'
                : 'Worked only '.self::duration($worked).'. Less than '.self::duration($half).' in a day counts as absent.',
            'half_day' => $day->leave_request_id
                ? 'Half-day leave, and worked '.self::duration($worked).'.'
                : 'Worked '.self::duration($worked).'. A full day needs '.self::duration($full).'; between '.self::duration($half).' and that is a half day.',
            'late' => 'Checked in at '.$in.', '.self::duration((int) $day->late_minutes).' after the '.$start?->format('g:i a').' start'
                .($lateAfter ? ' (late counts from '.$lateAfter->format('g:i a').')' : '').'. Worked '.self::duration($worked).'.',
            'present' => 'On time and worked '.self::duration($worked).($full ? ' — a full day is '.self::duration($full).'.' : '.'),
            default => '',
        };
    }

    /** "2h 13m", "45 min", "8h". */
    public static function duration(int $minutes): string
    {
        $minutes = max(0, $minutes);
        $h = intdiv($minutes, 60);
        $m = $minutes % 60;

        if ($h === 0) {
            return "{$m} min";
        }

        return $m === 0 ? "{$h}h" : "{$h}h {$m}m";
    }

    /**
     * Somebody's regular working time, as Admin sees and edits it.
     *
     * @return array<string, mixed>
     */
    public static function hours(User $user): array
    {
        $shift = Shift::forUser($user);

        return [
            'shift_id' => $user->shift_id,
            'shift_name' => $shift->name,
            'own' => $user->hasOwnHours(),
            'start' => substr((string) $shift->start_time, 0, 5),
            'end' => substr((string) $shift->end_time, 0, 5),
            'week_offs' => array_values(array_map('intval', $shift->week_offs ?? [])),
            'grace_minutes' => (int) $shift->grace_minutes,
            'full_day_minutes' => (int) $shift->full_day_minutes,
            'half_day_minutes' => (int) $shift->half_day_minutes,
        ];
    }

    /**
     * What every page needs to draw the check-in chip and run the reminder.
     *
     * @return array<string, mixed>|null
     */
    public static function state(?User $user): ?array
    {
        if ($user === null || ! $user->can('attendance.mark')) {
            return null;
        }

        $day = AttendanceDay::query()
            ->with('workLogs')
            ->where('user_id', $user->id)
            ->whereDate('date', today()->toDateString())
            ->first();

        if ($day === null || $day->check_in_at === null) {
            return [
                'status' => 'out',
                'day' => $day ? self::day($day) : null,
                'next_log_due_at' => null,
                'missing' => [],
                'current' => null,
                'final' => null,
            ];
        }

        $logged = $day->workLogs->pluck('slot')->map(fn ($s) => (int) $s)->all();
        $final = $day->isOpen() ? WorkLogSlots::finalSlot($day, now()) : null;

        return [
            'status' => $day->isOpen() ? 'in' : 'done',
            'day' => self::day($day),
            'next_log_due_at' => WorkLogSlots::nextDueAt($day, now())?->toIso8601String(),
            'missing' => self::missing($day, $logged),
            'current' => $day->isOpen() ? (function () use ($day) {
                $slot = WorkLogSlots::dueCount($day, now()) + 1;
                [$start, $end] = WorkLogSlots::period($day, $slot);

                return [
                    'slot' => $slot,
                    'start' => $start->toIso8601String(),
                    'end' => $end->toIso8601String(),
                    'updates' => $day->workLogs->where('slot', $slot)->count(),
                ];
            })() : null,
            'final' => $final ? [
                'slot' => $final['slot'],
                'start' => $final['start']->toIso8601String(),
                'minutes' => $final['minutes'],
                'required' => $final['minutes'] >= WorkLogSlots::FINAL_SLOT_MIN_MINUTES,
            ] : null,
        ];
    }
}
