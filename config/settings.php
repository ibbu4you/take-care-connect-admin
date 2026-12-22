<?php

/*
|--------------------------------------------------------------------------
| Configurable workflow values
|--------------------------------------------------------------------------
|
| The defaults, the labels, and the bounds for everything on the Settings
| page. One definition drives three things that would otherwise drift apart:
| what a missing row reads as, what the form renders, and what the validator
| accepts.
|
| ── Why min and max are here and not just in the request ──────────────────
| Every one of these drives something that runs on a schedule or fires a
| notification. A handover grace of 0 days would nag an anchor about an
| interview they finished ten minutes ago; a deal idle threshold of 3650 days
| turns the "gone quiet" list off without anybody realising they turned it off.
| The bounds are what keeps a settings page from being a way to quietly break
| the system.
|
*/

return [

    'defaults' => [
        'deals.idle_days' => 14,
        'sales.discount_approval_percent' => 10,
        'sales.commission_percent' => 0,
        'interviews.handover_grace_days' => 3,
        'articles.turnaround_days' => 7,
        'deliverables.turnaround_days' => 5,
        'attendance.log_interval_minutes' => 60,
        'attendance.late_log_minutes' => 15,
        'attendance.missed_logs_alert' => 3,
        'attendance.low_accuracy_meters' => 200,
        'attendance.photo_retention_days' => 180,
    ],

    /*
     | What the Settings page renders, in the order it renders them.
     |
     | `help` is the sentence under the field. It says what the number *does*,
     | not what it is called — "Deals with no activity for this long" tells
     | somebody what changing it will change; "Idle days" does not.
     */
    'fields' => [
        [
            'key' => 'deals.idle_days',
            'label' => 'A deal has gone quiet after',
            'unit' => 'days',
            'help' => 'Deals with no logged activity for this long appear on the dashboard and in the morning digest.',
            'min' => 3,
            'max' => 120,
            'group' => 'Sales',
        ],
        [
            'key' => 'sales.discount_approval_percent',
            'label' => 'A proposal needs a manager\'s approval above',
            'unit' => '% discount',
            'help' => 'Proposals with a bigger discount than this wait for a Sales Manager before they can be sent. 0 means every discounted proposal is checked.',
            'min' => 0,
            'max' => 100,
            'group' => 'Sales',
        ],
        [
            'key' => 'sales.commission_percent',
            'label' => 'Sales incentive',
            'unit' => '% of the value won',
            'help' => 'Shown to each salesperson as the incentive earned on the deals they win. Leave at 0 to switch incentives off — they are then hidden everywhere.',
            'min' => 0,
            'max' => 50,
            'group' => 'Sales',
        ],
        [
            'key' => 'interviews.handover_grace_days',
            'label' => 'Chase a handover after',
            'unit' => 'days',
            'help' => 'How long an anchor has after conducting an interview before the digest reminds them to hand it over.',
            'min' => 1,
            'max' => 30,
            'group' => 'Interviews',
        ],
        [
            'key' => 'articles.turnaround_days',
            'label' => 'Articles are due',
            'unit' => 'days after handover',
            'help' => 'The deadline put on a new article when the interview it came from carries no date of its own.',
            'min' => 1,
            'max' => 90,
            'group' => 'Content',
        ],
        [
            'key' => 'deliverables.turnaround_days',
            'label' => 'Creative work is due',
            'unit' => 'days after it is requested',
            'help' => 'The deadline suggested on the form when a poster or reel is requested.',
            'min' => 1,
            'max' => 90,
            'group' => 'Creative',
        ],
        [
            'key' => 'attendance.log_interval_minutes',
            'label' => 'Ask for a work log every',
            'unit' => 'minutes',
            'help' => 'Counted from each person\'s check-in. A change applies from the next check-in, not to a day already under way.',
            'min' => 30,
            'max' => 180,
            'group' => 'Attendance',
        ],
        [
            'key' => 'attendance.late_log_minutes',
            'label' => 'A work log counts as late after',
            'unit' => 'minutes past the hour',
            'help' => 'Logs written later than this are still saved, but flagged as late for Admin.',
            'min' => 5,
            'max' => 120,
            'group' => 'Attendance',
        ],
        [
            'key' => 'attendance.missed_logs_alert',
            'label' => 'Alert Admin after',
            'unit' => 'missed logs in a day',
            'help' => 'Admin gets one notification per person per day once this many hourly logs are missing.',
            'min' => 1,
            'max' => 12,
            'group' => 'Attendance',
        ],
        [
            'key' => 'attendance.low_accuracy_meters',
            'label' => 'Flag a location as approximate above',
            'unit' => 'metres',
            'help' => 'Phones indoors or with GPS off report a wide circle. Check-ins less accurate than this are marked approximate.',
            'min' => 20,
            'max' => 5000,
            'group' => 'Attendance',
        ],
        [
            'key' => 'attendance.photo_retention_days',
            'label' => 'Keep work-log photos for',
            'unit' => 'days',
            'help' => 'Older photos are deleted each night to save disk space. The log itself, its time and its location are kept.',
            'min' => 30,
            'max' => 1095,
            'group' => 'Attendance',
        ],
    ],

];
