<?php

namespace Tests\Feature;

use App\Models\Article;
use App\Models\Client;
use App\Models\Deal;
use App\Models\Deliverable;
use App\Models\Interview;
use App\Models\InterviewAsset;
use App\Models\Lead;
use App\Models\Proposal;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Services\HandoverService;
use App\Support\Roles;
use App\Support\Workflow\InterviewKind;
use App\Support\Workflow\InterviewStage;
use App\Support\Workflow\LeadSource;
use App\Support\Workflow\LeadStatus;
use App\Support\Workflow\PipelineStage;
use App\Support\Workflow\ProposalStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

/**
 * The issues found in the deep review, one test per fix.
 */
class ReviewFixesTest extends TestCase
{
    use RefreshDatabase;

    // 1 ── Deleting a client frees the lead it came from.

    public function test_deleting_a_client_reopens_its_converted_lead(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $rm = $this->userWithRole(Roles::RELATIONSHIP_MANAGER);
        $client = Client::create(['name' => 'Aruna Textiles', 'status' => 'active', 'owner_id' => $rm->id, 'created_by' => $rm->id]);
        $lead = Lead::create([
            'code' => app(CodeGenerator::class)->next('LED'),
            'name' => 'Aruna Textiles',
            'phone' => '+91 98765 43210',
            'source' => LeadSource::Referral,
            'status' => LeadStatus::Converted,
            'converted_client_id' => $client->id,
            'converted_at' => now(),
            'owner_id' => $rm->id,
            'created_by' => $rm->id,
        ]);

        $this->actingAs($admin)->delete("/clients/{$client->id}")->assertSessionHasNoErrors();

        $this->assertSoftDeleted($client);
        $lead->refresh();
        $this->assertSame(LeadStatus::Qualified, $lead->status);
        $this->assertNull($lead->converted_client_id);
        $this->assertTrue($rm->can('convert', $lead));
    }

    // 2 ── An article with creative work made from it is kept.

    public function test_an_article_with_creative_work_made_from_it_is_kept(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        [$article] = $this->article();
        $work = $this->deliverable();
        $work->deliverableOf()->associate($article)->save();

        $this->actingAs($admin)->delete("/articles/{$article->id}")->assertForbidden();
        $this->assertNotSoftDeleted($article->fresh());
        $this->assertStringContainsString('1 piece of creative work', $article->fresh()->deletionBlocker());
    }

    // 3 ── A deal or proposal the client has seen is kept.

    public function test_a_deal_with_a_proposal_the_client_saw_is_kept(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $deal = $this->deal($admin);
        $proposal = $this->proposal($deal, $admin);
        $proposal->forceFill(['status' => ProposalStatus::Accepted])->save();

        $this->actingAs($admin)->delete("/deals/{$deal->id}")->assertForbidden();
        $this->actingAs($admin)->delete("/proposals/{$proposal->id}")->assertForbidden();

        $this->assertNotSoftDeleted($deal->fresh());
        $this->assertNotNull(Proposal::find($proposal->id));
    }

    public function test_a_deal_with_only_drafts_still_goes(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $deal = $this->deal($admin);
        $this->proposal($deal, $admin);

        $this->actingAs($admin)->delete("/deals/{$deal->id}")->assertRedirect('/deals');
        $this->assertSoftDeleted($deal);
    }

    // 13 ── Delete permission alone does not reach records you cannot see.

    public function test_a_delete_grant_does_not_reach_a_proposal_you_cannot_see(): void
    {
        $owner = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $other = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $other->givePermissionTo('proposals.delete');
        $proposal = $this->proposal($this->deal($owner), $owner);

        $this->actingAs($other)->delete("/proposals/{$proposal->id}")->assertForbidden();
        $this->assertNotNull(Proposal::find($proposal->id));
    }

    public function test_a_delete_grant_does_not_reveal_a_client_you_cannot_see(): void
    {
        $owner = $this->userWithRole(Roles::RELATIONSHIP_MANAGER);
        $other = $this->userWithRole(Roles::RELATIONSHIP_MANAGER);
        $other->givePermissionTo('clients.delete');
        $client = Client::create(['name' => 'Secret Weavers', 'status' => 'active', 'owner_id' => $owner->id, 'created_by' => $owner->id]);
        $this->interview(['client_id' => $client->id]);

        $this->actingAs($other)->delete("/clients/{$client->id}")
            ->assertForbidden()
            ->assertDontSee('Secret Weavers');
    }

    // 4 ── Only the person who took the interview hands it over.

    public function test_only_the_interviewer_hands_over(): void
    {
        $writer = $this->userWithRole(Roles::CONTENT);
        $booker = $this->userWithRole(Roles::CONTENT);
        $interview = $this->interview([
            'stage' => InterviewStage::Conducted,
            'scheduled_at' => now()->subDay(),
            'content_owner_id' => $writer->id,
            'scheduled_by' => $booker->id,
        ]);
        $anchor = User::find($interview->anchor_id);

        $this->assertFalse($writer->can('handover', $interview));
        $this->assertFalse($booker->can('handover', $interview));
        $this->assertTrue($anchor->can('handover', $interview));
        $this->assertTrue($this->userWithRole(Roles::ADMIN)->can('handover', $interview));

        $this->actingAs($writer)->post("/interviews/{$interview->id}/handover", [])->assertForbidden();
        $this->assertSame(InterviewStage::Conducted, $interview->fresh()->stage);
    }

    // 5 ── The content team reschedule only what they booked or are taking.

    public function test_content_reschedule_only_their_own_interviews(): void
    {
        $content = $this->userWithRole(Roles::CONTENT);
        $theirs = $this->interview(['scheduled_by' => $content->id]);
        $taking = $this->interview(['anchor_id' => $content->id]);
        $someoneElses = $this->interview();

        $this->assertTrue($content->can('schedule', $theirs));
        $this->assertTrue($content->can('schedule', $taking));
        $this->assertFalse($content->can('schedule', $someoneElses));
        $this->assertTrue($this->userWithRole(Roles::ADMIN)->can('schedule', $someoneElses));

        $this->actingAs($content)->post("/interviews/{$someoneElses->id}/stage", [
            'stage' => InterviewStage::Rescheduled->value,
            'scheduled_at' => now()->addDays(9)->format('Y-m-d H:i:s'),
        ])->assertForbidden();
        $this->assertSame(InterviewStage::Scheduled, $someoneElses->fresh()->stage);
    }

    // 6 ── A Sales Manager deletes their own leads, not the team's.

    public function test_a_sales_manager_cannot_delete_the_teams_leads(): void
    {
        $manager = $this->userWithRole(Roles::SALES_MANAGER);
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $teamLeads = collect(range(1, 3))->map(fn () => $this->lead($exec));
        $own = $this->lead($manager);

        $this->actingAs($manager)->post('/leads/bulk-delete', ['ids' => $teamLeads->pluck('id')->all()]);
        $this->assertSame(3, Lead::whereIn('id', $teamLeads->pluck('id'))->count());

        $this->assertTrue($manager->can('delete', $own));
        $this->assertTrue($this->userWithRole(Roles::ADMIN)->can('delete', $teamLeads->first()));
    }

    // 7 ── Deleting an article undoes the handover, for the reports too.

    public function test_deleting_an_article_clears_the_handover_time(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        [$article] = $this->article();
        $interview = $article->interview;
        $this->assertNotNull($interview->handed_over_at);

        $this->actingAs($admin)->delete("/articles/{$article->id}")->assertSessionHasNoErrors();

        $interview->refresh();
        $this->assertSame(InterviewStage::Conducted, $interview->stage);
        $this->assertNull($interview->handed_over_at);
    }

    // 8 ── A bad import, deleted, can be imported again.

    public function test_a_deleted_import_can_be_imported_again(): void
    {
        $telecaller = $this->userWithRole(Roles::TELECALLER);
        $csv = "Business name,Phone\nKovai Brass Works,98400 11122\nSalem Silk House,98400 33344";
        $import = fn () => $this->actingAs($telecaller)->post('/leads/import', [
            'file' => UploadedFile::fake()->createWithContent('list.csv', $csv),
            'source' => LeadSource::Event->value,
        ]);

        $import();
        $this->actingAs($telecaller)->post('/leads/bulk-delete', ['ids' => Lead::pluck('id')->all()]);
        $this->assertSame(0, Lead::count());

        $import()->assertSessionHas('success', fn ($message) => str_starts_with($message, 'Imported 2 leads'));
        $this->assertSame(2, Lead::count());
    }

    // 9 ── The person moved off an interview is not sent a link they cannot open.

    public function test_the_previous_interviewer_gets_no_dead_link(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $interview = $this->interview();
        $old = User::find($interview->anchor_id);

        $this->actingAs($admin)->post("/interviews/{$interview->id}/reassign", [
            'role' => 'anchor',
            'assigned_to' => $this->userWithRole(Roles::ANCHOR)->id,
        ])->assertSessionHasNoErrors();

        $this->assertNull($old->unreadNotifications()->first()->data['url']);
    }

    // 10 ── Taking it and writing it up is one notification, not two.

    public function test_one_notification_for_the_interviewer_who_also_writes_it(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $content = $this->userWithRole(Roles::CONTENT);
        $client = Client::create(['name' => 'Spice Route', 'status' => 'active', 'owner_id' => $sales->id, 'created_by' => $sales->id]);

        $this->actingAs($sales)->post('/interviews', [
            'kind' => InterviewKind::BusinessArticle->value,
            'title' => 'Spice story',
            'subject_name' => 'Meena',
            'client_id' => $client->id,
            'anchor_id' => $content->id,
            'content_owner_id' => $content->id,
            'scheduled_at' => now()->addDays(2)->format('Y-m-d H:i'),
            'mode' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
            'priority' => 'normal',
        ])->assertSessionHasNoErrors();

        $this->assertSame(1, $content->unreadNotifications()->count());
        $this->assertStringContainsString('You write it up too', $content->unreadNotifications()->first()->data['body']);
    }

    // 11 ── Nobody "leads the team" on nothing.

    public function test_nobody_leads_when_everyone_is_on_zero(): void
    {
        $exec = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $this->userWithRole(Roles::SALES_EXECUTIVE);
        $this->userWithRole(Roles::RELATIONSHIP_MANAGER);

        $this->actingAs($exec)
            ->get('/targets')
            ->assertInertia(fn ($page) => $page
                ->where('personal.rank.position', 1)
                ->where('personal.rank.leading', false)
                ->where('personal.rank.next_name', null));
    }

    // 12 ── A deleted interview keeps its assignment history.

    public function test_a_deleted_interview_keeps_its_assignment_history(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $interview = $this->interview();
        app(HandoverService::class)->assign($interview, $this->userWithRole(Roles::ANCHOR), $admin, 'anchor');

        $this->actingAs($admin)->delete("/interviews/{$interview->id}")->assertRedirect('/interviews');
        $interview->restore();

        $this->assertSame(1, $interview->assignments()->count());
    }

    // 14 ── A deleted record's 404 still knows who is signed in.

    public function test_a_missing_record_404_keeps_the_signed_in_person(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);

        $this->actingAs($admin)
            ->get('/leads/999999')
            ->assertNotFound()
            ->assertInertia(fn ($page) => $page
                ->component('Errors/Status')
                ->where('auth.user.id', $admin->id));
    }

    // 15 ── A business holding an expired link gets a page meant for them.

    public function test_an_expired_proposal_link_gets_a_page_for_the_business(): void
    {
        $admin = $this->userWithRole(Roles::ADMIN);
        $proposal = $this->proposal($this->deal($admin), $admin);
        $proposal->forceFill(['status' => ProposalStatus::Sent])->save();

        $this->get(URL::temporarySignedRoute('proposals.shared', now()->subDay(), ['proposal' => $proposal->id]))
            ->assertForbidden()
            ->assertSee('This link has expired')
            ->assertDontSee('administrator');

        $this->get(URL::temporarySignedRoute('proposals.shared', now()->addDay(), ['proposal' => 999999]))
            ->assertNotFound()
            ->assertSee('no longer available');
    }

    // 16 ── The bell's poll does not spend the "deactivated" message.

    public function test_a_poll_after_deactivation_keeps_the_message_for_the_next_click(): void
    {
        $user = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $this->actingAs($user);
        $user->forceFill(['is_active' => false])->save();

        $this->getJson('/notifications/poll')->assertForbidden();

        $this->get('/dashboard')
            ->assertRedirect('/login')
            ->assertSessionHasErrors(['email' => 'Your account has been deactivated. Speak to an administrator.']);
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
