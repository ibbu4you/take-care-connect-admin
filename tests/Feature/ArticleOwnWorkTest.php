<?php

namespace Tests\Feature;

use App\Models\Article;
use App\Models\ArticleAsset;
use App\Support\Roles;
use App\Support\Workflow\ArticleStage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The content team's own pieces: start an article with no interview behind
 * it, take one off a colleague, and move it from draft to live by themselves.
 */
class ArticleOwnWorkTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_writer_starts_an_article_of_their_own(): void
    {
        $writer = $this->userWithRole(Roles::CONTENT);

        $response = $this->actingAs($writer)->post('/articles', [
            'title' => 'The last bell-metal casters',
            'target_type' => 'post',
        ]);

        $article = Article::latest('id')->firstOrFail();
        $response->assertRedirect("/articles/{$article->id}");

        $this->assertNull($article->interview_id);
        $this->assertSame($writer->id, $article->writer_id);
        $this->assertSame(ArticleStage::Assigned, $article->stage);
        $this->assertNotNull($article->due_on);
    }

    public function test_it_can_be_given_to_a_colleague_who_is_told(): void
    {
        $writer = $this->userWithRole(Roles::CONTENT);
        $colleague = $this->userWithRole(Roles::CONTENT);

        $this->actingAs($writer)->post('/articles', [
            'title' => 'Handloom weekly',
            'target_type' => 'post',
            'writer_id' => $colleague->id,
        ])->assertSessionHasNoErrors();

        $this->assertSame($colleague->id, Article::latest('id')->first()->writer_id);
        $this->assertSame(1, $colleague->unreadNotifications()->count());
    }

    public function test_a_title_is_required_and_nobody_outside_content_can_start_one(): void
    {
        $this->actingAs($this->userWithRole(Roles::CONTENT))
            ->post('/articles', ['title' => '', 'target_type' => 'post'])
            ->assertSessionHasErrors('title');

        foreach ([Roles::ANCHOR, Roles::SALES_EXECUTIVE, Roles::CREATIVE] as $role) {
            $this->actingAs($this->userWithRole($role))
                ->post('/articles', ['title' => 'Nope', 'target_type' => 'post'])
                ->assertForbidden();
        }

        $this->assertSame(0, Article::count());
    }

    public function test_one_writer_takes_their_own_piece_from_draft_to_live(): void
    {
        $writer = $this->userWithRole(Roles::CONTENT);
        $this->actingAs($writer)->post('/articles', ['title' => 'Solo piece', 'target_type' => 'post']);
        $article = Article::latest('id')->firstOrFail();

        ArticleAsset::create([
            'article_id' => $article->id,
            'kind' => 'document',
            'path' => "articles/{$article->id}/draft.docx",
            'uploaded_by' => $writer->id,
        ]);

        $this->actingAs($writer)->post("/articles/{$article->id}/submit")->assertSessionHasNoErrors();
        $this->actingAs($writer)->post("/articles/{$article->id}/approve")->assertRedirect();

        // Spotted a mistake: back to drafting, then through again.
        $this->actingAs($writer)->post("/articles/{$article->id}/reopen")->assertRedirect();
        $this->assertSame(ArticleStage::Drafting, $article->fresh()->stage);

        $this->actingAs($writer)->post("/articles/{$article->id}/submit");
        $this->actingAs($writer)->post("/articles/{$article->id}/approve");
        $this->actingAs($writer)
            ->post("/articles/{$article->id}/publish", ['published_url' => 'https://takecareconnect.com/blog/solo-piece'])
            ->assertSessionHasNoErrors();

        $this->assertSame(ArticleStage::Published, $article->fresh()->stage);
    }

    public function test_a_writer_can_take_a_colleagues_article(): void
    {
        $owner = $this->userWithRole(Roles::CONTENT);
        $taker = $this->userWithRole(Roles::CONTENT);
        $this->actingAs($owner)->post('/articles', ['title' => 'Up for grabs', 'target_type' => 'post']);
        $article = Article::latest('id')->firstOrFail();

        $this->actingAs($taker)
            ->get("/articles/{$article->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page->where('can.take', true));

        $this->actingAs($taker)
            ->post("/articles/{$article->id}/assign", ['writer_id' => $taker->id])
            ->assertSessionHasNoErrors();

        $this->assertSame($taker->id, $article->fresh()->writer_id);

        $this->actingAs($taker)
            ->get("/articles/{$article->id}")
            ->assertInertia(fn (AssertableInertia $page) => $page->where('can.take', false));
    }
}
