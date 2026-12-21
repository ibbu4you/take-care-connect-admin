<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    /*
     | Turning a check-in's coordinates into a street address.
     |
     | OpenStreetMap's Nominatim is free and needs no key, but its usage policy
     | asks for an identifying User-Agent with a contact address and no more than
     | one request a second — App\Services\Geocoder keeps to both. Set
     | GEOCODER_DRIVER=none to store coordinates only.
     */
    'geocoding' => [
        'driver' => env('GEOCODER_DRIVER', 'nominatim'),
        'url' => env('GEOCODER_URL', 'https://nominatim.openstreetmap.org/reverse'),
        'contact' => env('GEOCODER_CONTACT'),
    ],

];
