<?php

namespace Tests\Feature;

use App\Models\Article;
use App\Models\ArticleAsset;
use App\Models\Deal;
use App\Models\Interview;
use App\Models\Lead;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Support\Roles;
use App\Support\Workflow\InterviewKind;
use App\Support\Workflow\InterviewStage;
use App\Support\Workflow\LeadSource;
use App\Support\Workflow\LeadStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The gaps found in review: people told when work moves to them, away from
 * them, or changes date; the lead-owner list; deals nobody could see; credit
 * for content interviewers; review pings; and the 404 page.
 */
class WorkflowGapsTest extends TestCase
{
    use RefreshDatabase;

    public function test_reassigning_the_interviewer_tells_the_new_one_and_the_old_one(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $interview = $this->interview();
        $old = User::find($interview->anchor_id);
        $new = $this->userWithRole(Roles::CONTENT);

        $this->actingAs($admin)
            ->post("/interviews/{$interview->id}/reassign", ['role' => 'anchor', 'assigned_to' => $new->id])
            ->assertSessionHasNoErrors();

        $this->assertStringContainsString('You are now taking', $new->unreadNotifications()->first()->data['title']);
        $this->assertStringContainsString("moved to {$new->name}", $old->unreadNotifications()->first()->data['title']);
    }

    public function test_rescheduling_tells_everyone_on_the_interview(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $writer = $this->userWithRole(Roles::CONTENT);
        $interview = $this->interview($sales, $writer);
        $anchor = User::find($interview->anchor_id);

        $this->actingAs($sales)->post("/interviews/{$interview->id}/stage", [
            'stage' => InterviewStage::Rescheduled->value,
            'scheduled_at' => now()->addDays(5)->format('Y-m-d H:i:s'),
        ])->assertSessionHasNoErrors();

        foreach ([$anchor, $writer] as $person) {
            $this->assertStringContainsString('moved to', $person->unreadNotifications()->first()->data['title']);
        }
        $this->assertSame(0, $sales->unreadNotifications()->count());
    }

    public function test_cancelling_tells_everyone_on_the_interview_with_the_reason(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $writer = $this->userWithRole(Roles::CONTENT);
        $interview = $this->interview($sales, $writer);

        $this->actingAs($sales)->post("/interviews/{$interview->id}/cancel", [
            'stage' => InterviewStage::Cancelled->value,
            'reason' => 'Client travelling',
        ])->assertSessionHasNoErrors();

        $data = $writer->unreadNotifications()->first()->data;
        $this->assertStringContainsString('cancelled', $data['title']);
        $this->assertSame('Client travelling', $data['body']);
        $this->assertSame(1, User::find($interview->anchor_id)->unreadNotifications()->count());
    }

    public function test_handing_an_article_to_someone_tells_both_writers(): void
    {
        $first = $this->userWithRole(Roles::CONTENT);
        $second = $this->userWithRole(Roles::CONTENT);
        $editor = $this->userWithRole(Roles::CONTENT);
        $this->actingAs($first)->post('/articles', ['title' => 'Piece', 'target_type' => 'post']);
        $article = Article::latest('id')->first();

        $this->actingAs($editor)->post("/articles/{$article->id}/assign", ['writer_id' => $second->id]);

        $this->assertStringContainsString('is yours to write', $second->unreadNotifications()->first()->data['title']);
        $this->assertStringContainsString("moved to {$second->name}", $first->unreadNotifications()->first()->data['title']);
    }

    public function test_a_sales_manager_can_hand_a_lead_to_a_sales_executive(): void
    {
        $manager = $this->userWithRole(Roles::SALES_MANAGER);
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE, ['name' => 'Selvi Exec']);

        $this->actingAs($manager)
            ->get('/leads')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('owners', fn ($owners) => collect($owners)->pluck('id')->contains($exec->id)));
    }

    public function test_content_converting_a_lead_opens_no_deal(): void
    {
        $content = $this->userWithRole(Roles::CONTENT);
        $lead = $this->lead($content);

        $this->actingAs($content)
            ->get("/leads/{$lead->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page->where('can.open_deal', false));

        $this->actingAs($content)->post("/leads/{$lead->id}/convert", ['deal_title' => 'Sneaky deal', 'deal_value' => 50000]);

        $this->assertNotNull($lead->fresh()->converted_client_id);
        $this->assertSame(0, Deal::count());
    }

    public function test_performance_credits_content_members_who_took_interviews(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $content = $this->userWithRole(Roles::CONTENT, ['name' => 'Kavya Content']);
        $interview = $this->interview();
        $interview->forceFill(['anchor_id' => $content->id, 'stage' => InterviewStage::Conducted, 'conducted_at' => now()])->save();

        $this->actingAs($admin)
            ->get('/reports/performance')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('anchors.rows', fn ($rows) => collect($rows)->pluck('name')->contains('Kavya Content')));
    }

    public function test_a_writer_who_will_approve_it_does_not_ping_the_whole_desk(): void
    {
        $writer = $this->userWithRole(Roles::CONTENT);
        $colleague = $this->userWithRole(Roles::CONTENT);
        $this->actingAs($writer)->post('/articles', ['title' => 'Solo', 'target_type' => 'post']);
        $article = Article::latest('id')->first();
        ArticleAsset::create(['article_id' => $article->id, 'kind' => 'document', 'path' => 'a/draft.docx', 'uploaded_by' => $writer->id]);

        $this->actingAs($writer)->post("/articles/{$article->id}/submit")->assertSessionHasNoErrors();

        $this->assertSame(0, $colleague->unreadNotifications()->count());
    }

    public function test_an_unknown_address_shows_the_404_page_with_the_shell(): void
    {
        $user = $this->userWithRole(Roles::SALES_EXECUTIVE);

        $this->actingAs($user)
            ->get('/this-does-not-exist')
            ->assertNotFound()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Errors/Status')
                ->where('status', 404)
                ->where('auth.user.id', $user->id));
    }

    public function test_json_callers_still_get_a_plain_404(): void
    {
        $this->actingAs($this->userWithRole(Roles::ADMIN))
            ->getJson('/this-does-not-exist')
            ->assertNotFound()
            ->assertHeaderMissing('X-Inertia');
    }

    private function interview(?User $bookedBy = null, ?User $writer = null): Interview
    {
        return Interview::create([
            'code' => app(CodeGenerator::class)->next('INT'),
            'kind' => InterviewKind::BusinessArticle,
            'title' => 'Interview '.fake()->unique()->word(),
            'subject_name' => fake()->name(),
            'anchor_id' => $this->userWithRole(Roles::ANCHOR)->id,
            'content_owner_id' => $writer?->id,
            'scheduled_by' => ($bookedBy ?? $this->userWithRole(Roles::RELATIONSHIP_MANAGER))->id,
            'scheduled_at' => now()->addDay(),
            'mode' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
            'stage' => InterviewStage::Scheduled,
            'stage_entered_at' => now(),
            'priority' => 'normal',
        ]);
    }

    private function lead(User $owner): Lead
    {
        return Lead::create([
            'code' => app(CodeGenerator::class)->next('LED'),
            'name' => 'Lead '.fake()->unique()->words(2, true),
            'phone' => '+91 '.fake()->numerify('##### #####'),
            'source' => LeadSource::Referral,
            'status' => LeadStatus::Interested,
            'owner_id' => $owner->id,
            'created_by' => $owner->id,
        ]);
    }
}
