# open-dxp

Cited answers for digital experience platform (DXP) work — a CLI that searches and (soon) chats over the [dxp-kb](https://github.com/smithdak/dxp-kb) knowledge base: one canonical ontology of operations mapped deep into Sitecore, Optimizely, Umbraco, Contentful, and Contentstack, every claim sourced to vendor documentation at a specific version.

**Status: M1 — keyword search over the full KB.** The tool-using agent (`open-dxp ask`) lands in M2; see the [roadmap](#roadmap).

## Install

```bash
npm install -g open-dxp   # once published
```

From source:

```bash
git clone https://github.com/smithdak/open-dxp
cd open-dxp && npm ci && npm run build
node dist/cli.js --help
```

## Quick start

```bash
# fetch the KB snapshot (pinned by default; see Data provenance)
open-dxp kb update

# keyword search, no LLM involved
open-dxp search "content migration"

# structured filters
open-dxp search platform:umbraco version:13-lts "upgrade steps"
open-dxp search family:OP-MIG platform:sitecore rate limits
open-dxp search kind:work "staffing curve"
```

Every result carries its record ID, platform **and version track**, confidence, `as_of` date, and the vendor-doc URLs the record was built from. When the KB has no answer, search says so — the KB's standing rule is _no source, no record_, so open-dxp never invents one.

## Commands

| Command                                 | What it does                                                           |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `open-dxp kb update [--ref <tag\|sha>]` | Fetch/refresh the KB snapshot into the local cache                     |
| `open-dxp kb status`                    | Show cached ref and record counts                                      |
| `open-dxp search <query> [filters]`     | BM25 keyword search (`platform:` `version:` `family:` `kind:` filters) |
| `open-dxp web [--port N]`               | Serve the web UI (search + cited agent Ask) + JSON API                 |
| `open-dxp ask <question>`               | Cited agent answer; every claim tagged and verified against the KB     |

Environment: `OPEN_DXP_KB_REF` overrides the default pinned ref · `OPEN_DXP_GITHUB_TOKEN` / `GITHUB_TOKEN` authenticates KB fetches · `OPEN_DXP_KB_PATH` points at a local dxp-kb checkout instead of the cache.

## Web interface

```bash
npm run build:web   # build the SPA (web/ workspace)
npm run stage       # stage it for the CLI server
open-dxp web        # http://localhost:8930
```

The web UI is a review queue, not a chat box: every row carries its op ID, exact version track, confidence stamp, and ringed `as_of` date; expanding a row reveals the vendor sources. Filters and query live in the URL, so any search is a permalink. Keyboard-first: `/` searches, `j`/`k` move, `Enter` expands. The JSON API: `GET /api/search?q=&platform=&version=&family=&kind=&limit=`, `GET /api/status`.

`/` serves a public landing page; the queue lives at `/search` and `/ask`. Set `OPEN_DXP_WEB_PASSWORD` to gate the queue with a passphrase: feature APIs then require the HMAC-signed session cookie issued by `POST /api/auth/login` (7-day expiry, in-memory lockout after 5 failed attempts per IP). Unset, the queue is open — the intended mode for local use.

For a hosted demo, build the included `Dockerfile` — it bakes a KB snapshot at image build time (needs `GITHUB_TOKEN` with read access to dxp-kb until that repo goes public).

## Ask (the agent)

```bash
export ANTHROPIC_API_KEY=sk-ant-…   # or OPENAI_API_KEY, or OPEN_DXP_BASE_URL for any OpenAI-compatible endpoint
open-dxp ask "How do I migrate content into XM Cloud?"
```

The agent answers **only** from KB records via three tools (`search_ops`, `get_op`, `list_platforms`). Every factual claim carries an inline `[OP-XXX-nnn]` marker; the Sources block is built mechanically from the cited records, so vendor URLs always come from the KB — never generated. When nothing covers the question, it says so. `--json` emits structured output (`answer`, `covered`, `citations`, `sources`).

Config: `OPEN_DXP_PROVIDER` (anthropic|openai) · `OPEN_DXP_MODEL` (default `claude-sonnet-4-5` / `gpt-4o`) · `OPEN_DXP_BASE_URL` for OpenAI-compatible endpoints (Ollama, vLLM, OpenRouter).

The web **Ask** tab uses the same agent when the server is started with a provider key; without one it says so honestly.

## Why citations are the product

DXP documentation differs per vendor, per product, per version — and most AI tools blend it all into confident soup. open-dxp inherits three invariants from dxp-kb and enforces them mechanically:

1. **No source, no answer.** Claims trace to records; records cite real vendor docs.
2. **Never blend versions.** Every hit states its exact track (`umbraco/13-lts`, not "Umbraco").
3. **Honest gaps.** Missing coverage is reported as missing.

For agencies this is delivery leverage: your team stops re-solving the same migration questions per engagement. It is not a replacement for anyone's job.

## Data provenance

open-dxp ships no data. The KB snapshot is downloaded from [`smithdak/dxp-kb`](https://github.com/smithdak/dxp-kb) at a pinned ref (currently commit `3452acb`) into `~/.cache/open-dxp/kb/`. Until that repo is public, fetching requires a GitHub token with read access. `--ref` pins any tag or SHA for reproducible sessions.

## Roadmap

- **M1** ✅ scaffold, KB loader/validator, BM25 index, `kb update`, `search`
- **M1.5** ✅ web interface: review-queue search UI (`open-dxp web`), JSON API, container
- **M2** ✅ tool-using agent (`ask`, web Ask tab) with citation verification — sources built from KB records, never the model
- **M3** eval harness: gold-record-derived Q&A cases, ≥90% citation fidelity before publish
- **M4** npm publish 0.1.0

## Contributing

Code PRs welcome here. Data corrections belong in [dxp-kb](https://github.com/smithdak/dxp-kb) via PR — single-sourced provenance means open-dxp never forks content. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)
