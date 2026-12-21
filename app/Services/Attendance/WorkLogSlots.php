<?php

namespace App\Services\Attendance;

use App\Models\AttendanceDay;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * The hourly slots of a working day, counted from check-in.
 *
 * Checked in at 09:07 with a 60-minute interval: slot 1 is 09:07–10:07, slot 2
 * is 10:07–11:07, and so on. A slot is "due" once its end has passed. At
 * check-out, whatever is left after the last full slot is the final slot, and
 * its log is written on the check-out form.
 *
 * The interval is the one stored on the day at check-in, so changing the
 * setting at lunchtime does not reshuffle a morning that is already logged.
 */
final class WorkLogSlots
{
    /** Below this, the part-hour at check-out needs no log of its own. */
    public const FINAL_SLOT_MIN_MINUTES = 5;

    public static function interval(AttendanceDay $day): int
    {
        return max(1, (int) ($day->log_interval_minutes ?: 60));
    }

    /** How many full slots have ended by $at (or by check-out). */
    public static function dueCount(AttendanceDay $day, ?CarbonInterface $at = null): int
    {
        if ($day->check_in_at === null) {
            return 0;
        }

        $end = $day->check_out_at ?? $at ?? now();

        if ($end->lessThanOrEqualTo($day->check_in_at)) {
            return 0;
        }

        $minutes = (int) floor(($end->getTimestamp() - $day->check_in_at->getTimestamp()) / 60);

        return intdiv($minutes, self::interval($day));
    }

    /**
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function period(AttendanceDay $day, int $slot): array
    {
        $interval = self::interval($day);
        $start = Carbon::instance($day->check_in_at)->addMinutes(($slot - 1) * $interval);

        return [$start, $start->copy()->addMinutes($interval)];
    }

    /**
     * Slots that have ended and have no log.
     *
     * @param  list<int>|null  $logged  slot numbers already logged; read from the day when omitted
     * @return list<int>
     */
    public static function missing(AttendanceDay $day, ?CarbonInterface $at = null, ?array $logged = null): array
    {
        $due = self::dueCount($day, $at);

        if ($due === 0) {
            return [];
        }

        $logged ??= $day->workLogs()->pluck('slot')->map(fn ($slot) => (int) $slot)->all();

        return array_values(array_diff(range(1, $due), $logged));
    }

    /** When the next log falls due, or null when the day is not open. */
    public static function nextDueAt(AttendanceDay $day, ?CarbonInterface $at = null): ?Carbon
    {
        if (! $day->isOpen()) {
            return null;
        }

        return self::period($day, self::dueCount($day, $at) + 1)[1];
    }

    /**
     * The part-slot between the last full slot and check-out.
     *
     * @return array{slot: int, start: Carbon, end: Carbon, minutes: int}
     */
    public static function finalSlot(AttendanceDay $day, CarbonInterface $at): array
    {
        $slot = self::dueCount($day, $at) + 1;
        $start = self::period($day, $slot)[0];
        $end = Carbon::instance($at);

        return [
            'slot' => $slot,
            'start' => $start,
            'end' => $end,
            'minutes' => max(0, (int) floor(($end->getTimestamp() - $start->getTimestamp()) / 60)),
        ];
    }
}
