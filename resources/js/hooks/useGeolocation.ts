import { useCallback, useState } from 'react';

export interface Fix {
    lat: number;
    lng: number;
    accuracy: number;
}

export type GeoState =
    | { phase: 'idle' }
    | { phase: 'locating' }
    | { phase: 'ready'; fix: Fix }
    | { phase: 'error'; reason: 'denied' | 'unavailable' | 'timeout' | 'insecure' | 'unsupported'; message: string };

const MESSAGES = {
    denied: 'Location access is blocked. Allow location for this site in your browser settings, then try again.',
    unavailable: 'Your device could not find your location. Turn on GPS / location services and try again.',
    timeout: 'Finding your location took too long. Move near a window or turn on GPS, then try again.',
    insecure: 'Location only works on a secure (https) address.',
    unsupported: 'This browser cannot share your location. Try Chrome, Safari or Edge.',
} as const;

/**
 * The browser's current position, asked for fresh every time.
 *
 * `maximumAge: 0` matters: a cached fix from an hour ago would put somebody at
 * the office when they are logging from home. High accuracy asks the phone for
 * GPS rather than a Wi-Fi guess; it is slower, so the timeout is generous.
 */
export function useGeolocation() {
    const [state, setState] = useState<GeoState>({ phase: 'idle' });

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
                    setState({ phase: 'ready', fix });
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

    return { state, locate, reset };
}
