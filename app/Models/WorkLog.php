<?php

namespace App\Models;

use App\Support\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * What somebody did in one hour of their day, and where they were when they
 * wrote it down.
 */
class WorkLog extends Model
{
    use Auditable;

    protected $fillable = [
        'attendance_day_id', 'user_id', 'slot', 'period_start', 'period_end', 'summary', 'photo_path',
        'logged_at', 'is_late', 'lat', 'lng', 'accuracy', 'address', 'ip', 'device', 'edited_by',
    ];

    protected function casts(): array
    {
        return [
            'period_start' => 'datetime',
            'period_end' => 'datetime',
            'logged_at' => 'datetime',
            'is_late' => 'boolean',
            'lat' => 'float',
            'lng' => 'float',
            'accuracy' => 'integer',
            'slot' => 'integer',
        ];
    }

    /** @return BelongsTo<AttendanceDay, $this> */
    public function day(): BelongsTo
    {
        return $this->belongsTo(AttendanceDay::class, 'attendance_day_id');
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<User, $this> */
    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'edited_by');
    }
}
