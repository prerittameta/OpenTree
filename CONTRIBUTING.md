# Contributing

Open Tree is early, and small, careful changes are welcome. For anything large, open an issue first so that the work is not wasted.

- Run `npm install`, then `npm test` and `npm run build`. Both must pass. Neither needs a network or a secret.
- Keep the access rules and the app in step. A change to who may see what goes in a new file under `supabase/migrations/` (never edit an applied one), in `src/lib/privacy.ts`, and in the tests that compare the two.
- Write colours only in `src/tokens.css`, and words in plain, sentence-case English.
- Never commit a password, a secret key, a session or a real relative's details. The made-up Sharma and Mishra families are the only data in the repository.
- To report a leak, follow [SECURITY.md](SECURITY.md), not an issue.

By contributing you agree that your work is licensed under the [AGPL-3.0-or-later](LICENSE).
