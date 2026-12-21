<?php

namespace App\Models;

use App\Support\Auditable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Casual, sick, earned, unpaid … and how many days of each a year. */
class LeaveType extends Model
{
    use Auditable;

    public const COLORS = ['primary', 'success', 'info', 'warning', 'danger', 'default'];

    protected $fillable = ['name', 'code', 'annual_days', 'is_paid', 'color', 'is_active'];

    protected function casts(): array
    {
        return [
            'annual_days' => 'float',
            'is_paid' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    /** @return HasMany<LeaveRequest, $this> */
    public function requests(): HasMany
    {
        return $this->hasMany(LeaveRequest::class);
    }

    /**
     * @param  Builder<$this>  $query
     * @return Builder<$this>
     */
    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }
}
