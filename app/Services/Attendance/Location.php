<?php

namespace App\Services\Attendance;

use Illuminate\Http\Request;

/**
 * A position the browser reported, as validation rules and as columns.
 *
 * Every check-in, check-out and work log carries one, so the rules live in one
 * place: a request that forgot the accuracy rule in one controller would let a
 * spoofed "0 metres" through on that path only.
 */
final class Location
{
    /**
     * @return array<string, list<string>>
     */
    public static function rules(): array
    {
        return [
            'lat' => ['required', 'numeric', 'between:-90,90'],
            'lng' => ['required', 'numeric', 'between:-180,180'],
            'accuracy' => ['required', 'numeric', 'min:0', 'max:1000000'],
            // The place name the browser looked up for these coordinates. Optional:
            // when it is missing the server looks it up itself.
            'address' => ['nullable', 'string', 'max:500'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public static function messages(): array
    {
        return [
            'lat.required' => 'Your location is needed. Allow location access and try again.',
            'lng.required' => 'Your location is needed. Allow location access and try again.',
            'accuracy.required' => 'Your location is needed. Allow location access and try again.',
        ];
    }

    private static function address(mixed $value): ?string
    {
        $text = trim(preg_replace('/\s+/u', ' ', strip_tags((string) $value)) ?? '');

        return $text === '' ? null : mb_substr($text, 0, 500);
    }

    /**
     * The columns to store, with an optional prefix (`check_in_`, `check_out_`).
     *
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    public static function columns(array $validated, Request $request, string $prefix = ''): array
    {
        return [
            "{$prefix}lat" => round((float) $validated['lat'], 7),
            "{$prefix}lng" => round((float) $validated['lng'], 7),
            "{$prefix}accuracy" => (int) round((float) $validated['accuracy']),
            "{$prefix}address" => self::address($validated['address'] ?? null),
            "{$prefix}ip" => $request->ip(),
            "{$prefix}device" => mb_substr((string) $request->userAgent(), 0, 255) ?: null,
        ];
    }
}
