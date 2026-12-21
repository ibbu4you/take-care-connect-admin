<?php

namespace App\Jobs;

use App\Services\Attendance\Geocoder;
use Illuminate\Bus\Queueable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Bus\Dispatchable;

/**
 * Fill in the street address for a stored position.
 *
 * Dispatched after the response, so a check-in is answered at once and the
 * lookup happens in the same request's spare time — no wait for the queue
 * worker the cron starts each minute. Saved quietly: the address is derived
 * from the coordinates, not a change anybody made, so it does not belong in the
 * audit log.
 *
 * @template TModel of Model
 */
class GeocodeLocation
{
    use Dispatchable;
    use Queueable;

    /**
     * @param  class-string<TModel>  $model
     * @param  string  $prefix  `check_in_`, `check_out_` or '' for a work log
     */
    public function __construct(
        public readonly string $model,
        public readonly int $id,
        public readonly string $prefix = '',
    ) {}

    /**
     * Look the address up once the person has their answer — where the server
     * can send the answer first.
     *
     * PHP-FPM and LiteSpeed can finish a response and keep working; the
     * built-in development server and plain CGI cannot, and there the lookup
     * (up to ~18 s with Nominatim's spacing) would hold the check-in up. On
     * those it is left to `tcc:attendance-reminders`, which fills in missing
     * addresses every minute.
     *
     * @param  class-string<Model>  $model
     */
    public static function soon(string $model, int $id, string $prefix = ''): void
    {
        if (function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request')) {
            static::dispatchAfterResponse($model, $id, $prefix);
        }
    }

    public function handle(Geocoder $geocoder): void
    {
        if (! $geocoder->enabled()) {
            return;
        }

        $record = $this->model::query()->find($this->id);

        if ($record === null) {
            return;
        }

        $lat = $record->getAttribute("{$this->prefix}lat");
        $lng = $record->getAttribute("{$this->prefix}lng");

        if ($lat === null || $lng === null || $record->getAttribute("{$this->prefix}address")) {
            return;
        }

        $address = $geocoder->address((float) $lat, (float) $lng);

        if ($address !== null) {
            $record->forceFill(["{$this->prefix}address" => $address])->saveQuietly();
        }
    }
}
