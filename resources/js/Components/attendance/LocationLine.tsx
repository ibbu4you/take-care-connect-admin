import { ExternalLink, MapPin } from 'lucide-react';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { placeName } from '@/hooks/useGeolocation';
import { mapsUrl, type GeoPoint } from '@/lib/attendance';
import { cn } from '@/lib/utils';

/**
 * Where something was recorded: the street address when it is known, the
 * coordinates until then, a link to the map, and how precise the fix was.
 */
export function LocationLine({
    point,
    className,
    compact = false,
}: {
    point: GeoPoint | null | undefined;
    className?: string;
    compact?: boolean;
}) {
    if (!point) {
        return (
            <span className={cn('inline-flex items-center gap-1.5 text-xs text-muted-foreground', className)}>
                <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                No location recorded
            </span>
        );
    }

    return <Located point={point} className={className} compact={compact} />;
}

/** Records whose place name this page has already sent. */
const filled = new Set<string>();

function Located({ point, className, compact }: { point: GeoPoint; className?: string; compact: boolean }) {
    // A record saved before its place name was found: look the name up here to
    // show it. The server stores it when its own lookup succeeds.
    const [looked, setLooked] = useState<string | null>(null);
    useEffect(() => {
        if (point.address) return;
        let live = true;
        void placeName(point.lat, point.lng).then((name) => {
            if (!name) return;
            if (live) setLooked(name);
            // Store it, once per record per page view.
            if (point.fill_url && !filled.has(point.fill_url)) {
                filled.add(point.fill_url);
                void axios.post(point.fill_url, { address: name }).catch(() => undefined);
            }
        });
        return () => {
            live = false;
        };
    }, [point.address, point.lat, point.lng, point.fill_url]);

    const coordinates = `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
    const place = point.address ?? looked;

    return (
        <span className={cn('flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground', className)}>
            <MapPin className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0">
                <span className={cn('text-foreground/80', compact && 'line-clamp-1')} title={place ? `${place} (${coordinates})` : coordinates}>
                    {place ?? coordinates}
                </span>{' '}
                <span className="whitespace-nowrap">
                    {point.accuracy !== null && (
                        <span className={cn(point.approximate && 'font-medium text-warning')}>
                            · ±{point.accuracy >= 1000 ? `${(point.accuracy / 1000).toFixed(1)} km` : `${point.accuracy} m`}
                            {point.approximate && ' (approximate)'}
                        </span>
                    )}{' '}
                    ·{' '}
                    <a
                        href={mapsUrl(point)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                    >
                        Map
                        <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                </span>
            </span>
        </span>
    );
}
