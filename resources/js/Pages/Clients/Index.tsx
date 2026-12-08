import { Head, Link, router } from '@inertiajs/react';
import { Building2, Download, Pencil, Plus, Search, Trash2, UserCheck, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { StatCard, StatGrid } from '@/Components/data/StatCard';
import { PageHeader } from '@/Components/layout/PageHeader';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Card } from '@/Components/ui/card';
import { Checkbox } from '@/Components/ui/checkbox';
import { ConfirmDialog, Dialog } from '@/Components/ui/dialog';
import { Input, Select } from '@/Components/ui/input';
import { Avatar, EmptyState } from '@/Components/ui/misc';
import { Pagination } from '@/Components/ui/pagination';
import { CellStack, Table, TableWrap, TBody, TD, TH, THead, TR } from '@/Components/ui/table';
import { adminLayout } from '@/Layouts/AdminLayout';
import { cn } from '@/lib/utils';
import type { Paginated } from '@/types';

export interface ClientRow {
    id: number;
    name: string;
    contact_person: string | null;
    email: string | null;
    phone: string | null;
    city: string | null;
    trade: string | null;
    status: string;
    owner: { id: number; name: string } | null;
    interviews_count: number | null;
    projects_count: number | null;
    deals_count: number | null;
    created_at: string | null;
    can: { edit: boolean; delete: boolean };
    /** Why an Admin cannot delete this one — it has work behind it. */
    delete_blocker: string | null;
}

interface IndexProps {
    clients: Paginated<ClientRow>;
    filters: { search: string; status: string; owner: string };
    owners: Array<{ id: number; name: string }>;
    counts: { total: number; active: number; dormant: number };
    can: { create: boolean; export: boolean; delete: boolean };
}

const STATUS_TONE: Record<string, 'success' | 'warning' | 'default'> = {
    active: 'success',
    dormant: 'warning',
    archived: 'default',
};

export default function ClientsIndex({ clients, filters, owners, counts, can }: IndexProps) {
    const [search, setSearch] = useState(filters.search);

    /*
     | Ticked rows, for deleting several at once (Admin only).
     |
     | A client with interviews, projects or deals cannot be ticked — its
     | delete button is greyed out and says why. Cleared when the page of
     | results changes, so a tick never carries over to rows out of sight.
     */
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [pendingDelete, setPendingDelete] = useState<number[] | null>(null);
    // A client that cannot be deleted, shown with the reason when its button is clicked.
    const [blocked, setBlocked] = useState<ClientRow | null>(null);
    const deletable = useMemo(
        () => clients.data.filter((client) => client.can.delete).map((client) => client.id),
        [clients.data],
    );
    const allTicked = deletable.length > 0 && deletable.every((id) => selected.has(id));
    const someTicked = deletable.some((id) => selected.has(id));

    useEffect(() => {
        setSelected((current) => new Set([...current].filter((id) => deletable.includes(id))));
    }, [deletable]);

    function toggle(id: number) {
        setSelected((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function confirmDelete() {
        if (!pendingDelete) return;

        router.post(
            '/clients/bulk-delete',
            { ids: pendingDelete },
            {
                preserveScroll: true,
                onSuccess: () => setSelected(new Set()),
                onFinish: () => setPendingDelete(null),
            },
        );
    }

    const pendingName =
        pendingDelete?.length === 1 ? clients.data.find((client) => client.id === pendingDelete[0])?.name : undefined;

    function applyFilters(next: Partial<IndexProps['filters']>) {
        router.get(
            '/clients',
            { ...filters, search, ...next },
            { preserveState: true, preserveScroll: true, replace: true },
        );
    }

    return (
        <div className="space-y-6">
            <Head title="Clients" />

            <PageHeader
                title="Clients"
                subtitle="The businesses and people you look after. Interviews and deals are booked against them."
                actions={
                    <>
                        {can.export && (
                            <Button asChild variant="outline">
                                <a href="/clients/export">
                                    <Download />
                                    Export CSV
                                </a>
                            </Button>
                        )}
                        {can.create && (
                            <Button asChild>
                                <Link href="/clients/create">
                                    <Plus />
                                    Add client
                                </Link>
                            </Button>
                        )}
                    </>
                }
            />

            <StatGrid count={3}>
                <StatCard label="Clients" value={counts.total} icon={Users} tone="primary" />
                <StatCard label="Active" value={counts.active} icon={UserCheck} tone="success" />
                <StatCard label="Dormant" value={counts.dormant} icon={Building2} tone="warning" sub="Worth a call" />
            </StatGrid>

            <Card>
                <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
                    <form
                        className="min-w-0 flex-1"
                        onSubmit={(event) => {
                            event.preventDefault();
                            applyFilters({});
                        }}
                    >
                        <Input
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Search name, contact, phone, trade or city…"
                            icon={<Search />}
                            className="max-w-md"
                            aria-label="Search clients"
                        />
                    </form>

                    <Select
                        value={filters.status}
                        onChange={(event) => applyFilters({ status: event.target.value })}
                        className="w-auto min-w-36"
                        aria-label="Filter by status"
                    >
                        <option value="">Any status</option>
                        <option value="active">Active</option>
                        <option value="dormant">Dormant</option>
                        <option value="archived">Archived</option>
                    </Select>

                    {owners.length > 1 && (
                        <Select
                            value={filters.owner}
                            onChange={(event) => applyFilters({ owner: event.target.value })}
                            className="w-auto min-w-40"
                            aria-label="Filter by owner"
                        >
                            <option value="">Any owner</option>
                            {owners.map((owner) => (
                                <option key={owner.id} value={owner.id}>
                                    {owner.name}
                                </option>
                            ))}
                        </Select>
                    )}
                </div>

                {selected.size > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-primary/5 px-4 py-2.5">
                        <span className="text-sm font-medium">
                            {selected.size} {selected.size === 1 ? 'client' : 'clients'} selected
                        </span>
                        <div className="flex items-center gap-2">
                            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                                <X />
                                Clear
                            </Button>
                            <Button variant="destructive" size="sm" onClick={() => setPendingDelete([...selected])}>
                                <Trash2 />
                                Delete {selected.size}
                            </Button>
                        </div>
                    </div>
                )}

                {clients.data.length === 0 ? (
                    <EmptyState
                        icon={Building2}
                        title="No clients match those filters"
                        description="Add a client, or clear the filters to see everyone you look after."
                    />
                ) : (
                    <>
                        <TableWrap className="hidden md:block">
                            <Table>
                                <THead>
                                    <TR className="hover:bg-transparent">
                                        {can.delete && (
                                            <TH className="w-10">
                                                <Checkbox
                                                    checked={allTicked}
                                                    indeterminate={someTicked && !allTicked}
                                                    disabled={deletable.length === 0}
                                                    onChange={() => setSelected(allTicked ? new Set() : new Set(deletable))}
                                                    aria-label="Select every client on this page that can be deleted"
                                                />
                                            </TH>
                                        )}
                                        <TH>Client</TH>
                                        <TH>Contact</TH>
                                        <TH>Owner</TH>
                                        <TH>Work</TH>
                                        <TH>Status</TH>
                                        <TH />
                                    </TR>
                                </THead>
                                <TBody>
                                    {clients.data.map((client) => (
                                        <TR
                                            key={client.id}
                                            href={`/clients/${client.id}`}
                                            className={cn(selected.has(client.id) && 'bg-primary/5')}
                                        >
                                            {can.delete && (
                                                <TD>
                                                    {client.can.delete && (
                                                        <Checkbox
                                                            checked={selected.has(client.id)}
                                                            onChange={() => toggle(client.id)}
                                                            aria-label={`Select ${client.name}`}
                                                        />
                                                    )}
                                                </TD>
                                            )}
                                            <TD>
                                                <Link href={`/clients/${client.id}`} className="block hover:text-primary">
                                                    <CellStack
                                                        primary={client.name}
                                                        secondary={
                                                            [client.trade, client.city].filter(Boolean).join(' · ') ||
                                                            '—'
                                                        }
                                                    />
                                                </Link>
                                            </TD>

                                            <TD>
                                                <CellStack
                                                    primary={client.contact_person ?? '—'}
                                                    secondary={client.phone ?? client.email ?? ''}
                                                />
                                            </TD>

                                            <TD>
                                                {client.owner ? (
                                                    <div className="flex items-center gap-2">
                                                        <Avatar name={client.owner.name} size="sm" />
                                                        <span className="truncate text-sm">{client.owner.name}</span>
                                                    </div>
                                                ) : (
                                                    <span className="text-sm text-muted-foreground">—</span>
                                                )}
                                            </TD>

                                            <TD>
                                                <span className="whitespace-nowrap text-xs text-muted-foreground tabular">
                                                    {client.interviews_count ?? 0} interviews ·{' '}
                                                    {client.projects_count ?? 0} projects · {client.deals_count ?? 0} deals
                                                </span>
                                            </TD>

                                            <TD>
                                                <Badge tone={STATUS_TONE[client.status] ?? 'default'}>
                                                    {client.status}
                                                </Badge>
                                            </TD>

                                            <TD>
                                                <div className="flex items-center justify-end gap-1">
                                                    {client.can.edit && (
                                                        <Button
                                                            asChild
                                                            variant="ghost"
                                                            size="icon"
                                                            aria-label={`Edit ${client.name}`}
                                                        >
                                                            <Link href={`/clients/${client.id}/edit`}>
                                                                <Pencil />
                                                            </Link>
                                                        </Button>
                                                    )}
                                                    {can.delete && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className={cn(
                                                                'hover:text-destructive',
                                                                client.can.delete ? 'text-muted-foreground' : 'text-muted-foreground/40',
                                                            )}
                                                            title={client.delete_blocker ?? `Delete ${client.name}`}
                                                            onClick={() =>
                                                                client.can.delete ? setPendingDelete([client.id]) : setBlocked(client)
                                                            }
                                                            aria-label={
                                                                client.can.delete
                                                                    ? `Delete ${client.name}`
                                                                    : `${client.name} cannot be deleted: ${client.delete_blocker ?? ''}`
                                                            }
                                                        >
                                                            <Trash2 />
                                                        </Button>
                                                    )}
                                                </div>
                                            </TD>
                                        </TR>
                                    ))}
                                </TBody>
                            </Table>
                        </TableWrap>

                        <ul className="divide-y divide-border md:hidden">
                            {clients.data.map((client) => (
                                <li key={client.id} className={cn('flex items-start', selected.has(client.id) && 'bg-primary/5')}>
                                    {client.can.delete && (
                                        <span className="py-4 pl-4">
                                            <Checkbox
                                                checked={selected.has(client.id)}
                                                onChange={() => toggle(client.id)}
                                                aria-label={`Select ${client.name}`}
                                            />
                                        </span>
                                    )}
                                    <Link href={`/clients/${client.id}`} className="block min-w-0 flex-1 space-y-1 p-4">
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="min-w-0 font-medium">{client.name}</span>
                                            <Badge tone={STATUS_TONE[client.status] ?? 'default'}>
                                                {client.status}
                                            </Badge>
                                        </div>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {[client.contact_person, client.phone].filter(Boolean).join(' · ')}
                                        </p>
                                    </Link>
                                </li>
                            ))}
                        </ul>

                        <Pagination paginator={clients} />
                    </>
                )}
            </Card>

            <ConfirmDialog
                open={pendingDelete !== null}
                onClose={() => setPendingDelete(null)}
                onConfirm={confirmDelete}
                title={pendingName ? `Delete ${pendingName}?` : `Delete ${pendingDelete?.length ?? 0} clients?`}
                description="They leave the client list, along with any follow-ups still planned for them, and the deletion is recorded in the audit log. Only clients with no interviews, projects or deals can be deleted."
                confirmLabel={pendingName ? 'Delete client' : `Delete ${pendingDelete?.length ?? 0} clients`}
            />

            <Dialog
                open={blocked !== null}
                onClose={() => setBlocked(null)}
                title={`${blocked?.name ?? 'This client'} can't be deleted`}
                footer={<Button onClick={() => setBlocked(null)}>OK</Button>}
            >
                <p className="text-sm text-muted-foreground">{blocked?.delete_blocker}</p>
            </Dialog>
        </div>
    );
}

ClientsIndex.layout = adminLayout;
