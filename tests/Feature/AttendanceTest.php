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
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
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
        Storage::fake('workfiles');
        Carbon::setTestNow('2026-12-21 09:40:00');
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->image('here.jpg', 640, 480);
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

    public function test_an_hour_that_has_ended_is_filled_in_once(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        // An hour that has not started cannot be logged.
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 2, 'summary' => 'Called twelve leads from the list.', ...self::HERE, 'photo' => $this->photo()])
            ->assertSessionHasErrors('summary');

        Carbon::setTestNow('2026-12-21 10:45:00');
        $log = fn () => ['slot' => 1, 'summary' => 'Called twelve leads from the list.', ...self::HERE, 'photo' => $this->photo()];
        $this->actingAs($user)->post('/attendance/logs', $log())->assertSessionHasNoErrors();

        $saved = WorkLog::firstOrFail();
        $this->assertSame('09:40', $saved->period_start->format('H:i'));
        $this->assertSame('10:40', $saved->period_end->format('H:i'));
        $this->assertFalse($saved->is_late);
        $this->assertEqualsWithDelta(13.0418, (float) $saved->lat, 0.00001);

        // And only once.
        $this->actingAs($user)->post('/attendance/logs', $log())->assertSessionHasErrors('summary');
        $this->assertSame(1, WorkLog::count());
    }

    public function test_an_update_can_be_posted_at_any_time_and_admin_is_told(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        Carbon::setTestNow('2026-12-21 10:05:00');
        $this->actingAs($user)->post('/attendance/logs', ['summary' => 'Finished the morning call list.', ...self::HERE, 'photo' => $this->photo()])
            ->assertSessionHasNoErrors();

        Carbon::setTestNow('2026-12-21 10:25:00');
        $this->actingAs($user)->post('/attendance/logs', ['summary' => 'Met the client at the front desk.', ...self::HERE, 'photo' => $this->photo()])
            ->assertSessionHasNoErrors();

        [$first, $second] = WorkLog::orderBy('id')->get()->all();
        // Both in the hour under way; the second picks up where the first ended.
        $this->assertSame(1, $first->slot);
        $this->assertSame(1, $second->slot);
        $this->assertSame('09:40', $first->period_start->format('H:i'));
        $this->assertSame('10:05', $first->period_end->format('H:i'));
        $this->assertSame('10:05', $second->period_start->format('H:i'));
        $this->assertSame('10:25', $second->period_end->format('H:i'));
        $this->assertFalse($second->is_late);

        // The hour counts as logged once it ends.
        Carbon::setTestNow('2026-12-21 10:45:00');
        $this->assertSame([], \App\Services\Attendance\WorkLogSlots::missing(\App\Models\AttendanceDay::firstOrFail(), now()));

        $posted = $admin->fresh()->notifications->filter(fn ($n) => ($n->data['kind'] ?? null) === 'worklog_posted');
        $this->assertCount(2, $posted);
        $this->assertStringContainsString($user->name, $posted->first()->data['title']);
    }

    public function test_every_log_needs_a_photo_which_only_its_author_and_admin_can_see(): void
    {
        $admin = $this->admin();
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        $this->actingAs($user)->post('/attendance/logs', ['summary' => 'Finished the morning call list.', ...self::HERE])
            ->assertSessionHasErrors('photo');
        $this->actingAs($user)->post('/attendance/logs', [
            'summary' => 'Finished the morning call list.', ...self::HERE,
            'photo' => UploadedFile::fake()->create('notes.pdf', 10, 'application/pdf'),
        ])->assertSessionHasErrors('photo');

        $this->actingAs($user)->post('/attendance/logs', ['summary' => 'Finished the morning call list.', ...self::HERE, 'photo' => $this->photo()])
            ->assertSessionHasNoErrors();

        $log = WorkLog::firstOrFail();
        $this->assertNotNull($log->photo_path);
        Storage::disk('workfiles')->assertExists($log->photo_path);

        $this->actingAs($user)->get("/attendance/logs/{$log->id}/photo")->assertOk();
        $this->actingAs($admin)->get("/attendance/logs/{$log->id}/photo")->assertOk();
        $this->actingAs($this->staff())->get("/attendance/logs/{$log->id}/photo")->assertForbidden();

        // Deleting the log deletes the photo.
        $this->actingAs($admin)->delete("/attendance/logs/{$log->id}");
        Storage::disk('workfiles')->assertMissing($log->photo_path);
    }

    public function test_old_photos_are_pruned_but_the_log_is_kept(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        $this->actingAs($user)->post('/attendance/logs', ['summary' => 'Finished the morning call list.', ...self::HERE, 'photo' => $this->photo()]);
        $log = WorkLog::firstOrFail();

        Carbon::setTestNow('2027-07-01 23:50:00');
        $this->artisan('tcc:attendance-close')->assertSuccessful();

        Storage::disk('workfiles')->assertMissing($log->photo_path);
        $this->assertNull($log->fresh()->photo_path);
        $this->assertSame('Finished the morning call list.', $log->fresh()->summary);
    }

    public function test_the_work_log_pages_open(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->get('/work-log')->assertOk();
        $this->actingAs($user)->get('/work-log/mine')->assertOk();
        $this->actingAs($this->admin())->get('/work-log')->assertRedirect('/attendance/logs');
    }

    public function test_a_log_needs_a_location_and_real_words(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        Carbon::setTestNow('2026-12-21 10:45:00');

        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'Called twelve leads.', 'photo' => $this->photo()])
            ->assertSessionHasErrors(['lat', 'lng']);
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'calls', ...self::HERE, 'photo' => $this->photo()])
            ->assertSessionHasErrors('summary');
    }

    public function test_a_missed_hour_filled_in_later_is_flagged_late(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);

        // Slot 1 ended 10:40; the late window is 15 minutes.
        Carbon::setTestNow('2026-12-21 12:10:00');
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'Followed up on yesterday\'s callbacks.', ...self::HERE, 'photo' => $this->photo()]);

        $this->assertTrue(WorkLog::firstOrFail()->is_late);
    }

    public function test_someone_else_cannot_edit_or_delete_my_log(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        Carbon::setTestNow('2026-12-21 10:45:00');
        $this->actingAs($user)->post('/attendance/logs', ['slot' => 1, 'summary' => 'Called twelve leads from the list.', ...self::HERE, 'photo' => $this->photo()]);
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
        $this->assertSame('/work-log?log=1', $reminders->first()->data['url']);

        // An hour that already has an update is still announced, more gently.
        Carbon::setTestNow('2026-12-21 11:20:00');
        $this->actingAs($user)->post('/attendance/logs', ['summary' => 'Visited two shops on the main road.', ...self::HERE, 'photo' => $this->photo()]);

        Carbon::setTestNow('2026-12-21 11:41:00');
        $this->artisan('tcc:attendance-reminders');
        $reminders = $user->fresh()->notifications->filter(fn ($n) => ($n->data['kind'] ?? null) === 'worklog');
        $this->assertCount(2, $reminders);
        $this->assertContains('Another hour done', $reminders->pluck('data.title')->all());
    }

    public function test_admin_sees_why_a_day_got_its_status(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        Carbon::setTestNow('2026-12-21 09:50:00');
        $this->actingAs($user)->post('/attendance/check-out', ['summary' => 'Had to leave for a family emergency.', ...self::HERE, 'photo' => $this->photo()])
            ->assertSessionHasNoErrors();

        $this->actingAs($this->admin())->get("/attendance/people/{$user->id}")
            ->assertInertia(fn ($page) => $page
                ->component('Attendance/Person')
                ->where('days.20.status', 'absent')
                ->where('days.20.reason', 'Worked only 10 min. Less than 4h in a day counts as absent.'));
    }

    public function test_team_board_shows_days_off_as_off_not_missing(): void
    {
        $admin = $this->admin();
        $user = $this->staff();

        // Sunday is the default shift's day off.
        $this->actingAs($admin)->get('/attendance/today?date=2026-12-20')
            ->assertInertia(fn ($page) => $page
                ->where('rows.0.state', 'off')
                ->where('rows.0.off_reason', 'Weekly day off')
                ->where('totals.not_in', 0));

        // Monday, before anyone checks in: not in yet, with their start time.
        $this->actingAs($admin)->get('/attendance/today')
            ->assertInertia(fn ($page) => $page
                ->where('rows.0.state', 'not_in')
                ->where('rows.0.starts_at', '09:30'));
    }

    public function test_the_place_name_from_the_browser_is_stored_with_the_position(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', [...self::HERE, 'address' => '  Usman Road,   T. Nagar, Chennai '])
            ->assertSessionHasNoErrors();

        $this->assertSame('Usman Road, T. Nagar, Chennai', AttendanceDay::firstOrFail()->check_in_address);
    }

    public function test_a_missing_place_name_can_be_filled_once_by_its_owner_or_admin(): void
    {
        $user = $this->staff();
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        $day = AttendanceDay::firstOrFail();
        $this->assertNull($day->check_in_address);

        // Someone else's record: refused.
        $this->actingAs($this->staff())->post("/attendance/places/day/{$day->id}/in", ['address' => 'Somewhere else'])->assertForbidden();

        $this->actingAs($user)->post("/attendance/places/day/{$day->id}/in", ['address' => 'Usman Road, T. Nagar'])->assertNoContent();
        $this->assertSame('Usman Road, T. Nagar', $day->fresh()->check_in_address);

        // Never overwritten once stored.
        $this->actingAs($this->admin())->post("/attendance/places/day/{$day->id}/in", ['address' => 'Another place'])->assertNoContent();
        $this->assertSame('Usman Road, T. Nagar', $day->fresh()->check_in_address);
    }

    // ── Working time ────────────────────────────────────────────────────────

    public function test_admin_sets_a_persons_own_working_time(): void
    {
        $admin = $this->admin();
        $user = $this->staff();

        $this->actingAs($admin)->patch("/attendance/setup/people/{$user->id}/hours", [
            'shift_id' => null, 'own_hours' => true, 'start_time' => '11:00', 'end_time' => '16:00', 'week_offs' => [0, 1],
        ])->assertSessionHasNoErrors();

        $user->refresh();
        $this->assertSame('11:00', substr((string) $user->work_start_time, 0, 5));
        $this->assertSame([0, 1], $user->work_week_offs);

        // Monday is now a day off for them.
        $this->assertFalse(\App\Services\Attendance\LeaveDays::isWorkingDay($user, Carbon::parse('2026-12-21')));

        // On Tuesday, 11:10 is within the grace of an 11:00 start, and five hours is a full day.
        Carbon::setTestNow('2026-12-22 11:10:00');
        $this->actingAs($user)->post('/attendance/check-in', self::HERE);
        $day = AttendanceDay::firstOrFail();
        $this->assertSame('11:00', substr((string) $day->shift_start, 0, 5));
        $this->assertSame('present', $day->status);

        Carbon::setTestNow('2026-12-22 16:10:00');
        for ($slot = 1; $slot <= 5; $slot++) {
            $this->actingAs($user)->post('/attendance/logs', ['slot' => $slot, 'summary' => "Worked through hour {$slot} of calls.", ...self::HERE, 'photo' => $this->photo()]);
        }
        $this->actingAs($user)->post('/attendance/check-out', self::HERE)->assertSessionHasNoErrors();
        $this->assertSame('present', $day->fresh()->status, 'Five hours is a full day for a five-hour person, where the shift would call it half.');

        // Switching own hours off returns them to the shift.
        $this->actingAs($admin)->patch("/attendance/setup/people/{$user->id}/hours", ['shift_id' => null, 'own_hours' => false])
            ->assertSessionHasNoErrors();
        $this->assertFalse($user->fresh()->hasOwnHours());
    }

    public function test_working_time_is_validated_and_admin_only(): void
    {
        $admin = $this->admin();
        $user = $this->staff();

        $this->actingAs($admin)->patch("/attendance/setup/people/{$user->id}/hours", [
            'own_hours' => true, 'start_time' => '18:00', 'end_time' => '09:00', 'week_offs' => [],
        ])->assertSessionHasErrors('end_time');
        $this->actingAs($admin)->patch("/attendance/setup/people/{$user->id}/hours", [
            'own_hours' => true, 'start_time' => '09:00', 'end_time' => '17:00', 'week_offs' => [0, 1, 2, 3, 4, 5, 6],
        ])->assertSessionHasErrors('week_offs');

        $this->actingAs($user)->patch("/attendance/setup/people/{$user->id}/hours", [
            'own_hours' => true, 'start_time' => '12:00', 'end_time' => '13:00', 'week_offs' => [],
        ])->assertForbidden();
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
            $this->actingAs($user)->post('/attendance/logs', ['slot' => $slot, 'summary' => "Worked through hour {$slot} of calls.", ...self::HERE, 'photo' => $this->photo()]);
        }

        Carbon::setTestNow('2026-12-21 18:20:00');
        // 17:40–18:20 is a 40-minute final slot, which must be described.
        $this->actingAs($user)->post('/attendance/check-out', self::HERE)->assertSessionHasErrors('summary');
        // ...with a photo, like any other log.
        $this->actingAs($user)->post('/attendance/check-out', ['summary' => 'Wrapped up and set callbacks for tomorrow.', ...self::HERE])
            ->assertSessionHasErrors('photo');
        $this->actingAs($user)->post('/attendance/check-out', ['summary' => 'Wrapped up and set callbacks for tomorrow.', ...self::HERE, 'photo' => $this->photo()])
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
            $this->actingAs($user)->post('/attendance/logs', ['slot' => $slot, 'summary' => "Worked through hour {$slot} of calls.", ...self::HERE, 'photo' => $this->photo()]);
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
