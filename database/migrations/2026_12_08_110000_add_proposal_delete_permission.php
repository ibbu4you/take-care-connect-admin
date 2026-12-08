<?php

use App\Support\Roles;
use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * `proposals.delete` is new. Admin holds every permission, so it is given to
 * the Admin role on installations that already exist.
 */
return new class extends Migration
{
    public function up(): void
    {
        Permission::findOrCreate('proposals.delete', 'web');

        Role::where('name', Roles::ADMIN)->where('guard_name', 'web')->first()?->givePermissionTo('proposals.delete');

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Permission::where('name', 'proposals.delete')->where('guard_name', 'web')->delete();

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
