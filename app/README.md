# Crumbtrail

**Every recall leaves a crumbtrail. Crumbtrail follows it before it ships.**

Crumbtrail is a Forge app for Jira, built for food manufacturers. A supplier changes one ingredient, and Crumbtrail
traces the change through every recipe, product (SKU), label artwork, HACCP allergen-changeover control and
packaging run. It flags everything that now needs review, catches labels that no longer declare what the product
contains, and blocks the packaging run until each item has been re-verified.

Category: **Apps for Specialized Industries** (food manufacturing).

---

## Setup for judges (about 2 minutes)

There is nothing to configure: no API keys, no external services. All data stays in your Jira site.

1. **Install** the app with the installation link (Jira).
2. Open any **Jira space** (company- or team-managed). Open the **Crumbtrail** tab in the space's top navigation.
   If you don't see it, click **+** at the end of the tabs and add *Crumbtrail*.
3. Click **Load sample factory**. Crumbtrail creates ~32 ordinary Jira work items for "Sunrise Foods", a
   fictional dips and bakery plant, and links them. All three packaging runs start **READY TO SHIP**.
   *Tip: use an empty or test space; the sample items are real work items.*

### Try the scenario

4. In the left sidebar, open **Guided demo** and click **Apply supplier change**. *Atlas Spice Co.* reformulated its harissa blend:
   it now contains **sesame** and **may contain peanut**.
   - **Overview:** the status turns red. All three packaging runs are now **BLOCKED**, and each release gate card lists its reasons. Run #44 doesn't use
     harissa at all, but it shares Line 2, so its allergen changeover control must be re-validated.
   - **Impact flow:** click *Harissa spice blend* to light up its crumbtrail across all five stages. Click any item to open its details drawer.
   - **Allergen matrix:** red *Undeclared* cells are labels that no longer match their product (recall risk).
   - Every affected Jira work item also gets a `ct-suspect` label and an explanatory comment. Try the JQL
     `labels = ct-suspect`.
5. **Do it the real way:** open the harissa ingredient work item and edit its labels by hand, e.g. remove
   `contains-sesame` or add `contains-peanut`. Crumbtrail's Jira trigger processes the change within seconds,
   and the Crumbtrail tab refreshes by itself.
6. **Resolve it:** on **Overview → Release gates**, click **Fix label** next to a blocker. In the drawer, click
   **Add missing declarations** (the artwork update), then **Re-verify & sign off**. Re-verify the remaining items
   (**Review** buttons) until the run turns **READY**, then click **Post release evidence to Jira** to post an audit
   table on the packaging run. The same actions are in the **Crumbtrail** panel on every work item (the button
   under the work item's title).
7. **Replay any time:** *Guided demo → Reset demo* puts everything back to green.

### Rovo agent (optional; requires Rovo on the site)

Open **Rovo Chat** and choose the **Food Safety Auditor** agent. Try:
- *Is packaging run 42 safe to ship?*
- *What needs re-verification right now?*
- *What would happen if the harissa spice blend added peanut?* (a what-if simulation; it changes nothing)
- *Which products contain sesame, and do their labels declare it?*

The agent's five actions are standard `rovo:action` modules, so other agents can reuse them.

### MCP server (optional)

The same five read-only actions are exposed as MCP tools through the `rovo:mcp` module, so AI tools outside Jira can use them.

1. A site admin turns the tools on: **admin.atlassian.com → Apps → Sites → your site → Connected apps → Crumbtrail → Tools**.
2. In any MCP client, add the server `https://mcp.atlassian.com/forge/68676e6b-3224-478d-8a62-9fccd578c6bb`. For example, claude.ai → **Settings → Connectors → Add custom connector**.
3. Sign in with Atlassian, pick your site and approve. Then ask: *"Using Crumbtrail, is packaging run 42 safe to ship?"*

Every call runs with the signed-in user's Jira permissions.

---

## Using it with your own data

Allergens are plain Jira labels: `contains-<allergen>` and `may-contain-<allergen>`, using the nine major
allergens (milk, egg, fish, shellfish, tree-nuts, peanut, wheat, soy, sesame).
Open any work item, open the **Crumbtrail** panel, choose what the item is (ingredient, recipe, product, label
artwork, HACCP control or packaging run) and connect it to items upstream or downstream.

## How it works

| Piece | Forge feature |
|---|---|
| Space page: overview and release gates, impact flow, what-if, alerts, matrix, activity, guided demo | `jira:projectPage` (Custom UI, React) |
| Panel on every work item: trail, alerts, fix and sign-off actions | `jira:issuePanel` (UI Kit) |
| Reacts to label edits made anywhere in Jira | `trigger` on `avi:jira:updated:issue` (ignores its own edits) |
| Trace graph, alerts, sign-off history, audit log | Forge KVS (`storage:app`) |
| Food Safety Auditor agent with 5 reusable actions | `rovo:agent`, `action` |
| The same actions as MCP tools for outside AI clients | `rovo:mcp` |

- The **engine** (`src/lib/engine.js`) rolls allergens from ingredients to recipes to products, propagates
  "suspect" status downstream with a reason for each item, compares each product with its label, and computes
  each packaging run's gate (products, their whole upstream chain, labels and shared HACCP lines).
- Processing is **idempotent**: Crumbtrail compares each item with a stored snapshot instead of relying on the
  changelog, so a missed or duplicate event never corrupts the state. **Re-scan Jira** reconciles everything,
  e.g. after a CSV import, which doesn't fire triggers.
- **Security:** UI-driven writes check that the user can browse and edit the space. Work items are created as
  the user. Rovo actions only answer for spaces the asking user can browse, and they are read-only.

## Development

```bash
npm install
# Build the Custom UI project page (required before every deploy)
(cd static/dashboard && npm install && npm run build)
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
```
