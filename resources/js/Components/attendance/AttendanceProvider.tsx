import axios from 'axios';
import { Link, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    BellRing,
    CheckCircle2,
    Clock,
    Crosshair,
    LogIn,
    LogOut,
    MapPin,
    NotebookPen,
    RotateCw,
} from 'lucide-react';
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { Button } from '@/Components/ui/button';
import { Dialog } from '@/Components/ui/dialog';
import { Field, Textarea } from '@/Components/ui/input';
import { useGeolocation, type Fix, type GeoState } from '@/hooks/useGeolocation';
import { hoursMinutes, type AttendanceState, type MissingSlot } from '@/lib/attendance';
import { time } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { SharedProps } from '@/types';
import { CameraCapture } from './CameraCapture';

/*
 | Attendance, everywhere.
 |
 | Mounted once in the layout, so the check-in chip in the top bar, the
 | "log your hour" banner and the reminder popup work on every page — not only
 | on My attendance. Pages open the same dialogs through useAttendance().
 */

/** What a log is for: an hour that ended with nothing, or an update right now. */
export type LogTarget = { kind: 'slot'; slot: MissingSlot } | { kind: 'now' };

type Open = { kind: 'check-in' } | { kind: 'log'; target: LogTarget } | { kind: 'check-out' } | null;

interface AttendanceContextValue {
    state: AttendanceState | null;
    now: number;
    checkIn: () => void;
    /** Fill in an hour — the given one, or the newest waiting — or post an update when none is waiting. */
    logWork: (slot?: MissingSlot) => void;
    /** Post an update now, whatever is waiting. */
    postUpdate: () => void;
    checkOut: () => void;
}

const AttendanceContext = createContext<AttendanceContextValue>({
    state: null,
    now: Date.now(),
    checkIn: () => undefined,
    logWork: () => undefined,
    postUpdate: () => undefined,
    checkOut: () => undefined,
});

export function useAttendance(): AttendanceContextValue {
    return useContext(AttendanceContext);
}

/** A clock that ticks every `ms`, for live "worked so far" and countdowns. */
export function useNow(ms = 30_000): number {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), ms);
        return () => window.clearInterval(id);
    }, [ms]);

    return now;
}

const NOTIFIED_KEY = 'tcc.worklog.notified';

export function AttendanceProvider({ children }: { children: ReactNode }) {
    const state = usePage<SharedProps>().props.attendance ?? null;
    const [open, setOpen] = useState<Open>(null);
    const now = useNow(30_000);

    const checkIn = useCallback(() => setOpen({ kind: 'check-in' }), []);
    const checkOut = useCallback(() => setOpen({ kind: 'check-out' }), []);
    const postUpdate = useCallback(() => setOpen({ kind: 'log', target: { kind: 'now' } }), []);
    const logWork = useCallback(
        (slot?: MissingSlot) => {
            const target = slot ?? state?.missing[state.missing.length - 1];
            setOpen({ kind: 'log', target: target ? { kind: 'slot', slot: target } : { kind: 'now' } });
        },
        [state],
    );

    useReminder(state, logWork);

    const value = useMemo(
        () => ({ state, now, checkIn, logWork, postUpdate, checkOut }),
        [state, now, checkIn, logWork, postUpdate, checkOut],
    );

    return (
        <AttendanceContext.Provider value={value}>
            {children}

            {open?.kind === 'check-in' && <CheckInDialog onClose={() => setOpen(null)} />}
            {open?.kind === 'log' && state && <WorkLogDialog state={state} target={open.target} onClose={() => setOpen(null)} />}
            {open?.kind === 'check-out' && state && (
                <CheckOutDialog
                    state={state}
                    onClose={() => setOpen(null)}
                    onFill={(slot) => setOpen({ kind: 'log', target: { kind: 'slot', slot } })}
                />
            )}
        </AttendanceContext.Provider>
    );
}

/**
 * The hourly reminder, in the browser.
 *
 * The server already said when the next hour ends (`next_log_due_at`), so a
 * single timer fires at that moment: it refreshes the attendance props, plays a
 * short chime and shows a system notification. Every five minutes, and when the
 * tab comes back into view, it checks the server in case the person checked in
 * or out on another device.
 *
 * Only one tab notifies per slot — the first to claim it in localStorage — so
 * three open tabs do not chime three times.
 */
function useReminder(state: AttendanceState | null, logWork: (slot?: MissingSlot) => void) {
    const latestState = useRef(state);
    latestState.current = state;

    // When the next hour ends, reload and announce it.
    useEffect(() => {
        if (state?.status !== 'in' || !state.next_log_due_at) return;

        const wait = new Date(state.next_log_due_at).getTime() - Date.now() + 1500;
        const id = window.setTimeout(
            () => router.reload({ only: ['attendance', 'notifications'] }),
            Math.min(Math.max(wait, 1000), 2_147_000_000),
        );

        return () => window.clearTimeout(id);
    }, [state?.status, state?.next_log_due_at]);

    // Announce the newest missing slot once, if it ended in the last 15 minutes.
    useEffect(() => {
        if (state?.status !== 'in' || !state.day?.id) return;

        const newest = state.missing[state.missing.length - 1];
        if (!newest || Date.now() - new Date(newest.end).getTime() > 15 * 60_000) return;

        const key = `${state.day.id}:${newest.slot}`;
        if (window.localStorage.getItem(NOTIFIED_KEY) === key) return;
        window.localStorage.setItem(NOTIFIED_KEY, key);

        chime();

        if ('Notification' in window && Notification.permission === 'granted') {
            try {
                const notice = new Notification('Time to log your work', {
                    body: `What did you do between ${time(newest.start)} and ${time(newest.end)}?`,
                    tag: `worklog-${key}`,
                    icon: '/favicon.png',
                    requireInteraction: true,
                });
                notice.onclick = () => {
                    window.focus();
                    logWork(newest);
                    notice.close();
                };
            } catch {
                // Some mobile browsers only allow notifications from a service worker.
            }
        }
    }, [state?.status, state?.day?.id, state?.missing, logWork]);

    // Keep in step with other devices.
    useEffect(() => {
        if (!state) return;

        const sync = () => {
            void axios
                .get<AttendanceState | null>('/attendance/status')
                .then(({ data }) => {
                    const current = latestState.current;
                    if (
                        data?.status !== current?.status ||
                        data?.next_log_due_at !== current?.next_log_due_at ||
                        (data?.missing.length ?? 0) !== (current?.missing.length ?? 0)
                    ) {
                        router.reload({ only: ['attendance'] });
                    }
                })
                .catch(() => undefined);
        };

        const onVisible = () => document.visibilityState === 'visible' && sync();
        const id = window.setInterval(sync, 5 * 60_000);
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            window.clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [state === null]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Two soft notes. Browsers only allow sound after the page has been used once. */
function chime() {
    try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();

        [880, 1320].forEach((frequency, index) => {
            const start = ctx.currentTime + index * 0.18;
            const oscillator = ctx.createOscillator();
            const gain = ctx.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.value = frequency;
            gain.gain.setValueAtTime(0.0001, start);
            gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
            oscillator.connect(gain).connect(ctx.destination);
            oscillator.start(start);
            oscillator.stop(start + 0.45);
        });

        window.setTimeout(() => void ctx.close(), 1500);
    } catch {
        // No audio available; the notification still shows.
    }
}

function askNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined);
    }
}

// ── The banner ──────────────────────────────────────────────────────────────

/** "You have an hour to log" — shown above every page while one is waiting. */
export function WorkLogBanner() {
    const { state, logWork } = useAttendance();

    if (state?.status !== 'in' || state.missing.length === 0) return null;

    const newest = state.missing[state.missing.length - 1];
    const more = state.missing.length - 1;

    return (
        <div className="mb-5 flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
                <BellRing className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">
                    Time to log your work for {time(newest.start)} – {time(newest.end)}
                </p>
                <p className="text-xs text-muted-foreground">
                    {more > 0
                        ? `${more} earlier ${more === 1 ? 'hour is' : 'hours are'} also waiting. They can still be filled in; late ones are marked late.`
                        : 'A line or two on what you did in that hour. Your current location is attached.'}
                </p>
            </div>
            <Button onClick={() => logWork(newest)} className="h-10 w-full sm:w-auto">
                <NotebookPen />
                Log this hour
            </Button>
        </div>
    );
}

// ── Location ────────────────────────────────────────────────────────────────

function LocationStatus({ geo, onRetry }: { geo: GeoState; onRetry: () => void }) {
    if (geo.phase === 'error') {
        return (
            <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-3">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-sm text-foreground">{geo.message}</p>
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        <RotateCw />
                        Try again
                    </Button>
                </div>
            </div>
        );
    }

    if (geo.phase === 'ready') {
        const rough = geo.fix.accuracy > 200;

        return (
            <div
                className={cn(
                    'flex items-start gap-3 rounded-lg border px-3 py-2.5',
                    rough ? 'border-warning/30 bg-warning/5' : 'border-success/25 bg-success/5',
                )}
            >
                <MapPin className={cn('mt-0.5 size-4 shrink-0 self-start', rough ? 'text-warning' : 'text-success')} aria-hidden="true" />
                <div className="min-w-0 text-sm">
                    <p className="font-medium">
                        {geo.fix.address ? `You are at ${geo.fix.address}` : geo.naming ? 'Location found · finding the place name…' : 'Location found'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        Accurate to ±{geo.fix.accuracy} m{rough && ' — turn on GPS for a closer fix'}
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
            <Crosshair className="size-4 shrink-0 animate-pulse text-primary" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">Finding your location…</p>
        </div>
    );
}

/** Start locating as soon as a dialog opens, so the fix is ready by the time they press the button. */
function useLocateOnOpen() {
    const { state, locate, withName } = useGeolocation();

    useEffect(() => {
        void locate().catch(() => undefined);
    }, [locate]);

    // The position, with its place name when the lookup is done (or nearly).
    const fix = useCallback(async (): Promise<Fix> => {
        return withName(state.phase === 'ready' ? state.fix : await locate());
    }, [state, locate, withName]);

    return { geo: state, fix, retry: () => void locate().catch(() => undefined) };
}

function firstError(errors: Record<string, string>): string | undefined {
    return errors.lat ?? errors.lng ?? errors.accuracy;
}

// ── Check in ────────────────────────────────────────────────────────────────

function CheckInDialog({ onClose }: { onClose: () => void }) {
    const { geo, fix, retry } = useLocateOnOpen();
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const now = useNow(10_000);

    const submit = async () => {
        setBusy(true);
        askNotificationPermission();

        try {
            const position = await fix();
            router.post('/attendance/check-in', { ...position }, {
                preserveScroll: true,
                onSuccess: onClose,
                onError: setErrors,
                onFinish: () => setBusy(false),
            });
        } catch {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title="Check in"
            description="Your current location is recorded with your check-in."
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={busy} disabled={geo.phase === 'error'} className="min-w-32">
                        {!busy && <LogIn />}
                        Check in now
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="rounded-xl bg-primary/5 px-4 py-5 text-center">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Time now</p>
                    <p className="mt-1 text-3xl font-bold tracking-tight text-foreground">{time(new Date(now))}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                        {new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(now))}
                    </p>
                </div>

                <LocationStatus geo={geo} onRetry={retry} />

                {firstError(errors) && <p className="text-sm font-medium text-destructive">{firstError(errors)}</p>}

                <p className="flex items-start gap-2 text-xs text-muted-foreground">
                    <BellRing className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    After you check in, you will be reminded every hour to write a line about what you did. Allow
                    notifications when asked so the reminder reaches you.
                </p>
            </div>
        </Dialog>
    );
}

// ── Log work ────────────────────────────────────────────────────────────────

const PROMPTS = ['Calls made', 'Meeting', 'Interview', 'Writing / editing', 'Design work', 'Travel', 'Admin work'];

/** "13 Dec, 6:54 pm" and "13.04250, 80.23500 ±18 m" — written onto the photo. */
function photoStamp(geo: GeoState, who?: string): () => string[] {
    return () => {
        const when = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date());
        if (geo.phase !== 'ready') return [who ? `${who} · ${when}` : when, 'Location pending'];
        const coords = `${geo.fix.lat.toFixed(5)}, ${geo.fix.lng.toFixed(5)}  ±${geo.fix.accuracy} m`;
        const place = geo.fix.address ? shortPlace(geo.fix.address) : null;
        return [who ? `${who} · ${when}` : when, ...(place ? [place] : []), coords];
    };
}

/** The first few parts of a place name, short enough to print on a photo. */
function shortPlace(address: string): string {
    const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
    const short = parts.slice(0, 4).join(', ');
    return short.length > 70 ? `${short.slice(0, 67)}…` : short;
}

function photoFile(photo: Blob): File {
    return new File([photo], `worklog-${Date.now()}.jpg`, { type: 'image/jpeg' });
}

function WorkLogDialog({ state, target, onClose }: { state: AttendanceState; target: LogTarget; onClose: () => void }) {
    const { geo, fix, retry } = useLocateOnOpen();
    const name = usePage<SharedProps>().props.auth?.user?.name;
    const [summary, setSummary] = useState('');
    const [photo, setPhoto] = useState<Blob | null>(null);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const filling = target.kind === 'slot';
    const late = filling && Date.now() - new Date(target.slot.end).getTime() > 15 * 60_000;
    const since = !filling && state.current ? (state.current.updates > 0 ? 'your last update' : time(state.current.start)) : null;

    const submit = async () => {
        if (!photo) return;
        setBusy(true);

        try {
            const position = await fix();
            router.post(
                '/attendance/logs',
                { ...position, ...(filling ? { slot: target.slot.slot } : {}), summary, photo: photoFile(photo) },
                {
                    forceFormData: true,
                    preserveScroll: true,
                    onSuccess: onClose,
                    onError: setErrors,
                    onFinish: () => setBusy(false),
                },
            );
        } catch {
            setBusy(false);
        }
    };

    const addPrompt = (prompt: string) =>
        setSummary((current) => (current.trim() === '' ? `${prompt}: ` : `${current.trimEnd()}\n${prompt}: `));

    return (
        <Dialog
            open
            onClose={onClose}
            title={filling ? `What did you do, ${time(target.slot.start)} – ${time(target.slot.end)}?` : 'Post a work update'}
            description={
                filling
                    ? late
                        ? 'This hour has passed — it will be saved as a late log.'
                        : 'A line or two and a photo of where you are.'
                    : `What you have done since ${since ?? 'check-in'}, with a photo of where you are.`
            }
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Later
                    </Button>
                    <Button
                        onClick={submit}
                        loading={busy}
                        disabled={summary.trim().length < 10 || !photo || geo.phase === 'error'}
                        className="min-w-32"
                    >
                        {!busy && <CheckCircle2 />}
                        {filling ? 'Save log' : 'Post update'}
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <Field label="Photo of where you are" required error={errors.photo}>
                    <CameraCapture photo={photo} onChange={setPhoto} stamp={photoStamp(geo, name)} />
                </Field>

                <Field
                    label={filling ? 'Work done in this hour' : 'What you did'}
                    error={errors.summary}
                    hint={`${summary.trim().length} / 10 characters minimum`}
                    htmlFor="worklog-summary"
                >
                    <Textarea
                        id="worklog-summary"
                        rows={4}
                        value={summary}
                        onChange={(event) => setSummary(event.target.value)}
                        placeholder="e.g. Called 12 leads from the Chennai list, booked 2 interviews, followed up with Ravi Traders on the proposal."
                        invalid={Boolean(errors.summary)}
                        maxLength={2000}
                    />
                </Field>

                <div className="flex flex-wrap gap-1.5">
                    {PROMPTS.map((prompt) => (
                        <button
                            key={prompt}
                            type="button"
                            onClick={() => addPrompt(prompt)}
                            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                        >
                            + {prompt}
                        </button>
                    ))}
                </div>

                <LocationStatus geo={geo} onRetry={retry} />
                {firstError(errors) && <p className="text-sm font-medium text-destructive">{firstError(errors)}</p>}
            </div>
        </Dialog>
    );
}

// ── Check out ───────────────────────────────────────────────────────────────

function CheckOutDialog({
    state,
    onClose,
    onFill,
}: {
    state: AttendanceState;
    onClose: () => void;
    onFill: (slot: MissingSlot) => void;
}) {
    const { geo, fix, retry } = useLocateOnOpen();
    const name = usePage<SharedProps>().props.auth?.user?.name;
    const [summary, setSummary] = useState('');
    const [photo, setPhoto] = useState<Blob | null>(null);
    const [busy, setBusy] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const now = useNow(15_000);

    const checkInAt = state.day?.check_in_at ? new Date(state.day.check_in_at).getTime() : now;
    const worked = Math.max(0, Math.floor((now - checkInAt) / 60_000));
    const finalStart = state.final ? new Date(state.final.start).getTime() : now;
    const finalMinutes = Math.max(0, Math.floor((now - finalStart) / 60_000));
    // An update already posted in this hour covers it; otherwise a part-hour of five minutes or more needs one.
    const needsSummary = finalMinutes >= 5 && (state.current?.updates ?? 0) === 0;

    const submit = async () => {
        setBusy(true);

        try {
            const position = await fix();
            const body = needsSummary && photo ? { ...position, summary, photo: photoFile(photo) } : { ...position };
            router.post('/attendance/check-out', body, {
                forceFormData: true,
                preserveScroll: true,
                onSuccess: onClose,
                onError: setErrors,
                onFinish: () => setBusy(false),
            });
        } catch {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title="Check out"
            description="Your current location is recorded with your check-out."
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Not yet
                    </Button>
                    <Button
                        onClick={submit}
                        loading={busy}
                        disabled={(needsSummary && (summary.trim().length < 10 || !photo)) || geo.phase === 'error'}
                        className="min-w-32"
                    >
                        {!busy && <LogOut />}
                        Check out
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2 text-center">
                    <Stat label="Checked in" value={time(state.day?.check_in_at)} />
                    <Stat label="Worked" value={hoursMinutes(worked)} />
                    <Stat label="Hours to log" value={String(state.missing.length)} tone={state.missing.length > 0 ? 'warning' : undefined} />
                </div>

                {state.missing.length > 0 && (
                    <div className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-3">
                        <p className="text-sm font-medium text-foreground">
                            {state.missing.length === 1 ? 'One hour has' : `${state.missing.length} hours have`} no log yet
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Fill them in before you leave, or they will show as missed.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {state.missing.map((slot) => (
                                <button
                                    key={slot.slot}
                                    type="button"
                                    onClick={() => onFill(slot)}
                                    className="rounded-full bg-card px-3 py-1 text-xs font-medium text-warning ring-1 ring-warning/30 hover:bg-warning/10"
                                >
                                    {time(slot.start)} – {time(slot.end)}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {needsSummary && (
                    <Field label="Photo of where you are" required error={errors.photo}>
                        <CameraCapture photo={photo} onChange={setPhoto} stamp={photoStamp(geo, name)} />
                    </Field>
                )}

                {needsSummary && (
                    <Field
                        label={`What did you do since ${time(new Date(finalStart))}?`}
                        error={errors.summary}
                        hint="Your last part-hour, so the day's log is complete."
                        htmlFor="checkout-summary"
                    >
                        <Textarea
                            id="checkout-summary"
                            rows={4}
                            value={summary}
                            onChange={(event) => setSummary(event.target.value)}
                            placeholder="e.g. Wrapped up the day's call notes and planned tomorrow's visits."
                            invalid={Boolean(errors.summary)}
                            maxLength={2000}
                        />
                    </Field>
                )}

                <LocationStatus geo={geo} onRetry={retry} />
                {firstError(errors) && <p className="text-sm font-medium text-destructive">{firstError(errors)}</p>}
            </div>
        </Dialog>
    );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'warning' }) {
    return (
        <div className="rounded-lg bg-muted/50 px-2 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className={cn('mt-0.5 text-lg font-bold tracking-tight', tone === 'warning' && 'text-warning')}>{value}</p>
        </div>
    );
}

// ── The top-bar chip ────────────────────────────────────────────────────────

/**
 * Check in / "In · 3h 12m" / "Done", on every page.
 *
 * The one control most people touch most days, so it is a real button with a
 * large target rather than a menu entry.
 */
export function AttendanceChip() {
    const { state, now, checkIn, logWork, postUpdate } = useAttendance();

    if (!state) return null;

    if (state.status === 'out') {
        return (
            <Button onClick={checkIn} className="h-10 gap-1.5 rounded-full px-3 sm:px-4" aria-label="Check in">
                <LogIn />
                <span className="hidden sm:inline">Check in</span>
            </Button>
        );
    }

    const checkInAt = state.day?.check_in_at ? new Date(state.day.check_in_at).getTime() : now;

    if (state.status === 'done') {
        return (
            <Link
                href="/attendance"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted"
            >
                <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                <span className="hidden sm:inline">Done · {hoursMinutes(state.day?.worked_minutes)}</span>
            </Link>
        );
    }

    const worked = Math.max(0, Math.floor((now - checkInAt) / 60_000));
    const waiting = state.missing.length;

    return (
        <div className="flex items-center gap-1.5">
            {waiting > 0 ? (
                <Button
                    onClick={() => logWork()}
                    className="h-10 gap-1.5 rounded-full bg-warning px-3 text-warning-foreground hover:bg-warning/90"
                    aria-label={`Log work, ${waiting} waiting`}
                >
                    <NotebookPen />
                    <span className="hidden sm:inline">Log work</span>
                    <span className="rounded-full bg-white/25 px-1.5 text-xs font-bold">{waiting}</span>
                </Button>
            ) : (
                <Button variant="outline" onClick={postUpdate} className="h-10 gap-1.5 rounded-full px-3" aria-label="Post a work update">
                    <NotebookPen />
                    <span className="hidden sm:inline">Update</span>
                </Button>
            )}
            <Link
                href="/attendance"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-success/30 bg-success/5 px-3 text-sm font-medium text-success transition-colors hover:bg-success/10"
                title={state.next_log_due_at ? `Next log due at ${time(state.next_log_due_at)}` : undefined}
            >
                <span className="relative flex size-2.5" aria-hidden="true">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60" />
                    <span className="relative inline-flex size-2.5 rounded-full bg-success" />
                </span>
                <span className="hidden sm:inline">In · {hoursMinutes(worked)}</span>
                <Clock className="size-4 sm:hidden" aria-hidden="true" />
            </Link>
        </div>
    );
}
