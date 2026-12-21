<?php

namespace App\Console\Commands;

use App\Jobs\GeocodeLocation;
use App\Models\AttendanceDay;
use App\Models\WorkLog;
use App\Services\Attendance\Geocoder;
use App\Services\Attendance\WorkLogSlots;
use App\Support\Notifier;
use App\Support\Settings;
use Illuminate\Console\Command;

/**
 * The hourly "what did you do?" reminder.
 *
 * Runs every minute. For each person checked in, it sends one bell notification
 * when a slot ends without a log — exactly one per slot, because the day
 * remembers the last slot it reminded about. The browser shows its own popup at
 * the same moment from the time it already knows (see AttendanceWatcher.tsx);
 * this is what reaches somebody whose tab was closed.
 *
 * Once somebody has missed enough slots in a day, Admin hears about it — once
 * per person per day, not once per missed hour.
 *
 * It also retries street addresses that could not be looked up first time.
 */
class AttendanceRemindersCommand extends Command
{
    protected $signature = 'tcc:attendance-reminders';

    protected $description = 'Remind people who are checked in to log their work, and alert Admin to missed logs';

    public function handle(Geocoder $geocoder): int
    {
        $threshold = Settings::int('attendance.missed_logs_alert');
        $reminded = 0;
        $alerts = 0;

        $days = AttendanceDay::query()
            ->open()
            ->whereDate('date', today()->toDateString())
            ->with(['user', 'workLogs:id,attendance_day_id,slot'])
            ->get();

        foreach ($days as $day) {
            $due = WorkLogSlots::dueCount($day, now());
            $logged = $day->workLogs->pluck('slot')->map(fn ($s) => (int) $s)->all();
            $updates = [];

            if ($due > $day->last_reminded_slot) {
                if (! in_array($due, $logged, true)) {
                    [$start, $end] = WorkLogSlots::period($day, $due);

                    Notifier::send(
                        [$day->user],
                        'worklog',
                        'Time to log your work',
                        'What did you do between '.$start->format('g:i').' and '.$end->format('g:i a').'?',
                        '/attendance?log='.$due,
                    );
                    $reminded++;
                }

                $updates['last_reminded_slot'] = $due;
            }

            $missing = count(WorkLogSlots::missing($day, now(), $logged));

            if (! $day->missed_alert_sent && $missing >= $threshold) {
                Notifier::toPermission(
                    'attendance.manage',
                    'worklog_missed',
                    "{$day->user->name} has missed {$missing} work logs today",
                    'Checked in at '.$day->check_in_at->format('g:i a').'.',
                    '/attendance/people/'.$day->user_id,
                );
                $updates['missed_alert_sent'] = true;
                $alerts++;
            }

            if ($updates !== []) {
                // Bookkeeping, not a change anybody made: kept out of the audit log.
                $day->forceFill($updates)->saveQuietly();
            }
        }

        $this->retryAddresses($geocoder);

        $this->info("Reminded {$reminded}, alerted Admin about {$alerts}.");

        return self::SUCCESS;
    }

    /** A handful a minute, oldest first, to stay well inside the geocoder's limits. */
    private function retryAddresses(Geocoder $geocoder): void
    {
        if (! $geocoder->enabled()) {
            return;
        }

        $since = now()->subDays(2);

        foreach (['check_in_', 'check_out_'] as $prefix) {
            AttendanceDay::query()
                ->whereNotNull("{$prefix}lat")
                ->whereNull("{$prefix}address")
                ->where('updated_at', '>=', $since)
                ->orderBy('id')
                ->limit(3)
                ->pluck('id')
                ->each(fn (int $id) => GeocodeLocation::dispatchSync(AttendanceDay::class, $id, $prefix));
        }

        WorkLog::query()
            ->whereNotNull('lat')
            ->whereNull('address')
            ->where('created_at', '>=', $since)
            ->orderBy('id')
            ->limit(3)
            ->pluck('id')
            ->each(fn (int $id) => GeocodeLocation::dispatchSync(WorkLog::class, $id));
    }
}
