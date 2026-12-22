<?php

namespace App\Http\Controllers;

use App\Models\AttendanceDay;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Models\WorkLog;
use App\Services\Attendance\AttendanceCalculator;
use App\Services\Attendance\Present;
use App\Services\Attendance\WorkLogSlots;
use App\Support\Csv;
use Carbon\CarbonPeriod;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Spatie\Activitylog\Models\Activity;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Attendance as Admin sees it: who is in right now, one person's month, the
 * register, and every work log.
 *
 * Reading needs `attendance.view.all`. Changing anything — adding a day,
 * rewriting a check-in, deleting a log — needs `attendance.manage`, and every
 * change lands in the audit log through the Auditable trait on the models.
 */
class AttendanceAdminController extends Controller
{
    public function __construct(private readonly AttendanceCalculator $calculator) {}

    /** The live board: everybody expected at work today and where they are. */
    public function today(Request $request): Response
    {
        $date = $this->date($request);

        $people = $this->expected();
        $days = AttendanceDay::query()
            ->whereDate('date', $date->toDateString())
            ->whereIn('user_id', $people->pluck('id'))
            ->with(['workLogs' => fn ($q) => $q->select('id', 'attendance_day_id', 'slot', 'period_end', 'logged_at', 'summary', 'is_late')])
            ->get()
            ->keyBy('user_id');

        $leave = LeaveRequest::query()
            ->approved()
            ->overlapping($date->toDateString(), $date->toDateString())
            ->with('type:id,name')
            ->get()
            ->keyBy('user_id');

        $holiday = \App\Models\Holiday::query()->whereDate('date', $date->toDateString())->value('name');

        $rows = $people->map(function (User $user) use ($days, $leave, $date, $holiday) {
            $day = $days->get($user->id);
            $shift = \App\Models\Shift::forUser($user, $day?->shift_id);
            $dayOff = $holiday !== null || $shift->isWeekOff($date);
            $logs = $day?->workLogs ?? collect();
            $last = $logs->sortByDesc('logged_at')->first();
            $missing = $day ? count(WorkLogSlots::missing($day, $date->isToday() ? now() : $date->copy()->endOfDay(), $logs->pluck('slot')->map(fn ($s) => (int) $s)->all())) : 0;

            $state = match (true) {
                $day?->isOpen() => 'in',
                $day?->check_out_at !== null => 'out',
                $leave->has($user->id) && ! $leave[$user->id]->isHalfDay() => 'leave',
                $dayOff || in_array($day?->status, ['holiday', 'week_off'], true) => 'off',
                default => 'not_in',
            };

            return [
                'user' => $this->personData($user),
                'state' => $state,
                'day' => $day ? Present::day($day) : null,
                'reason' => $day ? Present::reason($day, $shift, $holiday) : null,
                'starts_at' => $shift->start_time ? substr((string) $shift->start_time, 0, 5) : null,
                'off_reason' => $holiday !== null ? "Holiday: {$holiday}" : ($shift->isWeekOff($date) ? 'Weekly day off' : null),
                'leave' => $leave->has($user->id) ? [
                    'type' => $leave[$user->id]->type?->name,
                    'half_day' => $leave[$user->id]->half_day,
                ] : null,
                'logs_count' => $logs->count(),
                'missing_count' => $missing,
                'last_log' => $last ? [
                    'logged_at' => $last->logged_at?->toIso8601String(),
                    'summary' => $last->summary,
                    'is_late' => $last->is_late,
                ] : null,
            ];
        })->values();

        return Inertia::render('Attendance/Today', [
            'date' => $date->toDateString(),
            'rows' => $rows,
            'totals' => [
                'expected' => $rows->count(),
                'in' => $rows->where('state', 'in')->count(),
                'out' => $rows->where('state', 'out')->count(),
                'late' => $rows->filter(fn ($r) => ($r['day']['late_minutes'] ?? 0) > 0)->count(),
                'leave' => $rows->where('state', 'leave')->count(),
                'not_in' => $rows->where('state', 'not_in')->count(),
                'off' => $rows->where('state', 'off')->count(),
                'missing_logs' => $rows->sum('missing_count'),
            ],
            'roles' => $people->flatMap(fn (User $u) => $u->getRoleNames())->unique()->values(),
        ]);
    }

    /** One person's month, day by day, with every log and where it was written. */
    public function person(Request $request, User $user): Response
    {
        $month = $this->month($request);
        $calendar = AttendanceController::calendar($user, $month, withLogs: true);

        // The audit trail for the month's days and logs, newest first.
        $dayIds = collect($calendar)->pluck('id')->filter()->all();
        $logIds = collect($calendar)->flatMap(fn ($d) => collect($d['logs'] ?? [])->pluck('id'))->all();

        $history = Activity::query()
            ->with('causer:id,name')
            ->where(function (Builder $q) use ($dayIds, $logIds) {
                $q->where(fn ($q) => $q->where('subject_type', AttendanceDay::class)->whereIn('subject_id', $dayIds ?: [0]))
                    ->orWhere(fn ($q) => $q->where('subject_type', WorkLog::class)->whereIn('subject_id', $logIds ?: [0]));
            })
            ->where('causer_id', '!=', $user->id)
            ->latest()
            ->take(30)
            ->get()
            ->map(fn (Activity $a) => [
                'id' => $a->id,
                'event' => $a->event,
                'what' => $a->subject_type === WorkLog::class ? 'work log' : 'day',
                'by' => $a->causer?->name,
                'at' => $a->created_at?->toIso8601String(),
                'changes' => array_keys((array) ($a->properties['attributes'] ?? [])),
            ]);

        return Inertia::render('Attendance/Person', [
            'person' => [...$this->personData($user), 'shift' => \App\Models\Shift::forUser($user)->name],
            'month' => $month->format('Y-m'),
            'days' => $calendar,
            'totals' => $this->totals(collect($calendar)),
            'history' => $history,
            'statuses' => collect(Present::STATUS_LABELS)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values(),
            'hours' => Present::hours($user),
            'shifts' => \App\Models\Shift::query()->orderBy('name')->get(['id', 'name', 'start_time', 'end_time', 'is_default'])
                ->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'start' => substr((string) $s->start_time, 0, 5), 'end' => substr((string) $s->end_time, 0, 5), 'is_default' => $s->is_default]),
            'canSetHours' => $request->user()->can('attendance.setup'),
        ]);
    }

    public function storeDay(Request $request, User $user): RedirectResponse
    {
        $validated = $this->validateDay($request, creating: true);

        $exists = AttendanceDay::query()->where('user_id', $user->id)->whereDate('date', $validated['date'])->exists();

        if ($exists) {
            throw ValidationException::withMessages(['date' => 'That day already has a record. Edit it instead.']);
        }

        $day = new AttendanceDay(['user_id' => $user->id, 'date' => $validated['date']]);
        $day->setRelation('user', $user);
        $this->calculator->snapshotShift($day, $user);
        $this->fillDay($day, $validated);
        $this->calculator->apply($day)->save();

        return back()->with('success', 'Day added for '.$user->name.'.');
    }

    public function updateDay(Request $request, AttendanceDay $day): RedirectResponse
    {
        $validated = $this->validateDay($request, creating: false, day: $day);

        $this->fillDay($day, $validated);
        $this->calculator->apply($day)->save();

        return back()->with('success', 'Day updated.');
    }

    public function destroyDay(Request $request, AttendanceDay $day): RedirectResponse
    {
        abort_unless($request->user()->can('attendance.manage'), 403);

        // Logs go with it; delete them one by one so each lands in the audit log.
        $day->workLogs()->get()->each->delete();
        $day->delete();

        return back()->with('success', 'Day deleted, with its work logs.');
    }

    /** People by days, one letter a cell. */
    public function register(Request $request): Response
    {
        $month = $this->month($request);

        return Inertia::render('Attendance/Register', [
            'month' => $month->format('Y-m'),
            'dates' => collect(CarbonPeriod::create($month->copy()->startOfMonth(), $month->copy()->endOfMonth()))
                ->map(fn (Carbon $d) => ['date' => $d->toDateString(), 'day' => $d->day, 'weekday' => $d->format('D')])
                ->values(),
            'rows' => $this->registerRows($month),
            'codes' => Present::STATUS_CODES,
            'labels' => Present::STATUS_LABELS,
        ]);
    }

    public function export(Request $request): StreamedResponse
    {
        $month = $this->month($request);
        $rows = $this->registerRows($month);
        $dates = collect(CarbonPeriod::create($month->copy()->startOfMonth(), $month->copy()->endOfMonth()));

        return response()->streamDownload(function () use ($rows, $dates) {
            $out = fopen('php://output', 'w');
            Csv::put($out, [
                'Name', 'Email', 'Role',
                ...$dates->map(fn (Carbon $d) => $d->format('j D'))->all(),
                'Present', 'Late', 'Half day', 'Absent', 'On leave', 'Hours worked', 'Overtime hours', 'Late minutes',
            ]);

            foreach ($rows as $row) {
                Csv::put($out, [
                    $row['user']['name'],
                    $row['user']['email'],
                    $row['user']['role'],
                    ...array_map(fn ($cell) => $cell['status'] ? (Present::STATUS_CODES[$cell['status']] ?? '') : '', $row['cells']),
                    $row['totals']['present'],
                    $row['totals']['late'],
                    $row['totals']['half_day'],
                    $row['totals']['absent'],
                    $row['totals']['on_leave'],
                    round($row['totals']['worked_minutes'] / 60, 1),
                    round($row['totals']['overtime_minutes'] / 60, 1),
                    $row['totals']['late_minutes'],
                ]);
            }

            fclose($out);
        }, 'attendance-'.$month->format('Y-m').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** Every work log, newest first, searchable. */
    public function logs(Request $request): Response
    {
        $filters = $request->validate([
            'user' => ['nullable', 'integer'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'q' => ['nullable', 'string', 'max:100'],
            'late' => ['nullable', 'boolean'],
        ]);

        $logs = WorkLog::query()
            ->with(['user:id,name,avatar_path,job_title', 'editor:id,name'])
            ->when($filters['user'] ?? null, fn ($q, $id) => $q->where('user_id', $id))
            ->when($filters['from'] ?? null, fn ($q, $d) => $q->where('period_start', '>=', Carbon::parse($d)->startOfDay()))
            ->when($filters['to'] ?? null, fn ($q, $d) => $q->where('period_start', '<=', Carbon::parse($d)->endOfDay()))
            ->when($filters['q'] ?? null, fn ($q, $text) => $q->where('summary', 'like', '%'.str_replace(['%', '_'], ['\%', '\_'], $text).'%'))
            ->when($filters['late'] ?? false, fn ($q) => $q->where('is_late', true))
            ->orderByDesc('period_start')
            ->paginate(30)
            ->withQueryString()
            ->through(fn (WorkLog $log) => [...Present::log($log), 'user' => $this->personData($log->user)]);

        return Inertia::render('Attendance/Logs', [
            'logs' => $logs,
            'filters' => [
                'user' => $filters['user'] ?? null,
                'from' => $filters['from'] ?? null,
                'to' => $filters['to'] ?? null,
                'q' => $filters['q'] ?? '',
                'late' => (bool) ($filters['late'] ?? false),
            ],
            'people' => $this->expected()->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name])->values(),
        ]);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function registerRows(Carbon $month): array
    {
        return $this->expected()->map(function (User $user) use ($month) {
            $cells = AttendanceController::calendar($user, $month);

            return [
                'user' => [...$this->personData($user), 'email' => $user->email, 'role' => $user->getRoleNames()->first()],
                'cells' => array_map(fn ($c) => [
                    'date' => $c['date'],
                    'status' => $c['status'],
                    'id' => $c['id'],
                    'late_minutes' => $c['late_minutes'] ?? 0,
                    'worked_minutes' => $c['worked_minutes'] ?? 0,
                    'check_in_at' => $c['check_in_at'] ?? null,
                    'check_out_at' => $c['check_out_at'] ?? null,
                    'holiday' => $c['holiday'] ?? null,
                ], $cells),
                'totals' => $this->totals(collect($cells)),
            ];
        })->values()->all();
    }

    /**
     * @param  Collection<int, array<string, mixed>>  $days
     * @return array<string, int>
     */
    private function totals(Collection $days): array
    {
        $count = fn (string $status) => $days->where('status', $status)->count();

        return [
            'present' => $count('present'),
            'late' => $count('late'),
            'half_day' => $count('half_day'),
            'absent' => $count('absent'),
            'on_leave' => $count('on_leave'),
            'holiday' => $count('holiday'),
            'week_off' => $count('week_off'),
            'worked_minutes' => (int) $days->sum(fn ($d) => $d['worked_minutes'] ?? 0),
            'overtime_minutes' => (int) $days->sum(fn ($d) => $d['overtime_minutes'] ?? 0),
            'late_minutes' => (int) $days->sum(fn ($d) => $d['late_minutes'] ?? 0),
        ];
    }

    /**
     * Everybody who is expected to check in: active and holding `attendance.mark`.
     *
     * @return Collection<int, User>
     */
    private function expected(): Collection
    {
        return User::query()
            ->active()
            ->with('roles:id,name')
            ->orderBy('name')
            ->get()
            ->filter(fn (User $user) => $user->can('attendance.mark'))
            ->values();
    }

    /**
     * @return array<string, mixed>
     */
    private function personData(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'initials' => $user->initials(),
            'avatar_url' => $user->avatarUrl(),
            'job_title' => $user->job_title,
            'team' => $user->team,
            'roles' => $user->relationLoaded('roles') ? $user->getRoleNames()->all() : [],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function validateDay(Request $request, bool $creating, ?AttendanceDay $day = null): array
    {
        abort_unless($request->user()->can('attendance.manage'), 403);

        $validated = $request->validate([
            'date' => [$creating ? 'required' : 'prohibited', 'date', 'before_or_equal:today'],
            'check_in' => ['nullable', 'date_format:H:i'],
            'check_out' => ['nullable', 'date_format:H:i'],
            'status' => ['nullable', Rule::in(['auto', ...AttendanceDay::STATUSES])],
            'admin_note' => ['nullable', 'string', 'max:1000'],
        ]);

        if (! empty($validated['check_out']) && empty($validated['check_in'])) {
            throw ValidationException::withMessages(['check_in' => 'A check-out needs a check-in.']);
        }

        if (! empty($validated['check_in']) && ! empty($validated['check_out']) && $validated['check_out'] <= $validated['check_in']) {
            throw ValidationException::withMessages(['check_out' => 'Check-out must be after check-in.']);
        }

        return $validated;
    }

    /**
     * @param  array<string, mixed>  $validated
     */
    private function fillDay(AttendanceDay $day, array $validated): void
    {
        $date = $day->date instanceof Carbon ? $day->date->toDateString() : (string) $day->date;
        $in = ! empty($validated['check_in']) ? Carbon::parse("{$date} {$validated['check_in']}") : null;
        $out = ! empty($validated['check_out']) ? Carbon::parse("{$date} {$validated['check_out']}") : null;

        $day->fill([
            'check_in_at' => $in,
            'check_out_at' => $out,
            'admin_note' => $validated['admin_note'] ?? $day->admin_note,
        ]);

        if (($validated['status'] ?? 'auto') === 'auto') {
            $day->status_locked = false;
        } else {
            $day->status = $validated['status'];
            $day->status_locked = true;
        }

        if ($out !== null) {
            $day->auto_closed = false;
        }
    }

    private function month(Request $request): Carbon
    {
        $value = (string) $request->query('month', '');

        return preg_match('/^\d{4}-\d{2}$/', $value) ? Carbon::createFromFormat('Y-m-d', $value.'-01')->startOfDay() : today()->startOfMonth();
    }

    private function date(Request $request): Carbon
    {
        $value = (string) $request->query('date', '');

        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) ? Carbon::parse($value)->startOfDay() : today();
    }
}
