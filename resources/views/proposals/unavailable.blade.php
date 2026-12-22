{{--
  | What a business sees when the proposal link they were sent no longer
  | works — it expired, or the proposal was withdrawn.
  |
  | Never the staff error page: that one talks about roles and administrators
  | and offers a sign-in, none of which means anything to the person holding
  | the link. Standalone like the proposal itself, so it renders even when the
  | app's own assets are mid-deploy.
--}}
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>Link no longer available · Take Care Connect</title>
    <style>
        @font-face { font-family: 'Inter'; font-weight: 400; src: url('/fonts/inter/inter-latin-400-normal.woff2') format('woff2'); }
        @font-face { font-family: 'Inter'; font-weight: 600; src: url('/fonts/inter/inter-latin-600-normal.woff2') format('woff2'); }
        * { box-sizing: border-box; }
        body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #f5f7fa; color: #0e121b; font: 15px/1.6 Inter, system-ui, sans-serif; padding: 24px; }
        .card { max-width: 480px; width: 100%; background: #fff; border: 1px solid #e1e4ea; border-radius: 16px; padding: 40px 32px; text-align: center; }
        img { width: 56px; height: 56px; }
        h1 { font-size: 20px; font-weight: 600; margin: 20px 0 8px; letter-spacing: -0.01em; }
        p { color: #525866; margin: 0; }
        .small { margin-top: 24px; font-size: 12px; }
    </style>
</head>
<body>
    <main class="card">
        <img src="/img/logo.webp" alt="Take Care Connect">
        <h1>{{ $expired ? 'This link has expired' : 'This proposal is no longer available' }}</h1>
        <p>
            {{ $expired
                ? 'Proposal links stay open for a limited time. Ask your contact at Take Care Connect and they will send you a fresh one.'
                : 'It may have been replaced by a newer version. Ask your contact at Take Care Connect for the latest one.' }}
        </p>
        <p class="small">Take Care Connect</p>
    </main>
</body>
</html>
