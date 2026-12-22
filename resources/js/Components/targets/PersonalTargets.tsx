import { Link } from '@inertiajs/react';
import {
    ArrowRight,
    CalendarDays,
    Flag,
    Flame,
    Handshake,
    IndianRupee,
    Mic,
    Rocket,
    Target as TargetIcon,
    TrendingUp,
    Trophy,
    Zap,
    type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Pill, type Tone } from '@/Components/dashboard/parts';
import { Button } from '@/Components/ui/button';
import { date, money, moneyCompact } from '@/lib/format';
import { cn } from '@/lib/utils';

/*
 | The Targets page for somebody who sees only their own target.
 |
 | A manager needs the team table; a salesperson needs to know three things:
 | how far along they are, whether that is fast enough, and which deals get
 | them over the line. Everything here answers one of those — and says it in
 | words, because "36%" alone does not tell anybody whether to relax or push.
 */

export interface PersonalRow {
    revenue_target: number | null;
    deals_target: number | null;
    interviews_target: number | null;
    revenue_actual: number;
    deals_actual: number;
    interviews_actual: number;
    attainment: number | null;
    incentive: number | null;
    note: string | null;
}

export interface PathDeal {
    id: number;
    code: string;
    title: string;
    client: string | null;
    stage: string;
    stage_label: string;
    value: number;
    probability: number;
    closes_on: string | null;
    this_month: boolean;
    overdue: boolean;
}

export interface Personal {
    days_in_month: number;
    days_left: number;
    time_percent: number;
    pace: 'none' | 'hit' | 'ahead' | 'on_track' | 'behind';
    remaining: number;
    per_day_needed: number | null;
    expected_by_now: number;
    pipeline_this_month: number;
    projected_percent: number | null;
    path: PathDeal[];
    history: Array<{ period: string; label: string; won: number; target: number; hit: boolean }>;
    streak: number;
    rank: {
        position: number;
        of: number;
        leading: boolean;
        tied_with: number;
        next_name: string | null;
        gap: number | null;
    } | null;
    incentive_at_target: number | null;
}

/** "1 day", "5 days". */
function daysText(n: number): string {
    return `${n} ${n === 1 ? 'day' : 'days'}`;
}

const MILESTONES = [
    { at: 25, label: 'Off the mark' },
    { at: 50, label: 'Halfway' },
    { at: 75, label: 'Nearly there' },
    { at: 100, label: 'Target' },
];

export function PersonalTargets({
    row,
    personal,
    periodLabel,
    isCurrent,
    commission,
}: {
    row: PersonalRow | null;
    personal: Personal;
    periodLabel: string;
    isCurrent: boolean;
    commission: number;
}) {
    const target = row?.revenue_target ?? 0;
    const actual = row?.revenue_actual ?? 0;
    const percent = row?.attainment ?? 0;
    const month = periodLabel.split(' ')[0];

    return (
        <div className="space-y-6">
            <Hero
                percent={percent}
                target={target}
                actual={actual}
                personal={personal}
                periodLabel={periodLabel}
                month={month}
                isCurrent={isCurrent}
                note={row?.note ?? null}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <GoalTile
                    icon={IndianRupee}
                    label="Revenue won"
                    value={moneyCompact(actual)}
                    goal={target > 0 ? moneyCompact(target) : null}
                    percent={target > 0 ? (actual / target) * 100 : null}
                    left={target > 0 && actual < target ? `${moneyCompact(target - actual)} to go` : null}
                />
                <GoalTile
                    icon={Handshake}
                    label="Deals won"
                    value={String(row?.deals_actual ?? 0)}
                    goal={row?.deals_target ? String(row.deals_target) : null}
                    percent={row?.deals_target ? ((row.deals_actual ?? 0) / row.deals_target) * 100 : null}
                    left={
                        row?.deals_target && row.deals_actual < row.deals_target
                            ? `${row.deals_target - row.deals_actual} more ${row.deals_target - row.deals_actual === 1 ? 'deal' : 'deals'}`
                            : null
                    }
                />
                <GoalTile
                    icon={Mic}
                    label="Interviews booked"
                    value={String(row?.interviews_actual ?? 0)}
                    goal={row?.interviews_target ? String(row.interviews_target) : null}
                    percent={
                        row?.interviews_target ? ((row.interviews_actual ?? 0) / row.interviews_target) * 100 : null
                    }
                    left={
                        row?.interviews_target && row.interviews_actual < row.interviews_target
                            ? `${row.interviews_target - row.interviews_actual} more to book`
                            : null
                    }
                />
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <PathToTarget
                    className="lg:col-span-2"
                    path={personal.path}
                    actual={actual}
                    target={target}
                    projected={personal.projected_percent}
                    isCurrent={isCurrent}
                />

                <div className="space-y-6">
                    {personal.rank && personal.rank.of > 1 && <RankCard rank={personal.rank} />}
                    <StreakCard history={personal.history} streak={personal.streak} />
                    {commission > 0 && (
                        <IncentiveCard
                            earned={row?.incentive ?? 0}
                            atTarget={personal.incentive_at_target}
                            commission={commission}
                        />
                    )}
                </div>
            </div>
        </div>
    );
}

/* ─── The hero: where you are, and what it means ──────────────────────── */

function Hero({
    percent,
    target,
    actual,
    personal,
    periodLabel,
    month,
    isCurrent,
    note,
}: {
    percent: number;
    target: number;
    actual: number;
    personal: Personal;
    periodLabel: string;
    month: string;
    isCurrent: boolean;
    note: string | null;
}) {
    const message = heroMessage(personal, percent, target, month, isCurrent);

    return (
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary to-primary-dark p-6 text-primary-foreground shadow-sm sm:p-8">
            {/* Soft shapes behind the content, for depth. */}
            <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-primary-foreground/10" aria-hidden="true" />
            <div className="pointer-events-none absolute -bottom-24 right-32 size-56 rounded-full bg-primary-foreground/5" aria-hidden="true" />

            <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:gap-10">
                <BigRing percent={target > 0 ? percent : 0} empty={target <= 0} />

                <div className="min-w-0 flex-1 space-y-4">
                    <div className="space-y-1.5">
                        <p className="flex items-center gap-2 text-sm font-medium text-primary-foreground/80">
                            <message.icon className="size-4" aria-hidden="true" />
                            {periodLabel} · your target
                        </p>
                        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{message.title}</h2>
                        <p className="max-w-xl text-sm text-primary-foreground/85 sm:text-base">{message.body}</p>
                        {note && (
                            <p className="text-sm italic text-primary-foreground/75">“{note}”</p>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <HeroChip icon={TrendingUp}>
                            <strong className="font-semibold">{money(actual)}</strong>
                            {target > 0 && <span className="text-primary-foreground/75"> of {money(target)}</span>}
                        </HeroChip>
                        {target > 0 && personal.remaining > 0 && (
                            <HeroChip icon={Flag}>
                                <strong className="font-semibold">{moneyCompact(personal.remaining)}</strong> to go
                            </HeroChip>
                        )}
                        {isCurrent && (
                            <HeroChip icon={CalendarDays}>
                                <strong className="font-semibold">{personal.days_left}</strong>{' '}
                                {personal.days_left === 1 ? 'day' : 'days'} left
                            </HeroChip>
                        )}
                        {isCurrent && personal.per_day_needed !== null && personal.remaining > 0 && (
                            <HeroChip icon={Zap}>
                                <strong className="font-semibold">{moneyCompact(personal.per_day_needed)}</strong> a day
                            </HeroChip>
                        )}
                    </div>
                </div>
            </div>

            {target > 0 && (
                <MilestoneTrack percent={percent} pacePercent={isCurrent ? personal.time_percent : null} />
            )}
        </section>
    );
}

function heroMessage(
    personal: Personal,
    percent: number,
    target: number,
    month: string,
    isCurrent: boolean,
): { icon: LucideIcon; title: string; body: string } {
    if (target <= 0) {
        return {
            icon: TargetIcon,
            title: 'No target set yet',
            body: `There is no revenue target for ${month}. Ask your manager to set one — everything you win still counts below.`,
        };
    }

    if (!isCurrent) {
        return personal.pace === 'hit'
            ? { icon: Trophy, title: `You hit your ${month} target`, body: `You finished at ${percent}% of target. That is a month to be proud of.` }
            : {
                  icon: Flag,
                  title: `You reached ${percent}% in ${month}`,
                  body: 'Every month is a fresh start — use what worked here on the next one.',
              };
    }

    const perDay = personal.per_day_needed !== null ? moneyCompact(personal.per_day_needed) : null;

    switch (personal.pace) {
        case 'hit':
            return {
                icon: Trophy,
                title: percent >= 120 ? 'Way past target — outstanding!' : 'Target smashed!',
                body: `You are at ${percent}% with ${daysText(personal.days_left)} still to go. Every deal from here is pure bonus.`,
            };
        case 'ahead':
            return {
                icon: Rocket,
                title: 'You are ahead of pace',
                body: `${percent}% done with ${personal.time_percent}% of the month gone. Keep this rhythm and you will finish early.`,
            };
        case 'on_track':
            return {
                icon: TrendingUp,
                title: 'Right on pace',
                body: perDay
                    ? `About ${perDay} a day for the next ${daysText(personal.days_left)} gets you there. Stay on it.`
                    : 'Keep going — you are right where you need to be.',
            };
        default:
            return {
                icon: Zap,
                title: personal.days_left > 7 ? 'Time to push — it is still very doable' : 'Final stretch — make it count',
                body:
                    personal.pipeline_this_month > 0
                        ? `${moneyCompact(personal.remaining)} to go. Your deals due to close this month are worth ${moneyCompact(personal.pipeline_this_month)} — win them and you are there.`
                        : `${moneyCompact(personal.remaining)} to go in ${daysText(personal.days_left)}. Line up the deals that can close this month.`,
            };
    }
}

function HeroChip({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/15 px-3 py-1.5 text-sm backdrop-blur-sm">
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular">{children}</span>
        </span>
    );
}

/** A large ring in white on the blue hero. Past 100% it closes and says so. */
function BigRing({ percent, empty }: { percent: number; empty: boolean }) {
    const value = Math.max(0, Math.min(100, percent));

    return (
        <div className="relative mx-auto size-40 shrink-0 md:mx-0 md:size-44">
            <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
                <circle cx="60" cy="60" r="52" fill="none" strokeWidth="12" className="stroke-primary-foreground/20" />
                {value > 0 && (
                    <circle
                        cx="60"
                        cy="60"
                        r="52"
                        fill="none"
                        strokeWidth="12"
                        strokeLinecap="round"
                        pathLength={100}
                        strokeDasharray={`${value} 100`}
                        className="stroke-primary-foreground transition-[stroke-dasharray] duration-1000"
                    />
                )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
                {empty ? (
                    <TargetIcon className="size-10 text-primary-foreground/70" aria-hidden="true" />
                ) : (
                    <>
                        <span className="text-4xl font-bold tabular tracking-tight">{Math.round(percent)}%</span>
                        <span className="text-xs font-medium uppercase tracking-wide text-primary-foreground/75">
                            {percent >= 100 ? 'achieved' : 'of target'}
                        </span>
                    </>
                )}
            </div>
        </div>
    );
}

/**
 * The bar along the bottom of the hero: four milestones, and a tick showing
 * where you would be by today at an even pace — the line to beat.
 */
function MilestoneTrack({ percent, pacePercent }: { percent: number; pacePercent: number | null }) {
    const filled = Math.min(percent, 100);

    return (
        <div className="relative mt-8">
            <div className="relative h-2.5 rounded-full bg-primary-foreground/20">
                <div
                    className="h-full rounded-full bg-primary-foreground transition-all duration-1000"
                    style={{ width: `${filled}%` }}
                />
                {pacePercent !== null && pacePercent > 0 && pacePercent < 100 && (
                    <div
                        className="absolute -top-1.5 w-0.5 rounded bg-warning"
                        style={{ left: `${pacePercent}%`, height: '22px' }}
                        title={`Where an even pace would put you today: ${pacePercent}%`}
                    >
                        <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-warning px-1.5 py-0.5 text-[10px] font-semibold text-warning-foreground">
                            Today
                        </span>
                    </div>
                )}
                {MILESTONES.map((milestone) => {
                    const reached = percent >= milestone.at;

                    return (
                        <span
                            key={milestone.at}
                            className={cn(
                                'absolute top-1/2 flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 transition-colors',
                                reached ? 'border-primary-foreground bg-primary-foreground text-primary' : 'border-primary-foreground/40 bg-primary',
                            )}
                            style={{ left: `${milestone.at === 100 ? 99 : milestone.at}%` }}
                            aria-hidden="true"
                        >
                            {milestone.at === 100 ? (
                                <Trophy className="size-2.5" />
                            ) : (
                                reached && <span className="size-1.5 rounded-full bg-primary" />
                            )}
                        </span>
                    );
                })}
            </div>
            <div className="relative mt-3 hidden h-4 text-xs sm:block">
                {MILESTONES.map((milestone) => (
                    <span
                        key={milestone.at}
                        className={cn(
                            'absolute -translate-x-1/2 whitespace-nowrap',
                            milestone.at === 100 && '-translate-x-full',
                            percent >= milestone.at ? 'font-semibold text-primary-foreground' : 'text-primary-foreground/60',
                        )}
                        style={{ left: `${milestone.at === 100 ? 100 : milestone.at}%` }}
                    >
                        {milestone.label}
                    </span>
                ))}
            </div>
        </div>
    );
}

/* ─── The three goals ─────────────────────────────────────────────────── */

function GoalTile({
    icon: Icon,
    label,
    value,
    goal,
    percent,
    left,
}: {
    icon: LucideIcon;
    label: string;
    value: string;
    goal: string | null;
    percent: number | null;
    left: string | null;
}) {
    const done = percent !== null && percent >= 100;

    return (
        <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                    <span
                        className={cn(
                            'flex size-8 items-center justify-center rounded-lg',
                            done ? 'bg-success/10 text-success' : 'bg-primary/10 text-primary',
                        )}
                    >
                        <Icon className="size-4" aria-hidden="true" />
                    </span>
                    {label}
                </span>
                {done && <Pill tone="success">Done</Pill>}
            </div>

            <p className="mt-4 text-2xl font-semibold tabular tracking-tight">
                {value}
                {goal && <span className="text-base font-normal text-muted-foreground"> / {goal}</span>}
            </p>

            {percent !== null ? (
                <>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                            className={cn('h-full rounded-full transition-all duration-700', done ? 'bg-success' : 'bg-primary')}
                            style={{ width: `${Math.min(percent, 100)}%` }}
                        />
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                        {done ? 'Goal reached — nice work.' : left}
                    </p>
                </>
            ) : (
                <p className="mt-3 text-xs text-muted-foreground">No goal set for this one.</p>
            )}
        </section>
    );
}

/* ─── The deals that get you there ────────────────────────────────────── */

function PathToTarget({
    path,
    actual,
    target,
    projected,
    isCurrent,
    className,
}: {
    path: PathDeal[];
    actual: number;
    target: number;
    projected: number | null;
    isCurrent: boolean;
    className?: string;
}) {
    // Running total if each this-month deal is won, in order.
    let running = actual;

    return (
        <section className={cn('rounded-xl border border-border bg-card shadow-xs', className)}>
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
                <div>
                    <h3 className="flex items-center gap-2 text-base font-medium">
                        <Rocket className="size-4 text-primary" aria-hidden="true" />
                        Your path to target
                    </h3>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                        {isCurrent && projected !== null && target > 0
                            ? projected >= 100
                                ? `Win the deals closing this month and you finish at ${projected}% — over the line.`
                                : `Win the deals closing this month and you reach ${projected}%.`
                            : 'Your open deals, likeliest money first.'}
                    </p>
                </div>
                <Button asChild variant="outline" size="sm">
                    <Link href="/pipeline">
                        Pipeline
                        <ArrowRight />
                    </Link>
                </Button>
            </header>

            {path.length === 0 ? (
                <div className="flex flex-col items-center gap-3 p-10 text-center">
                    <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Handshake className="size-6" aria-hidden="true" />
                    </span>
                    <p className="font-medium">No open deals yet</p>
                    <p className="max-w-sm text-sm text-muted-foreground">
                        Every target is hit one deal at a time. Turn a warm lead into a deal and it shows up here.
                    </p>
                    <Button asChild size="sm">
                        <Link href="/leads">Go to my leads</Link>
                    </Button>
                </div>
            ) : (
                <ul className="divide-y divide-border">
                    {path.map((deal) => {
                        if (deal.this_month) running += deal.value;
                        const reach = target > 0 && deal.this_month ? Math.round((running / target) * 100) : null;

                        return (
                            <li key={deal.id}>
                                <Link
                                    href={`/deals/${deal.id}`}
                                    className="flex items-center gap-4 p-4 transition-colors hover:bg-muted/50 sm:px-5"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="truncate font-medium">{deal.title}</span>
                                            <Pill tone={stageTone(deal.stage)}>{deal.stage_label}</Pill>
                                            {deal.this_month && <Pill tone="warning">Closes this month</Pill>}
                                            {deal.overdue && <Pill tone="danger">Overdue</Pill>}
                                        </div>
                                        <p className="mt-1 truncate text-xs text-muted-foreground">
                                            {[deal.client, deal.closes_on ? `closes ${date(deal.closes_on)}` : null]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </p>
                                        <div className="mt-2 flex items-center gap-2">
                                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                                                <div
                                                    className="h-full rounded-full bg-primary"
                                                    style={{ width: `${deal.probability}%` }}
                                                />
                                            </div>
                                            <span className="text-xs text-muted-foreground tabular">
                                                {deal.probability}% likely
                                            </span>
                                        </div>
                                    </div>
                                    <div className="shrink-0 text-right">
                                        <p className="font-semibold tabular">{moneyCompact(deal.value)}</p>
                                        {reach !== null && (
                                            <p
                                                className={cn(
                                                    'mt-0.5 text-xs font-medium tabular',
                                                    reach >= 100 ? 'text-success' : 'text-primary',
                                                )}
                                            >
                                                → {reach}% if won
                                            </p>
                                        )}
                                    </div>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

function stageTone(stage: string): Tone {
    if (stage === 'negotiation') return 'success';
    if (stage === 'proposal') return 'info';
    if (stage === 'meeting') return 'warning';
    return 'neutral';
}

/* ─── Side cards ──────────────────────────────────────────────────────── */

function RankCard({ rank }: { rank: NonNullable<Personal['rank']> }) {
    const leading = rank.leading;
    // Top, but on the same figure as somebody else.
    const joint = leading && rank.tied_with > 0;
    // Nobody ahead and not leading: everyone is level, usually on nothing yet.
    const level = !leading && rank.next_name === null;

    return (
        <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center gap-4">
                <span
                    className={cn(
                        'flex size-14 shrink-0 items-center justify-center rounded-2xl text-xl font-bold tabular',
                        leading ? 'bg-warning/15 text-warning' : 'bg-primary/10 text-primary',
                    )}
                >
                    {leading ? <Trophy className="size-7" aria-hidden="true" /> : `#${rank.position}`}
                </span>
                <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">Team leaderboard</p>
                    <p className="font-semibold">
                        {joint
                            ? 'You share the top spot'
                            : leading
                            ? 'You are leading the team!'
                            : level
                              ? 'Everyone is level'
                              : `#${rank.position} of ${rank.of}`}
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                        {joint
                            ? 'Level at the top — the next deal won makes it yours alone.'
                            : leading
                            ? 'Stay on top — everyone is chasing you.'
                            : level
                              ? 'Nobody is ahead of you yet — the next deal won puts you on top.'
                              : rank.gap !== null && rank.gap > 0
                              ? `${moneyCompact(rank.gap)} behind ${rank.next_name} — one deal could move you up.`
                              : `Level with ${rank.next_name} — the next deal decides it.`}
                    </p>
                </div>
            </div>
            <Link
                href="/sales/leaderboard"
                className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
                See the leaderboard
                <ArrowRight className="size-3.5" />
            </Link>
        </section>
    );
}

function StreakCard({ history, streak }: { history: Personal['history']; streak: number }) {
    const max = Math.max(1, ...history.map((month) => Math.max(month.won, month.target)));
    const best = history.reduce((top, month) => (month.won > top.won ? month : top), history[0]);

    return (
        <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center gap-3">
                <span
                    className={cn(
                        'flex size-10 items-center justify-center rounded-xl',
                        streak > 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground',
                    )}
                >
                    <Flame className="size-5" aria-hidden="true" />
                </span>
                <div>
                    <p className="font-semibold">
                        {streak > 0 ? `${streak}-month streak` : 'Start a streak'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                        {streak > 0 ? 'Targets hit in a row. Keep it alive!' : 'Hit this month’s target to begin one.'}
                    </p>
                </div>
            </div>

            {/* Six months of won value; the dash on each bar is that month's target. */}
            <div className="mt-5 flex h-28 items-end gap-2" role="img" aria-label="Revenue won over the last six months">
                {history.map((month) => (
                    <div key={month.period} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                        <div className="relative flex w-full flex-1 items-end">
                            {month.target > 0 && (
                                <span
                                    className="absolute inset-x-0 h-0.5 rounded bg-foreground/30"
                                    style={{ bottom: `${(month.target / max) * 100}%` }}
                                />
                            )}
                            <div
                                className={cn(
                                    'w-full rounded-t-md transition-all duration-700',
                                    month.hit ? 'bg-success' : 'bg-primary/70',
                                )}
                                style={{ height: `${Math.max((month.won / max) * 100, month.won > 0 ? 4 : 0)}%` }}
                                title={`${month.label}: ${money(month.won)}${month.target > 0 ? ` of ${money(month.target)}` : ''}`}
                            />
                        </div>
                        <span className="text-[11px] text-muted-foreground">{month.label}</span>
                    </div>
                ))}
            </div>

            {best && best.won > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">
                    Best month: <span className="font-medium text-foreground">{best.label}</span> ·{' '}
                    {moneyCompact(best.won)}
                </p>
            )}
        </section>
    );
}

function IncentiveCard({
    earned,
    atTarget,
    commission,
}: {
    earned: number;
    atTarget: number | null;
    commission: number;
}) {
    return (
        <section className="rounded-xl border border-success/30 bg-success/5 p-5 shadow-xs">
            <p className="flex items-center gap-2 text-sm font-medium text-success">
                <IndianRupee className="size-4" aria-hidden="true" />
                Your incentive ({commission}%)
            </p>
            <p className="mt-2 text-2xl font-semibold tabular">{money(earned)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
                earned so far
                {atTarget !== null && earned < atTarget && (
                    <>
                        {' '}
                        · <span className="font-medium text-foreground">{money(atTarget)}</span> at target
                    </>
                )}
            </p>
        </section>
    );
}
