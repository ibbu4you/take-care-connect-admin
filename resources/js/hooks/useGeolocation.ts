import { useCallback, useRef, useState } from 'react';

export interface Fix {
    lat: number;
    lng: number;
    accuracy: number;
    /** The place name for these coordinates, once looked up. Sent with the fix and stored. */
    address?: string | null;
}

export type GeoState =
    | { phase: 'idle' }
    | { phase: 'locating' }
    | { phase: 'ready'; fix: Fix; naming: boolean }
    | { phase: 'error'; reason: 'denied' | 'unavailable' | 'timeout' | 'insecure' | 'unsupported'; message: string };

const MESSAGES = {
    denied: 'Location access is blocked. Allow location for this site in your browser settings, then try again.',
    unavailable: 'Your device could not find your location. Turn on GPS / location services and try again.',
    timeout: 'Finding your location took too long. Move near a window or turn on GPS, then try again.',
    insecure: 'Location only works on a secure (https) address.',
    unsupported: 'This browser cannot share your location. Try Chrome, Safari or Edge.',
} as const;

/**
 * The place name for a position, from OpenStreetMap, looked up by the browser.
 *
 * Done here rather than only on the server because shared hosting is often
 * refused by Nominatim; the person's own connection is not. Cached for the
 * session by coordinates rounded to ~10 m, so an hour of updates from one desk
 * is one lookup. Null when it cannot be found in a few seconds — the server
 * then tries on its own.
 */
export function placeName(lat: number, lng: number): Promise<string | null> {
    const key = `tcc-place:${lat.toFixed(4)},${lng.toFixed(4)}`;

    try {
        const cached = sessionStorage.getItem(key);
        if (cached) return Promise.resolve(cached);
    } catch {
        // Storage blocked: just look it up.
    }

    // One request at a time, a little over a second apart (Nominatim's limit),
    // and one request per place however many rows on the page share it.
    let pending = inFlight.get(key);
    if (!pending) {
        pending = queue.then(() => lookup(key, lat, lng));
        queue = pending.then(() => new Promise<void>((resolve) => window.setTimeout(resolve, 1100)));
        inFlight.set(key, pending);
        void pending.finally(() => inFlight.delete(key));
    }

    return pending;
}

let queue: Promise<unknown> = Promise.resolve();
const inFlight = new Map<string, Promise<string | null>>();

async function lookup(key: string, lat: number, lng: number): Promise<string | null> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);

    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=en&lat=${lat}&lon=${lng}`;
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response.ok) return null;

        const data = (await response.json()) as { display_name?: unknown };
        const name = typeof data.display_name === 'string' ? data.display_name.trim().slice(0, 500) : '';
        if (!name) return null;

        try {
            sessionStorage.setItem(key, name);
        } catch {
            // Not remembered; harmless.
        }

        return name;
    } catch {
        return null;
    } finally {
        window.clearTimeout(timer);
    }
}

/**
 * The browser's current position, asked for fresh every time.
 *
 * `maximumAge: 0` matters: a cached fix from an hour ago would put somebody at
 * the office when they are logging from home. High accuracy asks the phone for
 * GPS rather than a Wi-Fi guess; it is slower, so the timeout is generous.
 */
export function useGeolocation() {
    const [state, setState] = useState<GeoState>({ phase: 'idle' });
    /** The fix with its place name, once the lookup started by the last locate() settles. */
    const named = useRef<Promise<Fix> | null>(null);

    const locate = useCallback((): Promise<Fix> => {
        const fail = (reason: keyof typeof MESSAGES) => {
            setState({ phase: 'error', reason, message: MESSAGES[reason] });
            return Promise.reject(new Error(MESSAGES[reason]));
        };

        if (!window.isSecureContext) return fail('insecure');
        if (!('geolocation' in navigator)) return fail('unsupported');

        setState({ phase: 'locating' });

        return new Promise<Fix>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const fix = {
                        lat: position.coords.latitude,
                        lng: position.coords.longitude,
                        accuracy: Math.round(position.coords.accuracy),
                    };
                    setState({ phase: 'ready', fix, naming: true });
                    named.current = placeName(fix.lat, fix.lng).then((address) => {
                        const full = { ...fix, address };
                        setState((current) => (current.phase === 'ready' && current.fix.lat === fix.lat && current.fix.lng === fix.lng ? { phase: 'ready', fix: full, naming: false } : current));
                        return full;
                    });
                    resolve(fix);
                },
                (error) => {
                    const reason =
                        error.code === error.PERMISSION_DENIED
                            ? 'denied'
                            : error.code === error.TIMEOUT
                              ? 'timeout'
                              : 'unavailable';
                    setState({ phase: 'error', reason, message: MESSAGES[reason] });
                    reject(new Error(MESSAGES[reason]));
                },
                { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
            );
        });
    }, []);

    const reset = useCallback(() => setState({ phase: 'idle' }), []);

    /**
     * The fix with its place name if the lookup finishes within `wait` ms —
     * otherwise the bare fix, so pressing the button is never held up long.
     */
    const withName = useCallback(async (fix: Fix, wait = 3000): Promise<Fix> => {
        if (fix.address || !named.current) return fix;
        const timeout = new Promise<Fix>((resolve) => window.setTimeout(() => resolve(fix), wait));
        return Promise.race([named.current, timeout]);
    }, []);

    return { state, locate, reset, withName };
}
