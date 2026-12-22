<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Deal;
use App\Models\FollowUp;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Support\Roles;
use App\Support\Workflow\PipelineStage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Spatie\Activitylog\Models\Activity;
use Tests\TestCase;

/**
 * Deleting a client — an Admin job, and only for a client with nothing behind
 * it. Interviews, projects and deals are the record of the work; a client with
 * any of them is kept.
 */
class ClientDeleteTest extends TestCase
{
    use RefreshDatabase;

    public function test_an_admin_deletes_a_client_with_no_work(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $client = $this->client();

        $this->actingAs($admin)
            ->delete("/clients/{$client->id}")
            ->assertRedirect('/clients')
            ->assertSessionHas('success');

        $this->assertSoftDeleted($client);
        $this->assertTrue(Activity::where('subject_type', $client->getMorphClass())->where('subject_id', $client->id)->where('event', 'deleted')->exists());
    }

    public function test_a_client_with_a_deal_is_kept(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $client = $this->client();
        $this->deal($client, $admin);

        $this->actingAs($admin)
            ->from("/clients/{$client->id}")
            ->delete("/clients/{$client->id}")
            ->assertRedirect("/clients/{$client->id}")
            ->assertSessionHas('error');

        $this->assertNotSoftDeleted($client->fresh());
    }

    public function test_nobody_but_an_admin_can_delete_a_client(): void
    {
        foreach ([Roles::RELATIONSHIP_MANAGER, Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER] as $role) {
            $user = $this->userWithRole($role);
            $client = $this->client($user);

            $this->actingAs($user)->delete("/clients/{$client->id}")->assertForbidden();
            $this->actingAs($user)->post('/clients/bulk-delete', ['ids' => [$client->id]])->assertForbidden();

            $this->assertNotSoftDeleted($client->fresh());
        }
    }

    public function test_bulk_delete_keeps_clients_with_work(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $empty = [$this->client(), $this->client()];
        $busy = $this->client();
        $this->deal($busy, $admin);

        $this->actingAs($admin)
            ->from('/clients')
            ->post('/clients/bulk-delete', ['ids' => [$empty[0]->id, $empty[1]->id, $busy->id]])
            ->assertRedirect('/clients')
            ->assertSessionHas('success', '2 clients removed. 1 kept — they have interviews, projects or deals.');

        $this->assertSoftDeleted($empty[0]);
        $this->assertSoftDeleted($empty[1]);
        $this->assertNotSoftDeleted($busy->fresh());
    }

    public function test_deleting_drops_pending_follow_ups_only(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $client = $this->client();

        $pending = FollowUp::create(['client_id' => $client->id, 'user_id' => $admin->id, 'due_on' => today(), 'channel' => 'call', 'state' => 'pending']);
        $done = FollowUp::create(['client_id' => $client->id, 'user_id' => $admin->id, 'due_on' => today(), 'channel' => 'call', 'state' => 'done', 'completed_at' => now()]);

        $this->actingAs($admin)->post('/clients/bulk-delete', ['ids' => [$client->id]]);

        $this->assertNull(FollowUp::find($pending->id));
        $this->assertNotNull(FollowUp::find($done->id));
    }

    public function test_the_list_says_why_a_client_cannot_be_deleted(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $client = $this->client();
        $this->deal($client, $admin);

        $this->actingAs($admin)
            ->get('/clients')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('can.delete', true)
                ->where('clients.data.0.can.delete', false)
                ->where('clients.data.0.delete_blocker', 'It has 1 deal. Delete those first — or, to keep the history, edit the client and set its status to Dormant or Archived.'));
    }

    private function client(?User $owner = null): Client
    {
        $owner ??= $this->userWithRole(Roles::RELATIONSHIP_MANAGER);

        return Client::create([
            'name' => 'Client '.fake()->unique()->words(2, true),
            'phone' => '+91 '.fake()->numerify('##### #####'),
            'owner_id' => $owner->id,
            'created_by' => $owner->id,
            'status' => 'active',
        ]);
    }

    private function deal(Client $client, User $owner): Deal
    {
        return Deal::create([
            'code' => app(CodeGenerator::class)->next('DEA'),
            'client_id' => $client->id,
            'title' => 'A deal',
            'stage' => PipelineStage::New,
            'owner_id' => $owner->id,
            'expected_value' => 10000,
        ]);
    }
}
