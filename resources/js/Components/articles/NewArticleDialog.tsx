import { useForm } from '@inertiajs/react';
import { Button } from '@/Components/ui/button';
import { Dialog } from '@/Components/ui/dialog';
import { Field, Input, Select } from '@/Components/ui/input';

interface Props {
    open: boolean;
    onClose: () => void;
    categories: Array<{ id: number; name: string }>;
    writers: Array<{ id: number; name: string }>;
    /** Whether the writer can be somebody other than the person creating it. */
    canAssign: boolean;
}

/**
 * Start an article that did not come from an interview.
 *
 * Only what is needed to open it: a working title, what kind of piece it is,
 * and when it is due. Everything else is filled in on the article itself.
 */
export function NewArticleDialog({ open, onClose, categories, writers, canAssign }: Props) {
    const { data, setData, post, processing, errors, reset, clearErrors } = useForm({
        title: '',
        target_type: 'post',
        category_id: '',
        city: '',
        due_on: '',
        writer_id: '',
    });

    function close() {
        reset();
        clearErrors();
        onClose();
    }

    function submit() {
        post('/articles', { onSuccess: close });
    }

    return (
        <Dialog
            open={open}
            onClose={close}
            title="New article"
            description="Starts at “Assigned”. Upload the draft, send it for review, approve it and mark it published — all from the article."
            footer={
                <>
                    <Button variant="outline" onClick={close}>
                        Cancel
                    </Button>
                    <Button onClick={submit} loading={processing}>
                        Create article
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <Field label="Working title" htmlFor="new_title" error={errors.title} required>
                    <Input
                        id="new_title"
                        value={data.title}
                        onChange={(event) => setData('title', event.target.value)}
                        placeholder="The last bell-metal casters of Nachiarkoil"
                        invalid={Boolean(errors.title)}
                        autoFocus
                    />
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Kind" htmlFor="new_target_type" error={errors.target_type}>
                        <Select
                            id="new_target_type"
                            value={data.target_type}
                            onChange={(event) => setData('target_type', event.target.value)}
                        >
                            <option value="post">Blog post</option>
                            <option value="business">Craftsman profile</option>
                        </Select>
                    </Field>

                    <Field label="Category" htmlFor="new_category" error={errors.category_id}>
                        <Select
                            id="new_category"
                            value={data.category_id}
                            onChange={(event) => setData('category_id', event.target.value)}
                        >
                            <option value="">Choose later</option>
                            {categories.map((category) => (
                                <option key={category.id} value={category.id}>
                                    {category.name}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <Field label="City" htmlFor="new_city" error={errors.city}>
                        <Input id="new_city" value={data.city} onChange={(event) => setData('city', event.target.value)} />
                    </Field>

                    <Field label="Deadline" htmlFor="new_due_on" error={errors.due_on} hint="Blank uses the usual turnaround.">
                        <Input
                            id="new_due_on"
                            type="date"
                            value={data.due_on}
                            onChange={(event) => setData('due_on', event.target.value)}
                            invalid={Boolean(errors.due_on)}
                        />
                    </Field>
                </div>

                {canAssign && (
                    <Field label="Writer" htmlFor="new_writer" error={errors.writer_id}>
                        <Select id="new_writer" value={data.writer_id} onChange={(event) => setData('writer_id', event.target.value)}>
                            <option value="">Me</option>
                            {writers.map((writer) => (
                                <option key={writer.id} value={writer.id}>
                                    {writer.name}
                                </option>
                            ))}
                        </Select>
                    </Field>
                )}
            </div>
        </Dialog>
    );
}
