<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Attendance: shifts, holidays, the day record, hourly work logs, leave and
 * correction requests.
 *
 * ── Why a location is four columns rather than a JSON blob ─────────────────
 * Latitude, longitude, accuracy and address are each read on their own — the
 * register filters on whether there is an address, the board sorts on accuracy
 * — and a JSON column would make every one of those a string search. A check-in
 * and a check-out each carry their own set, because "where did they start" and
 * "where did they finish" are different questions.
 *
 * ── Why no soft deletes ────────────────────────────────────────────────────
 * One row per person per day is enforced by a unique index. A soft-deleted row
 * would still hold that slot, so somebody whose day Admin removed could never
 * check in again that day. Deleting is a hard delete, and the audit log keeps
 * the values that were removed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shifts', function (Blueprint $table) {
            $table->id();
            $table->string('name', 80);
            $table->time('start_time');
            $table->time('end_time');
            // How late somebody may arrive before the day counts as late.
            $table->unsignedSmallInteger('grace_minutes')->default(15);
            // Worked less than this: absent. Less than full: half day.
            $table->unsignedSmallInteger('half_day_minutes')->default(240);
            $table->unsignedSmallInteger('full_day_minutes')->default(480);
            // Weekday numbers, 0 = Sunday … 6 = Saturday.
            $table->json('week_offs')->nullable();
            $table->boolean('is_default')->default(false);
            $table->timestamps();
        });

        Schema::table('users', function (Blueprint $table) {
            $table->foreignId('shift_id')->nullable()->after('team')->constrained('shifts')->nullOnDelete();
        });

        Schema::create('holidays', function (Blueprint $table) {
            $table->id();
            $table->date('date')->unique();
            $table->string('name', 120);
            $table->timestamps();
        });

        Schema::create('leave_types', function (Blueprint $table) {
            $table->id();
            $table->string('name', 80);
            $table->string('code', 10)->unique();
            // Null means no yearly limit (unpaid leave).
            $table->decimal('annual_days', 5, 1)->nullable();
            $table->boolean('is_paid')->default(true);
            $table->string('color', 20)->default('primary');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('leave_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('leave_type_id')->constrained()->restrictOnDelete();
            $table->date('start_date');
            $table->date('end_date');
            // none | first | second — a half day is always a single date.
            $table->string('half_day', 10)->default('none');
            $table->decimal('days', 5, 1);
            $table->text('reason')->nullable();
            // pending | approved | rejected | cancelled
            $table->string('status', 12)->default('pending')->index();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->text('review_note')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'start_date', 'end_date']);
        });

        Schema::create('leave_allocations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('leave_type_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('year');
            $table->decimal('days', 5, 1);
            $table->timestamps();

            $table->unique(['user_id', 'leave_type_id', 'year']);
        });

        Schema::create('attendance_days', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('date');

            // The shift as it was that day, so editing a shift later does not
            // rewrite last month's late marks.
            $table->foreignId('shift_id')->nullable()->constrained('shifts')->nullOnDelete();
            $table->time('shift_start')->nullable();
            $table->time('shift_end')->nullable();
            $table->unsignedSmallInteger('grace_minutes')->default(0);
            $table->unsignedSmallInteger('log_interval_minutes')->default(60);

            foreach (['check_in', 'check_out'] as $event) {
                $table->dateTime("{$event}_at")->nullable();
                $table->decimal("{$event}_lat", 10, 7)->nullable();
                $table->decimal("{$event}_lng", 10, 7)->nullable();
                $table->unsignedInteger("{$event}_accuracy")->nullable();
                $table->string("{$event}_address", 500)->nullable();
                $table->string("{$event}_ip", 45)->nullable();
                $table->string("{$event}_device", 255)->nullable();
            }

            // present | late | half_day | absent | on_leave | holiday | week_off
            $table->string('status', 12)->default('absent')->index();
            // Admin chose the status by hand; recalculation leaves it alone.
            $table->boolean('status_locked')->default(false);
            $table->foreignId('leave_request_id')->nullable()->constrained('leave_requests')->nullOnDelete();

            $table->unsignedInteger('late_minutes')->default(0);
            $table->unsignedInteger('early_leave_minutes')->default(0);
            $table->unsignedInteger('worked_minutes')->default(0);
            $table->unsignedInteger('overtime_minutes')->default(0);

            // Closed by the nightly job because nobody checked out.
            $table->boolean('auto_closed')->default(false);
            // The last hourly slot a reminder went out for, so none goes twice.
            $table->unsignedSmallInteger('last_reminded_slot')->default(0);
            $table->boolean('missed_alert_sent')->default(false);

            $table->text('admin_note')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'date']);
            $table->index('date');
        });

        Schema::create('work_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_day_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // 1 = the first hour after check-in.
            $table->unsignedSmallInteger('slot');
            $table->dateTime('period_start');
            $table->dateTime('period_end');
            $table->text('summary');
            $table->dateTime('logged_at');
            $table->boolean('is_late')->default(false);

            $table->decimal('lat', 10, 7)->nullable();
            $table->decimal('lng', 10, 7)->nullable();
            $table->unsignedInteger('accuracy')->nullable();
            $table->string('address', 500)->nullable();
            $table->string('ip', 45)->nullable();
            $table->string('device', 255)->nullable();

            $table->foreignId('edited_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['attendance_day_id', 'slot']);
            $table->index(['user_id', 'period_start']);
        });

        Schema::create('attendance_corrections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('attendance_day_id')->nullable()->constrained()->nullOnDelete();
            $table->date('date');
            $table->dateTime('check_in_at')->nullable();
            $table->dateTime('check_out_at')->nullable();
            $table->text('reason');
            $table->string('status', 12)->default('pending')->index();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->text('review_note')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_corrections');
        Schema::dropIfExists('work_logs');
        Schema::dropIfExists('attendance_days');
        Schema::dropIfExists('leave_allocations');
        Schema::dropIfExists('leave_requests');
        Schema::dropIfExists('leave_types');
        Schema::dropIfExists('holidays');

        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('shift_id');
        });

        Schema::dropIfExists('shifts');
    }
};
