<?php

namespace App\Http\Controllers;

use App\Jobs\GeocodeLocation;
use App\Models\AttendanceDay;
use App\Models\WorkLog;
use App\Models\User;
use App\Services\Attendance\Location;
use App\Services\Attendance\Present;
use App\Services\Attendance\WorkLogSlots;
use App\Support\Notifier;
use App\Support\Settings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The work log.
 *
 * An employee posts an update whenever they like while checked in, each with a
 * photo taken there and then and the position it was taken at. The day is
 * still counted in hours from check-in, and every hour gets a reminder; an hour
 * with at least one update is logged. An hour that ended with nothing can be
 * filled in afterwards and is saved with `is_late` if that is past the window.
 *
 * Admin (`attendance.view.all`) is told about every update. Admin
 * (`attendance.manage`) can add, rewrite and delete any log; those are recorded
 * against Admin in `edited_by` and in the audit log.
 */
class WorkLogController extends Controller
{
    /** Photos are resized in the browser; this only stops something absurd. */
    private const PHOTO_MAX_KB = 8192;

    /** Log my work: post an update, see today's. */
    public function index(Request $request): Response|RedirectResponse
    {
        $user = $request->user();

        if (! $user->can('attendance.mark')) {
            return $user->can('attendance.view.all') ? redirect()->route('attendance.logs') : abort(403);
        }

        $day = AttendanceDay::query()
            ->with(['workLogs' => fn ($q) => $q->orderBy('logged_at'), 'workLogs.editor:id,name'])
            ->where('user_id', $user->id)
            ->whereDate('date', today()->toDateString())
            ->first();

        return Inertia::render('WorkLog/Index', [
            'today' => $day ? Present::day($day, withLogs: true) : null,
            'interval' => Settings::int('attendance.log_interval_minutes'),
            'stats' => [
                'week' => WorkLog::query()->where('user_id', $user->id)->where('logged_at', '>=', now()->startOfWeek())->count(),
                'late_week' => WorkLog::query()->where('user_id', $user->id)->where('logged_at', '>=', now()->startOfWeek())->where('is_late', true)->count(),
            ],
        ]);
    }

    /** My logs: everything I have posted, newest day first. */
    public function mine(Request $request): Response
    {
        $user = $request->user();
        abort_unless($user->canAny(['attendance.mark', 'attendance.view']), 403);

        $validated = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'q' => ['nullable', 'string', 'max:100'],
        ]);

        $logs = WorkLog::query()
            ->with('editor:id,name')
            ->where('user_id', $user->id)
            ->when($validated['from'] ?? null, fn ($q, $from) => $q->where('period_start', '>=', Carbon::parse($from)->startOfDay()))
            ->when($validated['to'] ?? null, fn ($q, $to) => $q->where('period_start', '<=', Carbon::parse($to)->endOfDay()))
            ->when($validated['q'] ?? null, fn ($q, $term) => $q->where('summary', 'like', '%'.addcslashes($term, '%_\\').'%'))
            ->orderByDesc('period_start')
            ->paginate(30)
            ->withQueryString()
            ->through(fn (WorkLog $log) => Present::log($log));

        return Inertia::render('WorkLog/Mine', [
            'logs' => $logs,
            'filters' => ['from' => $validated['from'] ?? null, 'to' => $validated['to'] ?? null, 'q' => $validated['q'] ?? ''],
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $user = $request->user();
        abort_unless($user->can('attendance.mark'), 403);

        $validated = $request->validate([
            ...Location::rules(),
            'slot' => ['nullable', 'integer', 'min:1', 'max:48'],
            'summary' => ['required', 'string', 'min:10', 'max:2000'],
            'photo' => ['required', 'file', 'image', 'mimes:jpeg,jpg,png,webp', 'max:'.self::PHOTO_MAX_KB],
        ], [
            ...Location::messages(),
            'summary.required' => 'Say what you have been doing.',
            'summary.min' => 'Write a little more — at least 10 characters.',
            'photo.required' => 'Take a photo of where you are.',
            'photo.image' => 'That is not a photo. Take one with the camera.',
        ]);

        $day = AttendanceDay::query()
            ->where('user_id', $user->id)
            ->whereDate('date', today()->toDateString())
            ->open()
            ->first();

        if ($day === null) {
            throw ValidationException::withMessages(['summary' => 'Check in first. Work logs are written while you are checked in.']);
        }

        $due = WorkLogSlots::dueCount($day, now());
        $current = $due + 1;
        $slot = (int) ($validated['slot'] ?? $current);

        if ($slot > $current) {
            throw ValidationException::withMessages(['summary' => 'That hour has not started yet.']);
        }

        [$slotStart, $slotEnd] = WorkLogSlots::period($day, $slot);

        if ($slot <= $due) {
            // An hour that has ended: filling it in, once.
            if ($day->workLogs()->where('slot', $slot)->exists()) {
                throw ValidationException::withMessages(['summary' => 'That hour is already logged.']);
            }

            [$start, $end] = [$slotStart, $slotEnd];
            $late = now()->greaterThan($end->copy()->addMinutes(Settings::int('attendance.late_log_minutes')));
        } else {
            // An update now, in the hour under way: it covers the time since the
            // last update in this hour, or since the hour began.
            $previous = $day->workLogs()->where('slot', $slot)->max('period_end');
            $start = $previous ? Carbon::parse($previous)->max($slotStart) : $slotStart;
            $end = now();
            $late = false;
        }

        $log = WorkLog::create([
            ...Location::columns($validated, $request),
            'attendance_day_id' => $day->id,
            'user_id' => $user->id,
            'slot' => $slot,
            'period_start' => $start,
            'period_end' => $end,
            'summary' => trim($validated['summary']),
            'photo_path' => self::storePhoto($request, $user->id),
            'logged_at' => now(),
            'is_late' => $late,
        ]);

        GeocodeLocation::soon(WorkLog::class, $log->id);
        self::tellAdmin($log, $user);

        return back()->with('success', 'Logged '.$start->format('g:i').'–'.$end->format('g:i a').'.'.($late ? ' Marked as late.' : ''));
    }

    /** The photo on a log: its author, and whoever can see everybody's attendance. */
    public function photo(Request $request, WorkLog $log): StreamedResponse
    {
        $user = $request->user();
        abort_unless($log->user_id === $user->id || $user->can('attendance.view.all'), 403);
        abort_unless($log->photo_path && Storage::disk('workfiles')->exists($log->photo_path), 404);

        return Storage::disk('workfiles')->response($log->photo_path, null, [
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    /** Save the uploaded photo to the private disk; null when there is none. */
    public static function storePhoto(Request $request, int $userId): ?string
    {
        $file = $request->file('photo');

        return $file ? $file->store("worklogs/{$userId}/".now()->format('Y-m'), 'workfiles') : null;
    }

    /** Admin hears about every update — that is what they asked for. */
    public static function tellAdmin(WorkLog $log, User $author): void
    {
        Notifier::toPermission(
            'attendance.view.all',
            'worklog_posted',
            "{$author->name} posted a work update",
            Str::limit($log->summary, 140),
            '/attendance/logs?user='.$author->id,
            $author,
        );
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

        $photo = $log->photo_path;
        $log->delete();

        if ($photo) {
            Storage::disk('workfiles')->delete($photo);
        }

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
