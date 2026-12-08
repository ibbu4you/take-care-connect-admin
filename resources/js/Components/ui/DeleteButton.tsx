import { router } from '@inertiajs/react';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/Components/ui/button';
import { ConfirmDialog, Dialog } from '@/Components/ui/dialog';

/**
 * The Delete button on a record's own page.
 *
 * Shown to anybody who may delete this kind of record. When this particular
 * one cannot be deleted — a published article, an interview with work made
 * from it — the button still works, but opens an explanation instead of the
 * confirmation. A greyed-out button with a hover-only reason read as "the
 * delete option is missing".
 */
export function DeleteButton({
    url,
    name,
    canDelete,
    blocker,
    description,
    label = 'Delete',
}: {
    /** Where the DELETE request goes, e.g. `/deals/12`. */
    url: string;
    /** What is being deleted, for the dialog titles. */
    name: string;
    canDelete: boolean;
    /** Why it cannot be deleted. Null when it can, or when the person may not delete at all. */
    blocker: string | null;
    /** What happens when it is deleted. */
    description: string;
    label?: string;
}) {
    const [confirming, setConfirming] = useState(false);
    const [explaining, setExplaining] = useState(false);

    if (!canDelete && !blocker) {
        return null;
    }

    return (
        <>
            <Button
                variant="outline"
                className="hover:text-destructive"
                onClick={() => (canDelete ? setConfirming(true) : setExplaining(true))}
            >
                <Trash2 />
                {label}
            </Button>

            <ConfirmDialog
                open={confirming}
                onClose={() => setConfirming(false)}
                onConfirm={() => router.delete(url, { onFinish: () => setConfirming(false) })}
                title={`Delete ${name}?`}
                description={description}
                confirmLabel={label}
            />

            <Dialog
                open={explaining}
                onClose={() => setExplaining(false)}
                title={`${name} can't be deleted`}
                footer={<Button onClick={() => setExplaining(false)}>OK</Button>}
            >
                <p className="text-sm text-muted-foreground">{blocker}</p>
            </Dialog>
        </>
    );
}
