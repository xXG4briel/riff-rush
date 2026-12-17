# Runbook: deploy to GitHub Pages

- When to use: publishing a change to https://xxg4briel.github.io/riff-rush/, or checking a deploy that failed.
- Last verified: 2026-12-17

## Prerequisites
- Push access to `main` on github.com/xXG4briel/riff-rush.
- In the repository, **Settings → Pages → Source** set to **GitHub Actions** (already done).

## Steps
1. Check the change locally:
   ```sh
   npm test
   npm run build
   ```
2. Merge the work branch into `main` and push:
   ```sh
   git checkout main
   git merge feature/<slug>
   git push origin main
   ```
3. The push runs `.github/workflows/deploy.yml`: `npm ci`, `npm test`, `npm run build`, then the upload of `dist/` to Pages.

## Verify
- The run is green in the repository's **Actions** tab (workflow "Deploy to GitHub Pages").
- https://xxg4briel.github.io/riff-rush/ shows the change after a hard refresh (Ctrl+Shift+R).
- If the run failed: open the failed step. A test or type error means fixing it locally, committing and pushing again.

## Rollback
1. Revert the commit that broke the site and push; the workflow deploys the previous state:
   ```sh
   git revert <commit>
   git push origin main
   ```
2. Never force-push `main` to roll back.
