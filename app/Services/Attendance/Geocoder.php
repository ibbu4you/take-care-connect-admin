<?php

namespace App\Services\Attendance;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Coordinates to a street address, through OpenStreetMap's Nominatim.
 *
 * ── Keeping to the usage policy ────────────────────────────────────────────
 * Nominatim is free on condition that callers identify themselves and send no
 * more than one request a second. The User-Agent names the app and the contact
 * from GEOCODER_CONTACT, and a short lock spaces calls out — so nine people
 * checking in at 09:30 are looked up one after another rather than at once.
 *
 * Results are cached by coordinates rounded to about ten metres, because the
 * same office is looked up every hour of every day.
 *
 * A failure returns null and is logged; a missing address never blocks a
 * check-in, and the reminder job retries rows still without one.
 */
class Geocoder
{
    public function enabled(): bool
    {
        return config('services.geocoding.driver') === 'nominatim';
    }

    public function address(float $lat, float $lng): ?string
    {
        if (! $this->enabled()) {
            return null;
        }

        $key = sprintf('geocode:%.4f,%.4f', $lat, $lng);

        if (($cached = Cache::get($key)) !== null) {
            return $cached;
        }

        // After a failure, rest for five minutes: an unreachable server would
        // otherwise cost every lookup its full timeout, minute after minute.
        if (Cache::has('geocoder.down')) {
            return null;
        }

        try {
            $address = Cache::lock('geocoder', 10)->block(10, function () use ($lat, $lng) {
                $last = (float) Cache::get('geocoder.last', 0);
                $wait = 1.1 - (microtime(true) - $last);

                if ($wait > 0) {
                    usleep((int) ($wait * 1_000_000));
                }

                Cache::put('geocoder.last', microtime(true), 60);

                return $this->lookup($lat, $lng);
            });
        } catch (Throwable $e) {
            Log::warning('Reverse geocoding failed', ['error' => $e->getMessage()]);
            Cache::put('geocoder.down', true, now()->addMinutes(5));

            return null;
        }

        if ($address !== null) {
            Cache::put($key, $address, now()->addDays(30));
        }

        return $address;
    }

    private function lookup(float $lat, float $lng): ?string
    {
        $contact = config('services.geocoding.contact');
        $agent = trim(config('app.name').' attendance'.($contact ? " ({$contact})" : ''));

        $response = Http::withHeaders(['User-Agent' => $agent])
            ->timeout(8)
            ->acceptJson()
            ->get((string) config('services.geocoding.url'), [
                'format' => 'jsonv2',
                'lat' => $lat,
                'lon' => $lng,
                'zoom' => 18,
                'accept-language' => 'en',
            ]);

        if (! $response->successful()) {
            Log::warning('Reverse geocoding returned an error', ['status' => $response->status()]);

            return null;
        }

        $name = $response->json('display_name');

        return is_string($name) && $name !== '' ? mb_substr($name, 0, 500) : null;
    }
}
