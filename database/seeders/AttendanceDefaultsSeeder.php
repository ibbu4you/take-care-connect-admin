<?php

namespace Database\Seeders;

use App\Models\LeaveType;
use App\Models\Shift;
use Illuminate\Database\Seeder;

/**
 * The starting point for attendance: one general shift and the usual leave
 * types.
 *
 * Runs on every deploy (it is called from DatabaseSeeder), so it only ever adds
 * what is missing — a shift or leave type Admin has edited or removed is left
 * exactly as they left it.
 */
class AttendanceDefaultsSeeder extends Seeder
{
    public function run(): void
    {
        if (! Shift::query()->exists()) {
            Shift::create([
                'name' => 'General',
                'start_time' => '09:30',
                'end_time' => '18:30',
                'grace_minutes' => 15,
                'half_day_minutes' => 240,
                'full_day_minutes' => 480,
                'week_offs' => [0],
                'is_default' => true,
            ]);
        }

        if (! LeaveType::query()->exists()) {
            foreach ([
                ['name' => 'Casual leave', 'code' => 'CL', 'annual_days' => 12, 'is_paid' => true, 'color' => 'primary'],
                ['name' => 'Sick leave', 'code' => 'SL', 'annual_days' => 12, 'is_paid' => true, 'color' => 'info'],
                ['name' => 'Earned leave', 'code' => 'EL', 'annual_days' => 15, 'is_paid' => true, 'color' => 'success'],
                ['name' => 'Unpaid leave', 'code' => 'UL', 'annual_days' => null, 'is_paid' => false, 'color' => 'default'],
            ] as $type) {
                LeaveType::create([...$type, 'is_active' => true]);
            }
        }
    }
}
