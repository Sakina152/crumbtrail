/**
 * Reusable pieces: allergen chips, issue links, async user names,
 * the impact-flow diagram and the item drawer.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';
import { ALLERGEN_NAMES, KIND_TITLES, openIssue, timeAgo, displayName, shortName } from './lib';

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

export const Key = ({ k }) => (
  <button className="link" onClick={() => openIssue(k)} title={`Open ${k} in Jira`}>
    {k}
  </button>
);

export const Allergens = ({ profile, empty = 'No major allergens' }) => {
  if (!profile || (!profile.contains.length && !profile.may.length)) return <span className="muted small">{empty}</span>;
  return (
    <>
      {profile.contains.map((a) => (
        <span key={`c${a}`} className="chip contains">{ALLERGEN_NAMES[a]}</span>
      ))}
      {profile.may.map((a) => (
        <span key={`m${a}`} className="chip may" title="Precautionary: may contain">May: {ALLERGEN_NAMES[a]}</span>
      ))}
    </>
  );
};

export const Name = ({ id }) => {
  const [name, setName] = useState(null);
  useEffect(() => {
    let live = true;
    displayName(id).then((n) => live && setName(n));
    return () => {
      live = false;
    };
  }, [id]);
  return name ? <span>{name}</span> : null;
};

export const Status = ({ item }) => {
  if (item.blocking) return <span className="chip bad">Label mismatch</span>;
  if (item.blocked) return <span className="chip bad">Blocked</span>;
  if (item.suspect) return <span className="chip warn">Needs re-verification</span>;
  if (item.kind === 'release') return <span className="chip ok">Ready</span>;
  return <span className="chip ok">Verified</span>;
};

export const Spinner = () => <span className="spinner" aria-label="Loading" />;

/** Line illustration for the status hero: a packing line with a crumb trail. */
export const LineArt = ({ bad }) => (
  <svg viewBox="0 0 360 170" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {/* crumb trail falling from a supplier sack */}
    <path d="M300 18 l26 0 l6 34 l-38 0 z" />
    <path d="M304 30 h22" opacity=".5" />
    {[[286, 62, 5], [270, 74, 4.2], [252, 84, 3.6], [232, 92, 3], [212, 98, 2.4]].map(([x, y, r], i) => (
      <circle key={i} cx={x} cy={y} r={r} fill="currentColor" stroke="none" opacity={1 - i * 0.12} />
    ))}
    {/* conveyor */}
    <rect x="20" y="128" width="300" height="14" rx="7" />
    {[38, 86, 134, 182, 230, 278, 302].map((x) => (
      <circle key={x} cx={x} cy="135" r="3" />
    ))}
    {/* jars */}
    {[52, 122, 192].map((x, i) => (
      <g key={x}>
        <rect x={x} y="84" width="44" height="44" rx="8" />
        <rect x={x + 6} y="74" width="32" height="10" rx="3" />
        <rect x={x + 8} y="96" width="28" height="16" rx="3" opacity=".55" />
        {bad && i === 2 && (
          <g stroke="none" fill="currentColor">
            <path d={`M${x + 22} 40 l14 24 h-28 z`} />
            <rect x={x + 21} y="48" width="2.4" height="8" fill="#fff" />
            <rect x={x + 21} y="58.5" width="2.4" height="2.4" fill="#fff" />
          </g>
        )}
        {!bad && i === 2 && <path d={`M${x + 12} 52 l7 7 l13 -14`} strokeWidth="3" />}
      </g>
    ))}
    <path d="M20 156 h300" opacity=".25" />
  </svg>
);

// ---------------------------------------------------------------------------
// Impact flow diagram
// ---------------------------------------------------------------------------

const COLUMNS = [
  { title: 'Ingredients', kinds: ['ingredient'] },
  { title: 'Recipes', kinds: ['recipe'] },
  { title: 'Products', kinds: ['product'] },
  { title: 'Labels & HACCP', kinds: ['label', 'haccp'] },
  { title: 'Packaging runs', kinds: ['release'] },
];

const nodeClass = (n) => {
  if (n.blocking || n.blocked) return 'bad';
  if (n.suspect) return 'warn';
  if (n.kind === 'release') return 'ready';
  return 'ok';
};
const nodeTag = (n) =>
  n.blocking ? 'MISMATCH' : n.blocked ? 'BLOCKED' : n.suspect ? 'REVIEW' : n.kind === 'release' ? 'READY' : '';

/** Graph walk helpers on an edge list. */
const walk = (edges, start, forward) => {
  const seen = new Set();
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    for (const [f, t] of edges) {
      const next = forward ? (f === cur ? t : null) : t === cur ? f : null;
      if (next && !seen.has(next) && next !== start) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
};

export const Flow = ({ nodes, edges, ingredients, selected, onSelect }) => {
  const wrap = useRef(null);
  const [width, setWidth] = useState(1000);

  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(560, Math.floor(entry.contentRect.width))));
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  // Layout: five columns; order each column by the average position of its
  // parents (a simple barycentre heuristic that keeps edges from crossing much).
  const layout = useMemo(() => {
    const nodeW = width < 900 ? 140 : 178;
    const nodeH = 48;
    const gap = 12;
    const header = 30;
    const colStep = (width - nodeW) / (COLUMNS.length - 1);
    const pos = {};
    const parents = (k) => edges.filter(([, t]) => t === k).map(([f]) => f);
    let maxRows = 0;
    COLUMNS.forEach((col, ci) => {
      const inCol = nodes.filter((n) => col.kinds.includes(n.kind));
      const score = (n) => {
        const ps = parents(n.key).filter((p) => pos[p]);
        const base = ps.length ? ps.reduce((s, p) => s + pos[p].y, 0) / ps.length : 0;
        return base + (n.kind === 'haccp' ? 10000 : 0);
      };
      const ordered = ci === 0 ? inCol : [...inCol].sort((a, b) => score(a) - score(b));
      ordered.forEach((n, ri) => {
        pos[n.key] = { x: ci * colStep, y: header + ri * (nodeH + gap), w: nodeW, h: nodeH };
      });
      maxRows = Math.max(maxRows, ordered.length);
    });
    return { pos, nodeW, nodeH, colStep, height: header + maxRows * (nodeH + gap) + 4 };
  }, [nodes, edges, width]);

  // Highlight: the selected item's whole chain (and, for an ingredient, the
  // packaging runs it reaches through shared lines — computed by the server).
  const lit = useMemo(() => {
    if (!selected) return null;
    const down = walk(edges, selected, true);
    const up = walk(edges, selected, false);
    const set = new Set([selected, ...down, ...up]);
    const ing = ingredients.find((i) => i.key === selected);
    if (ing) ing.trail.forEach((k) => set.add(k));
    return { set, down: new Set([...down, ...(ing ? ing.trail : [])]) };
  }, [selected, edges, ingredients]);

  const byKey = Object.fromEntries(nodes.map((n) => [n.key, n]));
  const maxChars = Math.floor((layout.nodeW - 22) / 6.9);
  const clip = (s) => (s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s);

  return (
    <div className="flow-wrap" ref={wrap}>
      <svg className="flow" width={width} height={layout.height} onClick={() => onSelect(null)} role="img" aria-label="Impact flow from ingredients to packaging runs">
        {COLUMNS.map((c, i) => (
          <text key={c.title} className="col-title" x={i * layout.colStep + 2} y={14}>
            {c.title}
          </text>
        ))}
        {edges.map(([f, t], i) => {
          const a = layout.pos[f];
          const b = layout.pos[t];
          if (!a || !b) return null;
          const x1 = a.x + a.w;
          const y1 = a.y + a.h / 2;
          const x2 = b.x;
          const y2 = b.y + b.h / 2;
          const mid = (x1 + x2) / 2;
          const hot = lit && lit.set.has(f) && lit.set.has(t);
          const target = byKey[t];
          const bad = target && (target.blocking || target.blocked);
          const cls = lit ? (hot ? `edge hot${bad ? ' bad' : ''}` : 'edge dim') : 'edge';
          return <path key={i} className={cls} d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`} />;
        })}
        {nodes.map((n) => {
          const p = layout.pos[n.key];
          if (!p) return null;
          const dim = lit && !lit.set.has(n.key);
          const tag = nodeTag(n);
          return (
            <g
              key={n.key}
              className={`node ${nodeClass(n)}${dim ? ' dim' : ''}${selected === n.key ? ' sel' : ''}`}
              transform={`translate(${p.x},${p.y})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(n.key, true);
              }}
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && onSelect(n.key, true)}
            >
              <title>{`${KIND_TITLES[n.kind]}: ${n.name}`}</title>
              <rect width={p.w} height={p.h} rx="10" />
              <text className="k" x="10" y="17">
                {n.key}
                {n.kind === 'haccp' ? ' · HACCP' : ''}
              </text>
              {tag && (
                <text className="tag" x={p.w - 9} y="17" textAnchor="end">
                  {tag}
                </text>
              )}
              <text className="n" x="10" y="35">
                {clip(n.kind === 'ingredient' ? n.short.split(' — ')[0] : n.kind === 'release' ? shortName(n.name).replace(/,.*$/, '') : n.short)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Drawer: everything about one item, with actions
// ---------------------------------------------------------------------------

export const Drawer = ({ issueKey, onClose, onOpenKey, onProjectView, notify }) => {
  const [item, setItem] = useState(null);
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError(null);
    const res = await invoke('getNodeView', { issueKey });
    if (res?.error) setError(res.error);
    else setItem(res);
  };

  useEffect(() => {
    setItem(null);
    setNote('');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueKey]);

  const act = async (name, payload, message) => {
    setBusy(true);
    const res = await invoke(name, { issueKey, view: 'project', ...payload });
    setBusy(false);
    if (res?.error) {
      notify(res.error, true);
      return;
    }
    onProjectView(res);
    notify(message);
    load();
  };

  return (
    <>
      <div className="drawer-back" onClick={onClose} />
      <aside className="drawer" aria-label={`Details for ${issueKey}`}>
        <button className="btn ghost small close" onClick={onClose} aria-label="Close">✕</button>
        {error && <div className="box bad">{error}</div>}
        {!item && !error && <Spinner />}
        {item && (
          <>
            <div>
              <div className="eyebrow">{`${item.kindTitle} · ${item.key}`}</div>
              <h2 style={{ margin: '4px 0 8px' }}>{item.name}</h2>
              <div className="row">
                <Status item={item} />
                <button className="btn small" onClick={() => openIssue(item.key)}>Open in Jira ↗</button>
              </div>
            </div>

            <dl className="kv">
              {item.kind === 'label' ? (
                <>
                  <dt>Label declares</dt>
                  <dd><Allergens profile={item.declared} empty="Nothing declared" /></dd>
                  <dt>Product requires</dt>
                  <dd><Allergens profile={item.required} /></dd>
                </>
              ) : (
                <>
                  <dt>{item.kind === 'ingredient' ? 'Supplier spec' : item.kind === 'haccp' ? 'Allergens on line' : 'Contains'}</dt>
                  <dd><Allergens profile={item.allergens} /></dd>
                </>
              )}
              <dt>Change impact</dt>
              <dd>{`${item.impactCount} downstream item(s)`}</dd>
            </dl>

            {item.blocking && (
              <div className="box bad">
                <b>Label does not match the product</b>
                {item.labelGap.missingContains.length > 0 && (
                  <div>{`Undeclared: ${item.labelGap.missingContains.map((a) => ALLERGEN_NAMES[a]).join(', ')}`}</div>
                )}
                {item.labelGap.missingMay.length > 0 && (
                  <div>{`Missing warning: may contain ${item.labelGap.missingMay.map((a) => ALLERGEN_NAMES[a]).join(', ')}`}</div>
                )}
                <div className="mt">
                  <button className="btn accent small" disabled={busy} onClick={() => act('applyRequiredDeclarations', {}, 'Artwork declarations updated in Jira.')}>
                    Add missing declarations
                  </button>
                </div>
              </div>
            )}

            {item.suspect && (
              <div className="box warn">
                <b>Needs re-verification</b>
                <ul>
                  {item.suspectInfo.reasons.map((r, i) => (
                    <li key={i}>{r.message}</li>
                  ))}
                </ul>
                <div className="small">{`Flagged ${timeAgo(item.suspectInfo.since)}`}</div>
                {!item.blocking && (
                  <div className="mt" style={{ display: 'grid', gap: 8 }}>
                    <input type="text" placeholder="Sign-off note, e.g. swab test passed" value={note} onChange={(e) => setNote(e.target.value)} />
                    <div>
                      <button className="btn primary small" disabled={busy} onClick={() => act('reverify', { note }, `${item.key} re-verified and signed off.`)}>
                        Re-verify &amp; sign off
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {item.release && (
              <div className={`box ${item.release.ready ? 'ok' : 'bad'}`}>
                <b>{item.release.ready ? 'Ready to ship' : `Blocked by ${item.release.blockers.length} item(s)`}</b>
                {item.release.blockers.length > 0 && (
                  <ul>
                    {item.release.blockers.map((b, i) => (
                      <li key={i}>
                        <button className="link" onClick={() => onOpenKey(b.key)}>{b.key}</button> {b.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {!item.suspect && !item.blocking && !item.release && <div className="box ok">No open alerts on this item.</div>}

            {[['Upstream', item.upstream], ['Downstream', item.downstream]].map(([title, list]) =>
              list.length ? (
                <div key={title}>
                  <h3 style={{ marginBottom: 8 }}>{title}</h3>
                  <div className="mini-list">
                    {list.map((u) => (
                      <div key={u.key} className="mini">
                        <button className="link" onClick={() => onOpenKey(u.key)}>{u.key}</button>
                        <span className="grow">{shortName(u.name)}</span>
                        <Status item={u} />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null
            )}

            {item.verifications.length > 0 && (
              <div>
                <h3 style={{ marginBottom: 8 }}>Sign-off history</h3>
                <div className="mini-list">
                  {item.verifications.slice(0, 5).map((v, i) => (
                    <div key={i} className="mini">
                      <span className="grow"><Name id={v.by} />{v.note ? ` — “${v.note}”` : ''}</span>
                      <span className="muted small">{timeAgo(v.at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </aside>
    </>
  );
};
