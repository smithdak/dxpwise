# Contributing to DXPwise

Thanks for helping build cited DXP tooling.

## Where things go

- **Code issues/features** → PRs to this repo.
- **KB content errors** (wrong procedure, stale citation, wrong version) → PRs to [dxp-kb](https://github.com/smithdak/dxp-kb). DXPwise consumes dxp-kb releases and never forks or patches data locally.
- **New platform/version coverage requests** → dxp-kb issues first; the CLI surfaces whatever exists there.

## Development

```bash
pnpm install --frozen-lockfile
pnpm test          # vitest
pnpm exec playwright install --with-deps chromium # first browser-test setup
pnpm run test:e2e  # isolated Chromium flow on ports 15180/18931
pnpm run lint      # eslint
pnpm run typecheck # tsc --noEmit
pnpm run build     # dist/
```

On locked-down Linux hosts where Playwright cannot install apt packages, point
`DXPWISE_PLAYWRIGHT_LIBRARY_PATH` at a directory containing the required Chromium shared
libraries. The local Codex workspace also auto-detects `~/.cache/dxpwise-playwright-libs`.

CI runs lint + typecheck + tests + build on every PR. Keep PRs green and small.

## Ground rules

- Keep runtime dependencies deliberate — justify any addition in the PR description.
- Answers/search results must always carry record provenance (ID, version track, source URLs). A change that weakens citation output won't merge.
- Public copy follows the project messaging rule: sell agencies leverage, never displacement.
