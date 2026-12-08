/**
 * The chime that plays when a new notification arrives.
 *
 * Made with the Web Audio API rather than an audio file: two soft sine notes,
 * nothing to download, nothing to license. Browsers only allow sound after the
 * person has clicked or typed on the page once, so `unlockAudio` is called on
 * the first interaction; before that the chime is skipped silently.
 *
 * On by default. The choice is kept per browser in localStorage and switched
 * on the Notifications page.
 */
const STORAGE_KEY = 'tcc.notificationSound';

let context: AudioContext | null = null;

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

function audio(): AudioContext | null {
    if (context) return context;

    const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
    if (!Ctor) return null;

    context = new Ctor();

    return context;
}

export function soundEnabled(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) !== 'off';
    } catch {
        return true;
    }
}

export function setSoundEnabled(on: boolean): void {
    try {
        localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    } catch {
        // Private mode with storage blocked: the default stays.
    }
}

/**
 * Call from a click, tap or key press so later chimes are allowed to play.
 * Resolves true once sound really is allowed — a touch that the browser did
 * not count as permission leaves it false, and the next gesture tries again.
 */
export async function unlockAudio(): Promise<boolean> {
    const ctx = audio();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
        try {
            await ctx.resume();
        } catch {
            return false;
        }
    }

    return ctx.state === 'running';
}

/** Play the chime. `force` plays it even when sound is switched off (a preview). */
export function playChime(force = false): void {
    if (!force && !soundEnabled()) return;

    // Before the first interaction the browser holds sound back. Scheduling
    // the notes anyway would queue them to blurt out on the first click, long
    // after the notification they were for — so skip, unless this is the
    // preview button, which is itself a click.
    if (!force && context?.state !== 'running') return;

    const ctx = audio();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const start = ctx.currentTime + 0.01;

    // A rising pair — E5 then B5 — gentle enough for an office.
    [
        { frequency: 659.25, at: 0 },
        { frequency: 987.77, at: 0.14 },
    ].forEach(({ frequency, at }) => {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();

        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;

        gain.gain.setValueAtTime(0.0001, start + at);
        gain.gain.exponentialRampToValueAtTime(0.22, start + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.7);

        oscillator.connect(gain).connect(ctx.destination);
        oscillator.start(start + at);
        oscillator.stop(start + at + 0.75);
    });
}
