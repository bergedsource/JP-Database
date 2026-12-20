# Coding process: what is enforced, and how

Rule of thumb: if it must never break, it lives in a deny rule, a hook or CI, not in a prose instruction. "Done" means a check passes, not "Claude says it's done".

## The check (`scripts/check.sh`)
Run from the repo root: `bash scripts/check.sh` (add `--full` to also run `npm run build`).
It runs `npx tsc --noEmit`, then `npx eslint .`, and prints PASS/FAIL per step.
Exit 0 = pass, 2 = a check failed (Claude must keep working), 1 = the script itself is broken.

## Project settings (`.claude/settings.json`, committed)
Test for each rule: "can I take it back if Claude gets it wrong once? No -> deny."
- `Read(./.env)`, `.env.local`, `.env.*`: secrets must never enter the conversation.
- `git push --force` / `-f`: rewrites shared history; cannot be undone.
- `git * --hard*`: throws away uncommitted work.
- `git clean`: deletes untracked files for good.
- `git stash drop`: loses stashed work.
- `git restore`, `git checkout -- <file>`: silently discard edits.
- `gh pr merge`: merging is the owner's decision.
- Edit/Write on `tests/acceptance/**`: Claude may not rewrite the tests that judge its own work.
- `git push *` is on **ask**: every normal push needs a human yes.

`.claude/settings.local.json` is gitignored: personal overrides only.

## The Stop hook
When Claude tries to finish, the hook runs `scripts/check.sh`. If it fails (exit 2), the errors go back to Claude and it keeps working. After **three failed tries in a row** the script lets Claude stop (and tells it to report the failures instead of looping). The counter lives in `.claude/.check-failures` (gitignored) and resets on a pass.

## CI (`.github/workflows/check.yml`)
Job `check` runs on every pull request and on pushes to `master`: `npm ci`, then `bash scripts/check.sh`. It has no `if:` conditions (a skipped job counts as passed). There is no build step yet: the build may need real env vars, so it was left as a TODO until verified with placeholders.

## Limits to know about
- Deny rules match command *text*. A script Claude writes and runs could still open `.env`; deny rules are a seatbelt, not a vault.
- Cloud sessions ignore `.claude/settings.json`, so the Stop hook and denies do not apply there. CI is the safety net.

## Owner checklist (only you can do these on github.com)
- [ ] Settings > Branches: protect `master`.
  - [ ] Require a pull request before merging.
  - [ ] Require status check `check` to pass (run the workflow once first so it appears in the list).
  - [ ] Do not allow bypassing (include administrators).
- [ ] Optional: add `.github/CODEOWNERS` (e.g. `* @your-username`) and enable "Require review from Code Owners".
- [ ] Commit these files (nothing has been committed yet).
