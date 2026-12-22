<?php

namespace App\Console\Commands;

use App\Models\AttendanceDay;
use App\Models\User;
use App\Models\WorkLog;
use App\Services\Attendance\AttendanceCalculator;
use App\Support\Notifier;
use App\Support\Settings;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;

/**
 * The end of the day.
 *
 * Gives everybody who is expected at work (holds `attendance.mark`) a row for
 * the day — absent, on leave, a holiday or a week-off — so the register has no
 * gaps and "absent" is a recorded fact rather than an inference.
 *
 * Anybody still checked in is checked out at the end of their shift, or at the
 * end of their last log if that was later, and told so: the right fix for a
 * forgotten check-out is a correction request with the real time.
 *
 * Also closes any earlier day that was left open, in case a night was missed.
 */
class AttendanceCloseCommand extends Command
{
    protected $signature = 'tcc:attendance-close {--date= : The day to close (Y-m-d), today by default}';

    protected $description = 'Close the day: check out anyone still in, and mark absences';

    public function handle(AttendanceCalculator $calculator): int
    {
        $date = $this->option('date') ? Carbon::parse((string) $this->option('date'))->startOfDay() : today();
        $closed = 0;
        $marked = 0;

        // Anything still open on or before this date.
        $open = AttendanceDay::query()
            ->open()
            ->whereDate('date', '<=', $date->toDateString())
            ->with(['user', 'workLogs'])
            ->get();

        foreach ($open as $day) {
            $endOfDay = Carbon::parse($day->date->toDateString())->endOfDay()->startOfMinute();
            $shiftEnd = $day->shiftEndAt() ?? $endOfDay;
            $lastLog = $day->workLogs->max('period_end');
            $out = $shiftEnd->copy();

            if ($lastLog && Carbon::parse($lastLog)->greaterThan($out)) {
                $out = Carbon::parse($lastLog);
            }

            if ($out->lessThan($day->check_in_at)) {
                $out = $day->check_in_at->copy();
            }

            $out = $out->min($endOfDay);

            $day->fill(['check_out_at' => $out, 'auto_closed' => true]);
            $calculator->apply($day)->save();
            $closed++;

            Notifier::send(
                [$day->user],
                'attendance',
                'You were checked out automatically',
                'You did not check out on '.$day->date->format('j M').', so the day was closed at '.$out->format('g:i a').'. If that is wrong, request a correction.',
                '/attendance',
            );
        }

        $expected = User::query()->active()->get()->filter(fn (User $user) => $user->can('attendance.mark'));

        foreach ($expected as $user) {
            if ($user->created_at && $user->created_at->toDateString() > $date->toDateString()) {
                continue;
            }

            $exists = AttendanceDay::query()
                ->where('user_id', $user->id)
                ->whereDate('date', $date->toDateString())
                ->exists();

            if ($exists) {
                continue;
            }

            $day = new AttendanceDay(['user_id' => $user->id, 'date' => $date->toDateString()]);
            $day->setRelation('user', $user);
            $calculator->snapshotShift($day, $user);
            $calculator->apply($day)->save();
            $marked++;
        }

        $pruned = $this->prunePhotos();

        $this->info("Closed {$closed} open day(s), recorded {$marked} day(s) without a check-in, removed {$pruned} old photo(s).");

        return self::SUCCESS;
    }

    /**
     * Delete work-log photos past the retention setting.
     *
     * Photos are the bulk of attendance's disk use — a few hundred kilobytes
     * each, several a day per person — on a host with a fixed quota. The log,
     * its time and its position stay; only the picture goes.
     */
    private function prunePhotos(): int
    {
        $cutoff = now()->subDays(Settings::int('attendance.photo_retention_days'));
        $pruned = 0;

        WorkLog::query()
            ->whereNotNull('photo_path')
            ->where('logged_at', '<', $cutoff)
            ->orderBy('id')
            ->chunkById(200, function ($logs) use (&$pruned) {
                foreach ($logs as $log) {
                    Storage::disk('workfiles')->delete($log->photo_path);
                    $log->forceFill(['photo_path' => null])->saveQuietly();
                    $pruned++;
                }
            });

        return $pruned;
    }
}
