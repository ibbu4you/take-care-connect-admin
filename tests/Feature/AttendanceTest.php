<?php

namespace Tests\Feature;

use App\Models\AttendanceCorrection;
use App\Models\AttendanceDay;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Models\WorkLog;
use Database\Seeders\AttendanceDefaultsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Check-in, the hourly work log, check-out, leave, corrections and Admin's
 * control over all of it.
 *
 * Monday 21 December 2026, on the default 09:30–18:30 shift with Sunday off.
 */
class AttendanceTest extends TestCase
{
    use RefreshDatabase;

    private const HERE = ['lat' => 13.0418, 'lng' => 80.2341, 'accuracy' => 12];

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(AttendanceDefaultsSeeder::class);
        Carbon::setTestNow('2026-12-21 09:40:00');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function staff(): User
    {
        return $this->userWithRole('Telecaller');
    }

    private function admin(): User
    {
        return $this->userWithRole('Admin');
    }

    // ── Who checks in ───────────────────────────────────────────────────────

    public function test_everyone_but_admin_marks_attendance(): void
    {
        $this->assertTrue($this->staff()->can('attendance.mark'));
        $this->assertFalse($this->admin()->can('attendance.mark'));
        $this->assertTrue($this->admin()->can('attendance.manage'));
    }

    public function test_admin_cannot_check_in(): void
    {
        $this->actingAs($this->admin())->post('/attendance/check-in', self::HERE)->assertForbidden();
    }

    // ── Check-in ────────────────────────────────────────────────────────────

    public function test_check_in_needs_a_location(): void
    {
        $this->actingAs($this->staff())
            ->post('/attendance/check-in', [])
            ->assertSessionHasErrors(['lat', 'lng', 'accuracy']);

        $this->assertSame(0, AttendanceDay::count());
    }

    public function test_check_in_stores_where_and_when(): void
    {
        $user = $this->staff();

        $this->actingAs($user)->post('/attendance/check-in', self::HERE)->assertSessionHasNoErrors();

        $day = AttendanceDay::firstOrFail();
        $this->assertSame($user->id, $day->user_id);
        $this->assertSame('2026-12-21 09:40', $day->check_in_at->format('Y-m-d H:i'));
        $this->assertEqualsWithDelta(13.0418, (float) $day->check_in_lat, 0.00001);
        $this->assertEqualsWithDelta(80.2341, (float) $day->check_in_lng, 0.00001);
        $this->assertSame(12, (int) $day->check_in_accuracy);
        $this->assertSame(60, (int) $day->log_interval_minutes);
        // 09:40 is inside the 15-minute grace after 09:30.
        $this->assertSame('present', $day->status);
        $this->assertSame(0, (int) $day->late_minutes);
    }

    public function test_arriving_after_the_grace_is_late(): void
    {
        Carbon::setTestNow('2026-12-21 10:02:00');

        $this->actingAs($this->staff())->post('/attendance/check-in', self::HERE);

        $day = AttendanceDay::firstOrFail();
        $this->assertSame('late', $day->status);
        $this->assertSame(32, (int) $day->late_minutes);
    }

    public function test_one_check_in_a_day(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        $this->actingAs($user)->post('/attendance/check-in', self::HERE)->assertSessionHasErrors();

        $this->assertSame(1, AttendanceDay::count());
    }

    public function test_the_address_is_filled_in_from_the_coordinates(): void
    {
        config(['services.geocoding.driver' => 'nominatim']);
        Http::fake(['*' => Http::response(['display_name' => 'Usman Road, T. Nagar, Chennai, Tamil Nadu 600017, India'])]);

        $this->actingAs($this->staff())->post('/attendance/check-in', self::HERE);
        // The minute job fills in whatever the request did not.
        $this->artisan('tcc:attendance-reminders');

        $this->assertSame('Usman Road, T. Nagar, Chennai, Tamil Nadu 600017, India', AttendanceDay::firstOrFail()->check_in_address);
        Http::assertSent(fn ($request) => str_contains($request->url(), 'lat=13.0418') && $request->hasHeader('User-Agent'));
    }

    public function test_an_unreachable_geocoder_never_blocks_a_check_in(): void
    {
        config(['services.geocoding.driver' => 'nominatim']);
        Http::fake(['*' => fn () => throw new \Illuminate\Http\Client\ConnectionException('timed out')]);

        $this->actingAs($this->staff())->post('/attendance/check-in', self::HERE)->assertSessionHasNoErrors();
        $this->artisan('tcc:attendance-reminders')->assertSuccessful();

        $day = AttendanceDay::firstOrFail();
        $this->assertNotNull($day->check_in_at);
        $this->assertNull($day->check_in_address);
    }

    // ── Work logs ───────────────────────────────────────────────────────────

    public function test_an_hour_can_be_logged_only_once_it_has_passed(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        $log = ['slot' => 1, 'summary' => 'Called twelve leads from the list.', ...self::HERE];

        $this->actingAs($user)->post('/attendance/logs', $log)->assertSessionHasErrors('summary');

        Carbon::setTestNow('2026-12-21 10:45:00');
        $this->actingAs($user)->post('/attendance/logs', $log)->assertSessionHasNoErrors();

        $saved = WorkLog::firstOrFail();
        $this->assertSame('09:40', $saved->period_start->format('H:i'));
        $this->assertSame('10:40', $saved->period_end->format('H:i'));
        $this->assertFalse($saved->is_late);
        $this->assertEqualsWithDelta(13.0418, (float) $saved->lat, 0.00001);

        // And only once.
        $this->actingAs($user)->post('/attendance/logs', $log)->assertSessionHasErrors('summary');
        $this->assertSame(1, WorkLog::count());
    }

    public function test_a_log_needs_a_location_and_real_words(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        Carbon::setTestNow('2026-12-21 10:45:00');

        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'Called twelve leads.'])
            ->assertSessionHasErrors(['lat', 'lng']);
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'calls', ...self::HERE])
            ->assertSessionHasErrors('summary');
    }

    public function test_a_missed_hour_filled_in_later_is_flagged_late(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        // Slot 1 ended 10:40; the late window is 15 minutes.
        Carbon::setTestNow('2026-12-21 12:10:00');
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'Followed up on yesterday\'s callbacks.', ...self::HERE]);

        $this->assertTrue(WorkLog::firstOrFail()->is_late);
    }

    public function test_someone_else_cannot_edit_or_delete_my_log(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        Carbon::setTestNow('2026-12-21 10:45:00');
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'Called twelve leads from the list.', ...self::HERE]);
        $log = WorkLog::firstOrFail();

        $other = $this->userWithRole('Telecaller');
        $this->actingAs($other)->patch("/attendance/logs/{$log->id}", ['summary' => 'Changed by someone else'])->assertForbidden();
        $this->actingAs($user)->delete("/attendance/logs/{$log->id}")->assertForbidden();
    }

    // ── Reminders ───────────────────────────────────────────────────────────

    public function test_one_reminder_per_due_hour(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        Carbon::setTestNow('2026-12-21 10:41:00');
        $this->artisan('tcc:attendance-reminders')->assertSuccessful();
        $this->artisan('tcc:attendance-reminders')->assertSuccessful();

        $reminders = $user->fresh()->notifications->filter(fn ($n) => ($n->data['kind'] ?? null) === 'worklog');
        $this->assertCount(1, $reminders);
        $this->assertSame('/attendance?log=1', $reminders->first()->data['url']);

        Carbon::setTestNow('2026-12-21 11:41:00');
        $this->artisan('tcc:attendance-reminders');
        $this->assertCount(2, $user->fresh()->notifications->filter(fn ($n) => ($n->data['kind'] ?? null) === 'worklog'));
    }

    public function test_admin_is_alerted_once_after_three_missed_hours(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        // Two hours missed (ended 10:40 and 11:40): not yet.
        Carbon::setTestNow('2026-12-21 11:41:00');
        $this->artisan('tcc:attendance-reminders');
        $this->assertCount(0, $admin->fresh()->notifications);

        // The third, at 12:40, crosses the threshold — and it is said once.
        Carbon::setTestNow('2026-12-21 12:41:00');
        $this->artisan('tcc:attendance-reminders');
        $this->artisan('tcc:attendance-reminders');

        $alerts = $admin->fresh()->notifications->filter(fn ($n) => ($n->data['kind'] ?? null) === 'worklog_missed');
        $this->assertCount(1, $alerts);
    }

    // ── Check-out ───────────────────────────────────────────────────────────

    public function test_check_out_logs_the_last_part_hour_and_works_out_the_day(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        Carbon::setTestNow('2026-12-21 18:10:00');
        // Eight full hours have passed; log them all.
        for ($slot = 1; $slot <= 8; $slot++) {
            $this->actingAs($user)->post('/attendance/logs', ['slot' => $slot, 'summary' => "Worked through hour {$slot} of calls.", ...self::HERE]);
        }

        Carbon::setTestNow('2026-12-21 18:20:00');
        // 17:40–18:20 is a 40-minute final slot, which must be described.
        $this->actingAs($user)->post('/attendance/check-out', self::HERE)->assertSessionHasErrors('summary');
        $this->actingAs($user)->post('/attendance/check-out', ['summary' => 'Wrapped up and set callbacks for tomorrow.', ...self::HERE])
            ->assertSessionHasNoErrors();

        $day = AttendanceDay::firstOrFail();
        $this->assertNotNull($day->check_out_at);
        $this->assertSame(520, (int) $day->worked_minutes);
        $this->assertSame('present', $day->status);
        $this->assertSame(9, WorkLog::count());
        $this->assertNotNull($day->check_out_lat);
    }

    public function test_leaving_early_is_a_half_day(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        Carbon::setTestNow('2026-12-21 14:40:00');
        for ($slot = 1; $slot <= 5; $slot++) {
            $this->actingAs($user)->post('/attendance/logs', ['slot' => $slot, 'summary' => "Worked through hour {$slot} of calls.", ...self::HERE]);
        }
        $this->actingAs($user)->post('/attendance/check-out', self::HERE)->assertSessionHasNoErrors();

        $this->assertSame('half_day', AttendanceDay::firstOrFail()->status);
    }

    // ── Nightly close ───────────────────────────────────────────────────────

    public function test_the_nightly_close_checks_out_the_forgetful_and_marks_the_absent(): void
    {
        $present = $this->staff();
        $absent = $this->staff();
        $this->actingAs($present)->post('/attendance/check-in', self::HERE);

        Carbon::setTestNow('2026-12-21 23:50:00');
        $this->artisan('tcc:attendance-close')->assertSuccessful();

        $closed = AttendanceDay::where('user_id', $present->id)->firstOrFail();
        $this->assertTrue($closed->auto_closed);
        $this->assertSame('18:30', $closed->check_out_at->format('H:i'));

        $this->assertSame('absent', AttendanceDay::where('user_id', $absent->id)->firstOrFail()->status);
    }

    public function test_the_nightly_close_respects_holidays(): void
    {
        $user = $this->staff();
        Holiday::create(['date' => '2026-12-21', 'name' => 'Test holiday']);

        Carbon::setTestNow('2026-12-21 23:50:00');
        $this->artisan('tcc:attendance-close');

        $this->assertSame('holiday', AttendanceDay::where('user_id', $user->id)->firstOrFail()->status);
    }

    // ── Leave ───────────────────────────────────────────────────────────────

    public function test_leave_skips_week_offs_and_holidays_and_marks_attendance_when_approved(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $casual = LeaveType::where('code', 'CL')->firstOrFail();
        Holiday::create(['date' => '2026-12-25', 'name' => 'Christmas']);

        // Wed 23 to Mon 28: Thu, Wed, Sat, Mon = 4 days (Fri holiday, Sun off).
        $this->actingAs($user)->post('/leave', [
            'leave_type_id' => $casual->id, 'start_date' => '2026-12-23', 'end_date' => '2026-12-28',
            'half_day' => 'none', 'reason' => 'Family trip.',
        ])->assertSessionHasNoErrors();

        $leave = LeaveRequest::firstOrFail();
        $this->assertSame('pending', $leave->status);
        $this->assertEquals(4, $leave->days);

        // Overlapping requests are refused.
        $this->actingAs($user)->post('/leave', [
            'leave_type_id' => $casual->id, 'start_date' => '2026-12-24', 'end_date' => '2026-12-24', 'half_day' => 'none',
        ])->assertSessionHasErrors();

        // Only an approver can approve.
        $this->actingAs($user)->post("/leave/{$leave->id}/approve")->assertForbidden();
        $this->actingAs($admin)->post("/leave/{$leave->id}/approve")->assertSessionHasNoErrors();
        $this->assertSame('approved', $leave->fresh()->status);

        $this->assertTrue($user->fresh()->notifications->isNotEmpty());

        // The nightly close on a leave day marks it, not absent.
        Carbon::setTestNow('2026-12-23 23:50:00');
        $this->artisan('tcc:attendance-close');
        $this->assertSame('on_leave', AttendanceDay::where('user_id', $user->id)->whereDate('date', '2026-12-23')->firstOrFail()->status);
    }

    public function test_leave_beyond_the_balance_is_refused(): void
    {
        $user = $this->staff();
        $casual = LeaveType::where('code', 'CL')->firstOrFail();
        $casual->update(['annual_days' => 2]);

        $this->actingAs($user)->post('/leave', [
            'leave_type_id' => $casual->id, 'start_date' => '2026-12-22', 'end_date' => '2026-12-24', 'half_day' => 'none',
        ])->assertSessionHasErrors();

        $this->assertSame(0, LeaveRequest::count());
    }

    public function test_a_rejection_needs_a_reason(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $casual = LeaveType::where('code', 'CL')->firstOrFail();
        $this->actingAs($user)->post('/leave', [
            'leave_type_id' => $casual->id, 'start_date' => '2026-12-22', 'end_date' => '2026-12-22', 'half_day' => 'none',
        ]);
        $leave = LeaveRequest::firstOrFail();

        $this->actingAs($admin)->post("/leave/{$leave->id}/reject")->assertSessionHasErrors('review_note');
        $this->actingAs($admin)->post("/leave/{$leave->id}/reject", ['review_note' => 'Quarter-end week.'])->assertSessionHasNoErrors();
        $this->assertSame('rejected', $leave->fresh()->status);
    }

    // ── Corrections ─────────────────────────────────────────────────────────

    public function test_an_approved_correction_rewrites_the_day(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        Carbon::setTestNow('2026-12-21 23:50:00');
        $this->artisan('tcc:attendance-close');

        Carbon::setTestNow('2026-12-22 10:00:00');
        $this->actingAs($user)->post('/attendance/corrections', [
            'date' => '2026-12-21', 'check_out' => '19:15', 'reason' => 'Forgot to check out after the client visit.',
        ])->assertSessionHasNoErrors();

        $correction = AttendanceCorrection::firstOrFail();
        $this->actingAs($admin)->post("/attendance/corrections/{$correction->id}/approve")->assertSessionHasNoErrors();

        $day = AttendanceDay::where('user_id', $user->id)->firstOrFail();
        $this->assertSame('19:15', $day->check_out_at->format('H:i'));
        $this->assertSame('09:40', $day->check_in_at->format('H:i'));
        $this->assertSame(575, (int) $day->worked_minutes);
        $this->assertSame('approved', $correction->fresh()->status);
    }

    // ── Admin control ───────────────────────────────────────────────────────

    public function test_staff_see_only_their_own_attendance(): void
    {
        $user = $this->staff();

        $this->actingAs($user)->get('/attendance')->assertOk();
        $this->actingAs($user)->get('/attendance/today')->assertForbidden();
        $this->actingAs($user)->get('/attendance/register')->assertForbidden();
        $this->actingAs($user)->get('/attendance/logs')->assertForbidden();
        $this->actingAs($user)->get("/attendance/people/{$user->id}")->assertForbidden();
        $this->actingAs($user)->get('/attendance/setup')->assertForbidden();
        $this->actingAs($user)->get('/leave/requests')->assertForbidden();
    }

    public function test_admin_screens_open(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        $this->actingAs($admin)->get('/attendance')->assertRedirect('/attendance/today');
        foreach (['/attendance/today', '/attendance/register', '/attendance/logs', "/attendance/people/{$user->id}",
            '/attendance/corrections', '/attendance/setup', '/leave/requests'] as $url) {
            $this->actingAs($admin)->get($url)->assertOk();
        }

        $this->actingAs($admin)->get('/attendance/register/export?month=2026-12')->assertOk();
    }

    public function test_admin_can_create_edit_and_delete_any_day_and_log(): void
    {
        $admin = $this->admin();
        $user = $this->staff();

        // Create a day that was never recorded.
        $this->actingAs($admin)->post("/attendance/people/{$user->id}/days", [
            'date' => '2026-12-19', 'check_in' => '09:30', 'check_out' => '18:30', 'status' => 'auto', 'admin_note' => 'Paper register',
        ])->assertSessionHasNoErrors();

        $day = AttendanceDay::where('user_id', $user->id)->whereDate('date', '2026-12-19')->firstOrFail();
        $this->assertSame('present', $day->status);
        $this->assertSame(540, (int) $day->worked_minutes);

        // Override the status.
        $this->actingAs($admin)->patch("/attendance/days/{$day->id}", [
            'check_in' => '09:30', 'check_out' => '18:30', 'status' => 'half_day',
        ])->assertSessionHasNoErrors();
        $this->assertSame('half_day', $day->fresh()->status);
        $this->assertTrue($day->fresh()->status_locked);

        // Add, edit and delete a log on it.
        $this->actingAs($admin)->post("/attendance/days/{$day->id}/logs", [
            'period_start' => '2026-12-19 09:30', 'period_end' => '2026-12-19 10:30', 'summary' => 'Added by Admin from paper.',
        ])->assertSessionHasNoErrors();
        $log = WorkLog::firstOrFail();

        $this->actingAs($admin)->patch("/attendance/logs/{$log->id}", ['summary' => 'Corrected wording.', 'is_late' => true])->assertSessionHasNoErrors();
        $this->assertSame('Corrected wording.', $log->fresh()->summary);
        $this->assertTrue($log->fresh()->is_late);
        $this->assertSame($admin->id, $log->fresh()->edited_by);

        $this->actingAs($admin)->delete("/attendance/logs/{$log->id}")->assertSessionHasNoErrors();
        $this->assertSame(0, WorkLog::count());

        // Every change is audited.
        $this->assertDatabaseHas('activity_log', ['subject_type' => AttendanceDay::class, 'subject_id' => $day->id, 'event' => 'updated']);

        $this->actingAs($admin)->delete("/attendance/days/{$day->id}")->assertSessionHasNoErrors();
        $this->assertSame(0, AttendanceDay::count());
    }

    public function test_admin_manages_shifts_holidays_and_leave_types(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->post('/attendance/setup/shifts', [
            'name' => 'Morning', 'start_time' => '07:00', 'end_time' => '15:00', 'grace_minutes' => 10,
            'half_day_minutes' => 240, 'full_day_minutes' => 450, 'week_offs' => [0, 6], 'is_default' => false,
        ])->assertSessionHasNoErrors();
        $this->actingAs($admin)->post('/attendance/setup/holidays', ['date' => '2027-01-15', 'name' => 'Pongal'])->assertSessionHasNoErrors();
        $this->actingAs($admin)->post('/attendance/setup/leave-types', [
            'name' => 'Maternity', 'code' => 'ML', 'annual_days' => 180, 'is_paid' => true, 'color' => 'info', 'is_active' => true,
        ])->assertSessionHasNoErrors();

        $this->assertDatabaseHas('shifts', ['name' => 'Morning']);
        $this->assertDatabaseHas('holidays', ['name' => 'Pongal']);
        $this->assertDatabaseHas('leave_types', ['code' => 'ML']);

        $this->actingAs($this->staff())->post('/attendance/setup/holidays', ['date' => '2027-01-16', 'name' => 'Nope'])->assertForbidden();
    }
}
