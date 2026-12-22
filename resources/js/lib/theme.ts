import { useCallback, useState } from 'react';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'tcc-theme';

/*
 | The initial class is applied by an inline script in app.blade.php, before
 | first paint. This module only has to stay in sync with it — hence the shared
 | storage key. Reading the DOM rather than storage on mount means the hook and
 | the page can never disagree about what is currently on screen.
 */

function currentTheme(): Theme {
    if (typeof document === 'undefined') {
        return 'light';
    }

    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function apply(theme: Theme): void {
    document.documentElement.classList.toggle('dark', theme === 'dark');

    try {
        localStorage.setItem(STORAGE_KEY, theme);
    } catch {
        // Private browsing modes throw on write. The theme still applies for
        // this page load; it simply will not be remembered, which is a better
        // outcome than a crashed render.
    }
}

export function useTheme(): { theme: Theme; toggle: () => void; setTheme: (theme: Theme) => void } {
    const [theme, setThemeState] = useState<Theme>(currentTheme);

    const setTheme = useCallback((next: Theme) => {
        apply(next);
        setThemeState(next);
    }, []);

    const toggle = useCallback(() => {
        setThemeState((previous) => {
            const next: Theme = previous === 'dark' ? 'light' : 'dark';
            apply(next);

            return next;
        });
    }, []);

    // Light is the default; the OS dark-mode setting is deliberately ignored.
    // Only the person's own choice, stored above, turns dark on.

    return { theme, toggle, setTheme };
}
