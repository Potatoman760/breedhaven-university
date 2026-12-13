# Community release checklist

Male profiles use optional listing metadata in the existing card JSON. No new D1 migration is needed for this feature. Deploy the updated Worker before publishing the game so it preserves the sire flag, including false.

1. From the repository root run `npm run typecheck` and `npm test`. From `server/` run `npm ci` and `npm run migrate:local` to rehearse on local D1.
2. Before a production release, verify the Cloudflare account, database and bucket in `wrangler.jsonc`. Check `npx wrangler d1 migrations list breedhaven-community --remote`. Review any pending SQL and take a D1 backup before applying changes. With deployment approval, run `npm run migrate` from `server/` if pending, then list again. Expect migrations through `0003_moderation.sql`. Stop on errors.
3. Check the Discord secret, administrator IDs, Images and R2 bindings, rate limits and scheduled trigger. Keep COVER_LIMIT at 1000 per month across the server. The game limits community ZIP downloads to 5 GiB.
4. With deployment approval run `npm run deploy` from `server/`. Verify an older listing still loads. Use a test listing to check a non-sire and a sire, import the ZIP, and check the profile and schedule. Toggle male characters off and on in an existing save and verify the roster changes without losing prior progress.
5. If verification fails, pause the client release. Restore a compatible Worker version if needed and retain the database and backup for investigation. Record the deployed version and migration status.
