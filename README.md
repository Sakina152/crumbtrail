# Crumbtrail

**Every recall leaves a crumbtrail.** Crumbtrail is an Atlassian Forge app for Jira that traces one supplier
ingredient change through every recipe, product, label artwork, HACCP control and packaging run, and blocks the
line until every affected item is re-verified.

Built for **Atlassian Codegeist 2026**, in the *Apps for Specialized Industries* category (food manufacturing).

- **App source and judge setup guide:** [app/README.md](app/README.md)
- **Design notes:** [docs/DESIGN.md](docs/DESIGN.md)
- **Privacy policy and terms:** [docs/privacy.html](docs/privacy.html)

## Highlights
- A Jira trigger reacts to allergen label changes and flags every affected item, explaining why on each one.
- Release gates catch label mismatches and **cross-contact on shared production lines**.
- An interactive impact flow, a what-if simulator, an allergen matrix and an audit trail (Custom UI).
- A fix-and-sign-off panel on every work item (UI Kit).
- The **Food Safety Auditor** Rovo agent, whose 5 reusable actions are also exposed as an **MCP server** (`rovo:mcp`).
- Runs entirely on Forge: no API keys, no external services, and a one-click sample factory.

## Repository layout
| Path | What it is |
|---|---|
| `app/` | The Forge app: `manifest.yml`, backend in `src/`, issue panel in `src/frontend/` |
| `app/static/dashboard/` | Custom UI project page (React and Vite). Run `npm run build` here before `forge deploy` |
| `docs/` | Design, submission and video material |
