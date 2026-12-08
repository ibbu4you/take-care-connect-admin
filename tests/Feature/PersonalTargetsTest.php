<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Deal;
use App\Models\Target;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Support\Roles;
use App\Support\Workflow\PipelineStage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The Targets page for somebody who sees only their own target: where they
 * stand, the pace they need, and the deals that get them there.
 */
class PersonalTargetsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_salesperson_gets_their_own_target_page(): void
    {
        $this->travelTo(now()->startOfMonth()->addDays(9)->setTime(12, 0));

        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);
        Target::create(['user_id' => $exec->id, 'period' => Target::currentPeriod(), 'revenue_target' => 400000, 'deals_target' => 4, 'set_by' => $exec->id]);

        $this->deal($exec, ['stage' => PipelineStage::Won, 'outcome' => 'won', 'actual_value' => 100000, 'closed_at' => now()->subDay()]);
        $soon = $this->deal($exec, ['stage' => PipelineStage::Negotiation, 'expected_value' => 200000, 'expected_close_on' => now()->endOfMonth()->subDay()]);
        $this->deal($exec, ['stage' => PipelineStage::Meeting, 'expected_value' => 50000, 'expected_close_on' => now()->addMonths(2)]);

        $this->actingAs($exec)
            ->get('/targets')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('personal.remaining', 300000)
                ->where('personal.pipeline_this_month', 200000)
                ->where('personal.projected_percent', 75)
                ->where('personal.path.0.id', $soon->id)
                ->where('personal.path.0.this_month', true)
                ->has('personal.history', 6)
                ->where('personal.rank.position', 1)
                ->where('rows.0.attainment', 25));
    }

    public function test_a_manager_keeps_the_team_table(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);

        $this->actingAs($admin)
            ->get('/targets')
            ->assertInertia(fn (AssertableInertia $page) => $page->where('personal', null));
    }

    public function test_no_target_is_not_zero_pace(): void
    {
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);

        $this->actingAs($exec)
            ->get('/targets')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('personal.pace', 'none')
                ->where('personal.projected_percent', null));
    }

    private function deal(User $owner, array $attributes): Deal
    {
        $client = Client::create(['name' => 'Client '.fake()->unique()->word(), 'status' => 'active', 'owner_id' => $owner->id, 'created_by' => $owner->id]);

        return Deal::create([
            'code' => app(CodeGenerator::class)->next('DEA'),
            'client_id' => $client->id,
            'title' => 'Deal '.fake()->unique()->word(),
            'stage_entered_at' => now(),
            'owner_id' => $owner->id,
            'expected_value' => 100000,
            ...$attributes,
        ]);
    }
}
