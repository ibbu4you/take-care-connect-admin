<?php

namespace Tests\Feature;

use App\Models\Article;
use App\Models\Client;
use App\Models\Deal;
use App\Models\Deliverable;
use App\Models\FollowUp;
use App\Models\Interview;
use App\Models\InterviewAsset;
use App\Models\Proposal;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Services\HandoverService;
use App\Support\Roles;
use App\Support\Workflow\ArticleStage;
use App\Support\Workflow\DeliverableStage;
use App\Support\Workflow\InterviewKind;
use App\Support\Workflow\InterviewStage;
use App\Support\Workflow\PipelineStage;
use App\Support\Workflow\ProposalStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Deleting deals, proposals, interviews, articles and creative work.
 *
 * Admin only. A record that other work hangs off, or that is already public,
 * is kept — and the page says why rather than hiding the button.
 */
class AdminDeleteTest extends TestCase
{
    use RefreshDatabase;

    // ── Deals ──────────────────────────────────────────────────────────────

    public function test_an_admin_deletes_a_deal_with_its_proposals_and_planned_follow_ups(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $deal = $this->deal($admin);
        $proposal = $this->proposal($deal, $admin);
        $pending = FollowUp::create(['deal_id' => $deal->id, 'user_id' => $admin->id, 'due_on' => today(), 'channel' => 'call', 'state' => 'pending']);

        $this->actingAs($admin)->delete("/deals/{$deal->id}")->assertRedirect('/deals');

        $this->assertSoftDeleted($deal);
        $this->assertNull(Proposal::find($proposal->id));
        $this->assertNull(FollowUp::find($pending->id));
    }

    public function test_a_salesperson_cannot_delete_a_deal(): void
    {
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $deal = $this->deal($exec);

        $this->actingAs($exec)->delete("/deals/{$deal->id}")->assertForbidden();
        $this->assertNotSoftDeleted($deal->fresh());
    }

    public function test_the_deal_page_offers_delete_to_an_admin_only(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $deal = $this->deal($exec);

        $this->actingAs($admin)->get("/deals/{$deal->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page->where('can.delete', true));

        $this->actingAs($exec)->get("/deals/{$deal->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page->where('can.delete', false));
    }

    // ── Proposals ──────────────────────────────────────────────────────────

    public function test_an_admin_deletes_a_proposal_and_the_deal_stays(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $deal = $this->deal($admin);
        $proposal = $this->proposal($deal, $admin);

        $this->actingAs($admin)->delete("/proposals/{$proposal->id}")->assertRedirect("/deals/{$deal->id}");

        $this->assertNull(Proposal::find($proposal->id));
        $this->assertNotSoftDeleted($deal->fresh());
    }

    public function test_a_salesperson_cannot_delete_a_proposal(): void
    {
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $proposal = $this->proposal($this->deal($exec), $exec);

        $this->actingAs($exec)->delete("/proposals/{$proposal->id}")->assertForbidden();
        $this->assertNotNull(Proposal::find($proposal->id));
    }

    // ── Interviews ─────────────────────────────────────────────────────────

    public function test_an_admin_deletes_an_interview_nothing_was_made_from(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $interview = $this->interview();

        $this->actingAs($admin)->delete("/interviews/{$interview->id}")->assertRedirect('/interviews');
        $this->assertSoftDeleted($interview);
    }

    public function test_an_interview_with_an_article_is_kept_and_says_why(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        [$article] = $this->article();
        $interview = Interview::find($article->interview_id);

        $this->actingAs($admin)->delete("/interviews/{$interview->id}")->assertForbidden();
        $this->assertNotSoftDeleted($interview->fresh());

        $this->actingAs($admin)->get("/interviews/{$interview->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('can.delete', false)
                ->where('deleteBlocker', 'It has 1 article made from it. Delete those first, or cancel the interview instead.'));
    }

    public function test_only_an_admin_deletes_an_interview(): void
    {
        $manager = $this->userWithRole(Roles::RELATIONSHIP_MANAGER);
        $interview = $this->interview(['scheduled_by' => $manager->id]);

        $this->actingAs($manager)->delete("/interviews/{$interview->id}")->assertForbidden();
    }

    // ── Articles ───────────────────────────────────────────────────────────

    /**
     * The interview goes back to "conducted" and the one-article slot is
     * freed, so the handover can be done again.
     */
    public function test_deleting_an_article_lets_its_interview_be_handed_over_again(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        [$article, $writer] = $this->article();
        $interview = Interview::find($article->interview_id);

        $this->actingAs($admin)->delete("/articles/{$article->id}")->assertRedirect('/articles');

        $this->assertSoftDeleted($article);
        $this->assertSame(InterviewStage::Conducted, $interview->fresh()->stage);

        app(HandoverService::class)->handOver($interview->fresh(), User::find($interview->anchor_id), $writer);

        $this->assertSame(1, Article::where('interview_id', $interview->id)->count());
    }

    public function test_a_published_article_is_kept(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        [$article] = $this->article();
        $article->forceFill(['stage' => ArticleStage::Published, 'published_url' => 'https://example.com/a'])->save();

        $this->actingAs($admin)->delete("/articles/{$article->id}")->assertForbidden();
        $this->assertNotSoftDeleted($article->fresh());
    }

    // ── Creative work ──────────────────────────────────────────────────────

    public function test_an_admin_deletes_creative_work_that_was_not_posted(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $deliverable = $this->deliverable();

        $this->actingAs($admin)->delete("/deliverables/{$deliverable->id}")->assertRedirect('/deliverables/board');
        $this->assertSoftDeleted($deliverable);
    }

    public function test_posted_creative_work_is_kept(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $deliverable = $this->deliverable();
        $deliverable->forceFill(['stage' => DeliverableStage::Published])->save();

        $this->actingAs($admin)->delete("/deliverables/{$deliverable->id}")->assertForbidden();

        $this->actingAs($admin)->get("/deliverables/{$deliverable->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('can.delete', false)
                ->where('deleteBlocker', 'It has been posted, so the record of what went out is kept.'));
    }

    public function test_a_creative_cannot_delete_work(): void
    {
        $deliverable = $this->deliverable();

        $this->actingAs(User::find($deliverable->assigned_to))
            ->delete("/deliverables/{$deliverable->id}")
            ->assertForbidden();
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    private function deal(User $owner): Deal
    {
        $client = Client::create([
            'name' => 'Client '.fake()->unique()->word(),
            'status' => 'active',
            'owner_id' => $owner->id,
            'created_by' => $owner->id,
        ]);

        return Deal::create([
            'code' => app(CodeGenerator::class)->next('DEA'),
            'client_id' => $client->id,
            'title' => 'Deal '.fake()->unique()->word(),
            'stage' => PipelineStage::New,
            'stage_entered_at' => now(),
            'owner_id' => $owner->id,
            'expected_value' => 100000,
            'last_activity_at' => now(),
        ]);
    }

    private function proposal(Deal $deal, User $by): Proposal
    {
        $proposal = new Proposal([
            'code' => app(CodeGenerator::class)->next('PRO'),
            'deal_id' => $deal->id,
            'version' => 1,
            'status' => ProposalStatus::Draft,
            'title' => 'Three business stories',
            'created_by' => $by->id,
        ]);
        $proposal->fillAmounts([['description' => 'Story', 'quantity' => 3, 'rate' => 20000]], 0);
        $proposal->save();

        return $proposal;
    }

    private function interview(array $attributes = [], InterviewKind $kind = InterviewKind::BusinessArticle): Interview
    {
        return Interview::create([
            'code' => app(CodeGenerator::class)->next('INT'),
            'kind' => $kind,
            'title' => 'Interview '.fake()->unique()->word(),
            'subject_name' => fake()->name(),
            'anchor_id' => $this->userWithRole(Roles::ANCHOR)->id,
            'scheduled_by' => $this->userWithRole(Roles::RELATIONSHIP_MANAGER)->id,
            'scheduled_at' => now()->addDay(),
            'mode' => $kind->defaultMode(),
            'stage' => InterviewStage::Scheduled,
            'stage_entered_at' => now(),
            'priority' => 'normal',
            ...$attributes,
        ]);
    }

    /** @return array{0: Article, 1: User} */
    private function article(): array
    {
        $interview = $this->interview(['stage' => InterviewStage::Conducted, 'scheduled_at' => now()->subDay()]);

        InterviewAsset::create([
            'interview_id' => $interview->id,
            'kind' => 'document',
            'path' => 'interviews/1/write-up.docx',
            'uploaded_by' => $interview->anchor_id,
        ]);
        $interview->update([
            'recording_url' => 'https://drive.google.com/file/d/x/view',
            'qa_summary' => 'A patient account of building a craft business.',
        ]);

        $writer = $this->userWithRole(Roles::CONTENT);
        app(HandoverService::class)->handOver($interview->fresh(), User::find($interview->anchor_id), $writer);

        return [Article::where('interview_id', $interview->id)->firstOrFail(), $writer];
    }

    private function deliverable(): Deliverable
    {
        $interview = $this->interview(
            ['stage' => InterviewStage::Conducted, 'scheduled_at' => now()->subDay()],
            InterviewKind::CelebritySocial,
        );
        $creative = $this->userWithRole(Roles::CREATIVE);

        $this->actingAs(User::find($interview->anchor_id))->post('/deliverables', [
            'parent_type' => 'interview',
            'parent_id' => $interview->id,
            'kind' => 'poster',
            'quantity' => 1,
            'assigned_to' => $creative->id,
            'due_on' => now()->addWeek()->toDateString(),
            'priority' => 'normal',
        ])->assertRedirect();

        return Deliverable::latest('id')->firstOrFail();
    }
}
