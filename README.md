# Crumbtrail

**Every recall leaves a crumbtrail. Crumbtrail follows it before it ships.**

![Crumbtrail overview](docs/brand/crumbtrail-overview.png)

Crumbtrail is an Atlassian Forge app for Jira that traces one supplier ingredient change through every recipe,
product, label artwork, HACCP control and packaging run, and blocks the line until every affected item is re-verified.

Built for **Atlassian Codegeist 2026**, in the *Apps for Specialized Industries* category (food manufacturing).

- **Try it and judge setup (2 minutes):** [app/README.md](app/README.md)
- **Design notes:** [docs/DESIGN.md](docs/DESIGN.md)
- **Privacy policy and terms:** [docs/privacy.html](docs/privacy.html)

---

## The problem

Undeclared allergens are one of the leading causes of food recalls. They rarely start on the factory floor. They
start with an email: a supplier changes a spec, procurement files it, and the recipes, label artwork and HACCP
plan never hear about it. Crumbtrail connects those teams inside the tool they already use: Jira.

## The trace chain

Every box is an ordinary Jira work item. Allergens are plain Jira labels such as `contains-sesame`.

```mermaid
flowchart LR
    ING["Ingredient<br/>Harissa spice blend<br/><i>supplier spec</i>"] --> REC["Recipe<br/>Harissa Hummus"]
    REC --> PRD["Product SKU<br/>Harissa Hummus 200g"]
    PRD --> LBL["Label artwork<br/><i>declares allergens</i>"]
    REC --> HAC["HACCP control<br/>Line 2 allergen changeover"]
    PRD --> RUN["Packaging run 42<br/><b>release gate</b>"]
    LBL -. checked by .-> RUN
    HAC -. checked by .-> RUN

    classDef jira fill:#fdf1dc,stroke:#f0a030,color:#1d2420
    classDef gate fill:#17332a,stroke:#17332a,color:#e8f0ea
    class ING,REC,PRD,LBL,HAC jira
    class RUN gate
```

A packaging run is **READY** only when every product in it, its whole upstream chain, its labels and the HACCP
controls of its production lines are verified. This is how Crumbtrail catches **cross-contact**: a run can be
blocked even when it doesn't use the changed ingredient, because it shares a production line with a product that does.

## The workflow

```mermaid
sequenceDiagram
    actor QA as QA manager
    participant J as Jira
    participant C as Crumbtrail
    QA->>J: Adds contains-sesame to the harissa work item
    J->>C: Trigger: work item updated
    C->>C: Compares with saved snapshot and rolls allergens downstream
    C-->>J: Flags affected items with ct-suspect and a reason comment
    C-->>QA: Overview turns red - 3 of 3 packaging runs blocked
    QA->>C: Fix label - add missing declarations
    C-->>J: Label artwork work item updated
    QA->>C: Re-verify and sign off, with a note
    Note over C: Refused while a label is still wrong
    C-->>J: Sign-off comment, ct-suspect removed
    C-->>QA: Gate turns READY - post release evidence to Jira
```

Before accepting a change, **What if?** runs the same engine on a copy of the data and shows which runs would stop
and which labels would need new artwork, without changing anything.

## Architecture

```mermaid
flowchart TB
    subgraph JIRA["Jira Cloud"]
        WI["Work items, labels, links"]
        PP["Crumbtrail project page<br/>Custom UI - React"]
        IP["Issue panel<br/>UI Kit"]
        RC["Rovo Chat<br/>Food Safety Auditor agent"]
    end
    subgraph FORGE["Forge - runs on Atlassian"]
        RES["Resolver"]
        TRG["Trigger<br/>avi:jira:updated:issue"]
        ACT["5 read-only Rovo actions"]
        MCP["rovo:mcp<br/>MCP server"]
        ENG["Engine<br/>roll-up, suspects, label gaps, gates"]
        KVS[("Forge KVS<br/>trace graph, alerts, sign-offs, audit log")]
    end
    EXT["External AI clients<br/>Claude, Cursor"]

    PP --> RES
    IP --> RES
    WI --> TRG
    RC --> ACT
    EXT -->|"OAuth via Atlassian MCP"| MCP
    MCP --> ACT
    RES --> ENG
    TRG --> ENG
    ACT --> ENG
    ENG <--> KVS
    RES -->|"labels, comments, as the user"| WI
```

## Highlights
- A Jira trigger reacts to allergen label changes made anywhere in Jira and explains each alert on the work item itself.
- Release gates catch label mismatches and **cross-contact on shared production lines**.
- An interactive impact flow, a what-if simulator, an allergen matrix and an audit trail.
- Safe by design: it refuses sign-off while a label is wrong, Jira *Done* never clears a food-safety flag, processing
  is idempotent, and every write checks the user's Jira permissions.
- The **Food Safety Auditor** Rovo agent, whose 5 reusable actions are also exposed as an **MCP server**.
- Runs entirely on Forge: no API keys, no external services, and a one-click sample factory.

## Repository layout
| Path | What it is |
|---|---|
| `app/manifest.yml` | Forge modules, scopes and functions |
| `app/src/lib/` | Engine, allergen logic, Jira helpers, storage, sample factory |
| `app/src/resolvers/`, `app/src/trigger.js`, `app/src/rovo.js` | Backend entry points for the UI, the trigger and Rovo |
| `app/src/frontend/` | Issue panel (UI Kit) |
| `app/static/dashboard/` | Project page (Custom UI, React and Vite) |
| `docs/` | Design notes, privacy policy, brand assets |
