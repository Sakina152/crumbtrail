# Crumbtrail: design notes

Category: **Apps for Specialized Industries** (food manufacturing).

## One-line pitch
A supplier changes one ingredient, and Crumbtrail shows every recipe, product, label and HACCP control that is now
affected, and blocks the packaging run until each one is re-verified.

## Problem
Undeclared allergens are among the most common causes of food recalls. The change that causes them usually starts in
one team (procurement accepts a new supplier spec) and never reaches the others (R&D recipes, label artwork, Quality's
HACCP plan) in time. The information exists; nobody connects it.

## Design rules
1. **Jira only, judge-safe.** The core needs no AI, no API keys and no external services. Rovo and MCP are extras on top.
2. **Ordinary Jira data.** Items are standard work items tagged with labels (`ct-ingredient`, `ct-recipe`,
   `ct-product`, `ct-label`, `ct-haccp`, `ct-release`). Allergens are labels: `contains-<allergen>` and
   `may-contain-<allergen>` for the nine major US allergens. "Feeds into" relationships are issue links.
3. **Never trust the changelog alone.** Each tracked item's declared allergens are stored as a snapshot and diffed,
   so missed or duplicate events can't corrupt the state.
4. **People sign off, not tickets.** Only an explicit re-verification clears a flag. Jira status changes never do.
5. **One click to try it.** *Load sample factory* creates a realistic plant ("Sunrise Foods", 32 work items) in the
   space the user chooses.

## Data model (Forge KVS)
One state document per Jira space (`crumbtrail:state:<SPACE>`), plus an index of spaces:
- `nodes`: issue key → kind (ingredient, recipe, product, label, haccp, release), name and declared allergens
  (for ingredients and labels)
- `edges`: `[from, to]` pairs meaning "from feeds into to"
- `suspects`: issue key → reasons (cause, explanation) and since when
- `verifications`: issue key → sign-off history (who, when, note)
- `log`: audit trail of changes, alerts and sign-offs (capped)

## Engine (`app/src/lib/engine.js`)
Pure functions, unit-tested on the sample scenario:
- **Allergen roll-up:** a memoised walk from ingredients through recipes to products.
- **Change propagation:** when an ingredient's declared allergens change, every downstream item whose effective
  allergens change is marked *suspect*, with a reason specific to its kind ("this recipe now contains sesame via...").
- **Label gaps:** for each label, compare what its product requires with what it declares → missing "contains",
  missing "may contain", over-declared. Missing declarations are critical.
- **Release gates:** a packaging run's scope is its products, their whole upstream chain, their labels and the HACCP
  controls of the recipes involved. Any open suspect or label gap in scope blocks the run. Because HACCP controls are
  shared by every recipe on a line, this catches **cross-contact**.
- **Re-verify:** clears a suspect and records the sign-off. It is refused while a label still has a gap.
- **What if?:** runs the same propagation on a deep copy of the state and reports runs that would stop, labels to
  update and items to re-verify, without writing anything.

## Event processing
- Trigger on `avi:jira:updated:issue` with `ignoreSelf`, so Crumbtrail's own label writes don't loop.
- Only tracked ingredients and labels are processed; the change is applied only if the snapshot differs.
- *Re-scan Jira* reconciles every tracked item (CSV imports and some bulk operations don't fire triggers), and the
  issue panel scans the item when it opens.
- New suspects get a `ct-suspect` label and an explanatory comment in Jira; verified items lose the label.

## User interface
1. **Project page** (`jira:projectPage`, Custom UI, React + Vite): Overview with release gates, Impact flow (SVG,
   five columns, click to light up a trail), What if?, Alerts, Allergen matrix, Activity, Guided demo. A details
   drawer lets people fix labels and sign off without leaving the page. Supports Jira light and dark themes.
2. **Issue panel** (`jira:issuePanel`, UI Kit): the item's role, allergens, label check, upstream and downstream
   items, re-verify with a note, sign-off history, and tracking controls for people's own data.
3. **Release evidence:** a ready packaging run can post an audit table of its verified items as a Jira comment.

## AI extras
- **Food Safety Auditor** Rovo agent with five read-only actions: release status, item trail, open alerts, allergen
  matrix, simulate change.
- **MCP server:** the same five actions are exposed through `rovo:mcp`, so external MCP clients can query Crumbtrail
  with OAuth and the user's own Jira permissions.

## Security
- Writes from the UI check BROWSE_PROJECTS and EDIT_ISSUES for the user before acting.
- Sample work items are created as the user.
- Rovo and MCP actions are read-only and only answer for spaces the asking user can browse.
- Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `storage:app`.

## Possible next steps
- Link HACCP plans and supplier specifications in Confluence.
- Region-specific allergen lists (EU 14, UK, Canada) and per-market labels.
- Batch and lot traceability for narrower recalls.
- The engine is industry-agnostic: cosmetics ingredients, medical device components and automotive parts follow the
  same change-propagation pattern.
