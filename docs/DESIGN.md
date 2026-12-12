# Crumbtrail
Category: **Apps for Specialized Industries** (food manufacturing). Extras: Rovo agent, Confluence HACCP link.

## One-line pitch
A supplier changes one ingredient → Crumbtrail instantly shows every recipe, product, label and HACCP control
that is now unsafe, and blocks the packaging release until each one is re-verified.

## Problem
Undeclared allergens are among the most common causes of food recalls. The change that causes them usually starts
in one silo (procurement swaps a supplier) and never reaches the others (R&D recipes, label artwork, quality's HACCP plan)
in time. The context exists in Jira/Confluence — nobody connects it.

## Core design rules (judge-safe)
1. Core runs in **Jira only**, no AI, no API keys, no external services.
2. **Standard issue types** + labels (`ct-ingredient`, `ct-product`, ...). Our own Forge SQL graph records what each issue is.
3. Never trust the changelog alone: store a **snapshot** of each tracked issue and diff it.
4. Confluence + Rovo are **progressive enhancements** — the UI degrades cleanly if missing.
5. One click **"Load sample factory"** creates a realistic dataset in a project the judge picks.

## Data model (Forge SQL)
- `node(issue_key, kind, name, allergens JSON, status, snapshot_hash, updated_at)`
  kind ∈ supplier_spec | ingredient | recipe | product | label | haccp_control | release
- `edge(from_key, to_key, relation)`  e.g. ingredient → recipe "used_in", recipe → product, product → label
- `suspect(issue_key, cause_key, reason, created_at, cleared_by, cleared_at)`
- `event_log(id, issue_key, change, at)` — audit trail

## Engine
- Trigger `avi:jira:updated:issue` (ignoreSelf) → diff snapshot → if allergen/spec fields changed:
  - recompute **allergen roll-up** down the graph (ingredient → recipe → product)
  - compare product's computed allergens vs its label's declared allergens → **label mismatch**
  - mark all downstream nodes **suspect** with a human-readable reason
- Manual "Re-scan" + scan-on-panel-open (links/CSV imports don't fire triggers)
- Clearing a suspect = explicit "Re-verified" action by a user, logged (who/when) → audit evidence

## UI (UI Kit)
1. **Project page "Crumbtrail"**: setup / load sample factory, impact graph, list of open suspects, release readiness.
2. **Issue panel** on every tracked issue: its role, upstream/downstream chain, suspect status, "Re-verify" button.
3. **Release gate**: a release issue shows READY / BLOCKED with the blocking reasons.
4. **Evidence export**: allergen matrix + change history (CSV/printable).

## Extras
- Rovo agent "Food Safety Auditor": actions `getImpact(issueKey)`, `getAllergenMatrix(product)`, `listOpenSuspects()`,
  `explainChange(issueKey)`.
- Confluence: link a HACCP plan page; flag when a linked control is suspect.

## Demo story (video, <5 min)
1. Problem (30s) — recall stat, silos.
2. Load sample factory (20s).
3. Procurement updates "Tahini paste — Supplier B" spec: now contains sesame + may contain peanut.
4. Graph lights up: 2 recipes, 4 products, 4 labels, 1 HACCP control go suspect. Label mismatch detected.
5. Release "Packaging run #42" flips to BLOCKED with reasons.
6. QA re-verifies label + control → release turns READY. Evidence export.
7. Rovo: "Is run #42 safe to ship? What changed?" → cited answer.
8. Close: same engine generalises to any regulated product change.

## Schedule (deadline Dec 22, 12:00 PT — aim to submit Dec 21)
| Date | Work |
|---|---|
| Dec 12 | Setup, scaffold, deploy hello-world, SQL schema |
| Dec 13–14 | Sample factory loader, graph + allergen roll-up engine, trigger + snapshot diff |
| Dec 15–16 | Project page, issue panel, release gate, re-verify flow |
| Dec 17 | Evidence export, Confluence link, polish |
| Dec 18 | Rovo agent + actions |
| Dec 19 | Sharing link, clean-site install test, bug fixes |
| Dec 20 | Video recording + editing, Devpost write-up |
| Dec 21 | Buffer, submit |

