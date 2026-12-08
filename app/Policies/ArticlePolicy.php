<?php

namespace App\Policies;

use App\Models\Article;
use App\Models\User;
use App\Support\Scope;
use App\Support\Workflow\ArticleStage;

/**
 * Who may read, write, review and publish an article.
 *
 * Writers may approve and publish their own work. The team decided a piece
 * should not wait on a second person: a writer can take an article from draft
 * to live on their own, and a colleague can still review it when asked. The
 * review stage stays, so the history shows each step and who took it.
 */
class ArticlePolicy
{
    /** @var list<string> */
    private const PARTICIPANTS = ['writer_id', 'reviewer_id'];

    public function viewAny(User $actor): bool
    {
        return $actor->canAny(['articles.view', 'articles.view.all']);
    }

    public function view(User $actor, Article $article): bool
    {
        if (! $this->viewAny($actor)) {
            return false;
        }

        if (Scope::seesEverything($actor, 'articles')) {
            return true;
        }

        return $this->isParticipant($actor, $article);
    }

    public function create(User $actor): bool
    {
        return $actor->can('articles.create');
    }

    /**
     * Editing the body.
     *
     * Stops once the article is published: it is live on the website at that
     * point, and a draft that quietly diverges from the published page is worse
     * than no draft at all. Corrections happen on the site.
     */
    public function update(User $actor, Article $article): bool
    {
        return $actor->can('articles.update')
            && $article->stage !== ArticleStage::Published
            && $this->view($actor, $article);
    }

    /** Sending it for review — the writer's own act. */
    public function submit(User $actor, Article $article): bool
    {
        return $this->update($actor, $article)
            && in_array($article->stage, [ArticleStage::Assigned, ArticleStage::Drafting, ArticleStage::Revisions], true);
    }

    /**
     * Approving, or sending it back with notes — the writer included. See the
     * note at the top of this class.
     */
    public function review(User $actor, Article $article): bool
    {
        return $actor->can('articles.review')
            && $article->stage === ArticleStage::InternalReview
            && $this->view($actor, $article);
    }

    /**
     * Taking an approved article back to drafting — a wrong figure spotted
     * before it goes live. Whoever may edit it may reopen it.
     */
    public function reopen(User $actor, Article $article): bool
    {
        return $article->stage === ArticleStage::Approved
            && $actor->can('articles.update')
            && $this->view($actor, $article);
    }

    public function approve(User $actor, Article $article): bool
    {
        return $actor->can('articles.approve') && $this->review($actor, $article);
    }

    /**
     * Marking it live and recording the URL.
     *
     * Only from `approved`: publishing something that never passed review would
     * make the review step optional in practice, which is the same as not
     * having one.
     */
    public function publish(User $actor, Article $article): bool
    {
        return $actor->can('articles.publish')
            && $article->stage === ArticleStage::Approved
            && $this->view($actor, $article);
    }

    public function assign(User $actor, Article $article): bool
    {
        // A published byline is a public record.
        return $actor->can('articles.assign')
            && $article->stage !== ArticleStage::Published
            && $this->view($actor, $article);
    }

    public function delete(User $actor, Article $article): bool
    {
        return $actor->can('articles.delete') && $this->view($actor, $article) && $article->deletionBlocker() === null;
    }

    public function uploadAssets(User $actor, Article $article): bool
    {
        return $actor->can('assets.upload') && $this->update($actor, $article);
    }

    public function downloadAsset(User $actor, Article $article): bool
    {
        return $this->view($actor, $article);
    }

    private function isParticipant(User $actor, Article $article): bool
    {
        foreach (self::PARTICIPANTS as $column) {
            if ($article->{$column} === $actor->getKey()) {
                return true;
            }
        }

        return false;
    }
}
