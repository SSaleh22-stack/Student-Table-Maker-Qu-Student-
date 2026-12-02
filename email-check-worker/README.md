# QU Student email check

When the app can't tell whether an email gives the student homework or a test, and the student allowed the AI check, the app sends that one email to this Cloudflare Worker. The Worker asks Claude Sonnet 5.5 (Anthropic) and sends back any tasks it found. Emails can come from Blackboard, or from university staff when they mention a quiz, homework or exam.

- The app removes links, email addresses, phone numbers and long numbers before sending. It also cuts the greeting and signature.
- The Worker stores nothing. It only passes the email to Claude and returns the answer.
- The Anthropic API key is stored only as a Worker secret. Never put it in the app or in any file in this repo.

## One-time setup

1. **Get an API key.** Sign in at [console.anthropic.com](https://console.anthropic.com), add credits, and create a key under **API keys**.
2. **Set a spend limit.** In the Console under **Limits**, set a monthly spend limit, for example $20. This is the real cap on cost: once it's reached, the check stops and the app keeps working without it. Each email costs about half a US cent.
3. **Deploy the Worker.** Run these from this folder. If PowerShell says running scripts is disabled, type `npm.cmd` and `npx.cmd` instead of `npm` and `npx`:

   ```powershell
   npm install
   npx wrangler login
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler deploy
   ```

   The deploy prints a URL like `https://qu-student-email-check.<your-name>.workers.dev`.
4. **Connect the app.** Check that this URL matches `AI_CHECK_URL` in `mobile-app/src/lib/blackboard/aiCheck.ts`. Update the constant if it doesn't, then ship a new build or update.

## Test it

```powershell
Invoke-RestMethod -Method Post -Uri https://qu-student-email-check.<your-name>.workers.dev -ContentType 'application/json; charset=utf-8' -Body '{"emails":[{"id":"t1","source":"staff","received":"2026-12-01T09:00:00Z","subject":"Quiz next Sunday","text":"Dear students, quiz 2 on chapters 3 and 4 will be next Sunday at 10:00 in class."}],"courses":[{"code":"CS211","name":"Algorithms"}]}'
```

You should get `ok: True` back, with one test task dated 2026-12-06 at 10:00.

## Limits

- Up to 5 emails per request. Each email's text is cut to 3000 characters.
- Up to 30 requests per minute from one IP address (see `wrangler.toml`).
- To read errors live, run `npx wrangler tail`.
- Unit tests: `npm test`.
