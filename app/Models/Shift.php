<?php

namespace App\Models;

use App\Support\Auditable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Working hours: when the day starts and ends, how late is "late", and which
 * weekdays are off.
 *
 * Nobody has to be given one. A person without a shift works the default shift,
 * so a fresh install has sensible late marks before anybody opens the setup
 * page.
 */
class Shift extends Model
{
    use Auditable;

    protected $fillable = [
        'name', 'start_time', 'end_time', 'grace_minutes',
        'half_day_minutes', 'full_day_minutes', 'week_offs', 'is_default',
    ];

    protected function casts(): array
    {
        return [
            'week_offs' => 'array',
            'is_default' => 'boolean',
            'grace_minutes' => 'integer',
            'half_day_minutes' => 'integer',
            'full_day_minutes' => 'integer',
        ];
    }

    /** @return HasMany<User, $this> */
    public function users(): HasMany
    {
        return $this->hasMany(User::class);
    }

    /**
     * The shift everybody without one of their own works.
     *
     * Falls back to a built-in 09:30–18:30, Sunday-off shift so the module
     * never breaks for want of a row.
     */
    public static function fallback(): self
    {
        return self::query()->where('is_default', true)->first()
            ?? self::query()->orderBy('id')->first()
            ?? new self([
                'name' => 'General',
                'start_time' => '09:30:00',
                'end_time' => '18:30:00',
                'grace_minutes' => 15,
                'half_day_minutes' => 240,
                'full_day_minutes' => 480,
                'week_offs' => [0],
            ]);
    }

    public static function forUser(User $user): self
    {
        return ($user->shift_id ? self::query()->find($user->shift_id) : null) ?? self::fallback();
    }

    public function isWeekOff(CarbonInterface $date): bool
    {
        return in_array($date->dayOfWeek, array_map('intval', $this->week_offs ?? []), true);
    }

    /** Length of the shift in minutes. */
    public function lengthMinutes(): int
    {
        [$sh, $sm] = array_map('intval', explode(':', (string) $this->start_time));
        [$eh, $em] = array_map('intval', explode(':', (string) $this->end_time));

        return max(0, ($eh * 60 + $em) - ($sh * 60 + $sm));
    }
}
