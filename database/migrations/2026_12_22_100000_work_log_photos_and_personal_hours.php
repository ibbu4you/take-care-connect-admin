<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Photos on work logs, logging at any time, and working hours per person.
 *
 * - A work log carries a photo taken with the camera when it was written.
 * - An hour may now hold several logs (somebody posting an update mid-hour and
 *   another at its end), so (day, slot) stops being unique. The plain index
 *   goes in first: MySQL will not drop an index a foreign key is using until
 *   another one covers the column.
 * - A person can have their own start, end and week-offs, which win over the
 *   shift they are on.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('work_logs', function (Blueprint $table) {
            $table->string('photo_path')->nullable()->after('summary');
            $table->index(['attendance_day_id', 'slot']);
        });

        Schema::table('work_logs', function (Blueprint $table) {
            $table->dropUnique(['attendance_day_id', 'slot']);
        });

        Schema::table('users', function (Blueprint $table) {
            $table->time('work_start_time')->nullable()->after('shift_id');
            $table->time('work_end_time')->nullable()->after('work_start_time');
            $table->json('work_week_offs')->nullable()->after('work_end_time');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['work_start_time', 'work_end_time', 'work_week_offs']);
        });

        Schema::table('work_logs', function (Blueprint $table) {
            $table->unique(['attendance_day_id', 'slot']);
        });

        Schema::table('work_logs', function (Blueprint $table) {
            $table->dropIndex(['attendance_day_id', 'slot']);
            $table->dropColumn('photo_path');
        });
    }
};
