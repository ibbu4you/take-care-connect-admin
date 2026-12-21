<?php

namespace App\Services\Attendance;

use App\Models\AttendanceDay;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\Shift;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * What a day counted as, and the minutes behind it.
 *
 * The rules, in the order they are checked:
 *
 *   1. A holiday or a week-off is that, whatever happened. Time worked on it is
 *      overtime.
 *   2. Approved full-day leave is on_leave. Half-day leave halves what the rest
 *      of the day needs.
 *   3. No check-in is absent. Worked less than the shift's half-day minutes is
 *      absent; less than its full-day minutes is a half day; otherwise present,
 *      or late when the check-in came after start plus grace.
 *
 * A status Admin set by hand (`status_locked`) is left alone; the minutes are
 * still recalculated so the register's totals stay true.
 */
final class AttendanceCalculator
{
    /** Copy the person's shift onto the day, so later edits to the shift do not rewrite it. */
    public function snapshotShift(AttendanceDay $day, User $user): void
    {
        $shift = Shift::forUser($user);

        $day->fill([
            'shift_id' => $shift->exists ? $shift->id : null,
            'shift_start' => $shift->start_time,
            'shift_end' => $shift->end_time,
            'grace_minutes' => (int) $shift->grace_minutes,
        ]);
    }

    public function apply(AttendanceDay $day): AttendanceDay
    {
        $user = $day->user ?? User::query()->findOrFail($day->user_id);
        $shift = ($day->shift_id ? Shift::query()->find($day->shift_id) : null) ?? Shift::forUser($user);

        if ($day->shift_start === null) {
            $this->snapshotShift($day, $user);
        }

        $date = Carbon::parse($day->date);
        $holiday = Holiday::query()->whereDate('date', $date->toDateString())->exists();
        $weekOff = $shift->isWeekOff($date);
        $leave = $this->leaveOn($user, $date);

        $start = $day->shiftStartAt();
        $end = $day->shiftEndAt();
        $shiftLength = $start && $end ? max(0, $this->minutes($start, $end)) : $shift->lengthMinutes();

        $worked = $day->check_in_at && $day->check_out_at ? max(0, $this->minutes($day->check_in_at, $day->check_out_at)) : 0;

        $late = 0;
        if ($day->check_in_at && $start && ! $holiday && ! $weekOff) {
            $graceEnd = $start->copy()->addMinutes((int) $day->grace_minutes);
            $late = $day->check_in_at->greaterThan($graceEnd) ? $this->minutes($start, $day->check_in_at) : 0;
        }

        $early = 0;
        if ($day->check_out_at && $end && ! $holiday && ! $weekOff && $day->check_out_at->lessThan($end)) {
            $early = $this->minutes($day->check_out_at, $end);
        }

        $overtime = ($holiday || $weekOff) ? $worked : max(0, $worked - $shiftLength);

        $day->fill([
            'late_minutes' => $late,
            'early_leave_minutes' => $early,
            'worked_minutes' => $worked,
            'overtime_minutes' => $overtime,
            'leave_request_id' => $leave?->id,
        ]);

        if (! $day->status_locked) {
            $day->status = $this->status($day, $shift, $holiday, $weekOff, $leave, $worked, $late);
        }

        return $day;
    }

    private function status(
        AttendanceDay $day,
        Shift $shift,
        bool $holiday,
        bool $weekOff,
        ?LeaveRequest $leave,
        int $worked,
        int $late,
    ): string {
        if ($holiday) {
            return 'holiday';
        }

        if ($weekOff) {
            return 'week_off';
        }

        if ($leave && ! $leave->isHalfDay()) {
            return 'on_leave';
        }

        if ($day->check_in_at === null) {
            return 'absent';
        }

        // Still at work: say how the day started; the final word comes at check-out.
        if ($day->check_out_at === null) {
            return $late > 0 ? 'late' : 'present';
        }

        $half = (int) $shift->half_day_minutes;
        $full = $leave ? $half : (int) $shift->full_day_minutes;

        if ($worked >= $full) {
            return $late > 0 ? 'late' : 'present';
        }

        if ($leave) {
            return 'half_day';
        }

        return $worked >= $half ? 'half_day' : 'absent';
    }

    private function leaveOn(User $user, CarbonInterface $date): ?LeaveRequest
    {
        return LeaveRequest::query()
            ->approved()
            ->where('user_id', $user->id)
            ->overlapping($date->toDateString(), $date->toDateString())
            ->orderByRaw("case when half_day = 'none' then 0 else 1 end")
            ->first();
    }

    private function minutes(CarbonInterface $from, CarbonInterface $to): int
    {
        return (int) floor(($to->getTimestamp() - $from->getTimestamp()) / 60);
    }
}
