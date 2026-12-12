/**
 * Crumbtrail dashboard (Custom UI) — the project page in Jira.
 * All data comes from the app's resolver functions via invoke(); the same
 * backend powers the issue panel, the Jira trigger and the Rovo agent.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';
import { ALLERGENS, ALLERGEN_NAMES, KIND_TITLES, timeAgo, shortName } from './lib';
import { Key, Allergens, Name, Spinner, LineArt, Flow, Drawer } from './components';

const PAGES = [
  { id: 'overview', label: 'Overview' },
  { id: 'flow', label: 'Impact flow' },
  { id: 'whatif', label: 'What if?' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'matrix', label: 'Allergen matrix' },
  { id: 'activity', label: 'Activity' },
  { id: 'demo', label: 'Guided demo' },
];

const Logo = ({ size = 30 }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#f0a030" />
    <circle cx="10" cy="22" r="3.6" fill="#17332a" />
    <circle cx="16.2" cy="16" r="2.6" fill="#17332a" opacity=".85" />
    <circle cx="21.2" cy="11.2" r="1.9" fill="#17332a" opacity=".7" />
    <circle cx="25" cy="7.6" r="1.3" fill="#17332a" opacity=".55" />
  </svg>
);

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

const Gate = ({ r, busy, onOpen, onEvidence }) => {
  const [showAll, setShowAll] = useState(false);
  // One row per item: critical label problems first, then items to re-verify.
  const byKey = new Map();
  for (const b of r.blockers) {
    const prev = byKey.get(b.key);
    if (!prev || b.severity === 'critical') byKey.set(b.key, b);
  }
  const critical = [...byKey.values()].filter((b) => b.severity === 'critical');
  const review = [...byKey.values()].filter((b) => b.severity !== 'critical');
  const visibleReview = showAll ? review : review.slice(0, critical.length ? 0 : 3);
  const Row = ({ b }) => (
    <div className={`blocker ${b.severity}`}>
      <span className="sev" />
      <div>
        <div className="who"><Key k={b.key} /> · {KIND_TITLES[b.kind]} · {b.severity === 'critical' ? 'Critical' : 'Review'}</div>
        <div className="msg">{b.message}</div>
      </div>
      <button className="btn small" disabled={busy} onClick={() => onOpen(b.key)}>
        {b.severity === 'critical' ? 'Fix label' : 'Review'}
      </button>
    </div>
  );
  return (
    <div className={`card gate${r.ready ? '' : ' bad'}`}>
      <div className="gate-head">
        <div>
          <div className="eyebrow"><Key k={r.key} /> · Packaging run</div>
          <h3 style={{ fontSize: 17, marginTop: 2 }}>{r.name}</h3>
        </div>
        {r.ready ? (
          <span className="chip ok">● Ready to ship</span>
        ) : (
          <span className="chip bad">{`● Blocked · ${critical.length} critical · ${review.length} to review`}</span>
        )}
      </div>
      <div className="gate-meta">
        <span>
          Products:{' '}
          {r.products.length
            ? r.products.map((p, i) => (
                <React.Fragment key={p}>
                  {i > 0 && ', '}
                  <Key k={p} />
                </React.Fragment>
              ))
            : 'none linked'}
        </span>
        <span>{r.scopeSize} upstream items checked</span>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <Allergens profile={r.allergens} />
      </div>
      {byKey.size > 0 && (
        <div className="blockers">
          {critical.map((b) => <Row key={b.key} b={b} />)}
          {visibleReview.map((b) => <Row key={b.key} b={b} />)}
          {review.length > visibleReview.length && (
            <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll(true)}>
              {`Show ${review.length - visibleReview.length} more item(s) to re-verify ▾`}
            </button>
          )}
          {showAll && review.length > 3 && (
            <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll(false)}>Show less ▴</button>
          )}
        </div>
      )}
      {r.ready && (
        <div className="mt">
          <button className="btn small" disabled={busy} onClick={() => onEvidence(r.key)}>Post release evidence to Jira</button>
        </div>
      )}
    </div>
  );
};

const Overview = ({ view, busy, onOpen, onEvidence, go }) => {
  const blocked = view.releases.filter((r) => !r.ready);
  const critical = view.matrix.reduce((n, row) => n + Object.values(row.cells).filter((c) => c.startsWith('undeclared')).length, 0);
  const bad = blocked.length > 0;
  return (
    <>
      <section className={`hero${bad ? ' bad' : ''}`}>
        <div>
          <div className="status"><span className="dot" />{bad ? 'Action needed before shipping' : 'All clear'}</div>
          <h2>
            {bad
              ? `${blocked.length} of ${view.releases.length} packaging runs are blocked`
              : `All ${view.releases.length} packaging runs are safe to ship`}
          </h2>
          <p>
            {bad
              ? `${critical} label declaration${critical === 1 ? ' is' : 's are'} missing and ${view.suspects.length} item${view.suspects.length === 1 ? '' : 's'} need re-verification after an upstream change.`
              : 'Every ingredient, recipe, label and allergen control is verified against its latest supplier data.'}
          </p>
          <div className="row">
            <button className="btn primary" onClick={() => go('flow')}>Follow the crumbs →</button>
            {bad && <button className="btn" onClick={() => go('alerts')}>See all alerts</button>}
          </div>
        </div>
        <LineArt bad={bad} />
      </section>

      <div className="grid tiles">
        <div className={`card tile${blocked.length ? ' bad' : ''}`}><div className="num">{blocked.length}</div><div className="lbl">packaging runs blocked</div></div>
        <div className={`card tile${critical ? ' bad' : ''}`}><div className="num">{critical}</div><div className="lbl">undeclared allergens on labels</div></div>
        <div className={`card tile${view.suspects.length ? ' warn' : ''}`}><div className="num">{view.suspects.length}</div><div className="lbl">items to re-verify</div></div>
        <div className="card tile"><div className="num">{view.mapNodes.length}</div><div className="lbl">items traced in Jira</div></div>
      </div>

      <h2 className="mt" style={{ marginTop: 26 }}>Release gates</h2>
      <div className="grid">
        {view.releases.map((r) => (
          <Gate key={r.key} r={r} busy={busy} onOpen={onOpen} onEvidence={onEvidence} />
        ))}
        {view.releases.length === 0 && <div className="card muted">No packaging runs are tracked yet.</div>}
      </div>
    </>
  );
};

// ---------------------------------------------------------------------------
// What if?
// ---------------------------------------------------------------------------

const WhatIf = ({ view, onOpen }) => {
  const [ingredient, setIngredient] = useState(view.sample?.demoTarget || view.ingredients[0]?.key || '');
  const [mode, setMode] = useState('contains');
  const [allergen, setAllergen] = useState('peanut');
  const [res, setRes] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);

  const simulate = async () => {
    setRunning(true);
    setError(null);
    const r = await invoke('simulate', { ingredientKey: ingredient, allergen, mode });
    setRunning(false);
    if (r?.error) setError(r.error);
    else setRes(r);
  };

  return (
    <>
      <div className="card">
        <p className="sub" style={{ marginBottom: 14 }}>
          A supplier sends a new specification. See exactly what it would touch <b>before</b> you accept it — this runs on a copy of your trace graph and changes nothing.
        </p>
        <div className="wi-form">
          <div>
            <label htmlFor="wi-i">If this ingredient</label>
            <select id="wi-i" value={ingredient} onChange={(e) => setIngredient(e.target.value)}>
              {view.ingredients.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="wi-m">changes so that it</label>
            <select id="wi-m" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="contains">now contains</option>
              <option value="may">may now contain</option>
              <option value="remove">no longer contains</option>
            </select>
          </div>
          <div>
            <label htmlFor="wi-a">allergen</label>
            <select id="wi-a" value={allergen} onChange={(e) => setAllergen(e.target.value)}>
              {ALLERGENS.map((a) => <option key={a} value={a}>{ALLERGEN_NAMES[a]}</option>)}
            </select>
          </div>
          <button className="btn primary" disabled={running || !ingredient} onClick={simulate}>{running ? 'Simulating…' : 'Simulate'}</button>
        </div>
      </div>
      {error && <div className="box bad mt">{error}</div>}
      {res?.noChange && <div className="box ok mt">No change: that ingredient already has this allergen status.</div>}
      {res && !res.noChange && (
        <>
          <div className="wi-result">
            <div className={`card wi-stat${res.blockedRuns.length ? ' tile bad' : ''}`}><div className="num">{res.blockedRuns.length}</div><div className="muted">packaging runs would stop</div></div>
            <div className={`card wi-stat${res.labels.length ? ' tile bad' : ''}`}><div className="num">{res.labels.length}</div><div className="muted">labels need new artwork</div></div>
            <div className={`card wi-stat${res.reverify.length ? ' tile warn' : ''}`}><div className="num">{res.reverify.length}</div><div className="muted">items to re-verify</div></div>
          </div>
          <div className="grid mt" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            <div className="card">
              <h3 style={{ marginBottom: 10 }}>Packaging runs that would stop</h3>
              <div className="mini-list">
                {res.blockedRuns.map((r) => <div key={r.key} className="mini"><Key k={r.key} /><span className="grow">{r.name}</span></div>)}
                {!res.blockedRuns.length && <span className="muted small">None</span>}
              </div>
            </div>
            <div className="card">
              <h3 style={{ marginBottom: 10 }}>Label artwork to update</h3>
              <div className="mini-list">
                {res.labels.map((l) => (
                  <div key={l.key} className="mini"><Key k={l.key} /><span className="grow">{shortName(l.name)}</span><span className="chip bad">add {l.add.join(', ')}</span></div>
                ))}
                {!res.labels.length && <span className="muted small">None</span>}
              </div>
            </div>
            <div className="card">
              <h3 style={{ marginBottom: 10 }}>Items to re-verify</h3>
              <div className="row" style={{ gap: 6 }}>
                {res.reverify.map((i) => (
                  <button key={i.key} className="chip" onClick={() => onOpen(i.key)} title={i.name}>{i.key} · {KIND_TITLES[i.kind]}</button>
                ))}
                {!res.reverify.length && <span className="muted small">None</span>}
              </div>
            </div>
          </div>
          <p className="muted small mt">{`Simulated: ${res.ingredient.name} — ${res.change}. Nothing was changed in Jira. Runs that are already blocked are not counted again.`}</p>
        </>
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Alerts, matrix, activity, demo
// ---------------------------------------------------------------------------

const Alerts = ({ view, onOpen }) =>
  view.suspects.length === 0 ? (
    <div className="box ok">No open alerts — every tracked item is verified against its latest upstream data.</div>
  ) : (
    <div className="card scroll">
      <table>
        <thead><tr><th>Item</th><th>Kind</th><th>Why it needs review</th><th>Since</th><th /></tr></thead>
        <tbody>
          {view.suspects.map((s) => (
            <tr key={s.key}>
              <td><Key k={s.key} /><div className="small muted">{shortName(s.name)}</div></td>
              <td><span className="chip">{KIND_TITLES[s.kind]}</span></td>
              <td>{s.reasons[s.reasons.length - 1].message}</td>
              <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{timeAgo(s.since)}</td>
              <td><button className="btn small" onClick={() => onOpen(s.key)}>{s.blocking ? 'Fix label' : 'Review'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

const Matrix = ({ view, onOpen }) => (
  <div className="card">
    <p className="sub" style={{ marginBottom: 12 }}>What each product really contains (rolled up from every ingredient) compared with what its label declares.</p>
    <div className="scroll">
      <table className="matrix">
        <thead><tr><th>Product</th>{ALLERGENS.map((a) => <th key={a}>{ALLERGEN_NAMES[a]}</th>)}</tr></thead>
        <tbody>
          {view.matrix.map((row) => (
            <tr key={row.key}>
              <td>
                <button className="link" onClick={() => onOpen(row.key)}>{row.key}</button>
                <div className="small muted">{shortName(row.name)}</div>
              </td>
              {ALLERGENS.map((a) => (
                <td key={a}>
                  <span className={`cell ${row.cells[a]}`} title={`${ALLERGEN_NAMES[a]}: ${row.cells[a]}`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="legend">
      <span><i className="cell contains" /> Contains, declared</span>
      <span><i className="cell may" /> May contain, declared</span>
      <span><i className="cell undeclared" /> Missing from label (recall risk)</span>
      <span><i className="cell over" /> Declared but no longer present</span>
    </div>
  </div>
);

const Activity = ({ view }) => (
  <div className="card">
    <ul className="timeline">
      {view.log.map((e, i) => (
        <li key={i}>
          <span className={`tdot ${e.level}`} />
          <div>
            {e.issueKey && <><Key k={e.issueKey} /> · </>}
            {e.text}
            {e.actor && e.actor !== 'system' && <div className="small muted"><Name id={e.actor} /></div>}
          </div>
          <span className="when">{timeAgo(e.at)}</span>
        </li>
      ))}
    </ul>
  </div>
);

const Demo = ({ view, busy, run }) => {
  const target = view.sample?.demoTarget;
  if (!target) return <div className="card muted">The guided demo is available when the sample factory is loaded.</div>;
  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)' }}>
      <div className="card">
        <div className="eyebrow">Scenario</div>
        <h2 style={{ marginTop: 4 }}>A supplier quietly reformulates</h2>
        <p className="sub">{view.sample.story}</p>
        <div className="steps mt">
          <div className="step"><div><b>Make the change.</b> Click below, or do it like a real user: open <Key k={target} /> and add the labels <code>contains-sesame</code> and <code>may-contain-peanut</code>. Crumbtrail's Jira trigger picks it up within seconds.</div></div>
          <div className="step"><div><b>Follow the crumbs.</b> Watch the Overview turn red, then open the Impact flow and click the harissa blend.</div></div>
          <div className="step"><div><b>Fix and sign off.</b> Open a flagged label, add the missing declarations, re-verify each item — and watch the packaging run turn green.</div></div>
        </div>
        <div className="row mt">
          <button className="btn accent" disabled={busy} onClick={() => run('applyDemoChange', {}, 'Supplier change applied: harissa now contains sesame and may contain peanut.', 'overview')}>Apply supplier change</button>
          <button className="btn" disabled={busy} onClick={() => run('resetSample', {}, 'Sample factory reset — everything is green again.', 'overview')}>Reset demo</button>
        </div>
      </div>
      <div className="card">
        <div className="eyebrow">Sample plant</div>
        <h2 style={{ marginTop: 4 }}>Sunrise Foods</h2>
        <p className="sub small">A fictional dips &amp; bakery plant. Every item is a regular Jira work item you can open and edit.</p>
        <div className="mini-list mt">
          {Object.entries(view.counts).map(([k, n]) => (
            <div key={k} className="mini"><span className="grow">{KIND_TITLES[k]}{n > 1 ? 's' : ''}</span><b>{n}</b></div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Onboarding = ({ busy, run }) => (
  <div className="main" style={{ maxWidth: 980 }}>
    <section className="hero">
      <div>
        <div className="status"><span className="dot" />Crumbtrail for Jira</div>
        <h2>Every recall leaves a crumbtrail. Follow it before it ships.</h2>
        <p>Crumbtrail connects each supplier ingredient to the recipes, products, label artwork, allergen controls and packaging runs it reaches — and stops the line when a change hasn't been verified.</p>
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => run('loadSample', {}, 'Sunrise Foods is loaded — all packaging runs start green. Try the Guided demo next.', 'overview')}>
            {busy ? 'Creating sample factory…' : 'Load sample factory'}
          </button>
          {busy && <Spinner />}
        </div>
      </div>
      <LineArt />
    </section>
    <div className="grid tiles">
      <div className="card tile"><div className="num">10</div><div className="lbl">supplier ingredients</div></div>
      <div className="card tile"><div className="num">11</div><div className="lbl">recipes &amp; products</div></div>
      <div className="card tile"><div className="num">8</div><div className="lbl">labels &amp; HACCP controls</div></div>
      <div className="card tile"><div className="num">3</div><div className="lbl">packaging runs</div></div>
    </div>
    <p className="muted small mt">
      The sample creates about 30 regular Jira work items in this space. Allergens are plain labels such as <code>contains-sesame</code> or <code>may-contain-peanut</code>. Prefer your own data? Open any work item and use its Crumbtrail panel.
    </p>
  </div>
);

// ---------------------------------------------------------------------------
// App shell
// ---------------------------------------------------------------------------

export default function App() {
  const [view, setView] = useState(null);
  const [page, setPage] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [selected, setSelected] = useState(null);
  const busyRef = useRef(false);
  const toastTimer = useRef(null);

  const notify = useCallback((text, err = false) => {
    setToast({ text, err });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), err ? 7000 : 4000);
  }, []);

  const run = useCallback(
    async (name, payload = {}, message, goTo) => {
      busyRef.current = true;
      setBusy(true);
      try {
        const res = await invoke(name, payload);
        if (res?.error) notify(res.error, true);
        else {
          setView(res);
          if (message) notify(typeof message === 'function' ? message(res) : message);
          if (goTo) setPage(goTo);
        }
      } catch (e) {
        notify(e.message || String(e), true);
      }
      busyRef.current = false;
      setBusy(false);
    },
    [notify]
  );

  useEffect(() => {
    run('getProjectView');
  }, [run]);

  // Quiet refresh so edits made elsewhere in Jira appear without reloading.
  useEffect(() => {
    const t = setInterval(async () => {
      if (busyRef.current) return;
      try {
        const res = await invoke('getProjectView');
        if (res && !res.error && !busyRef.current) setView(res);
      } catch (e) {
        /* ignore */
      }
    }, 15000);
    return () => clearInterval(t);
  }, []);

  if (!view) return <div className="center"><Spinner /><span>Loading Crumbtrail…</span></div>;
  if (!view.setUp) {
    return (
      <>
        <Onboarding busy={busy} run={run} />
        {toast && <div className={`toast${toast.err ? ' err' : ''}`}>{toast.text}</div>}
      </>
    );
  }

  const openDrawer = (key) => setDrawer(key);
  const titles = {
    overview: ['Line status', 'Is every packaging run safe to ship?'],
    flow: ['Impact flow', 'Click any item to follow its crumbtrail from supplier to packaging line.'],
    whatif: ['What if?', 'Simulate a supplier change before you accept it.'],
    alerts: ['Alerts', 'Everything that needs a human to re-verify it.'],
    matrix: ['Allergen matrix', 'Computed allergens versus label declarations, product by product.'],
    activity: ['Activity', 'Audit trail of changes, alerts and sign-offs.'],
    demo: ['Guided demo', 'Replay a real-world supplier change in two clicks.'],
  };

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <Logo />
          <div>
            <div className="brand-name">Crumbtrail</div>
            <div className="brand-sub">Allergen change control</div>
          </div>
        </div>
        <div className="plant">
          <span>Plant</span>
          <b>{view.sample ? 'Sunrise Foods (sample)' : `Space ${view.projectKey}`}</b>
          <span>{`${view.mapNodes.length} items traced`}</span>
        </div>
        <nav className="nav">
          {PAGES.map((p) => (
            <button key={p.id} className={page === p.id ? 'on' : ''} onClick={() => setPage(p.id)}>
              {p.label}
              {p.id === 'alerts' && view.suspects.length > 0 && <span className="count">{view.suspects.length}</span>}
            </button>
          ))}
        </nav>
        <div className="side-foot">Runs on Atlassian Forge · data stays in your site</div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <div className="eyebrow">{`Space ${view.projectKey}`}</div>
            <h1>{titles[page][0]}</h1>
            <p className="sub">{titles[page][1]}</p>
          </div>
          <div className="row">
            {busy && <Spinner />}
            <button className="btn" disabled={busy} onClick={() => run('rescanAll', {}, (r) => `Re-scan complete: ${r.changes} change(s) found in Jira.`)}>
              Re-scan Jira
            </button>
          </div>
        </div>

        {page === 'overview' && <Overview view={view} busy={busy} onOpen={openDrawer} onEvidence={(k) => run('postEvidence', { releaseKey: k }, `Release evidence posted on ${k}.`)} go={setPage} />}
        {page === 'flow' && (
          <div className="card">
            <p className="flow-hint">
              {selected
                ? `Showing everything connected to ${selected}. Click empty space to show the whole plant.`
                : 'Click an ingredient to light up everything it reaches — including packaging runs that only share a production line.'}
            </p>
            <Flow
              nodes={view.mapNodes}
              edges={view.edges}
              ingredients={view.ingredients}
              selected={selected}
              onSelect={(k, open) => {
                setSelected(k);
                if (k && open && view.mapNodes.find((n) => n.key === k)?.kind !== 'ingredient') openDrawer(k);
              }}
            />
            <div className="legend">
              <span><span className="chip warn">REVIEW</span> needs re-verification</span>
              <span><span className="chip bad">MISMATCH / BLOCKED</span> stops the line</span>
              <span><span className="chip ok">READY</span> safe to ship</span>
            </div>
          </div>
        )}
        {page === 'whatif' && <WhatIf view={view} onOpen={openDrawer} />}
        {page === 'alerts' && <Alerts view={view} onOpen={openDrawer} />}
        {page === 'matrix' && <Matrix view={view} onOpen={openDrawer} />}
        {page === 'activity' && <Activity view={view} />}
        {page === 'demo' && <Demo view={view} busy={busy} run={run} />}
      </main>

      {drawer && (
        <Drawer
          issueKey={drawer}
          onClose={() => setDrawer(null)}
          onOpenKey={(k) => setDrawer(k)}
          onProjectView={(res) => setView(res)}
          notify={notify}
        />
      )}
      {toast && <div className={`toast${toast.err ? ' err' : ''}`}>{toast.text}</div>}
    </div>
  );
}
