# Contributing to open-dxp

Thanks for helping build cited DXP tooling.

## Where things go

- **Code issues/features** → PRs to this repo.
- **KB content errors** (wrong procedure, stale citation, wrong version) → PRs to [dxp-kb](https://github.com/smithdak/dxp-kb). open-dxp consumes dxp-kb releases and never forks or patches data locally.
- **New platform/version coverage requests** → dxp-kb issues first; the CLI surfaces whatever exists there.

## Development

```bash
npm ci
npm test          # vitest
npm run lint      # eslint
npm run typecheck # tsc --noEmit
npm run build     # dist/
```

CI runs lint + typecheck + tests + build on every PR. Keep PRs green and small.

## Ground rules

- Zero runtime dependencies is a goal — justify any addition in the PR description.
- Answers/search results must always carry record provenance (ID, version track, source URLs). A change that weakens citation output won't merge.
- Public copy follows the project messaging rule: sell agencies leverage, never displacement.
