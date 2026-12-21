<?php

namespace App\Http\Controllers;

use App\Models\AttendanceCorrection;
use App\Models\AttendanceDay;
use App\Services\Attendance\AttendanceCalculator;
use App\Support\Notifier;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * "I forgot to check out" — and Admin putting it right.
 *
 * An employee asks with the times they actually worked and a reason. Approving
 * rewrites that day's check-in and check-out and recalculates its status; the
 * edit is attributed to Admin in the audit log. The location stays whatever was
 * recorded (or empty), because a correction cannot know where somebody was.
 */
class AttendanceCorrectionController extends Controller
{
    public function __construct(private readonly AttendanceCalculator $calculator) {}

    public function index(Request $request): Response
    {
        abort_unless($request->user()->canAny(['attendance.approve', 'attendance.manage']), 403);

        $tab = $request->query('tab') === 'history' ? 'history' : 'pending';

        return Inertia::render('Attendance/Corrections', [
            'tab' => $tab,
            'pendingCount' => AttendanceCorrection::query()->where('status', 'pending')->count(),
            'corrections' => AttendanceCorrection::query()
                ->with(['user:id,name,avatar_path,job_title', 'reviewer:id,name', 'day'])
                ->when($tab === 'pending', fn ($q) => $q->where('status', 'pending')->orderBy('date'))
                ->when($tab === 'history', fn ($q) => $q->where('status', '!=', 'pending')->latest('updated_at'))
                ->paginate(25)
                ->withQueryString()
                ->through(fn (AttendanceCorrection $c) => [
                    'id' => $c->id,
                    'date' => $c->date->toDateString(),
                    'check_in_at' => $c->check_in_at?->toIso8601String(),
                    'check_out_at' => $c->check_out_at?->toIso8601String(),
                    'reason' => $c->reason,
                    'status' => $c->status,
                    'review_note' => $c->review_note,
                    'reviewer' => $c->reviewer?->name,
                    'reviewed_at' => $c->reviewed_at?->toIso8601String(),
                    'created_at' => $c->created_at?->toIso8601String(),
                    'recorded' => $c->day ? [
                        'check_in_at' => $c->day->check_in_at?->toIso8601String(),
                        'check_out_at' => $c->day->check_out_at?->toIso8601String(),
                        'status' => $c->day->status,
                        'auto_closed' => $c->day->auto_closed,
                    ] : null,
                    'user' => [
                        'id' => $c->user?->id,
                        'name' => $c->user?->name,
                        'initials' => $c->user?->initials(),
                        'avatar_url' => $c->user?->avatarUrl(),
                        'job_title' => $c->user?->job_title,
                    ],
                ]),
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $user = $request->user();
        abort_unless($user->can('attendance.mark'), 403);

        $validated = $request->validate([
            'date' => ['required', 'date', 'before_or_equal:today', 'after_or_equal:'.today()->subDays(60)->toDateString()],
            'check_in' => ['nullable', 'date_format:H:i', 'required_without:check_out'],
            'check_out' => ['nullable', 'date_format:H:i'],
            'reason' => ['required', 'string', 'min:5', 'max:1000'],
        ], [
            'date.after_or_equal' => 'Corrections can go back 60 days.',
            'check_in.required_without' => 'Give the check-in time, the check-out time, or both.',
        ]);

        if (! empty($validated['check_in']) && ! empty($validated['check_out']) && $validated['check_out'] <= $validated['check_in']) {
            throw ValidationException::withMessages(['check_out' => 'Check-out must be after check-in.']);
        }

        $pending = AttendanceCorrection::query()
            ->where('user_id', $user->id)
            ->whereDate('date', $validated['date'])
            ->where('status', 'pending')
            ->exists();

        if ($pending) {
            throw ValidationException::withMessages(['date' => 'You already have a correction waiting for that day.']);
        }

        $day = AttendanceDay::query()->where('user_id', $user->id)->whereDate('date', $validated['date'])->first();

        AttendanceCorrection::create([
            'user_id' => $user->id,
            'attendance_day_id' => $day?->id,
            'date' => $validated['date'],
            'check_in_at' => ! empty($validated['check_in']) ? Carbon::parse("{$validated['date']} {$validated['check_in']}") : null,
            'check_out_at' => ! empty($validated['check_out']) ? Carbon::parse("{$validated['date']} {$validated['check_out']}") : null,
            'reason' => trim($validated['reason']),
            'status' => 'pending',
        ]);

        Notifier::toPermission(
            'attendance.approve',
            'review',
            "{$user->name} asked to correct their attendance for ".Carbon::parse($validated['date'])->format('j M'),
            $validated['reason'],
            '/attendance/corrections',
            $user,
        );

        return back()->with('success', 'Correction requested. Admin will review it.');
    }

    public function approve(Request $request, AttendanceCorrection $correction): RedirectResponse
    {
        $actor = $this->authorizeDecision($request, $correction);
        $note = $request->validate(['review_note' => ['nullable', 'string', 'max:1000']])['review_note'] ?? null;

        $day = $correction->day
            ?? AttendanceDay::query()->where('user_id', $correction->user_id)->whereDate('date', $correction->date->toDateString())->first()
            ?? new AttendanceDay(['user_id' => $correction->user_id, 'date' => $correction->date->toDateString()]);

        $day->setRelation('user', $correction->user);

        if (! $day->exists) {
            $this->calculator->snapshotShift($day, $correction->user);
        }

        $in = $correction->check_in_at ?? $day->check_in_at;
        $out = $correction->check_out_at ?? $day->check_out_at;

        if ($in && $out && $out->lessThanOrEqualTo($in)) {
            throw ValidationException::withMessages(['review_note' => 'With this change check-out would come before check-in. Edit the day directly instead.']);
        }

        $day->fill([
            'check_in_at' => $in,
            'check_out_at' => $out,
            'auto_closed' => false,
            'status_locked' => false,
        ]);
        $this->calculator->apply($day)->save();

        $correction->update([
            'status' => 'approved',
            'attendance_day_id' => $day->id,
            'reviewed_by' => $actor->id,
            'reviewed_at' => now(),
            'review_note' => $note,
        ]);

        Notifier::send(
            [$correction->user],
            'approved',
            'Your attendance for '.$correction->date->format('j M').' was corrected',
            $note,
            '/attendance?month='.$correction->date->format('Y-m'),
            $actor,
        );

        return back()->with('success', 'Correction approved and the day updated.');
    }

    public function reject(Request $request, AttendanceCorrection $correction): RedirectResponse
    {
        $actor = $this->authorizeDecision($request, $correction);

        $note = $request->validate(
            ['review_note' => ['required', 'string', 'max:1000']],
            ['review_note.required' => 'Say why, so they know what to change.'],
        )['review_note'];

        $correction->update([
            'status' => 'rejected',
            'reviewed_by' => $actor->id,
            'reviewed_at' => now(),
            'review_note' => $note,
        ]);

        Notifier::send(
            [$correction->user],
            'revisions',
            'Your attendance correction for '.$correction->date->format('j M').' was not approved',
            $note,
            '/attendance',
            $actor,
        );

        return back()->with('success', 'Correction rejected.');
    }

    /** The employee withdraws a pending request; Admin can remove any. */
    public function destroy(Request $request, AttendanceCorrection $correction): RedirectResponse
    {
        $user = $request->user();
        $own = $correction->user_id === $user->id && $correction->status === 'pending';

        abort_unless($own || $user->can('attendance.manage'), 403);

        $correction->delete();

        return back()->with('success', 'Correction request removed.');
    }

    private function authorizeDecision(Request $request, AttendanceCorrection $correction): \App\Models\User
    {
        $actor = $request->user();
        abort_unless($actor->can('attendance.approve'), 403);
        abort_if($correction->user_id === $actor->id && ! $actor->can('attendance.manage'), 403, 'You cannot approve your own correction.');

        if ($correction->status !== 'pending') {
            throw ValidationException::withMessages(['review_note' => 'This request has already been '.$correction->status.'.']);
        }

        return $actor;
    }
}
