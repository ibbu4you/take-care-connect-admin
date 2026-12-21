<?php

namespace App\Models;

use App\Support\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One person's quota of one leave type for one year, when it differs from the
 * type's default.
 */
class LeaveAllocation extends Model
{
    use Auditable;

    protected $fillable = ['user_id', 'leave_type_id', 'year', 'days'];

    protected function casts(): array
    {
        return ['days' => 'float', 'year' => 'integer'];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<LeaveType, $this> */
    public function type(): BelongsTo
    {
        return $this->belongsTo(LeaveType::class, 'leave_type_id');
    }
}
