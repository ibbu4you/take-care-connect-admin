<?php

namespace App\Http\Controllers;

use App\Models\Deal;
use App\Models\Interview;
use App\Models\Target;
use App\Models\User;
use App\Support\Roles;
use App\Support\Settings;
use App\Support\Workflow\InterviewStage;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Monthly targets, and how everyone is doing against them.
 *
 * ── Attainment is computed, never stored ───────────────────────────────────
 * A stored attainment figure is one that has to be recalculated every time a
 * deal closes, and one that quietly goes stale the first time that job is
 * missed. Summing the deals on read costs nothing at this scale and cannot
 * disagree with the deals it is a sum of.
 */
class TargetController extends Controller
{
    public function index(Request $request): Response
    {
        abort_unless($request->user()->canAny(['targets.view', 'targets.view.all', 'targets.manage']), 403);

        $period = $this->period($request);
        $user = $request->user();

        // Somebody who can only see their own target gets a table of one row —
        // which is the honest answer, rather than an empty page.
        $people = $user->canAny(['targets.view.all', 'targets.manage'])
            // Everybody who sells now, plus anybody who had a target that
            // month — so a past month still shows the people who were in it,
            // even after they leave. Deactivating someone used to rewrite
            // history.
            ? User::query()
                ->where(fn ($query) => $query
                    ->where(fn ($current) => $current->active()->role([Roles::RELATIONSHIP_MANAGER, Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER]))
                    ->orWhereIn('id', Target::where('period', $period)->select('user_id')))
                ->orderBy('name')
                ->get()
            : User::query()->whereKey($user->id)->get();

        $targets = Target::where('period', $period)
            ->whereIn('user_id', $people->pluck('id'))
            ->get()
            ->keyBy('user_id');

        [$start, $end] = $this->bounds($period);

        // Off (0) unless an admin sets a rate in Settings → Sales; the column is
        // then hidden rather than showing a row of ₹0 nobody is owed.
        $commission = Settings::int('sales.commission_percent');

        $rows = $people->map(function (User $person) use ($targets, $start, $end, $commission) {
            $target = $targets->get($person->id);

            $wonValue = (float) Deal::where('owner_id', $person->id)
                ->won()
                ->whereBetween('closed_at', [$start, $end])
                ->sum('actual_value');

            $wonCount = Deal::where('owner_id', $person->id)
                ->won()
                ->whereBetween('closed_at', [$start, $end])
                ->count();

            // A booking that was cancelled or never happened is not an
            // interview achieved.
            $interviews = Interview::where('scheduled_by', $person->id)
                ->whereBetween('scheduled_at', [$start, $end])
                ->whereNotIn('stage', [InterviewStage::Cancelled->value, InterviewStage::NoShow->value])
                ->count();

            return [
                'user' => ['id' => $person->id, 'name' => $person->name, 'initials' => $person->initials()],
                'revenue_target' => $target?->revenue_target !== null ? (float) $target->revenue_target : null,
                'deals_target' => $target?->deals_target,
                'interviews_target' => $target?->interviews_target,
                'revenue_actual' => $wonValue,
                'deals_actual' => $wonCount,
                'interviews_actual' => $interviews,
                'attainment' => $this->attainment($wonValue, $target?->revenue_target),
                'incentive' => $commission > 0 ? round($wonValue * $commission / 100, 2) : null,
                'note' => $target?->note,
            ];
        });

        return Inertia::render('Targets/Index', [
            'period' => $period,
            'periodLabel' => Carbon::createFromFormat('!Y-m', $period)->format('F Y'),
            'periods' => $this->recentPeriods(),
            'rows' => $rows,
            'totals' => [
                'revenue_target' => $rows->sum(fn (array $row) => $row['revenue_target'] ?? 0),
                'revenue_actual' => $rows->sum(fn (array $row) => $row['revenue_actual']),
            ],
            'commission' => $commission,
            'can' => ['manage' => $request->user()->can('targets.manage')],
            // Somebody who sees only their own target gets a page about them —
            // where they stand, what pace they need, and which deals get them
            // there — instead of a one-row table.
            'personal' => $user->canAny(['targets.view.all', 'targets.manage'])
                ? null
                : $this->personal($user, $period, $start, $end, $rows->first(), $commission),
        ]);
    }

    /**
     * Everything the personal view needs beyond the row itself.
     *
     * @param  array<string, mixed>|null  $row
     * @return array<string, mixed>
     */
    private function personal(User $user, string $period, Carbon $start, Carbon $end, ?array $row, int $commission): array
    {
        $target = (float) ($row['revenue_target'] ?? 0);
        $actual = (float) ($row['revenue_actual'] ?? 0);

        // How far through the month we are. A past month is over; a future
        // one has not started.
        $today = now();
        $daysInMonth = $start->daysInMonth;
        $dayOfMonth = match (true) {
            $today->lt($start) => 0,
            $today->gt($end) => $daysInMonth,
            default => $today->day,
        };
        $daysLeft = max(0, $daysInMonth - $dayOfMonth + ($today->between($start, $end) ? 1 : 0));
        $timePercent = (int) round($dayOfMonth / $daysInMonth * 100);

        $remaining = max(0, $target - $actual);
        $expectedByNow = $target * $dayOfMonth / $daysInMonth;

        $pace = match (true) {
            $target <= 0 => 'none',
            $actual >= $target => 'hit',
            $actual >= $expectedByNow * 1.05 => 'ahead',
            $actual >= $expectedByNow * 0.9 => 'on_track',
            default => 'behind',
        };

        // Due this month — not months ago. An open deal whose date has long
        // passed is overdue, not "closing this month", and does not prop up
        // the forecast.
        $closesThisMonth = fn (Deal $deal): bool => $deal->expected_close_on !== null
            && $deal->expected_close_on->between($start, $end);

        // The deals that could still land this month, likeliest money first.
        $open = Deal::where('owner_id', $user->id)
            ->open()
            ->with('client:id,name')
            ->get(['id', 'code', 'title', 'client_id', 'stage', 'expected_value', 'probability', 'expected_close_on'])
            ->sortByDesc(fn (Deal $deal) => [
                $closesThisMonth($deal) ? 1 : 0,
                $deal->weightedValue(),
            ])
            ->values();

        $closingThisMonth = $open->filter(fn (Deal $deal) => $closesThisMonth($deal));

        $path = $open->take(5)->map(fn (Deal $deal) => [
            'id' => $deal->id,
            'code' => $deal->code,
            'title' => $deal->title,
            'client' => $deal->client?->name,
            'stage' => $deal->stage->value,
            'stage_label' => $deal->stage->label(),
            'value' => (float) $deal->expected_value,
            'probability' => (int) ($deal->probability ?? 0),
            'closes_on' => $deal->expected_close_on?->toDateString(),
            'this_month' => $closesThisMonth($deal),
            'overdue' => $deal->expected_close_on !== null && $deal->expected_close_on->lt(today()),
        ])->all();

        // The last six months, oldest first, for the streak and the bars.
        $history = collect(range(5, 0))->map(function (int $monthsAgo) use ($user, $start) {
            $month = $start->copy()->subMonthsNoOverflow($monthsAgo);
            [$from, $to] = [$month->copy()->startOfMonth(), $month->copy()->endOfMonth()];

            $won = (float) Deal::where('owner_id', $user->id)->won()->whereBetween('closed_at', [$from, $to])->sum('actual_value');
            $goal = (float) (Target::where('user_id', $user->id)->where('period', $month->format('Y-m'))->value('revenue_target') ?? 0);

            return [
                'period' => $month->format('Y-m'),
                'label' => $month->format('M'),
                'won' => $won,
                'target' => $goal,
                'hit' => $goal > 0 && $won >= $goal,
            ];
        });

        // Months in a row the target was hit, counting back from last month
        // (this one is not over yet — unless it is already hit).
        $streak = 0;
        foreach ($history->reverse()->values() as $i => $month) {
            if ($i === 0 && ! $month['hit']) {
                continue;
            }
            if (! $month['hit']) {
                break;
            }
            $streak++;
        }

        // Where they stand among the people who sell, by value won.
        $board = User::query()
            ->active()
            ->role([Roles::RELATIONSHIP_MANAGER, Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER])
            ->get(['id', 'name'])
            ->map(fn (User $person) => [
                'id' => $person->id,
                'name' => $person->name,
                'won' => (float) Deal::where('owner_id', $person->id)->won()->whereBetween('closed_at', [$start, $end])->sum('actual_value'),
            ])
            ->sortByDesc('won')
            ->values();

        // Ranked by value, ties sharing a place: three people on ₹0 are all
        // level, not first, second and third in whatever order the rows came.
        $mine = $board->firstWhere('id', $user->id);
        $position = $mine === null ? false : $board->where('won', '>', $mine['won'])->count();
        $ahead = $mine === null ? null : $board->where('won', '>', $mine['won'])->sortBy('won')->first();

        return [
            'days_in_month' => $daysInMonth,
            'days_left' => $daysLeft,
            'time_percent' => $timePercent,
            'pace' => $pace,
            'remaining' => round($remaining, 2),
            'per_day_needed' => $daysLeft > 0 ? round($remaining / $daysLeft, 2) : null,
            'expected_by_now' => round($expectedByNow, 2),
            'pipeline_this_month' => round((float) $closingThisMonth->sum('expected_value'), 2),
            'projected_percent' => $target > 0
                ? (int) round(($actual + (float) $closingThisMonth->sum('expected_value')) / $target * 100)
                : null,
            'path' => $path,
            'history' => $history->values()->all(),
            'streak' => $streak,
            'rank' => $position === false ? null : [
                'position' => $position + 1,
                'of' => $board->count(),
                // Top on their own merit — not merely level with everyone on nothing.
                'leading' => $position === 0 && $mine['won'] > 0,
                // Others on exactly the same figure: a shared place, not a lead.
                'tied_with' => $mine === null ? 0 : $board->where('won', $mine['won'])->count() - 1,
                // Named only to say who to catch — the leaderboard shows the same.
                'next_name' => $ahead['name'] ?? null,
                'gap' => $ahead ? round($ahead['won'] - $mine['won'], 2) : null,
            ],
            'incentive_at_target' => $commission > 0 && $target > 0 ? round($target * $commission / 100, 2) : null,
        ];
    }

    public function store(Request $request): RedirectResponse
    {
        abort_unless($request->user()->can('targets.manage'), 403);

        $validated = $request->validate([
            'user_id' => ['required', 'integer', Rule::exists('users', 'id')],
            'period' => ['required', 'regex:/^\d{4}-(0[1-9]|1[0-2])$/'],
            'revenue_target' => ['nullable', 'numeric', 'min:0', 'max:999999999'],
            'deals_target' => ['nullable', 'integer', 'min:0', 'max:1000'],
            'interviews_target' => ['nullable', 'integer', 'min:0', 'max:1000'],
            'note' => ['nullable', 'string', 'max:255'],
        ], [
            'period.regex' => 'The period must look like 2026-08.',
        ]);

        // updateOrCreate against the unique key: setting a target twice for the
        // same month is a correction, not a second target.
        Target::updateOrCreate(
            ['user_id' => $validated['user_id'], 'period' => $validated['period']],
            [...$validated, 'set_by' => $request->user()->id],
        );

        return back()->with('success', 'Target set.');
    }

    private function period(Request $request): string
    {
        $period = (string) $request->query('period', Target::currentPeriod());

        return preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $period) === 1
            ? $period
            : Target::currentPeriod();
    }

    /**
     * @return array{0: Carbon, 1: Carbon}
     */
    private function bounds(string $period): array
    {
        $start = Carbon::createFromFormat('!Y-m', $period)->startOfMonth();

        return [$start, $start->copy()->endOfMonth()];
    }

    private function attainment(float $actual, mixed $target): ?int
    {
        // No target is not the same as zero attainment. Returning null lets the
        // page say "no target set" rather than draw an alarming empty bar.
        return $target > 0 ? (int) round(($actual / (float) $target) * 100) : null;
    }

    /**
     * @return list<array{value: string, label: string}>
     */
    private function recentPeriods(): array
    {
        return collect(range(0, 11))
            ->map(function (int $monthsAgo) {
                $date = now()->startOfMonth()->subMonthsNoOverflow($monthsAgo);

                return ['value' => $date->format('Y-m'), 'label' => $date->format('F Y')];
            })
            ->all();
    }
}
