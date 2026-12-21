import { STATUS_META, type AttendanceStatus } from '@/lib/attendance';
import { cn } from '@/lib/utils';

/** A day's status as a soft chip with a dot. */
export function StatusBadge({
    status,
    label,
    className,
}: {
    status: AttendanceStatus | null | undefined;
    label?: string | null;
    className?: string;
}) {
    if (!status) {
        return <span className={cn('text-xs text-muted-foreground', className)}>—</span>;
    }

    const meta = STATUS_META[status];

    return (
        <span
            className={cn(
                'inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium',
                meta.chip,
                className,
            )}
        >
            <span className={cn('size-1.5 rounded-full', meta.dot)} aria-hidden="true" />
            {label ?? meta.label}
        </span>
    );
}
