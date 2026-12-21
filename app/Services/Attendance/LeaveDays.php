<?php

namespace App\Services\Attendance;

use App\Models\Holiday;
use App\Models\LeaveAllocation;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Shift;
use App\Models\User;
use Carbon\CarbonPeriod;
use Illuminate\Support\Carbon;

/**
 * Counting leave: how many working days a request takes, and what is left.
 *
 * Holidays and the person's week-offs inside a request are not leave — a week
 * off Monday to Sunday is six days for somebody who has Sundays off, not seven.
 */
final class LeaveDays
{
    public static function count(User $user, string $from, string $to, string $half = 'none'): float
    {
        if ($half !== 'none') {
            return self::isWorkingDay($user, Carbon::parse($from)) ? 0.5 : 0.0;
        }

        $shift = Shift::forUser($user);
        $holidays = Holiday::query()
            ->whereBetween('date', [$from, $to])
            ->pluck('date')
            ->map(fn ($date) => Carbon::parse($date)->toDateString())
            ->all();

        $days = 0;

        foreach (CarbonPeriod::create($from, $to) as $date) {
            if (! $shift->isWeekOff($date) && ! in_array($date->toDateString(), $holidays, true)) {
                $days++;
            }
        }

        return (float) $days;
    }

    public static function isWorkingDay(User $user, Carbon $date): bool
    {
        return ! Shift::forUser($user)->isWeekOff($date)
            && ! Holiday::query()->whereDate('date', $date->toDateString())->exists();
    }

    /**
     * Each active leave type with this person's allowance and use for a year.
     *
     * @return list<array{id: int, name: string, code: string, color: string, is_paid: bool, allowed: float|null, used: float, pending: float, remaining: float|null}>
     */
    public static function balances(User $user, int $year): array
    {
        $allocations = LeaveAllocation::query()
            ->where('user_id', $user->id)
            ->where('year', $year)
            ->pluck('days', 'leave_type_id');

        $taken = LeaveRequest::query()
            ->where('user_id', $user->id)
            ->whereIn('status', ['approved', 'pending'])
            ->whereYear('start_date', $year)
            ->get(['leave_type_id', 'status', 'days'])
            ->groupBy('leave_type_id');

        return LeaveType::query()->active()->orderBy('id')->get()->map(function (LeaveType $type) use ($allocations, $taken) {
            $allowed = $allocations->has($type->id) ? (float) $allocations[$type->id] : $type->annual_days;
            $rows = $taken->get($type->id, collect());
            $used = (float) $rows->where('status', 'approved')->sum('days');
            $pending = (float) $rows->where('status', 'pending')->sum('days');

            return [
                'id' => $type->id,
                'name' => $type->name,
                'code' => $type->code,
                'color' => $type->color,
                'is_paid' => $type->is_paid,
                'allowed' => $allowed,
                'used' => $used,
                'pending' => $pending,
                'remaining' => $allowed === null ? null : max(0, $allowed - $used),
            ];
        })->values()->all();
    }

    /** Days still free to request: the allowance less what is approved and pending. */
    public static function available(User $user, LeaveType $type, int $year, ?int $ignoreRequestId = null): ?float
    {
        $allowed = LeaveAllocation::query()
            ->where(['user_id' => $user->id, 'leave_type_id' => $type->id, 'year' => $year])
            ->value('days');
        $allowed = $allowed !== null ? (float) $allowed : $type->annual_days;

        if ($allowed === null) {
            return null;
        }

        $spoken = (float) LeaveRequest::query()
            ->where('user_id', $user->id)
            ->where('leave_type_id', $type->id)
            ->whereIn('status', ['approved', 'pending'])
            ->whereYear('start_date', $year)
            ->when($ignoreRequestId, fn ($q) => $q->whereKeyNot($ignoreRequestId))
            ->sum('days');

        return max(0, $allowed - $spoken);
    }
}
