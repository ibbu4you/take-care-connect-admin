<?php

namespace Tests\Feature;

use App\Models\Article;
use App\Models\Interview;
use App\Models\InterviewAsset;
use App\Models\Lead;
use App\Models\User;
use App\Services\CodeGenerator;
use App\Services\HandoverService;
use App\Support\Notifier;
use App\Support\Roles;
use App\Support\Workflow\InterviewKind;
use App\Support\Workflow\InterviewStage;
use App\Support\Workflow\LeadSource;
use App\Support\Workflow\LeadStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A salesperson takes a lead all the way to a booked interview: convert it,
 * schedule the interview, choose the anchor and the writer — and both of them
 * hear about it straight away.
 */
class SalesBookInterviewTest extends TestCase
{
    use RefreshDatabase;

    public function test_convert_and_book_goes_to_the_filled_in_booking_form(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $lead = $this->lead($sales);

        $response = $this->actingAs($sales)->post("/leads/{$lead->id}/convert", ['then' => 'interview']);

        $client = $lead->fresh()->converted_client_id;
        $this->assertNotNull($client);
        $response->assertRedirect("/interviews/create?client={$client}&lead={$lead->id}");

        $this->actingAs($sales)
            ->get("/interviews/create?client={$client}&lead={$lead->id}")
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Interviews/Form')
                ->where('preselected.client_id', (string) $client)
                ->where('preselected.subject_name', 'Meena Raghavan')
                ->where('preselected.subject_company', $lead->name)
                ->has('writers', 0));
    }

    public function test_a_plain_convert_still_goes_to_the_client(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $lead = $this->lead($sales);

        $this->actingAs($sales)
            ->post("/leads/{$lead->id}/convert")
            ->assertRedirect('/clients/'.$lead->fresh()->converted_client_id);
    }

    public function test_sales_books_an_interview_with_an_anchor_and_a_writer_and_both_are_told(): void
    {
        foreach ([Roles::SALES_EXECUTIVE, Roles::SALES_MANAGER] as $role) {
            $sales = $this->userWithRole($role);
            $anchor = $this->userWithRole(Roles::ANCHOR);
            $writer = $this->userWithRole(Roles::CONTENT);

            $this->actingAs($sales)
                ->post('/interviews', $this->booking($anchor, $writer))
                ->assertSessionHasNoErrors()
                ->assertRedirect();

            $interview = Interview::latest('id')->first();
            $this->assertSame($sales->id, $interview->scheduled_by);
            $this->assertSame($writer->id, $interview->content_owner_id);
            $this->assertSame(['anchor', 'content'], $interview->assignments()->orderBy('id')->pluck('role')->all());

            $this->assertSame(1, $anchor->unreadNotifications()->count());
            $this->assertSame(1, $writer->unreadNotifications()->count());
            $this->assertStringContainsString('You will write up', $writer->unreadNotifications()->first()->data['title']);

            // And the salesperson sees the interview they booked.
            $this->actingAs($sales)->get("/interviews/{$interview->id}")->assertOk();
        }
    }

    public function test_a_writer_is_not_assigned_to_a_social_only_interview(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $anchor = $this->userWithRole(Roles::ANCHOR);
        $writer = $this->userWithRole(Roles::CONTENT);

        $this->actingAs($sales)->post('/interviews', [
            ...$this->booking($anchor, $writer),
            'kind' => InterviewKind::MeetSocial->value,
        ])->assertSessionHasNoErrors();

        $this->assertNull(Interview::latest('id')->first()->content_owner_id);
        $this->assertSame(0, $writer->unreadNotifications()->count());
    }

    public function test_the_writer_must_be_on_the_content_team(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $anchor = $this->userWithRole(Roles::ANCHOR);

        $this->actingAs($sales)
            ->post('/interviews', $this->booking($anchor, $anchor))
            ->assertSessionHasErrors('content_owner_id');
    }

    public function test_handover_keeps_the_writer_chosen_at_booking(): void
    {
        $writer = $this->userWithRole(Roles::CONTENT);
        $interview = $this->readyInterview();
        app(HandoverService::class)->assign($interview, $writer, User::find($interview->scheduled_by), 'content');

        app(HandoverService::class)->handOver($interview->fresh(), User::find($interview->anchor_id));

        $article = Article::where('interview_id', $interview->id)->firstOrFail();
        $this->assertSame($writer->id, $article->writer_id);
        $this->assertSame(1, $interview->assignments()->where('role', 'content')->count());
        $this->assertStringContainsString('is yours to write up', $writer->unreadNotifications()->first()->data['title']);
    }

    public function test_someone_from_the_content_team_can_take_the_interview(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $interviewer = $this->userWithRole(Roles::CONTENT);
        $colleague = $this->userWithRole(Roles::CONTENT);

        $this->actingAs($sales)->post('/interviews', [
            ...$this->booking($interviewer, $interviewer),
            'content_owner_id' => null,
        ])->assertSessionHasNoErrors();

        $interview = Interview::latest('id')->first();
        $this->assertSame($interviewer->id, $interview->anchor_id);
        $this->assertSame(1, $interviewer->unreadNotifications()->count());

        // It is in their queue, and theirs to conduct — not every content member's.
        $this->actingAs($interviewer)
            ->get('/interviews/my-queue')
            ->assertOk();
        $this->assertTrue($interviewer->fresh()->can('conduct', $interview));
        $this->assertFalse($colleague->fresh()->can('conduct', $interview));
    }

    public function test_the_interviewer_list_offers_anchors_and_the_content_team(): void
    {
        $sales = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $this->userWithRole(Roles::ANCHOR, ['name' => 'Anu Anchor']);
        $this->userWithRole(Roles::CONTENT, ['name' => 'Cara Content']);
        $this->userWithRole(Roles::CREATIVE, ['name' => 'Cris Creative']);

        $this->actingAs($sales)
            ->get('/interviews/create')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('anchors', 2)
                ->where('anchors.0.name', 'Anu Anchor')
                ->where('anchors.0.team', 'anchor')
                ->where('anchors.1.team', 'content'));
    }

    public function test_the_content_team_works_their_own_leads_through_to_an_interview(): void
    {
        $content = $this->userWithRole(Roles::CONTENT);
        $other = $this->userWithRole(Roles::SALES_EXECUTIVE);
        $mine = $this->lead($content);
        $theirs = $this->lead($other);

        $this->actingAs($content)
            ->get('/leads')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('leads.data', 1)
                ->where('leads.data.0.id', $mine->id));

        $this->actingAs($content)->get("/leads/{$theirs->id}")->assertForbidden();

        $this->actingAs($content)
            ->post("/leads/{$mine->id}/convert", ['then' => 'interview'])
            ->assertRedirect("/interviews/create?client={$mine->fresh()->converted_client_id}&lead={$mine->id}");

        $this->actingAs($content)->post('/interviews', [
            ...$this->booking($content, $content),
            'client_id' => $mine->fresh()->converted_client_id,
        ])->assertSessionHasNoErrors();

        $this->assertSame($content->id, Interview::latest('id')->first()->anchor_id);
    }

    public function test_the_bell_poll_returns_the_count_and_the_newest(): void
    {
        $user = $this->userWithRole(Roles::ANCHOR);

        $this->actingAs($user)->getJson('/notifications/poll')
            ->assertOk()
            ->assertJson(['unread' => 0, 'latest' => null]);

        Notifier::send([$user], 'assigned', 'First', null, '/interviews/1');
        $this->travel(1)->seconds();
        Notifier::send([$user], 'assigned', 'Second', null, '/interviews/2');

        $this->actingAs($user)->getJson('/notifications/poll')
            ->assertOk()
            ->assertJsonPath('unread', 2)
            ->assertJsonPath('latest.title', 'Second')
            ->assertJsonPath('latest.url', '/interviews/2');
    }

    /** @return array<string, mixed> */
    private function booking(User $anchor, User $writer): array
    {
        return [
            'kind' => InterviewKind::BusinessArticle->value,
            'title' => 'A weaving business',
            'subject_name' => 'Kamala Devi',
            'anchor_id' => $anchor->id,
            'content_owner_id' => $writer->id,
            'scheduled_at' => now()->addDays(2)->format('Y-m-d H:i:s'),
            'mode' => 'google_meet',
            'meeting_url' => 'https://meet.google.com/abc-defg-hij',
            'priority' => 'normal',
        ];
    }

    private function lead(User $owner): Lead
    {
        return Lead::create([
            'code' => app(CodeGenerator::class)->next('LED'),
            'name' => 'Lead '.fake()->unique()->words(2, true),
            'contact_person' => 'Meena Raghavan',
            'phone' => '+91 '.fake()->numerify('##### #####'),
            'source' => LeadSource::Referral,
            'status' => LeadStatus::Interested,
            'owner_id' => $owner->id,
            'created_by' => $owner->id,
        ]);
    }

    private function readyInterview(): Interview
    {
        $interview = Interview::create([
            'code' => app(CodeGenerator::class)->next('INT'),
            'kind' => InterviewKind::BusinessArticle,
            'title' => 'Interview '.fake()->unique()->word(),
            'subject_name' => fake()->name(),
            'anchor_id' => $this->userWithRole(Roles::ANCHOR)->id,
            'scheduled_by' => $this->userWithRole(Roles::SALES_EXECUTIVE)->id,
            'scheduled_at' => now()->subDay(),
            'mode' => 'google_meet',
            'stage' => InterviewStage::Conducted,
            'stage_entered_at' => now(),
            'priority' => 'normal',
        ]);

        InterviewAsset::create([
            'interview_id' => $interview->id,
            'kind' => 'document',
            'path' => 'interviews/1/write-up.docx',
            'uploaded_by' => $interview->anchor_id,
        ]);

        $interview->update([
            'recording_url' => 'https://drive.google.com/file/d/x/view',
            'qa' => [['question' => 'How did you start?', 'answer' => 'With one loom.']],
        ]);

        return $interview->fresh();
    }
}
