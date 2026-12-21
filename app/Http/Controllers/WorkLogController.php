<?php

namespace App\Http\Controllers;

use App\Jobs\GeocodeLocation;
use App\Models\AttendanceDay;
use App\Models\WorkLog;
use App\Services\Attendance\Location;
use App\Services\Attendance\WorkLogSlots;
use App\Support\Settings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\ValidationException;

/**
 * The hourly work log.
 *
 * An employee writes one for each slot that has ended, from where they are when
 * they write it. A slot can still be filled in after it was missed; it is saved
 * with `is_late` so Admin can tell a log written at 11:05 about 10–11 from one
 * written at 4 pm about the same hour.
 *
 * Admin (`attendance.manage`) can add, rewrite and delete any log. Those are
 * recorded against Admin in `edited_by` and in the audit log.
 */
class WorkLogController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $user = $request->user();
        abort_unless($user->can('attendance.mark'), 403);

        $validated = $request->validate([
            ...Location::rules(),
            'slot' => ['required', 'integer', 'min:1', 'max:48'],
            'summary' => ['required', 'string', 'min:10', 'max:2000'],
        ], [
            ...Location::messages(),
            'summary.required' => 'Say what you did in this hour.',
            'summary.min' => 'Write a little more — at least 10 characters.',
        ]);

        $day = AttendanceDay::query()
            ->where('user_id', $user->id)
            ->whereDate('date', today()->toDateString())
            ->open()
            ->first();

        if ($day === null) {
            throw ValidationException::withMessages(['summary' => 'Check in first. Work logs are written while you are checked in.']);
        }

        $slot = (int) $validated['slot'];

        if ($slot > WorkLogSlots::dueCount($day, now())) {
            throw ValidationException::withMessages(['summary' => 'That hour has not finished yet.']);
        }

        if ($day->workLogs()->where('slot', $slot)->exists()) {
            throw ValidationException::withMessages(['summary' => 'That hour is already logged.']);
        }

        [$start, $end] = WorkLogSlots::period($day, $slot);
        $late = now()->greaterThan($end->copy()->addMinutes(Settings::int('attendance.late_log_minutes')));

        $log = WorkLog::create([
            ...Location::columns($validated, $request),
            'attendance_day_id' => $day->id,
            'user_id' => $user->id,
            'slot' => $slot,
            'period_start' => $start,
            'period_end' => $end,
            'summary' => trim($validated['summary']),
            'logged_at' => now(),
            'is_late' => $late,
        ]);

        GeocodeLocation::soon(WorkLog::class, $log->id);

        return back()->with('success', 'Logged '.$start->format('g:i').'–'.$end->format('g:i a').'.'.($late ? ' Marked as late.' : ''));
    }

    /**
     * The author may reword a log while their day is still open; Admin may
     * change any log, including its times.
     */
    public function update(Request $request, WorkLog $log): RedirectResponse
    {
        $user = $request->user();
        $admin = $user->can('attendance.manage');
        $own = $log->user_id === $user->id && $log->day?->isOpen();

        abort_unless($admin || $own, 403);

        $validated = $request->validate([
            'summary' => ['required', 'string', 'min:3', 'max:2000'],
            'period_start' => [$admin ? 'sometimes' : 'prohibited', 'date'],
            'period_end' => [$admin ? 'sometimes' : 'prohibited', 'date', 'after:period_start'],
            'is_late' => [$admin ? 'sometimes' : 'prohibited', 'boolean'],
        ]);

        $log->fill([
            'summary' => trim($validated['summary']),
            ...collect($validated)->only(['period_start', 'period_end', 'is_late'])->all(),
        ]);

        if ($log->isDirty() && $log->user_id !== $user->id) {
            $log->edited_by = $user->id;
        }

        $log->save();

        return back()->with('success', 'Work log updated.');
    }

    public function destroy(Request $request, WorkLog $log): RedirectResponse
    {
        abort_unless($request->user()->can('attendance.manage'), 403);

        $log->delete();

        return back()->with('success', 'Work log deleted.');
    }

    /** Admin adds a log to somebody's day — for an hour they reported some other way. */
    public function adminStore(Request $request, AttendanceDay $day): RedirectResponse
    {
        abort_unless($request->user()->can('attendance.manage'), 403);

        $validated = $request->validate([
            'period_start' => ['required', 'date'],
            'period_end' => ['required', 'date', 'after:period_start'],
            'summary' => ['required', 'string', 'min:3', 'max:2000'],
        ]);

        $start = Carbon::parse($validated['period_start']);

        // Place it in the slot its start falls in, or after the last one.
        $slot = $day->check_in_at
            ? max(1, intdiv(max(0, (int) floor(($start->getTimestamp() - $day->check_in_at->getTimestamp()) / 60)), WorkLogSlots::interval($day)) + 1)
            : 1;

        while ($day->workLogs()->where('slot', $slot)->exists()) {
            $slot++;
        }

        WorkLog::create([
            'attendance_day_id' => $day->id,
            'user_id' => $day->user_id,
            'slot' => $slot,
            'period_start' => $start,
            'period_end' => Carbon::parse($validated['period_end']),
            'summary' => trim($validated['summary']),
            'logged_at' => now(),
            'is_late' => false,
            'edited_by' => $request->user()->id,
        ]);

        return back()->with('success', 'Work log added.');
    }
}
