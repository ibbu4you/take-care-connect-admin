import { ImageOff } from 'lucide-react';
import { useState } from 'react';
import { Dialog } from '@/Components/ui/dialog';
import { cn } from '@/lib/utils';

/** A work log's photo as a thumbnail; tap for the full picture. */
export function LogPhoto({ url, caption, className }: { url: string | null | undefined; caption?: string; className?: string }) {
    const [open, setOpen] = useState(false);
    const [broken, setBroken] = useState(false);

    if (!url) return null;

    if (broken) {
        return (
            <span
                className={cn('inline-flex size-16 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground', className)}
                title="Photo no longer kept"
            >
                <ImageOff className="size-5" aria-hidden="true" />
            </span>
        );
    }

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={cn('group relative size-16 shrink-0 overflow-hidden rounded-lg ring-1 ring-border', className)}
                aria-label="Open photo"
            >
                <img
                    src={url}
                    alt=""
                    loading="lazy"
                    onError={() => setBroken(true)}
                    className="size-full object-cover transition-transform group-hover:scale-105"
                />
            </button>
            {open && (
                <Dialog open onClose={() => setOpen(false)} title="Work log photo" description={caption} size="lg">
                    <img src={url} alt={caption ?? 'Work log photo'} className="w-full rounded-lg" />
                    <a href={url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-primary hover:underline">
                        Open full size
                    </a>
                </Dialog>
            )}
        </>
    );
}
