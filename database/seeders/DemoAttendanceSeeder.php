<?php

namespace Database\Seeders;

use App\Models\AttendanceCorrection;
use App\Models\AttendanceDay;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Models\WorkLog;
use App\Services\Attendance\AttendanceCalculator;
use App\Services\Attendance\LeaveDays;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

/**
 * Two weeks of believable attendance: check-ins around Chennai, hourly logs
 * that sound like each role's day, a late morning here, an absence there, some
 * leave and one forgotten check-out waiting for a correction.
 *
 * Refuses production, and does nothing if attendance already exists.
 */
class DemoAttendanceSeeder extends Seeder
{
    private const OFFICE = [13.0418, 80.2341]; // T. Nagar

    private const PLACES = [
        [13.0418, 80.2341, 'Usman Road, T. Nagar, Chennai, Tamil Nadu 600017, India'],
        [13.0850, 80.2101, 'Anna Nagar 2nd Avenue, Anna Nagar, Chennai, Tamil Nadu 600040, India'],
        [12.9716, 80.2209, 'Velachery Main Road, Velachery, Chennai, Tamil Nadu 600042, India'],
        [13.0067, 80.2206, 'Guindy Industrial Estate, Guindy, Chennai, Tamil Nadu 600032, India'],
        [13.0569, 80.2425, 'Cathedral Road, Gopalapuram, Chennai, Tamil Nadu 600086, India'],
    ];

    private const WORK = [
        'Anchor' => [
            'Prepared questions for the 11 am interview with Sri Lakshmi Textiles.',
            'Conducted the interview at the client\'s store and recorded the Q&A.',
            'Travelled to Anna Nagar for the next shoot.',
            'Wrote up the handover notes and uploaded the recording.',
            'Called tomorrow\'s guest to confirm the time and location.',
        ],
        'Content' => [
            'Rewrote the Kovai Organics handover into a first draft.',
            'Edited two articles for tone and checked the facts with the anchor.',
            'Added FAQs and the meta description for the Ravi Traders story.',
            'Reviewed revisions on three drafts and sent comments.',
            'Published the approved article and pasted the live link back.',
        ],
        'Creative' => [
            'Designed the poster for the Sri Lakshmi feature, two variations.',
            'Cut the 30-second reel from yesterday\'s interview footage.',
            'Colour-corrected and added captions to the reel.',
            'Made the changes the content team asked for on the carousel.',
            'Exported final files and uploaded them to the deliverable.',
        ],
        'Relationship Manager' => [
            'Met the owner of Hotel Saravana Bhavan about the premium package.',
            'Sent the proposal to Ravi Traders and followed up by phone.',
            'Booked two interviews for next week.',
            'Updated the deal notes and moved one deal to negotiation.',
            'Client call to collect the balance payment.',
        ],
        'Telecaller' => [
            'Called 14 leads from the Velachery list, 4 interested.',
            'Booked an interview with Arul Furniture for Friday.',
            'Followed up on yesterday\'s callbacks, 3 reached.',
            'Logged all calls and set next actions for tomorrow.',
            'Cleaned up wrong numbers and duplicates in the lead list.',
        ],
        'Sales Executive' => [
            'Visited two shops in Anna Nagar to pitch the featured package.',
            'Prepared a proposal with a 10% discount for approval.',
            'Called 9 warm leads and set 2 meetings.',
            'Closed the deal with Kumar Electricals.',
            'Updated the pipeline and wrote follow-up notes.',
        ],
        'Sales Manager' => [
            'Reviewed the team pipeline and reassigned 12 leads.',
            'Approved two proposals and sent one back for a smaller discount.',
            'One-to-one with the sales executive on targets.',
            'Joined a client meeting to close the hotel deal.',
            'Prepared the weekly sales summary.',
        ],
    ];

    public function run(AttendanceCalculator $calculator): void
    {
        if (app()->environment('production')) {
            $this->command?->error(static::class.' will not run in production — it creates demo data.');

            return;
        }

        if (AttendanceDay::query()->exists()) {
            $this->command?->line('Attendance already has data; demo attendance skipped.');

            return;
        }

        mt_srand(42);

        $year = now()->year;
        foreach ([
            ["{$year}-01-15", 'Pongal'],
            ["{$year}-01-26", 'Republic Day'],
            ["{$year}-08-15", 'Independence Day'],
            ["{$year}-10-02", 'Gandhi Jayanti'],
            ["{$year}-12-25", 'Christmas'],
            [($year + 1).'-01-15', 'Pongal'],
            [($year + 1).'-01-26', 'Republic Day'],
        ] as [$date, $name]) {
            Holiday::query()->firstOrCreate(['date' => $date], ['name' => $name]);
        }

        $staff = User::query()->active()->get()->filter(fn (User $u) => $u->can('attendance.mark'))->values();
        $casual = LeaveType::query()->where('code', 'CL')->first();
        $sick = LeaveType::query()->where('code', 'SL')->first();
        $admin = User::query()->get()->first(fn (User $u) => $u->can('leave.approve'));

        // One approved leave last week, one pending next week.
        if ($staff->count() > 2 && $casual) {
            $leaveDay = today()->subDays(5);
            while (! LeaveDays::isWorkingDay($staff[1], $leaveDay)) {
                $leaveDay->subDay();
            }

            LeaveRequest::create([
                'user_id' => $staff[1]->id, 'leave_type_id' => $casual->id,
                'start_date' => $leaveDay->toDateString(), 'end_date' => $leaveDay->toDateString(),
                'half_day' => 'none', 'days' => 1, 'reason' => 'Family function in Madurai.',
                'status' => 'approved', 'reviewed_by' => $admin?->id, 'reviewed_at' => now()->subDays(8),
            ]);

            $next = today()->addDays(6);
            LeaveRequest::create([
                'user_id' => $staff[2]->id, 'leave_type_id' => ($sick ?? $casual)->id,
                'start_date' => $next->toDateString(), 'end_date' => $next->copy()->addDay()->toDateString(),
                'half_day' => 'none', 'days' => LeaveDays::count($staff[2], $next->toDateString(), $next->copy()->addDay()->toDateString()),
                'reason' => 'Doctor\'s appointment and rest after a minor procedure.', 'status' => 'pending',
            ]);
        }

        // One forgotten check-out, on a working day in the first person's last four.
        $forgotten = false;

        foreach ($staff as $index => $user) {
            $role = $user->getRoleNames()->first();
            $lines = self::WORK[$role] ?? self::WORK['Telecaller'];
            $field = in_array($role, ['Anchor', 'Sales Executive', 'Relationship Manager'], true);

            for ($back = 12; $back >= 1; $back--) {
                $date = today()->subDays($back);
                $day = new AttendanceDay(['user_id' => $user->id, 'date' => $date->toDateString()]);
                $day->setRelation('user', $user);
                $calculator->snapshotShift($day, $user);

                $working = LeaveDays::isWorkingDay($user, $date);
                $roll = mt_rand(1, 100);

                // A working day without a check-in: leave covers it, or it is absent.
                if (! $working || $roll <= 6) {
                    $calculator->apply($day)->save();

                    continue;
                }

                $onLeave = LeaveRequest::query()->approved()->where('user_id', $user->id)
                    ->overlapping($date->toDateString(), $date->toDateString())->exists();

                if ($onLeave) {
                    $calculator->apply($day)->save();

                    continue;
                }

                $late = $roll > 85 ? mt_rand(20, 50) : mt_rand(-15, 10);
                $in = Carbon::parse($date->toDateString().' 09:30')->addMinutes($late);
                $hours = $roll > 95 ? mt_rand(4, 5) : mt_rand(8, 9);
                $out = $in->copy()->addHours($hours)->addMinutes(mt_rand(0, 40));
                $forgot = $index === 0 && ! $forgotten && $back <= 4;
                $forgotten = $forgotten || $forgot;

                $start = self::PLACES[0];
                $day->fill([
                    'check_in_at' => $in,
                    'check_in_lat' => $start[0] + mt_rand(-20, 20) / 100000,
                    'check_in_lng' => $start[1] + mt_rand(-20, 20) / 100000,
                    'check_in_accuracy' => mt_rand(8, 40),
                    'check_in_address' => $start[2],
                    'check_in_ip' => '103.21.58.'.mt_rand(2, 250),
                    'check_in_device' => 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile',
                    'log_interval_minutes' => 60,
                    'last_reminded_slot' => 12,
                ]);

                if (! $forgot) {
                    $end = $field ? self::PLACES[mt_rand(1, 4)] : self::PLACES[0];
                    $day->fill([
                        'check_out_at' => $out,
                        'check_out_lat' => $end[0] + mt_rand(-20, 20) / 100000,
                        'check_out_lng' => $end[1] + mt_rand(-20, 20) / 100000,
                        'check_out_accuracy' => mt_rand(8, 60),
                        'check_out_address' => $end[2],
                        'check_out_ip' => $day->check_in_ip,
                        'check_out_device' => $day->check_in_device,
                    ]);
                } else {
                    // Left open, then closed by the nightly job.
                    $day->fill(['check_out_at' => Carbon::parse($date->toDateString().' 18:30'), 'auto_closed' => true]);
                }

                $calculator->apply($day)->save();

                $slots = intdiv((int) floor(($day->check_out_at->getTimestamp() - $in->getTimestamp()) / 60), 60);
                for ($slot = 1; $slot <= $slots; $slot++) {
                    if (mt_rand(1, 100) <= 8) {
                        continue; // A missed hour now and then.
                    }

                    $place = $field && $slot > 2 && $slot < 7 ? self::PLACES[mt_rand(1, 4)] : self::PLACES[0];
                    $periodStart = $in->copy()->addHours($slot - 1);
                    $isLate = mt_rand(1, 100) <= 12;

                    WorkLog::create([
                        'attendance_day_id' => $day->id,
                        'user_id' => $user->id,
                        'slot' => $slot,
                        'period_start' => $periodStart,
                        'period_end' => $periodStart->copy()->addHour(),
                        'summary' => $lines[($slot + $back) % count($lines)],
                        'logged_at' => $periodStart->copy()->addHour()->addMinutes($isLate ? mt_rand(25, 90) : mt_rand(1, 9)),
                        'is_late' => $isLate,
                        'lat' => $place[0] + mt_rand(-30, 30) / 100000,
                        'lng' => $place[1] + mt_rand(-30, 30) / 100000,
                        'accuracy' => mt_rand(6, 80),
                        'address' => $place[2],
                        'ip' => $day->check_in_ip,
                        'device' => $day->check_in_device,
                    ]);
                }

                if ($forgot) {
                    AttendanceCorrection::create([
                        'user_id' => $user->id,
                        'attendance_day_id' => $day->id,
                        'date' => $date->toDateString(),
                        'check_out_at' => $out,
                        'reason' => 'Forgot to check out — I left the client meeting at '.$out->format('g:i a').'.',
                        'status' => 'pending',
                    ]);
                }
            }
        }

        $this->command?->info('Demo attendance created for '.$staff->count().' people.');
    }
}
