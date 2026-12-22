<?php

namespace App\Http\Controllers;

use App\Models\Holiday;
use App\Models\LeaveAllocation;
use App\Models\LeaveType;
use App\Models\Shift;
use App\Models\User;
use App\Services\Attendance\Present;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Everything attendance is measured against: shifts, holidays and week-offs,
 * leave types, and who works which shift with how much leave.
 *
 * One page with tabs rather than four, because they are set up together and
 * changed rarely. Shifts and holidays need `attendance.setup`; leave types and
 * balances need `leave.manage`.
 */
class AttendanceSetupController extends Controller
{
    public function index(Request $request): Response
    {
        $user = $request->user();
        abort_unless($user->canAny(['attendance.setup', 'leave.manage']), 403);

        $year = (int) $request->query('year', (string) now()->year);

        return Inertia::render('Attendance/Setup', [
            'year' => $year,
            'shifts' => Shift::query()->withCount('users')->orderByDesc('is_default')->orderBy('name')->get()->map(fn (Shift $s) => [
                'id' => $s->id,
                'name' => $s->name,
                'start_time' => substr((string) $s->start_time, 0, 5),
                'end_time' => substr((string) $s->end_time, 0, 5),
                'grace_minutes' => $s->grace_minutes,
                'half_day_minutes' => $s->half_day_minutes,
                'full_day_minutes' => $s->full_day_minutes,
                'week_offs' => array_map('intval', $s->week_offs ?? []),
                'is_default' => $s->is_default,
                'users_count' => $s->users_count,
            ]),
            'holidays' => Holiday::query()->whereYear('date', $year)->orderBy('date')->get()->map(fn (Holiday $h) => [
                'id' => $h->id,
                'date' => $h->date->toDateString(),
                'name' => $h->name,
            ]),
            'leaveTypes' => LeaveType::query()->withCount('requests')->orderBy('id')->get()->map(fn (LeaveType $t) => [
                'id' => $t->id,
                'name' => $t->name,
                'code' => $t->code,
                'annual_days' => $t->annual_days,
                'is_paid' => $t->is_paid,
                'color' => $t->color,
                'is_active' => $t->is_active,
                'requests_count' => $t->requests_count,
            ]),
            'people' => User::query()->active()->orderBy('name')->get()
                ->filter(fn (User $u) => $u->canAny(['attendance.mark', 'leave.request']))
                ->map(fn (User $u) => [
                    'id' => $u->id,
                    'name' => $u->name,
                    'initials' => $u->initials(),
                    'avatar_url' => $u->avatarUrl(),
                    'job_title' => $u->job_title,
                    'shift_id' => $u->shift_id,
                    'hours' => Present::hours($u),
                    'allocations' => LeaveAllocation::query()
                        ->where('user_id', $u->id)
                        ->where('year', $year)
                        ->pluck('days', 'leave_type_id'),
                ])->values(),
            'can' => [
                'setup' => $user->can('attendance.setup'),
                'leave' => $user->can('leave.manage'),
            ],
        ]);
    }

    // ── Shifts ─────────────────────────────────────────────────────────────

    public function storeShift(Request $request): RedirectResponse
    {
        $this->authorizeSetup($request);
        $data = $this->shiftData($request);

        DB::transaction(function () use ($data) {
            if ($data['is_default'] || ! Shift::query()->exists()) {
                Shift::query()->where('is_default', true)->update(['is_default' => false]);
                $data['is_default'] = true;
            }

            Shift::create($data);
        });

        return back()->with('success', 'Shift added.');
    }

    public function updateShift(Request $request, Shift $shift): RedirectResponse
    {
        $this->authorizeSetup($request);
        $data = $this->shiftData($request);

        DB::transaction(function () use ($data, $shift) {
            if ($data['is_default']) {
                Shift::query()->whereKeyNot($shift->id)->where('is_default', true)->get()->each->update(['is_default' => false]);
            } elseif ($shift->is_default) {
                $data['is_default'] = true; // There must always be one.
            }

            $shift->update($data);
        });

        return back()->with('success', 'Shift saved. Days already recorded keep the hours they had.');
    }

    public function destroyShift(Request $request, Shift $shift): RedirectResponse
    {
        $this->authorizeSetup($request);

        if ($shift->is_default) {
            throw ValidationException::withMessages(['shift' => 'Make another shift the default before deleting this one.']);
        }

        $shift->delete();

        return back()->with('success', 'Shift deleted. Its people now work the default shift.');
    }

    public function assignShift(Request $request, User $user): RedirectResponse
    {
        $this->authorizeSetup($request);

        $validated = $request->validate([
            'shift_id' => ['nullable', 'integer', Rule::exists('shifts', 'id')],
        ]);

        $user->update(['shift_id' => $validated['shift_id'] ?? null]);

        return back()->with('success', "{$user->name}'s shift updated.");
    }

    /**
     * A person's regular working time: their shift, and optionally their own
     * start, end and week-offs on top of it.
     *
     * Applies from their next check-in; a day already under way keeps the
     * hours it started with.
     */
    public function workingHours(Request $request, User $user): RedirectResponse
    {
        $this->authorizeSetup($request);

        $validated = $request->validate([
            'shift_id' => ['nullable', 'integer', Rule::exists('shifts', 'id')],
            'own_hours' => ['required', 'boolean'],
            'start_time' => ['exclude_unless:own_hours,true', 'required', 'date_format:H:i'],
            'end_time' => ['exclude_unless:own_hours,true', 'required', 'date_format:H:i', 'after:start_time'],
            'week_offs' => ['exclude_unless:own_hours,true', 'present', 'array', 'max:6'],
            'week_offs.*' => ['integer', 'between:0,6', 'distinct'],
        ], [
            'end_time.after' => 'The day has to end after it starts. Overnight hours are not supported.',
            'week_offs.max' => 'At least one day a week has to be a working day.',
        ]);

        $own = (bool) $validated['own_hours'];

        $user->update([
            'shift_id' => $validated['shift_id'] ?? null,
            'work_start_time' => $own ? $validated['start_time'] : null,
            'work_end_time' => $own ? $validated['end_time'] : null,
            'work_week_offs' => $own ? array_values(array_map('intval', $validated['week_offs'] ?? [])) : null,
        ]);

        return back()->with('success', "{$user->name}'s working hours updated. They apply from the next check-in.");
    }

    // ── Holidays ───────────────────────────────────────────────────────────

    public function storeHoliday(Request $request): RedirectResponse
    {
        $this->authorizeSetup($request);

        $validated = $request->validate([
            'date' => ['required', 'date', Rule::unique('holidays', 'date')],
            'name' => ['required', 'string', 'max:120'],
        ], ['date.unique' => 'There is already a holiday on that date.']);

        Holiday::create($validated);

        return back()->with('success', 'Holiday added.');
    }

    public function updateHoliday(Request $request, Holiday $holiday): RedirectResponse
    {
        $this->authorizeSetup($request);

        $validated = $request->validate([
            'date' => ['required', 'date', Rule::unique('holidays', 'date')->ignore($holiday->id)],
            'name' => ['required', 'string', 'max:120'],
        ], ['date.unique' => 'There is already a holiday on that date.']);

        $holiday->update($validated);

        return back()->with('success', 'Holiday saved.');
    }

    public function destroyHoliday(Request $request, Holiday $holiday): RedirectResponse
    {
        $this->authorizeSetup($request);
        $holiday->delete();

        return back()->with('success', 'Holiday removed.');
    }

    // ── Leave types and balances ───────────────────────────────────────────

    public function storeLeaveType(Request $request): RedirectResponse
    {
        abort_unless($request->user()->can('leave.manage'), 403);

        LeaveType::create($this->leaveTypeData($request));

        return back()->with('success', 'Leave type added.');
    }

    public function updateLeaveType(Request $request, LeaveType $type): RedirectResponse
    {
        abort_unless($request->user()->can('leave.manage'), 403);

        $type->update($this->leaveTypeData($request, $type));

        return back()->with('success', 'Leave type saved.');
    }

    public function destroyLeaveType(Request $request, LeaveType $type): RedirectResponse
    {
        abort_unless($request->user()->can('leave.manage'), 403);

        if ($type->requests()->exists()) {
            throw ValidationException::withMessages([
                'type' => 'Leave has been taken as '.$type->name.'. Switch it off instead, so past requests keep their type.',
            ]);
        }

        $type->delete();

        return back()->with('success', 'Leave type deleted.');
    }

    /** One person's allowance of each type for a year; blank means the type's default. */
    public function allocations(Request $request, User $user): RedirectResponse
    {
        abort_unless($request->user()->can('leave.manage'), 403);

        $validated = $request->validate([
            'year' => ['required', 'integer', 'min:2000', 'max:2100'],
            'allocations' => ['array'],
            'allocations.*' => ['nullable', 'numeric', 'min:0', 'max:365'],
        ]);

        foreach ($validated['allocations'] ?? [] as $typeId => $days) {
            $where = ['user_id' => $user->id, 'leave_type_id' => (int) $typeId, 'year' => $validated['year']];

            if ($days === null || $days === '') {
                LeaveAllocation::query()->where($where)->get()->each->delete();
            } else {
                LeaveAllocation::updateOrCreate($where, ['days' => (float) $days]);
            }
        }

        return back()->with('success', "{$user->name}'s leave balance saved.");
    }

    private function authorizeSetup(Request $request): void
    {
        abort_unless($request->user()->can('attendance.setup'), 403);
    }

    /**
     * @return array<string, mixed>
     */
    private function shiftData(Request $request): array
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
            'grace_minutes' => ['required', 'integer', 'min:0', 'max:240'],
            'half_day_minutes' => ['required', 'integer', 'min:30', 'max:1440'],
            'full_day_minutes' => ['required', 'integer', 'min:30', 'max:1440', 'gte:half_day_minutes'],
            'week_offs' => ['array'],
            'week_offs.*' => ['integer', 'between:0,6'],
            'is_default' => ['boolean'],
        ], [
            'end_time.after' => 'The shift must end after it starts. Night shifts across midnight are not supported yet.',
            'full_day_minutes.gte' => 'A full day cannot be shorter than a half day.',
        ]);

        return [
            ...$validated,
            'week_offs' => array_values(array_unique(array_map('intval', $validated['week_offs'] ?? []))),
            'is_default' => (bool) ($validated['is_default'] ?? false),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function leaveTypeData(Request $request, ?LeaveType $type = null): array
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'code' => ['required', 'string', 'max:10', 'alpha_dash', Rule::unique('leave_types', 'code')->ignore($type?->id)],
            'annual_days' => ['nullable', 'numeric', 'min:0', 'max:365'],
            'is_paid' => ['boolean'],
            'color' => ['required', Rule::in(LeaveType::COLORS)],
            'is_active' => ['boolean'],
        ]);

        return [
            ...$validated,
            'code' => strtoupper($validated['code']),
            'annual_days' => $validated['annual_days'] ?? null,
            'is_paid' => (bool) ($validated['is_paid'] ?? true),
            'is_active' => (bool) ($validated['is_active'] ?? true),
        ];
    }
}
