<?php

namespace Database\Seeders;

use App\Models\Client;
use App\Models\Deal;
use App\Models\DealActivity;
use App\Models\FollowUp;
use App\Models\Lead;
use App\Models\LeadCall;
use App\Models\Note;
use App\Models\Proposal;
use App\Models\StageEvent;
use App\Models\Target;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Services\StageMachine;
use App\Support\Roles;
use App\Support\Workflow\ActivityType;
use App\Support\Workflow\CallOutcome;
use App\Support\Workflow\LeadSource;
use App\Support\Workflow\LeadStatus;
use App\Support\Workflow\PipelineStage;
use App\Support\Workflow\ProposalStatus;
use Illuminate\Database\Seeder;

/**
 * A full book of work for the Sales Executive, so every sales screen has
 * something on it when you sign in as them.
 *
 * Their own leads in every state (with call history), clients they look after,
 * a pipeline across every stage with logged activities, proposals in each
 * status, follow-ups that are overdue, due and upcoming, and a target for this
 * month and last.
 *
 * Safe to run twice: everything is matched by name or title first.
 */
class DemoSalesExecSeeder extends Seeder
{
    public function run(CodeGenerator $codes, StageMachine $stages): void
    {
        if (app()->environment('production')) {
            $this->command?->error(static::class.' will not run in production — it creates demo data.');

            return;
        }

        $exec = User::role(Roles::SALES_EXECUTIVE)->first();
        $manager = User::role(Roles::SALES_MANAGER)->first() ?? User::role(Roles::ADMIN)->first();

        if (! $exec) {
            $this->command?->warn('No sales executive — run UserSeeder first.');

            return;
        }

        $phone = fn () => '+91 9'.fake()->numerify('#### #####');

        /*
         | Leads, with the calls that got them where they are.
         */
        $leads = [
            ['Pollachi Coconut Products', 'Arun Prakash', 'Coconut oil and coir', 'Pollachi', LeadSource::Call, LeadStatus::New, 0, 80000, []],
            ['Erode Turmeric Mandi', 'Senthil Kumar', 'Spice wholesale', 'Erode', LeadSource::Referral, LeadStatus::Contacted, -2, 110000, [
                [-5, CallOutcome::NoAnswer, null],
                [-3, CallOutcome::CallBack, 'Asked to call after the auction closes at 4.'],
            ]],
            ['Karur Home Textiles', 'Divya Shankar', 'Bed linen export', 'Karur', LeadSource::Field, LeadStatus::Interested, 1, 240000, [
                [-9, CallOutcome::Busy, null],
                [-6, CallOutcome::Interested, 'Wants a founder story for their export catalogue launch.'],
            ]],
            ['Kanchipuram Silk House', 'Revathi Sundaram', 'Silk sarees', 'Kanchipuram', LeadSource::Event, LeadStatus::Qualified, 2, 350000, [
                [-14, CallOutcome::Interested, 'Met at the handloom expo. Second generation owner, great story.'],
                [-4, CallOutcome::Interested, 'Budget agreed in principle. Waiting for the family to sign off.'],
            ]],
            ['Salem Steel Utensils', 'Mohan Raj', 'Kitchenware', 'Salem', LeadSource::Social, LeadStatus::Contacted, -1, 65000, [
                [-8, CallOutcome::Unreachable, null],
                [-1, CallOutcome::NoAnswer, null],
            ]],
            ['Hosur Flower Exports', 'Priya Venkat', 'Cut flowers', 'Hosur', LeadSource::WebsiteForm, LeadStatus::New, 1, 95000, []],
            ['Vellore Leather Goods', 'Imran Basha', 'Leather bags', 'Vellore', LeadSource::Call, LeadStatus::Unqualified, null, 30000, [
                [-20, CallOutcome::NotInterested, 'Already working with an agency in Chennai.'],
            ], 'Already has an agency on a yearly contract.'],
            ['Trichy Rice Mills', 'Balaji Ramesh', 'Rice milling', 'Tiruchirappalli', LeadSource::Referral, LeadStatus::Interested, 0, 150000, [
                [-3, CallOutcome::Interested, 'Wants pricing for a three-part video series.'],
            ]],
        ];

        $leadModels = [];

        foreach ($leads as $row) {
            [$name, $contact, $trade, $city, $source, $status, $next, $value, $calls] = $row;

            $lead = Lead::firstOrCreate(['name' => $name], [
                'code' => $codes->next('LED'),
                'contact_person' => $contact,
                'phone' => $phone(),
                'trade' => $trade,
                'city' => $city,
                'state' => 'Tamil Nadu',
                'source' => $source,
                'status' => $status,
                'owner_id' => $exec->id,
                'created_by' => $exec->id,
                'next_action_on' => $next === null ? null : now()->addDays($next)->toDateString(),
                'last_contacted_at' => $calls === [] ? null : now()->addDays(end($calls)[0]),
                'estimated_value' => $value,
                'lost_reason' => $row[9] ?? null,
            ]);

            if ($lead->wasRecentlyCreated) {
                foreach ($calls as [$daysAgo, $outcome, $note]) {
                    LeadCall::create([
                        'lead_id' => $lead->id,
                        'user_id' => $exec->id,
                        'outcome' => $outcome,
                        'note' => $note,
                        'called_at' => now()->addDays($daysAgo)->setTime(random_int(10, 17), random_int(0, 59)),
                    ]);
                }
            }

            $leadModels[$name] = $lead;
        }

        /*
         | Clients they look after. The first came in as a lead.
         */
        $clients = collect([
            ['Tiruppur Knit Fashions', 'Karthik Subramanian', 'Knitwear', 'Tiruppur', 'call'],
            ['Dindigul Lock Works', 'Ganesh Pandian', 'Locks and hardware', 'Dindigul', 'referral'],
            ['Nagercoil Cashew Company', 'Joseph Antony', 'Cashew processing', 'Nagercoil', 'field'],
            ['Kumbakonam Brass Lamps', 'Ramya Iyengar', 'Brass handicrafts', 'Kumbakonam', 'event'],
            ['Rameswaram Sea Foods', 'Abdul Kader', 'Seafood export', 'Rameswaram', 'social'],
        ])->map(fn (array $c) => Client::firstOrCreate(['name' => $c[0]], [
            'contact_person' => $c[1],
            'phone' => $phone(),
            'trade' => $c[2],
            'city' => $c[3],
            'state' => 'Tamil Nadu',
            'source' => $c[4],
            'owner_id' => $exec->id,
            'created_by' => $exec->id,
            'status' => 'active',
        ]));

        // The converted lead behind the first client.
        $converted = Lead::firstOrCreate(['name' => 'Tiruppur Knit Fashions'], [
            'code' => $codes->next('LED'),
            'contact_person' => 'Karthik Subramanian',
            'phone' => $clients[0]->phone,
            'trade' => 'Knitwear',
            'city' => 'Tiruppur',
            'state' => 'Tamil Nadu',
            'source' => LeadSource::Call,
            'status' => LeadStatus::Converted,
            'owner_id' => $exec->id,
            'created_by' => $exec->id,
            'estimated_value' => 180000,
            'last_contacted_at' => now()->subDays(18),
            'converted_client_id' => $clients[0]->id,
            'converted_at' => now()->subDays(16),
        ]);

        /*
         | The pipeline: one or two deals in every stage.
         | [title, client index, stage, value, days since last touch, next step, next step in days]
         */
        $deals = [
            ['Brand film and founder interview', 0, PipelineStage::Won, 180000, 3, null, null],
            ['Festive season social package', 3, PipelineStage::Won, 95000, 9, null, null],
            ['Export catalogue story series', 2, PipelineStage::Negotiation, 260000, 1, 'Send revised quote with 8% off', 1],
            ['Six-month Instagram retainer', 1, PipelineStage::Proposal, 210000, 2, 'Walk them through the proposal', 2],
            ['Product launch video', 4, PipelineStage::Proposal, 140000, 12, 'Chase the proposal — no reply yet', -2],
            ['Factory tour documentary', 1, PipelineStage::Meeting, 175000, 4, 'Site visit at the factory', 3],
            ['Owner profile for business magazine', 3, PipelineStage::Contacted, 60000, 6, 'Call back after the temple festival', 0],
            ['Website story and photo shoot', 2, PipelineStage::New, 85000, 0, 'First call to understand the brief', 1],
            ['Annual video retainer', 4, PipelineStage::Lost, 300000, 25, null, null],
        ];

        $dealModels = [];

        foreach ($deals as $index => [$title, $clientIndex, $stage, $value, $quiet, $nextStep, $nextIn]) {
            $deal = Deal::where('title', $title)->first();

            if (! $deal) {
                $deal = Deal::create([
                    'code' => $codes->next('DEA'),
                    'client_id' => $clients[$clientIndex]->id,
                    'title' => $title,
                    'stage' => PipelineStage::New,
                    'stage_entered_at' => now()->subDays(random_int(10, 35)),
                    'owner_id' => $exec->id,
                    'source' => $clients[$clientIndex]->source,
                    'expected_value' => $value,
                    'expected_close_on' => now()->addDays(random_int(7, 40)),
                    'board_order' => $index,
                ]);

                $stages->recordCreation($deal, $exec, 'Deal opened');

                if ($stage !== PipelineStage::New) {
                    $stages->transition($deal, $stage, $exec);
                }

                $deal->refresh()->forceFill([
                    'last_activity_at' => now()->subDays($quiet),
                    'next_step' => $nextStep,
                    'next_step_on' => $nextIn === null ? null : now()->addDays($nextIn)->toDateString(),
                ]);

                if ($stage === PipelineStage::Won) {
                    $deal->forceFill([
                        'outcome' => 'won',
                        'actual_value' => $value,
                        'closed_at' => now()->subDays($quiet),
                    ]);
                }

                if ($stage === PipelineStage::Lost) {
                    $deal->forceFill([
                        'outcome' => 'lost',
                        'lost_reason' => 'Chose a bigger Chennai agency for the yearly contract.',
                        'closed_at' => now()->subDays(20),
                    ]);
                }

                $deal->save();

                // Spread the stage moves over the past weeks, so the activity
                // chart does not show every move as made today.
                StageEvent::where('subject_type', $deal->getMorphClass())
                    ->where('subject_id', $deal->id)
                    ->orderBy('id')
                    ->get()
                    ->each(function (StageEvent $event, int $i) use ($quiet) {
                        $at = now()->subDays($quiet + (1 - min($i, 1)) * random_int(5, 15))->setTime(random_int(10, 17), 0);
                        $event->forceFill(['changed_at' => $at, 'created_at' => $at, 'updated_at' => $at])->save();
                    });

                // A short history of how it got here.
                $history = [
                    [ActivityType::Call, CallOutcome::Interested->value, 'Intro call. They liked the sample reels.'],
                    [ActivityType::Whatsapp, null, 'Sent the rate card and two past client films.'],
                    [ActivityType::Meeting, 'held', 'Met the owner at their office. Discussed scope and timing.'],
                    [ActivityType::Email, null, 'Shared the proposal PDF.'],
                    [ActivityType::Call, CallOutcome::CallBack->value, 'Wants to discuss the price with their partner first.'],
                ];

                $steps = min(count($history), max(1, array_search($stage, PipelineStage::cases(), true) + 1));

                foreach (array_slice($history, 0, $steps) as $i => [$type, $outcome, $note]) {
                    DealActivity::create([
                        'deal_id' => $deal->id,
                        'user_id' => $exec->id,
                        'type' => $type,
                        'outcome' => $outcome,
                        'note' => $note,
                        'happened_at' => now()->subDays($quiet + ($steps - $i - 1) * 3)->setTime(random_int(10, 17), 0),
                    ]);
                }

                Note::create([
                    'notable_type' => $deal->getMorphClass(),
                    'notable_id' => $deal->id,
                    'user_id' => $exec->id,
                    'body' => 'Decision maker is the owner. Prefers WhatsApp over email.',
                ]);
            }

            $dealModels[$title] = $deal;
        }

        /*
         | Proposals in each status.
         | [deal, status, discount %, days ago]
         */
        $proposals = [
            ['Brand film and founder interview', ProposalStatus::Accepted, 0, 8],
            ['Festive season social package', ProposalStatus::Accepted, 5, 14],
            ['Export catalogue story series', ProposalStatus::PendingApproval, 15, 1],
            ['Six-month Instagram retainer', ProposalStatus::Sent, 5, 3],
            ['Product launch video', ProposalStatus::Sent, 0, 12],
            ['Factory tour documentary', ProposalStatus::Draft, 0, 0],
            ['Annual video retainer', ProposalStatus::Declined, 10, 24],
        ];

        foreach ($proposals as [$title, $status, $discount, $daysAgo]) {
            $deal = $dealModels[$title] ?? null;

            if (! $deal || $deal->proposals()->exists()) {
                continue;
            }

            $value = (float) $deal->expected_value;

            $proposal = new Proposal([
                'code' => $codes->next('PRO'),
                'deal_id' => $deal->id,
                'version' => 1,
                'status' => $status,
                'title' => $title,
                'valid_until' => now()->addDays(30 - $daysAgo)->toDateString(),
                'terms' => "50% advance, balance on delivery.\nTwo rounds of changes included.",
                'internal_note' => $discount > 10 ? 'Discount is high — they are comparing us with two other agencies.' : null,
                'created_by' => $exec->id,
            ]);

            $proposal->fillAmounts([
                ['description' => 'Interview shoot and edit', 'quantity' => 1, 'rate' => round($value * 0.5)],
                ['description' => 'Short social cuts', 'quantity' => 4, 'rate' => round($value * 0.075)],
                ['description' => 'Business article and photos', 'quantity' => 1, 'rate' => round($value * 0.2)],
            ], $discount);

            $proposal->forceFill([
                'created_at' => now()->subDays($daysAgo + 1),
                'approved_by' => in_array($status, [ProposalStatus::Sent, ProposalStatus::Accepted, ProposalStatus::Declined], true) && $discount > 0 ? $manager?->id : null,
                'approved_at' => in_array($status, [ProposalStatus::Sent, ProposalStatus::Accepted, ProposalStatus::Declined], true) && $discount > 0 ? now()->subDays($daysAgo + 1) : null,
                'sent_by' => $status->wasSent() ? $exec->id : null,
                'sent_at' => $status->wasSent() ? now()->subDays($daysAgo) : null,
                'responded_at' => in_array($status, [ProposalStatus::Accepted, ProposalStatus::Declined], true) ? now()->subDays(max(0, $daysAgo - 2)) : null,
            ])->save();
        }

        /*
         | Follow-ups: overdue, today, and coming up.
         */
        $followUps = [
            [-2, 'call', 'Chase the product launch proposal.', 'client', 4, 'Product launch video'],
            [-1, 'call', 'Try Salem Steel again — mornings.', 'lead', 'Salem Steel Utensils', null],
            [0, 'whatsapp', 'Send the sample reel to Trichy Rice Mills.', 'lead', 'Trichy Rice Mills', null],
            [0, 'call', 'Call back after the temple festival.', 'client', 3, 'Owner profile for business magazine'],
            [1, 'meeting', 'Walk through the retainer proposal.', 'client', 1, 'Six-month Instagram retainer'],
            [3, 'visit', 'Factory site visit in Dindigul.', 'client', 1, 'Factory tour documentary'],
            [5, 'call', 'Check if the Kanchipuram family signed off.', 'lead', 'Kanchipuram Silk House', null],
        ];

        foreach ($followUps as [$offset, $channel, $note, $kind, $ref, $dealTitle]) {
            FollowUp::firstOrCreate(['user_id' => $exec->id, 'note' => $note], [
                'client_id' => $kind === 'client' ? $clients[$ref]->id : null,
                'lead_id' => $kind === 'lead' ? ($leadModels[$ref]->id ?? null) : null,
                'deal_id' => $dealTitle ? ($dealModels[$dealTitle]->id ?? null) : null,
                'due_on' => now()->addDays($offset)->toDateString(),
                'channel' => $channel,
                'state' => 'pending',
            ]);
        }

        // One already done, so the history is not empty.
        FollowUp::firstOrCreate(['user_id' => $exec->id, 'note' => 'Confirm shoot date with Tiruppur Knit.'], [
            'client_id' => $clients[0]->id,
            'deal_id' => $dealModels['Brand film and founder interview']->id ?? null,
            'due_on' => now()->subDays(4)->toDateString(),
            'channel' => 'call',
            'state' => 'done',
            'completed_at' => now()->subDays(4),
            'outcome_note' => 'Shoot fixed for next Tuesday.',
        ]);

        /*
         | Targets for this month and last.
         */
        Target::updateOrCreate(
            ['user_id' => $exec->id, 'period' => Target::currentPeriod()],
            ['revenue_target' => 500000, 'deals_target' => 5, 'interviews_target' => 4, 'set_by' => $manager?->id ?? $exec->id],
        );

        Target::updateOrCreate(
            ['user_id' => $exec->id, 'period' => now()->subMonthNoOverflow()->format('Y-m')],
            ['revenue_target' => 400000, 'deals_target' => 4, 'interviews_target' => 4, 'set_by' => $manager?->id ?? $exec->id],
        );

        $this->command?->info(sprintf(
            'Sales exec demo: %d leads, %d clients, %d deals, %d proposals, %d follow-ups.',
            count($leads) + 1, $clients->count(), count($deals), count($proposals), count($followUps) + 1,
        ));
    }
}
