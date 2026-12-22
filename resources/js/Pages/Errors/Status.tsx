import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, Compass, Home, Lock, SearchX, ServerCrash, TimerOff, Wrench } from 'lucide-react';
import { useMemo } from 'react';
import { Logo } from '@/Components/layout/Logo';
import { Button } from '@/Components/ui/button';
import { visibleNav } from '@/config/nav';
import { usePermissions } from '@/hooks/usePermissions';

const STATUSES = {
    403: {
        icon: Lock,
        eyebrow: 'Access needed',
        title: 'You do not have access to that',
        description:
            'Your account does not hold the permission this page needs. If you think it should, ask an administrator to check your role.',
    },
    404: {
        icon: SearchX,
        eyebrow: 'Page not found',
        title: 'This page wandered off',
        description:
            'The link may be out of date, mistyped, or point at something that has since been deleted. Nothing is broken — it just is not here.',
    },
    419: {
        icon: TimerOff,
        eyebrow: 'Session expired',
        title: 'That page expired',
        description: 'You were away long enough for the session to lapse. Sign in again to carry on.',
    },
    500: {
        icon: ServerCrash,
        eyebrow: 'Server error',
        title: 'Something went wrong on our side',
        description: 'The error has been logged. Try again in a moment, and tell an administrator if it keeps happening.',
    },
    503: {
        icon: Wrench,
        eyebrow: 'Maintenance',
        title: 'Back in a few minutes',
        description: 'The workspace is being updated and will be back shortly.',
    },
} as const;

type KnownStatus = keyof typeof STATUSES;

/** Pages never worth suggesting as a way out — the main button already goes there. */
const NOT_SUGGESTED = new Set(['/dashboard', '/notifications']);

/**
 * The error page: the whole screen, no sidebar.
 *
 * Standing on its own reads as "you have left the map" rather than as a broken
 * panel inside the app, and it works the same whether or not anybody is
 * signed in. A signed-in person on a 404 is offered the pages they can
 * actually open, so the next click is a useful one.
 */
export default function Status({ status }: { status: number }) {
    const known = (status in STATUSES ? status : 500) as KnownStatus;
    const { icon: Icon, eyebrow, title, description } = STATUSES[known];
    const { user, can } = usePermissions();

    const path = typeof window !== 'undefined' ? window.location.pathname : '';
    const canGoBack = typeof window !== 'undefined' && window.history.length > 1;

    // Up to six pages from this person's own sidebar.
    const suggestions = useMemo(
        () =>
            user && (known === 404 || known === 403)
                ? visibleNav(can)
                      .flatMap((group) => group.items)
                      .filter((item) => !item.soon && !NOT_SUGGESTED.has(item.href))
                      .slice(0, 6)
                : [],
        [user, can, known],
    );

    return (
        <div className="relative flex min-h-screen flex-col overflow-hidden bg-app">
            <Head title={`${status} · ${eyebrow}`} />

            {/* Background — decoration only. */}
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                <div className="absolute -left-40 -top-40 size-[36rem] rounded-full bg-primary/15 blur-3xl" />
                <div className="absolute -bottom-48 -right-32 size-[40rem] rounded-full bg-info/15 blur-3xl" />
                <div className="absolute left-1/2 top-1/3 size-[28rem] -translate-x-1/2 rounded-full bg-primary/5 blur-3xl" />
                <div className="absolute inset-0 opacity-50 [background-image:radial-gradient(hsl(var(--border))_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_at_center,black_25%,transparent_75%)]" />
            </div>

            <header className="relative flex items-center gap-3 px-6 py-5 sm:px-10">
                <Link href={user ? '/dashboard' : '/login'} className="flex items-center gap-3">
                    <Logo size={36} />
                    <span className="leading-tight">
                        <span className="block text-sm font-semibold">Take Care Connect</span>
                        <span className="block text-xs text-muted-foreground">Operations</span>
                    </span>
                </Link>
            </header>

            <main className="relative flex flex-1 flex-col items-center justify-center px-6 pb-16 text-center">
                <div className="relative select-none" aria-hidden="true">
                    <p className="bg-gradient-to-br from-primary via-primary to-primary-dark bg-clip-text text-[8rem] font-black leading-none tracking-tighter text-transparent drop-shadow-sm sm:text-[12rem]">
                        {status}
                    </p>
                    <span className="absolute -right-3 top-2 inline-flex size-14 rotate-12 items-center justify-center rounded-2xl border border-border bg-card text-primary shadow-card-hover sm:-right-8 sm:size-16">
                        <Icon className="size-7 sm:size-8" />
                    </span>
                </div>

                <p className="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-primary">{eyebrow}</p>
                <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
                <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {description}
                </p>

                {known === 404 && path && (
                    <p className="mx-auto mt-5 w-fit max-w-full truncate rounded-full border border-border bg-card/70 px-3 py-1 font-mono text-xs text-muted-foreground backdrop-blur">
                        {path}
                    </p>
                )}

                <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
                    {canGoBack && (
                        <Button variant="outline" size="lg" onClick={() => window.history.back()}>
                            <ArrowLeft />
                            Go back
                        </Button>
                    )}
                    <Button asChild size="lg">
                        <Link href={user ? '/dashboard' : '/login'}>
                            <Home />
                            {user ? 'Take me to the dashboard' : 'Sign in'}
                        </Link>
                    </Button>
                </div>

                {suggestions.length > 0 && (
                    <div className="mt-12 w-full max-w-3xl">
                        <p className="mb-3 flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            <Compass className="size-3.5" aria-hidden="true" />
                            Or jump to
                        </p>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            {suggestions.map(({ href, label, icon: ItemIcon, section }) => (
                                <Link
                                    key={href}
                                    href={href}
                                    className="group flex items-center gap-3 rounded-xl border border-border bg-card/80 p-3 text-left shadow-card backdrop-blur transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card-hover"
                                >
                                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
                                        <ItemIcon className="size-4" />
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-medium">{label}</span>
                                        <span className="block truncate text-xs text-muted-foreground">{section}</span>
                                    </span>
                                </Link>
                            ))}
                        </div>
                    </div>
                )}
            </main>

            <footer className="relative px-6 pb-6 text-center text-xs text-muted-foreground">
                Error {status} · Take Care Connect
            </footer>
        </div>
    );
}
