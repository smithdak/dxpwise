# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

TanStack SPA (React + TanStack Router + TanStack Query, Vite build) — user-selected ("tanstack probably has everything we need"). The SPA talks to the Node API (`dxpwise web` serving `/api/search`, `/api/status` over the cached KB snapshot); one Node process serves both static build and API in deployment.

## Users

Primary: agency engineers and tech leads planning or executing DXP migrations, upgrades, and implementations — mid-engagement, needing an authoritative, citable answer to a version-specific platform question right now. Secondary: enterprise teams evaluating platforms; developers answering "how does X work on Y at version Z" without wading vendor docs.

## Product Purpose

DXPwise answers digital-experience-platform questions using only the dxp-kb knowledge base — every claim carries its receipts: record ID (`OP-XXX-nnn`), exact version track, confidence, `as_of` date, vendor source URLs. Success: a practitioner trusts and verifies an answer faster than scattered vendor-doc searching, and can put the citation in front of a client.

## Positioning

The only DXP assistant whose every statement traces to a pinned version track of hand-audited, citation-enforced knowledge records — and which refuses honestly when coverage is missing. Generic LLM chat cannot truthfully copy the provenance discipline.

## Operating Context

Used in editors/terminals today; this web surface is the hosted public demo. The KB snapshot is fetched pinned from smithdak/dxp-kb (currently private → token-gated; a hosted demo bakes or mounts a snapshot). Record vocabulary users see: confidence high/medium/low, fidelity, `as_of`, version tracks like `umbraco/13-lts`.

## Capabilities and Constraints

- Current surface: keyword search with structured filters (`platform:` `version:` `family:` `kind:`), citation-forward results, honest empty states, and a citation-enforced Ask agent.
- Product direction: durable accounts, saved conversations, assessments, team workspaces, and billing, with provider credentials owned by the user or team.
- Standing rules become product features: no source, no answer; never blend versions; honest gaps stated. These bind all copy.
- Messaging rule binding: sell agencies leverage, never displacement.
- Keep the citation and retrieval core dependency-light; the web app lives in its own workspace.

## Brand Commitments

Name: DXPwise. Descriptor: cited intelligence for digital experience teams. Citation markers (`OP-MIG-004`) are identity-bearing and always rendered exactly. Apache-2.0. Voice: precise, calm, evidence-first; leverage-not-displacement in every line of copy.

## Evidence on Hand

698 real KB records (617 ops, 81 agency records) with real vendor URLs across sitecore/xm-cloud, sitecore/xp-10.x, optimizely/cms-12, umbraco/13-lts (+ assessment-minimum tracks). Real search output format from the CLI. No testimonials, benchmarks, customer logos, or pricing — never fabricate any.

## Product Principles

1. Provenance is the product — every surface shows where knowledge comes from.
2. Honest gaps beat confident soup.
3. Version precision is always visible; never just "Sitecore".
4. Calm operational clarity; expression never obscures the task.
5. Leverage, never displacement, in every word of copy.

## Accessibility & Inclusion

Keyboard-first search flow; WCAG AA contrast on all text; results must remain fully readable as plain text; focus visible everywhere.

## Open Decisions

Deployment target remains undecided — ship a container-ready artifact; actual hosting needs the owner's platform account. Custom domain undecided. Authentication and durable storage are moving to Clerk plus Postgres; provider access remains BYOK-first.
