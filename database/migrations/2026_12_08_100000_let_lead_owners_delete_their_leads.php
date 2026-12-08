<?php

use App\Support\Roles;
use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * Everybody who works a lead list may now delete leads — their own only; the
 * policy keeps everybody else's out of reach. Only additions: a role somebody
 * already edited keeps everything else.
 */
return new class extends Migration
{
    public function up(): void
    {
        Permission::findOrCreate('leads.delete', 'web');

        Role::whereIn('name', [Roles::RELATIONSHIP_MANAGER, Roles::TELECALLER, Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER])
            ->where('guard_name', 'web')
            ->get()
            ->each(fn (Role $role) => $role->givePermissionTo('leads.delete'));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Role::whereIn('name', [Roles::RELATIONSHIP_MANAGER, Roles::TELECALLER, Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER])
            ->where('guard_name', 'web')
            ->get()
            ->each(fn (Role $role) => $role->revokePermissionTo('leads.delete'));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
