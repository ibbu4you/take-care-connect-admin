import axios from 'axios';
import { usePage } from '@inertiajs/react';
import { useCallback, useEffect, useRef } from 'react';
import { useToast } from '@/Components/ui/toast';
import { playChime, unlockAudio } from '@/lib/notificationSound';
import type { SharedProps } from '@/types';

/** How often an open tab asks whether anything new has arrived. */
const POLL_MS = 20_000;

/**
 * Stop asking after this long without a click, key press or scroll.
 *
 * Every check is a request, and every request keeps the session alive — so a
 * tab left open on a shared PC would never reach the idle sign-out. Pausing
 * lets it expire as it should; any interaction resumes the checks at once.
 */
const IDLE_AFTER_MS = 15 * 60_000;

/** Fired with the unread count so the bell can update without a page load. */
export const UNREAD_EVENT = 'notifications:unread';

interface PollResponse {
    unread: number;
    latest: { id: string; kind?: string; title: string; body: string | null; url: string | null; created_at: string | null } | null;
}

/**
 * Watches for new notifications while the app is open.
 *
 * Asks the server every 20 seconds (and whenever the tab comes back into
 * view). When the newest unread notification is newer than the last one this
 * browser saw, it chimes and shows a toast with a link to it. "Last seen" is
 * kept in localStorage, so two open tabs chime once between them, and a page
 * reload does not chime again for the same thing.
 *
 * Renders nothing.
 */
export function NotificationWatcher() {
    const { props } = usePage<SharedProps>();
    const userId = props.auth.user?.id;
    const unreadOnPage = props.notifications?.unread ?? 0;
    const { notify } = useToast();
    const storageKey = `tcc.lastNotificationAt.${userId ?? 'guest'}`;
    const busy = useRef(false);
    /** Set once the server says this session is over; no more polling. */
    const stopped = useRef(false);
    const lastActive = useRef(Date.now());

    // Starting point for a browser that has never seen one: now. Anything that
    // arrives after this tab opened is new; the backlog is not chimed at.
    useEffect(() => {
        try {
            if (localStorage.getItem(storageKey) === null) {
                localStorage.setItem(storageKey, String(Date.now()));
            }
        } catch {
            // Storage blocked: every check then compares against nothing and
            // stays quiet, which is the safe failure.
        }
    }, [storageKey]);

    const check = useCallback(async () => {
        if (busy.current || stopped.current || !userId) return;
        busy.current = true;

        try {
            const { data } = await axios.get<PollResponse>('/notifications/poll', {
                headers: { Accept: 'application/json' },
            });

            window.dispatchEvent(new CustomEvent<number>(UNREAD_EVENT, { detail: data.unread }));

            const created = data.latest?.created_at ? Date.parse(data.latest.created_at) : NaN;
            if (!data.latest || Number.isNaN(created)) return;

            const seen = Number(localStorage.getItem(storageKey) ?? NaN);

            if (!Number.isNaN(seen) && created > seen) {
                localStorage.setItem(storageKey, String(created));

                // The hourly "log your work" reminder has its own popup and
                // chime from the attendance watcher; a second one is noise.
                if (data.latest.kind === 'worklog') return;

                const latestId = data.latest.id;
                playChime();
                notify(data.latest.title, 'info', {
                    action: data.latest.url
                        ? {
                              label: 'Open',
                              href: data.latest.url,
                              // Opened from the pop-up is read, as it is from the list.
                              onOpen: () => void axios.post(`/notifications/${latestId}/read`).catch(() => undefined),
                          }
                        : undefined,
                });
            }
        } catch (error) {
            // Signed out, or the account switched off: stop asking. The next
            // click takes them to the login page, with the reason.
            const status = axios.isAxiosError(error) ? error.response?.status : undefined;
            if (status === 401 || status === 403 || status === 419) {
                stopped.current = true;
            }
            // Otherwise offline for a moment: the next tick tries again.
        } finally {
            busy.current = false;
        }
    }, [notify, storageKey, userId]);

    // On a timer, skipping hidden tabs, and at once when one comes back.
    useEffect(() => {
        void check();

        const timer = window.setInterval(() => {
            const idle = Date.now() - lastActive.current > IDLE_AFTER_MS;
            if (!document.hidden && !idle) void check();
        }, POLL_MS);

        const onVisible = () => {
            if (!document.hidden) void check();
        };

        document.addEventListener('visibilitychange', onVisible);

        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [check]);

    // A page load that brought a higher count than before: look now rather
    // than at the next tick.
    const lastCount = useRef(unreadOnPage);
    useEffect(() => {
        if (unreadOnPage > lastCount.current) void check();
        lastCount.current = unreadOnPage;
    }, [unreadOnPage, check]);

    // Anything the person does counts as activity; coming back from idle
    // checks straight away rather than waiting for the next tick.
    useEffect(() => {
        const onActivity = () => {
            const wasIdle = Date.now() - lastActive.current > IDLE_AFTER_MS;
            lastActive.current = Date.now();
            if (wasIdle) void check();
        };
        const events = ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart'] as const;
        events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));

        return () => events.forEach((name) => window.removeEventListener(name, onActivity));
    }, [check]);

    // Browsers allow sound only after an interaction with the page.
    useEffect(() => {
        // Click and touchend, not pointerdown: phones (iOS above all) do not
        // count a touch's pointerdown as permission to play sound. Kept
        // listening, not removed after the first success: a phone suspends
        // the sound again when the tab goes to the background, and the next
        // tap has to wake it. When it is already running this does nothing.
        const events = ['click', 'touchend', 'keydown'] as const;
        const unlock = () => void unlockAudio();

        events.forEach((name) => window.addEventListener(name, unlock));

        return () => events.forEach((name) => window.removeEventListener(name, unlock));
    }, []);

    return null;
}
