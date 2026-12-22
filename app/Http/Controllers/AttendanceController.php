<?php

namespace App\Http\Controllers;

use App\Jobs\GeocodeLocation;
use App\Models\AttendanceCorrection;
use App\Models\AttendanceDay;
use App\Models\Holiday;
use App\Models\User;
use App\Models\WorkLog;
use App\Services\Attendance\AttendanceCalculator;
use App\Services\Attendance\Location;
use App\Services\Attendance\Present;
use App\Services\Attendance\WorkLogSlots;
use App\Support\Settings;
use Carbon\CarbonPeriod;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * An employee's own attendance: checking in and out, and their month.
 *
 * Every write here carries the position the browser reported at that moment.
 * The address is looked up after the response (see GeocodeLocation), so a slow
 * map service never holds up somebody standing at the door.
 */
class AttendanceController extends Controller
{
    public function __construct(private readonly AttendanceCalculator $calculator) {}

    public function index(Request $request): Response|RedirectResponse
    {
        $user = $request->user();

        // Admin runs attendance rather than keeping one; send them to the board.
        if (! $user->can('attendance.mark') && $user->can('attendance.view.all')) {
            return redirect()->route('attendance.today');
        }

        abort_unless($user->canAny(['attendance.mark', 'attendance.view']), 403);

        $month = $this->month($request);

        return Inertia::render('Attendance/Index', [
            'month' => $month->format('Y-m'),
            'calendar' => self::calendar($user, $month, withLogs: true),
            'today' => Present::state($user),
            'todayLogs' => $this->todayLogs($user),
            'corrections' => AttendanceCorrection::query()
                ->where('user_id', $user->id)
                ->latest()
                ->take(10)
                ->get()
                ->map(fn (AttendanceCorrection $c) => [
                    'id' => $c->id,
                    'date' => $c->date->toDateString(),
                    'check_in_at' => $c->check_in_at?->toIso8601String(),
                    'check_out_at' => $c->check_out_at?->toIso8601String(),
                    'reason' => $c->reason,
                    'status' => $c->status,
                    'review_note' => $c->review_note,
                ]),
            'canMark' => $user->can('attendance.mark'),
            'lateLogMinutes' => Settings::int('attendance.late_log_minutes'),
        ]);
    }

    /**
     * Store a place name the browser looked up for a position saved without one.
     *
     * Only fills an empty address — never replaces one — and only for the
     * person's own record or for whoever may see everybody's.
     */
    public function fillPlace(Request $request, string $type, int $id, string $which): \Illuminate\Http\Response
    {
        $validated = $request->validate(['address' => ['required', 'string', 'max:500']]);

        [$record, $prefix] = match (true) {
            $type === 'log' && $which === 'log' => [WorkLog::query()->findOrFail($id), ''],
            $type === 'day' && in_array($which, ['in', 'out'], true) => [AttendanceDay::query()->findOrFail($id), $which === 'in' ? 'check_in_' : 'check_out_'],
            default => abort(404),
        };

        $user = $request->user();
        abort_unless($record->user_id === $user->id || $user->can('attendance.view.all'), 403);

        if ($record->getAttribute("{$prefix}lat") !== null && $record->getAttribute("{$prefix}address") === null) {
            $columns = Location::columns(['lat' => $record->getAttribute("{$prefix}lat"), 'lng' => $record->getAttribute("{$prefix}lng"), 'accuracy' => 0, 'address' => $validated['address']], $request, $prefix);
            $record->forceFill(["{$prefix}address" => $columns["{$prefix}address"]])->saveQuietly();
        }

        return response()->noContent();
    }

    /** The chip's state, polled every few minutes in case another device changed it. */
    public function status(Request $request): JsonResponse
    {
        return response()->json(Present::state($request->user()));
    }

    public function checkIn(Request $request): RedirectResponse
    {
        $user = $request->user();
        abort_unless($user->can('attendance.mark'), 403);

        $validated = $request->validate(Location::rules(), Location::messages());

        $day = DB::transaction(function () use ($user, $validated, $request) {
            $day = AttendanceDay::query()
                ->where('user_id', $user->id)
                ->whereDate('date', today()->toDateString())
                ->lockForUpdate()
                ->first();

            if ($day?->check_in_at !== null) {
                throw ValidationException::withMessages([
                    'lat' => 'You have already checked in today, at '.$day->check_in_at->format('g:i a').'.',
                ]);
            }

            $day ??= new AttendanceDay(['user_id' => $user->id, 'date' => today()->toDateString()]);
            $day->setRelation('user', $user);

            $this->calculator->snapshotShift($day, $user);
            $day->fill([
                ...Location::columns($validated, $request, 'check_in_'),
                'check_in_at' => now(),
                'log_interval_minutes' => Settings::int('attendance.log_interval_minutes'),
                'last_reminded_slot' => 0,
                'missed_alert_sent' => false,
            ]);

            $this->calculator->apply($day)->save();

            return $day;
        });

        GeocodeLocation::soon(AttendanceDay::class, $day->id, 'check_in_');

        $next = WorkLogSlots::nextDueAt($day, now());
        $late = $day->late_minutes > 0 ? " You are {$day->late_minutes} min late." : '';

        return back()->with('success', 'Checked in at '.$day->check_in_at->format('g:i a').'.'.$late
            .($next ? ' Your first work log is due at '.$next->format('g:i a').'.' : ''));
    }

    public function checkOut(Request $request): RedirectResponse
    {
        $user = $request->user();
        abort_unless($user->can('attendance.mark'), 403);

        $day = AttendanceDay::query()
            ->where('user_id', $user->id)
            ->whereDate('date', today()->toDateString())
            ->open()
            ->first();

        if ($day === null) {
            throw ValidationException::withMessages(['summary' => 'You are not checked in.']);
        }

        $now = now();
        $final = WorkLogSlots::finalSlot($day, $now);
        $needsSummary = $final['minutes'] >= WorkLogSlots::FINAL_SLOT_MIN_MINUTES
            && ! $day->workLogs()->where('slot', $final['slot'])->exists();

        $validated = $request->validate([
            ...Location::rules(),
            'summary' => [$needsSummary ? 'required' : 'nullable', 'string', 'min:10', 'max:2000'],
            // The closing update is a work log like any other, so it carries a photo too.
            'photo' => ['required_with:summary', 'nullable', 'file', 'image', 'mimes:jpeg,jpg,png,webp', 'max:8192'],
        ], [
            ...Location::messages(),
            'summary.required' => 'Say what you did since '.$final['start']->format('g:i a').' before checking out.',
            'summary.min' => 'Write a little more — at least 10 characters.',
            'photo.required_with' => 'Take a photo of where you are.',
        ]);

        $log = null;

        DB::transaction(function () use ($day, $validated, $request, $now, $final, $user, &$log) {
            $location = Location::columns($validated, $request);

            if (! empty($validated['summary'])) {
                $log = WorkLog::create([
                    ...$location,
                    'attendance_day_id' => $day->id,
                    'user_id' => $user->id,
                    'slot' => $final['slot'],
                    'period_start' => $final['start'],
                    'period_end' => $now,
                    'summary' => trim($validated['summary']),
                    'photo_path' => WorkLogController::storePhoto($request, $user->id),
                    'logged_at' => $now,
                    'is_late' => false,
                ]);

                GeocodeLocation::soon(WorkLog::class, $log->id);
            }

            $day->fill([
                ...Location::columns($validated, $request, 'check_out_'),
                'check_out_at' => $now,
            ]);

            $this->calculator->apply($day)->save();
        });

        GeocodeLocation::soon(AttendanceDay::class, $day->id, 'check_out_');

        if ($log !== null) {
            WorkLogController::tellAdmin($log, $user);
        }

        $hours = intdiv($day->worked_minutes, 60);
        $minutes = $day->worked_minutes % 60;

        return back()->with('success', "Checked out. You worked {$hours}h {$minutes}m today.");
    }

    /**
     * Every day of a month for one person, including the days with no row yet.
     *
     * A day with no row is drawn from what it would be: a holiday, a week-off,
     * absent if it is in the past, or blank if it is still to come.
     *
     * @return list<array<string, mixed>>
     */
    public static function calendar(User $user, Carbon $month, bool $withLogs = false): array
    {
        $from = $month->copy()->startOfMonth();
        $to = $month->copy()->endOfMonth();

        $days = AttendanceDay::query()
            ->where('user_id', $user->id)
            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
            ->when($withLogs, fn ($q) => $q->with(['workLogs.editor:id,name']))
            ->get()
            ->keyBy(fn (AttendanceDay $day) => $day->date->toDateString());

        $holidays = Holiday::query()
            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
            ->get()
            ->keyBy(fn (Holiday $h) => $h->date->toDateString());

        $shift = \App\Models\Shift::forUser($user);
        $since = $user->created_at?->toDateString();
        $rows = [];
        $shiftFor = [];

        foreach (CarbonPeriod::create($from, $to) as $date) {
            $key = $date->toDateString();
            $day = $days->get($key);

            if ($day !== null) {
                $shiftFor[$day->shift_id ?? 0] ??= \App\Models\Shift::forUser($user, $day->shift_id);
                $holiday = $holidays->get($key)?->name;
                $rows[] = [
                    ...Present::day($day, $withLogs),
                    'holiday' => $holiday,
                    'reason' => Present::reason($day, $shiftFor[$day->shift_id ?? 0], $holiday),
                ];

                continue;
            }

            $status = match (true) {
                $holidays->has($key) => 'holiday',
                $shift->isWeekOff($date) => 'week_off',
                $key < today()->toDateString() && ($since === null || $key >= $since) => 'absent',
                default => null,
            };

            $rows[] = [
                'id' => null,
                'date' => $key,
                'status' => $status,
                'status_label' => $status ? Present::STATUS_LABELS[$status] : null,
                'holiday' => $holidays->get($key)?->name,
                'reason' => match ($status) {
                    'holiday' => 'Company holiday.',
                    'week_off' => 'Weekly day off.',
                    'absent' => 'Did not check in on a working day.',
                    default => null,
                },
                'logs' => $withLogs ? [] : null,
                'missing' => [],
            ];
        }

        return $rows;
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function todayLogs(User $user): array
    {
        return WorkLog::query()
            ->where('user_id', $user->id)
            ->whereHas('day', fn ($q) => $q->whereDate('date', today()->toDateString()))
            ->orderBy('slot')
            ->get()
            ->map(fn (WorkLog $log) => Present::log($log))
            ->all();
    }

    private function month(Request $request): Carbon
    {
        $value = (string) $request->query('month', '');

        return preg_match('/^\d{4}-\d{2}$/', $value) ? Carbon::createFromFormat('Y-m-d', $value.'-01')->startOfDay() : today()->startOfMonth();
    }
}
