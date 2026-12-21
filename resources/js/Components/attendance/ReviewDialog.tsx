import { router } from '@inertiajs/react';
import { Check, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/Components/ui/button';
import { Dialog } from '@/Components/ui/dialog';
import { Field, Textarea } from '@/Components/ui/input';

/**
 * Approve or reject a request, with a note.
 *
 * A rejection needs a reason — "no" without one only produces a second request
 * with the same problem.
 */
export function ReviewDialog({
    title,
    summary,
    decision,
    url,
    onClose,
}: {
    title: string;
    summary: ReactNode;
    decision: 'approve' | 'reject';
    /** e.g. `/leave/12` — `/approve` or `/reject` is appended. */
    url: string;
    onClose: () => void;
}) {
    const [note, setNote] = useState('');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const approving = decision === 'approve';

    const submit = () => {
        setBusy(true);
        router.post(`${url}/${decision}`, { review_note: note }, {
            preserveScroll: true,
            onSuccess: onClose,
            onError: setErrors,
            onFinish: () => setBusy(false),
        });
    };

    return (
        <Dialog
            open
            onClose={onClose}
            title={title}
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button variant={approving ? 'primary' : 'destructive'} onClick={submit} loading={busy} disabled={!approving && note.trim() === ''}>
                        {!busy && (approving ? <Check /> : <X />)}
                        {approving ? 'Approve' : 'Reject'}
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="rounded-lg bg-muted/50 px-4 py-3 text-sm">{summary}</div>
                <Field
                    label={approving ? 'Note (optional)' : 'Reason'}
                    required={!approving}
                    error={errors.review_note}
                    hint="The employee sees this with the decision."
                    htmlFor="review-note"
                >
                    <Textarea id="review-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
                </Field>
            </div>
        </Dialog>
    );
}
