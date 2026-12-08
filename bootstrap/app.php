<?php

use App\Http\Middleware\EnsureUserIsActive;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\RequireTwoFactor;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;
use Illuminate\Http\Request;
use Illuminate\Session\Middleware\AuthenticateSession;
use Inertia\Inertia;
use Spatie\Permission\Middleware\PermissionMiddleware;
use Spatie\Permission\Middleware\RoleMiddleware;
use Spatie\Permission\Middleware\RoleOrPermissionMiddleware;
use Symfony\Component\HttpFoundation\Response;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [
            // Signs a session out when its account's password changes
            // elsewhere. Without it, "other devices have been signed out"
            // after a password change was not true.
            AuthenticateSession::class,
            HandleInertiaRequests::class,
            AddLinkHeadersForPreloadedAssets::class,
        ]);

        $middleware->alias([
            // Applied alongside `auth` on every authenticated route.
            'active' => EnsureUserIsActive::class,

            // Sits between the password and everything else. Deliberately not
            // applied to the two-factor routes themselves, or the redirect it
            // issues would loop.
            '2fa' => RequireTwoFactor::class,

            // spatie/laravel-permission. Registered by hand because the package
            // stopped auto-aliasing in v6 and every route in this app leans on
            // `permission:`.
            'role' => RoleMiddleware::class,
            'permission' => PermissionMiddleware::class,
            'role_or_permission' => RoleOrPermissionMiddleware::class,
        ]);

        // The login form is the only place a token can expire in normal use —
        // leaving a tab open overnight. Excluding it turns a dead-end 419 into
        // an ordinary "those credentials did not match".
        $middleware->validateCsrfTokens(except: []);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        /*
         | Render 403 and 404 (and, live, 500 and 503) as our own full-screen
         | page rather than Laravel's bare templates, so somebody who follows a
         | stale link still has a way back.
         */
        $exceptions->respond(function (Response $response, Throwable $exception, Request $request) {
            // A CSRF token that died in a background tab: bounce back to the
            // form, input kept, with a message — instead of the 419 page and a
            // lost form. Checked first: the error-page branch below would
            // otherwise swallow it, which is why this never used to run.
            if ($response->getStatusCode() === 419) {
                return back()
                    ->withInput($request->except(['password', 'password_confirmation', 'current_password', '_token']))
                    ->with('error', 'That page expired. Please try again.');
            }

            /*
             | Full page loads too — a mistyped address or a stale link opened
             | in a new tab — not only clicks inside the app. JSON callers
             | (the bell's poll, axios) keep the plain response. Locally the
             | 500 keeps Laravel's debug page; 403 and 404 use ours, so the
             | page can be seen while working on it.
             */
            $status = $response->getStatusCode();

            // The proposal link a business was sent: an expired or withdrawn
            // one gets a page written for them, not the staff error page with
            // its talk of roles and its sign-in button.
            if ($request->routeIs('proposals.shared') && in_array($status, [403, 404], true)) {
                return response()->view('proposals.unavailable', ['expired' => $status === 403], $status);
            }

            $ours = app()->environment('local') ? [403, 404] : [403, 404, 500, 503];

            if (! in_array($status, $ours, true) || $request->expectsJson()) {
                return $response;
            }

            try {
                // A record that does not exist fails before the Inertia
                // middleware runs, so its shared props (who is signed in, what
                // they may open) are missing. Without them a signed-in person
                // was shown "Sign in" and no way back into the app.
                if ($request->hasSession() && $request->session()->isStarted()) {
                    Inertia::share(app(HandleInertiaRequests::class)->share($request));
                }

                return Inertia::render('Errors/Status', ['status' => $status])
                    ->toResponse($request)
                    ->setStatusCode($status);
            } catch (Throwable) {
                // The page itself failed — the build missing mid-deploy, say.
                // Laravel's own plain page is better than a blank one.
                return $response;
            }
        });
    })->create();
