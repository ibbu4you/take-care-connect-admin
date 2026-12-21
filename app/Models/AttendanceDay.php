<?php

namespace App\Models;

use App\Support\Auditable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * One person's working day: when and where they checked in and out, and what
 * the day counted as.
 */
class AttendanceDay extends Model
{
    use Auditable;

    public const STATUSES = ['present', 'late', 'half_day', 'absent', 'on_leave', 'holiday', 'week_off'];

    protected $fillable = [
        'user_id', 'date', 'shift_id', 'shift_start', 'shift_end', 'grace_minutes', 'log_interval_minutes',
        'check_in_at', 'check_in_lat', 'check_in_lng', 'check_in_accuracy', 'check_in_address', 'check_in_ip', 'check_in_device',
        'check_out_at', 'check_out_lat', 'check_out_lng', 'check_out_accuracy', 'check_out_address', 'check_out_ip', 'check_out_device',
        'status', 'status_locked', 'leave_request_id',
        'late_minutes', 'early_leave_minutes', 'worked_minutes', 'overtime_minutes',
        'auto_closed', 'last_reminded_slot', 'missed_alert_sent', 'admin_note',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date:Y-m-d',
            'check_in_at' => 'datetime',
            'check_out_at' => 'datetime',
            'check_in_lat' => 'float',
            'check_in_lng' => 'float',
            'check_out_lat' => 'float',
            'check_out_lng' => 'float',
            'check_in_accuracy' => 'integer',
            'check_out_accuracy' => 'integer',
            'status_locked' => 'boolean',
            'auto_closed' => 'boolean',
            'missed_alert_sent' => 'boolean',
            'grace_minutes' => 'integer',
            'log_interval_minutes' => 'integer',
            'late_minutes' => 'integer',
            'early_leave_minutes' => 'integer',
            'worked_minutes' => 'integer',
            'overtime_minutes' => 'integer',
            'last_reminded_slot' => 'integer',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<Shift, $this> */
    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    /** @return BelongsTo<LeaveRequest, $this> */
    public function leaveRequest(): BelongsTo
    {
        return $this->belongsTo(LeaveRequest::class);
    }

    /** @return HasMany<WorkLog, $this> */
    public function workLogs(): HasMany
    {
        return $this->hasMany(WorkLog::class)->orderBy('slot');
    }

    /** Checked in and not yet out. */
    public function isOpen(): bool
    {
        return $this->check_in_at !== null && $this->check_out_at === null;
    }

    /** The shift start on this day, as a moment. */
    public function shiftStartAt(): ?Carbon
    {
        return $this->shift_start ? Carbon::parse($this->date->toDateString().' '.$this->shift_start) : null;
    }

    public function shiftEndAt(): ?Carbon
    {
        return $this->shift_end ? Carbon::parse($this->date->toDateString().' '.$this->shift_end) : null;
    }

    /**
     * @param  Builder<$this>  $query
     * @return Builder<$this>
     */
    public function scopeOpen(Builder $query): Builder
    {
        return $query->whereNotNull('check_in_at')->whereNull('check_out_at');
    }
}
