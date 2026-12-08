<?php

use App\Support\Roles;
use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * Sales Executives and Sales Managers may now book the interview they sold:
 * convert the lead, schedule it, and choose the anchor and the writer. Only
 * additions — a role somebody already edited keeps everything else.
 */
return new class extends Migration
{
    private const PERMISSIONS = ['interviews.view', 'interviews.create', 'interviews.schedule', 'interviews.cancel'];

    private const ROLES = [Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER];

    public function up(): void
    {
        foreach (self::PERMISSIONS as $permission) {
            Permission::findOrCreate($permission, 'web');
        }

        Role::whereIn('name', self::ROLES)
            ->where('guard_name', 'web')
            ->get()
            ->each(fn (Role $role) => $role->givePermissionTo(self::PERMISSIONS));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Role::whereIn('name', self::ROLES)
            ->where('guard_name', 'web')
            ->get()
            ->each(function (Role $role): void {
                foreach (self::PERMISSIONS as $permission) {
                    $role->revokePermissionTo($permission);
                }
            });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
