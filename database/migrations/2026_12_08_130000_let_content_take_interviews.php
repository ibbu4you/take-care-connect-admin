<?php

use App\Support\Roles;
use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * The content team take interviews as well as write them up, so they may now
 * book, conduct and hand over the ones they are the interviewer on — and work
 * their own leads, through to booking the interview. Only additions.
 */
return new class extends Migration
{
    private const PERMISSIONS = [
        'interviews.create', 'interviews.schedule', 'interviews.conduct', 'interviews.handover',
        'leads.view', 'leads.create', 'leads.update', 'leads.delete', 'leads.import', 'leads.convert',
    ];

    public function up(): void
    {
        foreach (self::PERMISSIONS as $permission) {
            Permission::findOrCreate($permission, 'web');
        }

        Role::where('name', Roles::CONTENT)->where('guard_name', 'web')->first()?->givePermissionTo(self::PERMISSIONS);

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        $role = Role::where('name', Roles::CONTENT)->where('guard_name', 'web')->first();

        foreach (self::PERMISSIONS as $permission) {
            $role?->revokePermissionTo($permission);
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
