<?php

namespace App\Http\Controllers;

use App\Models\AttendanceDay;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Services\Attendance\AttendanceCalculator;
use App\Services\Attendance\LeaveDays;
use App\Support\Notifier;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Leave: asking for it, and deciding on it.
 *
 * An employee applies; everybody holding `leave.approve` is told; one of them
 * approves or rejects with a note; the employee is told. Approving rewrites the
 * attendance days the leave covers, so the register shows "on leave" rather
 * than "absent" for days that were agreed.
 *
 * `leave.manage` is Admin's full control: record leave for somebody (approved
 * straight away), change any request, or delete it.
 */
class LeaveController extends Controller
{
    public function __construct(private readonly AttendanceCalculator $calculator) {}

    public function index(Request $request): Response
    {
        $user = $request->user();
        abort_unless($user->can('leave.request'), 403);

        $year = (int) $request->query('year', (string) now()->year);

        return Inertia::render('Leave/Index', [
            'year' => $year,
            'balances' => LeaveDays::balances($user, $year),
            'requests' => LeaveRequest::query()
                ->where('user_id', $user->id)
                ->with(['type:id,name,color', 'reviewer:id,name'])
                ->latest('start_date')
                ->take(50)
                ->get()
                ->map(fn (LeaveRequest $r) => $this->row($r)),
            'types' => $this->types(),
            'holidays' => Holiday::query()
                ->whereDate('date', '>=', today()->toDateString())
                ->orderBy('date')
                ->take(8)
                ->get()
                ->map(fn (Holiday $h) => ['id' => $h->id, 'date' => $h->date->toDateString(), 'name' => $h->name]),
        ]);
    }

    /** The approval queue. */
    public function requests(Request $request): Response
    {
        $user = $request->user();
        abort_unless($user->canAny(['leave.approve', 'leave.view.all', 'leave.manage']), 403);

        $tab = $request->query('tab') === 'history' ? 'history' : 'pending';

        $query = LeaveRequest::query()
            ->with(['user:id,name,avatar_path,job_title', 'type:id,name,color', 'reviewer:id,name'])
            ->when($tab === 'pending', fn ($q) => $q->where('status', 'pending')->orderBy('start_date'))
            ->when($tab === 'history', fn ($q) => $q->where('status', '!=', 'pending')->latest('updated_at'));

        return Inertia::render('Leave/Requests', [
            'tab' => $tab,
            'requests' => $query->paginate(25)->withQueryString()->through(fn (LeaveRequest $r) => [
                ...$this->row($r),
                'user' => [
                    'id' => $r->user?->id,
                    'name' => $r->user?->name,
                    'initials' => $r->user?->initials(),
                    'avatar_url' => $r->user?->avatarUrl(),
                    'job_title' => $r->user?->job_title,
                ],
                'balance' => $r->user && $r->type ? LeaveDays::available($r->user, $r->type, $r->start_date->year, $r->id) : null,
            ]),
            'pendingCount' => LeaveRequest::query()->where('status', 'pending')->count(),
            'types' => $this->types(),
            'people' => User::query()->active()->orderBy('name')->get(['id', 'name'])->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name]),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $actor = $request->user();
        $onBehalf = $request->filled('user_id');

        abort_unless($onBehalf ? $actor->can('leave.manage') : $actor->can('leave.request'), 403);

        $validated = $this->validated($request);
        $user = $onBehalf ? User::query()->findOrFail($validated['user_id']) : $actor;
        $type = LeaveType::query()->findOrFail($validated['leave_type_id']);
        $days = $this->countAndCheck($user, $type, $validated);

        $leave = LeaveRequest::create([
            'user_id' => $user->id,
            'leave_type_id' => $type->id,
            'start_date' => $validated['start_date'],
            'end_date' => $validated['end_date'],
            'half_day' => $validated['half_day'],
            'days' => $days,
            'reason' => $validated['reason'] ?? null,
            'status' => $onBehalf ? 'approved' : 'pending',
            'reviewed_by' => $onBehalf ? $actor->id : null,
            'reviewed_at' => $onBehalf ? now() : null,
        ]);

        if ($onBehalf) {
            $this->syncAttendance($leave);
            Notifier::send([$user], 'approved', "{$actor->name} recorded {$this->label($leave)} for you", null, '/leave', $actor);

            return back()->with('success', "Leave recorded for {$user->name}.");
        }

        Notifier::toPermission(
            'leave.approve',
            'review',
            "{$user->name} asked for {$this->label($leave)}",
            $leave->reason,
            '/leave/requests',
            $user,
        );

        return back()->with('success', 'Leave requested. You will be notified when it is decided.');
    }

    /** Admin changes a request: dates, type, half day, reason. */
    public function update(Request $request, LeaveRequest $leave): RedirectResponse
    {
        abort_unless($request->user()->can('leave.manage'), 403);

        $validated = $this->validated($request, editing: true);
        $type = LeaveType::query()->findOrFail($validated['leave_type_id']);
        $days = $this->countAndCheck($leave->user, $type, $validated, $leave->id, enforceBalance: false);

        $before = [$leave->start_date->toDateString(), $leave->end_date->toDateString()];

        $leave->update([
            'leave_type_id' => $type->id,
            'start_date' => $validated['start_date'],
            'end_date' => $validated['end_date'],
            'half_day' => $validated['half_day'],
            'days' => $days,
            'reason' => $validated['reason'] ?? null,
        ]);

        $this->syncAttendance($leave, $before);

        return back()->with('success', 'Leave updated.');
    }

    public function approve(Request $request, LeaveRequest $leave): RedirectResponse
    {
        return $this->decide($request, $leave, 'approved');
    }

    public function reject(Request $request, LeaveRequest $leave): RedirectResponse
    {
        return $this->decide($request, $leave, 'rejected');
    }

    /** The employee withdraws a request that is still pending (or Admin cancels any). */
    public function cancel(Request $request, LeaveRequest $leave): RedirectResponse
    {
        $user = $request->user();
        $own = $leave->user_id === $user->id && $leave->status === 'pending';

        abort_unless($own || $user->can('leave.manage'), 403);

        $leave->update(['status' => 'cancelled']);
        $this->syncAttendance($leave);

        return back()->with('success', 'Leave cancelled.');
    }

    public function destroy(Request $request, LeaveRequest $leave): RedirectResponse
    {
        abort_unless($request->user()->can('leave.manage'), 403);

        $range = [$leave->start_date->toDateString(), $leave->end_date->toDateString()];
        $userId = $leave->user_id;
        $leave->delete();

        $this->recalculate($userId, ...$range);

        return back()->with('success', 'Leave deleted.');
    }

    private function decide(Request $request, LeaveRequest $leave, string $status): RedirectResponse
    {
        $actor = $request->user();
        abort_unless($actor->can('leave.approve'), 403);

        if ($leave->user_id === $actor->id && ! $actor->can('leave.manage')) {
            abort(403, 'You cannot decide on your own leave.');
        }

        if ($leave->status !== 'pending') {
            throw ValidationException::withMessages(['review_note' => 'This request has already been '.$leave->status.'.']);
        }

        $validated = $request->validate([
            'review_note' => [$status === 'rejected' ? 'required' : 'nullable', 'string', 'max:1000'],
        ], ['review_note.required' => 'Say why, so they know what to change.']);

        $leave->update([
            'status' => $status,
            'reviewed_by' => $actor->id,
            'reviewed_at' => now(),
            'review_note' => $validated['review_note'] ?? null,
        ]);

        $this->syncAttendance($leave);

        Notifier::send(
            [$leave->user],
            $status === 'approved' ? 'approved' : 'revisions',
            ($status === 'approved' ? 'Your leave was approved: ' : 'Your leave was not approved: ').$this->label($leave),
            $leave->review_note,
            '/leave',
            $actor,
        );

        return back()->with('success', $status === 'approved' ? 'Leave approved.' : 'Leave rejected.');
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request, bool $editing = false): array
    {
        $validated = $request->validate([
            'user_id' => [$editing ? 'prohibited' : 'nullable', 'integer', Rule::exists('users', 'id')],
            'leave_type_id' => ['required', 'integer', Rule::exists('leave_types', 'id')->where('is_active', true)],
            'start_date' => ['required', 'date'],
            'end_date' => ['required', 'date', 'after_or_equal:start_date'],
            'half_day' => ['required', Rule::in(LeaveRequest::HALVES)],
            'reason' => ['nullable', 'string', 'max:1000'],
        ], [
            'end_date.after_or_equal' => 'The last day cannot be before the first.',
        ]);

        if ($validated['half_day'] !== 'none' && $validated['start_date'] !== $validated['end_date']) {
            throw ValidationException::withMessages(['half_day' => 'A half day is a single date.']);
        }

        return $validated;
    }

    /**
     * @param  array<string, mixed>  $validated
     */
    private function countAndCheck(User $user, LeaveType $type, array $validated, ?int $ignore = null, bool $enforceBalance = true): float
    {
        $overlap = LeaveRequest::query()
            ->where('user_id', $user->id)
            ->live()
            ->overlapping($validated['start_date'], $validated['end_date'])
            ->when($ignore, fn ($q) => $q->whereKeyNot($ignore))
            ->exists();

        if ($overlap) {
            throw ValidationException::withMessages(['start_date' => 'These dates overlap leave that is already requested or approved.']);
        }

        $days = LeaveDays::count($user, $validated['start_date'], $validated['end_date'], $validated['half_day']);

        if ($days <= 0) {
            throw ValidationException::withMessages(['start_date' => 'Those dates are all holidays or week-offs — no leave is needed.']);
        }

        if ($enforceBalance && ! $this->isManager()) {
            $available = LeaveDays::available($user, $type, Carbon::parse($validated['start_date'])->year, $ignore);

            if ($available !== null && $days > $available) {
                throw ValidationException::withMessages([
                    'leave_type_id' => "Only {$available} day(s) of {$type->name} left this year; this request needs {$days}.",
                ]);
            }
        }

        return $days;
    }

    private function isManager(): bool
    {
        return (bool) request()->user()?->can('leave.manage') && request()->filled('user_id');
    }

    /**
     * Rewrite the attendance days a request covers — or used to cover.
     *
     * @param  array{0: string, 1: string}|null  $before  the range before an edit
     */
    private function syncAttendance(LeaveRequest $leave, ?array $before = null): void
    {
        $this->recalculate($leave->user_id, $leave->start_date->toDateString(), $leave->end_date->toDateString());

        if ($before !== null) {
            $this->recalculate($leave->user_id, ...$before);
        }
    }

    /**
     * Past and present days only: a future day is created when it arrives. For
     * an approved leave starting today or earlier with no row yet, one is
     * created so the register shows the leave rather than a gap.
     */
    private function recalculate(int $userId, string $from, string $to): void
    {
        $user = User::query()->find($userId);

        if ($user === null) {
            return;
        }

        $to = min($to, today()->toDateString());

        if ($from > $to) {
            return;
        }

        AttendanceDay::query()
            ->where('user_id', $userId)
            ->whereBetween('date', [$from, $to])
            ->get()
            ->each(function (AttendanceDay $day) use ($user) {
                $day->setRelation('user', $user);
                $this->calculator->apply($day)->save();
            });
    }

    /**
     * @return array<string, mixed>
     */
    private function row(LeaveRequest $r): array
    {
        return [
            'id' => $r->id,
            'type' => $r->type ? ['id' => $r->type->id, 'name' => $r->type->name, 'color' => $r->type->color] : null,
            'leave_type_id' => $r->leave_type_id,
            'start_date' => $r->start_date->toDateString(),
            'end_date' => $r->end_date->toDateString(),
            'half_day' => $r->half_day,
            'days' => $r->days,
            'reason' => $r->reason,
            'status' => $r->status,
            'review_note' => $r->review_note,
            'reviewer' => $r->reviewer?->name,
            'reviewed_at' => $r->reviewed_at?->toIso8601String(),
            'created_at' => $r->created_at?->toIso8601String(),
        ];
    }

    /**
     * @return list<array{id: int, name: string, code: string, color: string, is_paid: bool}>
     */
    private function types(): array
    {
        return LeaveType::query()->active()->orderBy('id')->get()
            ->map(fn (LeaveType $t) => ['id' => $t->id, 'name' => $t->name, 'code' => $t->code, 'color' => $t->color, 'is_paid' => $t->is_paid])
            ->all();
    }

    private function label(LeaveRequest $leave): string
    {
        $type = $leave->type?->name ?? 'leave';
        $from = $leave->start_date->format('j M');
        $to = $leave->end_date->format('j M');

        if ($leave->isHalfDay()) {
            return "half a day of {$type} on {$from}";
        }

        return $from === $to ? "{$type} on {$from}" : "{$type}, {$from} – {$to}";
    }
}
