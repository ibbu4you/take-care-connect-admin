import { router, usePage } from '@inertiajs/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AttendanceProvider, WorkLogBanner } from '@/Components/attendance/AttendanceProvider';
import { CommandPalette } from '@/Components/layout/CommandPalette';
import { NotificationWatcher } from '@/Components/layout/NotificationWatcher';
import { Sidebar } from '@/Components/layout/Sidebar';
import { Topbar } from '@/Components/layout/Topbar';
import { TopbarSlotContext } from '@/Components/layout/TopbarSlot';
import { useToast } from '@/Components/ui/toast';
import type { SharedProps } from '@/types';

/**
 * The shell every authenticated page sits in.
 *
 * Assigned as a *persistent* layout (`Page.layout = ...` at the bottom of each
 * page) rather than wrapped around the page's own JSX. That is what keeps the
 * sidebar and topbar mounted across an Inertia navigation — otherwise the rail
 * unmounts and remounts on every click, the scroll position of a long menu
 * resets, and any open dropdown closes mid-interaction.
 */
/** Error keys that name an action rather than a form field. */
const ACTION_ERROR_KEYS = [
    'stage',
    'review',
    'handover',
    'convert',
    'status',
    'permissions',
    'denied_permissions',
    'parent_id',
] as const;

export function AdminLayout({ children }: { children: ReactNode }) {
    const [navOpen, setNavOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);

    // The top bar's two portal targets, held in state rather than refs so a page
    // rendering <TopbarHeading> re-renders once they exist.
    const [titleTarget, setTitleTarget] = useState<HTMLElement | null>(null);
    const [actionsTarget, setActionsTarget] = useState<HTMLElement | null>(null);
    const slots = useMemo(() => ({ title: titleTarget, actions: actionsTarget }), [titleTarget, actionsTarget]);
    const { url, props } = usePage<SharedProps>();
    const { notify } = useToast();

    // Close the mobile sheet on navigation. Without this, tapping a link leaves
    // the sheet covering the page it just opened.
    useEffect(() => {
        setNavOpen(false);
    }, [url]);

    /*
     | Server-side flash messages become toasts.
     |
     | Keyed on the message text: Inertia reuses this component across
     | navigations, so an effect keyed on the props object alone would re-fire
     | and re-toast the same "Saved" on the next unrelated page load.
     */
    useEffect(() => {
        const show = (flash: SharedProps['flash'] | undefined) => {
            if (flash?.success) notify(flash.success, 'success');
            if (flash?.error) notify(flash.error, 'error');
            if (flash?.info) notify(flash.info, 'info');
        };

        // The page this layout first rendered with.
        show(props.flash);

        // Then once per completed request — not per change of text, which
        // swallowed a second "Saved." straight after the first.
        return router.on('success', (event) => {
            show((event.detail.page.props as unknown as SharedProps).flash);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notify]);

    /*
     | Refusals that belong to an action, not a field.
     |
     | "That move has its own button", "This lead is already a client", "You
     | cannot revoke your own access" — the server sends these under keys no
     | input on the page displays, so a refused click used to look like a click
     | that did nothing. They are shown as error toasts instead.
     */
    const actionErrors = ACTION_ERROR_KEYS.map((key) => props.errors?.[key]).filter(Boolean).join('\n');

    useEffect(() => {
        if (actionErrors) {
            actionErrors.split('\n').forEach((message) => notify(message, 'error'));
        }
    }, [actionErrors, notify]);

    // Ctrl/Cmd-K from anywhere. Bound here rather than in the palette so the
    // shortcut works while the palette is closed and unmounted.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setSearchOpen(true);
            }
        };

        document.addEventListener('keydown', onKeyDown);

        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);

    return (
        <TopbarSlotContext.Provider value={slots}>
        <AttendanceProvider>
        <div className="min-h-screen bg-app">
            <a href="#main" className="skip-link">
                Skip to content
            </a>

            <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />

            {/* Offset by the rail's width from lg: up, full width below it. */}
            <div className="lg:pl-[272px]">
                <Topbar
                    onOpenNav={() => setNavOpen(true)}
                    onOpenSearch={() => setSearchOpen(true)}
                    titleRef={setTitleTarget}
                    actionsRef={setActionsTarget}
                />

                {/*
                  | A ceiling on the content width.
                  |
                  | Without one, every page stretches to whatever the monitor
                  | is. On a wide screen that pushes a row of four tiles a
                  | metre apart and leaves the right-hand column of every list
                  | stranded from the left — which reads as an empty page
                  | rather than a spacious one.
                */}
                <main id="main" className="mx-auto w-full max-w-[120rem] px-4 py-6 lg:px-8 lg:py-6">
                    <WorkLogBanner />
                    {children}
                </main>
            </div>

            <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />

            <NotificationWatcher />
        </div>
        </AttendanceProvider>
        </TopbarSlotContext.Provider>
    );
}

/**
 * Shorthand for the bottom of every page component:
 *
 *     Dashboard.layout = adminLayout;
 */
export const adminLayout = (page: ReactNode) => <AdminLayout>{page}</AdminLayout>;
