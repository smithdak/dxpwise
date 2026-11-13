# DXPwise

Cited intelligence for digital experience teams — a CLI and web app that search and chat over the [dxp-kb](https://github.com/smithdak/dxp-kb) knowledge base: one canonical ontology of operations mapped deep into Sitecore, Optimizely, Umbraco, Contentful, and Contentstack, every claim sourced to vendor documentation at a specific version.

**Status: M2 — keyword search and a citation-enforced, tool-using agent over the full KB.**

The source currently remains at the legacy repository path [`smithdak/open-dxp`](https://github.com/smithdak/open-dxp) while the repository rename is pending. The product and CLI are DXPwise.

## Install

```bash
pnpm add --global dxpwise   # once published
```

From source:

```bash
git clone https://github.com/smithdak/open-dxp # current repository path
cd open-dxp && pnpm install --frozen-lockfile && pnpm run build
node dist/cli.js --help
```

## Quick start

```bash
# fetch the KB snapshot (pinned by default; see Data provenance)
dxpwise kb update

# keyword search, no LLM involved
dxpwise search "content migration"

# structured filters
dxpwise search platform:umbraco version:13-lts "upgrade steps"
dxpwise search family:OP-MIG platform:sitecore rate limits
dxpwise search kind:work "staffing curve"
```

Every result carries its record ID, platform **and version track**, confidence, `as_of` date, and the vendor-doc URLs the record was built from. When the KB has no answer, search says so — the KB's standing rule is _no source, no record_, so DXPwise never invents one.

## Commands

| Command                                | What it does                                                           |
| -------------------------------------- | ---------------------------------------------------------------------- |
| `dxpwise kb update [--ref <tag\|sha>]` | Fetch/refresh the KB snapshot into the local cache                     |
| `dxpwise kb status`                    | Show cached ref and record counts                                      |
| `dxpwise search <query> [filters]`     | BM25 keyword search (`platform:` `version:` `family:` `kind:` filters) |
| `dxpwise web [--port N]`               | Serve the web UI (search + cited agent Ask) + JSON API                 |
| `dxpwise ask <question>`               | Cited agent answer; every claim tagged and verified against the KB     |

Environment: `DXPWISE_KB_REF` overrides the default pinned ref · `DXPWISE_GITHUB_TOKEN` / `GITHUB_TOKEN` authenticates KB fetches · `DXPWISE_KB_PATH` points at a local dxp-kb checkout instead of the cache. Legacy `OPEN_DXP_*` names remain accepted during the rename transition.

## Hosted web application

DXPwise is a hosted workspace. The landing page is public, account creation is
free, and Search, Ask, and Settings unlock only after Clerk verifies the user's
session and the API accepts the same identity. Production fails closed when
Clerk is missing or unavailable; there is no anonymous or passphrase-backed
production workspace.

The web UI combines the review queue with saved, cited conversations. Every
search row carries its op ID, exact version track, confidence stamp, and ringed
`as_of` date; expanding a row reveals the vendor sources. Filters and query live
in the URL, so any authenticated search is a permalink within the user's
workspace. Addressable `/ask/:chatId` threads and account Settings support
OpenRouter, OpenAI, and Anthropic connections.

For engineering verification only, the app can be previewed on loopback. This
is not a supported self-hosted deployment:

```bash
pnpm run build:web   # build the SPA (web/ workspace)
pnpm run stage       # stage it for the CLI server
dxpwise web --host 127.0.0.1
```

The JSON API includes `GET /api/search`, `GET /api/status`, `GET /api/chats`,
`GET /api/chats/:id`, `POST /api/ask`, and
`/api/settings/providers` routes. Capability endpoints require a valid hosted
identity. The included container build is deployment infrastructure, not a
customer-facing local install path; supply identity, database, encryption, and
billing secrets only through the hosting platform's secret manager.

## Hosted application foundation

The hosted architecture keeps identity, durable product data, and model credentials separate:

| Boundary                   | System of record           | Responsibility                                                                                             |
| -------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Identity and organizations | Clerk                      | Sign-in, sessions, memberships, roles                                                                      |
| Product data               | Postgres via Drizzle       | Chats, messages, assessments, workspaces, generation and billing records                                   |
| Provider access            | Encrypted database records | OpenRouter OAuth plus OpenRouter, OpenAI, and Anthropic BYOK; plaintext exists only for a provider request |
| Billing                    | Stripe                     | Customers and subscriptions synchronized through verified, idempotent webhooks                             |

Development setup (loopback only):

```bash
cp .env.example .env.local
cp web/.env.example web/.env.local
pnpm install --frozen-lockfile
pnpm run db:check
pnpm run db:migrate:local
pnpm run build && pnpm run build:web && pnpm run stage
node --env-file=.env.local dist/cli.js web --host 127.0.0.1
```

### Vercel deployment

The root Vercel project builds the Vite app as static output and sends `/api/*`
requests to a Node function. The build also stages the pinned public KB snapshot,
so the search experience deploys without a secret:

```bash
pnpm install --frozen-lockfile
pnpm run build:vercel
vercel link
vercel --prod
```

Connect a claimed Clerk production application and supply its live
`CLERK_SECRET_KEY` and `VITE_CLERK_PUBLISHABLE_KEY`. Set
`DXPWISE_AUTHORIZED_PARTIES` to the canonical HTTPS origin on a domain you own
(for example, `https://app.dxpwise.com`). For local Vite-only development, use
development-tier Clerk keys. Add
`DATABASE_URL`, credential-encryption keys, and run
`pnpm run db:migrate` before enabling durable chats and per-user provider
connections. Production refuses anonymous capability access even when optional
storage or provider configuration is unavailable.

Generate each credential-encryption value with `openssl rand -base64 32` and save it directly in a secret manager or ignored `.env.local`; never commit the output. Vite loads `web/.env.local`, while standalone Node and Drizzle commands need the environment supplied explicitly. Production should use deployment-platform secrets and run `pnpm run db:migrate` with `DATABASE_URL` already present.

When `DATABASE_URL` is set and `DXPWISE_KB_PATH` is not, the server and `dxpwise ask` load KB records from the `kb_records` table instead of the filesystem. The seed script replaces the table in one transaction with the records that the filesystem loader accepts from `kb-data/`. Run it after each migration that changes `kb_records` and after each KB snapshot change, with `DATABASE_URL` or `DATABASE_URL_UNPOOLED` present:

```bash
pnpm run build
node scripts/stage-kb.mjs      # copy the pinned KB snapshot to kb-data/
node scripts/verify-seed.mjs   # dry run: row counts and rejected files, no database connection
pnpm run db:migrate
node scripts/seed-kb.mjs
```

The server refuses to start in this mode when a row has no `raw` record or no `bare_id`, because `get_op` could not return that record.

The rollout is intentionally staged:

1. The cited CLI remains a separate developer tool; the web product requires a hosted account.
2. Clerk verification, personal/organization workspaces, encrypted multi-provider connections, durable provider/model defaults, and saved cited chats are wired through the API and UI with cross-user isolation coverage.
3. Team administration, assessment workflows, Stripe checkout/webhooks, entitlements, and operational rate limiting remain later product surfaces; placeholder variables do not make those features production-active.

## Ask (the agent)

```bash
export ANTHROPIC_API_KEY=sk-ant-…   # or OPENAI_API_KEY, or DXPWISE_BASE_URL for any OpenAI-compatible endpoint
dxpwise ask "How do I migrate content into XM Cloud?"
```

The agent answers **only** from KB records via three tools (`search_ops`, `get_op`, `list_platforms`). Every factual claim carries an inline `[OP-XXX-nnn]` marker; the Sources block is built mechanically from the cited records, so vendor URLs always come from the KB — never generated. When nothing covers the question, it says so. `--json` emits structured output (`answer`, `covered`, `citations`, `sources`).

Config: `DXPWISE_PROVIDER` (anthropic|openai) · `DXPWISE_MODEL` (default `claude-sonnet-4-5` / `gpt-4o`) · `DXPWISE_BASE_URL` for OpenAI-compatible endpoints (Ollama, vLLM, OpenRouter). Their legacy `OPEN_DXP_*` aliases remain accepted.

Without `DATABASE_URL`, the web **Ask** tab uses the same server-managed provider as the CLI and says so honestly when none is configured. With durable storage enabled, each signed-in user can connect OpenRouter, OpenAI, and Anthropic in Settings. Credentials are validated and AES-256-GCM encrypted server-side, never returned after connection, and decrypted only for that user's selected provider request. Provider and model defaults persist in Postgres; Ask can override both per request. Model choices are loaded from the account's live provider catalog, with manual IDs supported for new releases and fine-tunes. OpenRouter catalogs are restricted to tool-capable text models because the cited agent depends on function calls.

## Why citations are the product

DXP documentation differs per vendor, per product, per version — and most AI tools blend it all into confident soup. DXPwise inherits three invariants from dxp-kb and enforces them mechanically:

1. **No source, no answer.** Claims trace to records; records cite real vendor docs.
2. **Never blend versions.** Every hit states its exact track (`umbraco/13-lts`, not "Umbraco").
3. **Honest gaps.** Missing coverage is reported as missing.

For agencies this is delivery leverage: your team stops re-solving the same migration questions per engagement. It is not a replacement for anyone's job.

## Data provenance

DXPwise ships no KB data. The snapshot is downloaded from [`smithdak/dxp-kb`](https://github.com/smithdak/dxp-kb) at a pinned ref (currently commit `3452acb`) into `~/.cache/dxpwise/kb/`. If that directory does not yet exist but `~/.cache/open-dxp/` does, DXPwise continues using the legacy cache so the rename does not discard a working snapshot. Until the KB repo is public, fetching requires a GitHub token with read access. `--ref` pins any tag or SHA for reproducible sessions.

## Roadmap

- **M1** ✅ scaffold, KB loader/validator, BM25 index, `kb update`, `search`
- **M1.5** ✅ web interface: review-queue search UI (`dxpwise web`), JSON API, container
- **M2** ✅ tool-using agent (`ask`, web Ask tab) with citation verification — sources built from KB records, never the model
- **M3** eval harness: gold-record-derived Q&A cases, ≥90% citation fidelity before publish
- **M4** npm publish 0.1.0

## Contributing

Code PRs welcome here. Data corrections belong in [dxp-kb](https://github.com/smithdak/dxp-kb) via PR — single-sourced provenance means DXPwise never forks content. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)
