/**
 * Service layer: glues the pure engine to Jira and storage.
 * Used by the UI resolvers, the Jira trigger and (later) Rovo actions.
 */
import { profileFromLabels, labelGaps, hasBlockingGap, nameList, ALLERGENS, normalise } from './allergens';
import {
  KIND_INFO,
  DECLARING_KINDS,
  computeProfiles,
  computeLabelGaps,
  allReleaseStatuses,
  releaseStatus,
  applyDeclaredChange,
  childrenOf,
  parentsOf,
  descendantsOf,
  requiredForLabel,
  releaseScope,
} from './engine';
import { saveState } from './store';
import {
  getLabelsForIssues,
  updateLabels,
  addComment,
  adfDoc,
  adfParagraph,
  adfText,
  adfMention,
  adfPanel,
  runLimited,
  SUSPECT_LABEL,
} from './jira';

/**
 * Re-read the current Jira labels of the given tracked issues and apply any
 * allergen change found. Persists state and performs Jira side effects.
 * `mode` is 'user' from the UI (respects permissions) or 'app' from triggers.
 */
export const syncIssues = async (state, issueKeys, actor, mode = 'user') => {
  const declaring = issueKeys.filter(
    (k) => state.nodes[k] && DECLARING_KINDS.includes(state.nodes[k].kind)
  );
  if (!declaring.length) return [];
  const current = await getLabelsForIssues(declaring, mode);
  const results = [];
  for (const key of declaring) {
    if (!current[key]) continue; // deleted or not visible
    // Keep names fresh if someone renamed the issue in Jira.
    state.nodes[key].name = current[key].summary || state.nodes[key].name;
    const result = applyDeclaredChange(state, key, profileFromLabels(current[key].labels), actor);
    if (result) results.push({ key, ...result });
  }
  if (results.length) {
    await saveState(state);
    await flagNewSuspects(state, results, actor);
  }
  return results;
};

/**
 * Make alerts visible inside Jira itself: add the "ct-suspect" label (so teams
 * can filter boards with JQL `labels = ct-suspect`) and post an explanatory
 * comment on each newly affected issue.
 */
export const flagNewSuspects = async (state, results, actor) => {
  const jobs = [];
  for (const result of results) {
    const source = state.nodes[result.key];
    for (const key of result.newlySuspect) {
      const suspect = state.suspects[key];
      if (!suspect) continue;
      const reason = suspect.reasons[suspect.reasons.length - 1].message;
      jobs.push({ key, source, reason });
    }
  }
  await runLimited(jobs, 6, async ({ key, source, reason }) => {
    await updateLabels(key, { add: [SUSPECT_LABEL] }, 'app');
    await addComment(
      key,
      adfDoc(
        adfPanel(
          'warning',
          adfParagraph(
            adfText('Crumbtrail: re-verification needed', [{ type: 'strong' }])
          ),
          adfParagraph(adfText(reason)),
          adfParagraph(
            adfText(`Triggered by a change to ${source.key}`),
            ...(actor && actor !== 'system' ? [adfText(' by '), adfMention(actor)] : []),
            adfText('. Open the Crumbtrail panel on this issue to review and re-verify.')
          )
        )
      )
    );
  });
};

/** After a successful re-verification, remove the flag label and leave an audit comment. */
export const unflagVerified = async (state, issueKey, accountId, note) => {
  await updateLabels(issueKey, { remove: [SUSPECT_LABEL] }, 'app');
  await addComment(
    issueKey,
    adfDoc(
      adfPanel(
        'success',
        adfParagraph(adfText('Crumbtrail: re-verified', [{ type: 'strong' }])),
        adfParagraph(
          adfText('Signed off by '),
          adfMention(accountId),
          adfText(note ? ` — "${note}"` : '.')
        )
      )
    )
  );
};

// ---------------------------------------------------------------------------
// View models for the UI (and Rovo actions)
// ---------------------------------------------------------------------------

const nodeSummary = (state, key, profiles, gaps) => {
  const node = state.nodes[key];
  return {
    key,
    kind: node.kind,
    kindTitle: KIND_INFO[node.kind].title,
    name: node.name,
    allergens: profiles[key],
    suspect: Boolean(state.suspects[key]),
    labelGap: node.kind === 'label' ? gaps[key] : null,
    blocking: node.kind === 'label' ? hasBlockingGap(gaps[key]) : false,
  };
};

/**
 * Downstream items of a node PLUS any packaging run whose scope touches one of
 * them — e.g. a run that shares a production line (HACCP control) with an
 * affected recipe, even though it doesn't use the ingredient itself.
 */
const trailWithRuns = (state, key) => {
  const trail = new Set(descendantsOf(state, key));
  for (const n of Object.values(state.nodes)) {
    if (n.kind !== 'release' || trail.has(n.key)) continue;
    if (releaseScope(state, n.key).some((k) => trail.has(k))) trail.add(n.key);
  }
  return [...trail];
};

/** Everything the project page needs, in one payload. */
export const buildProjectView = (state) => {
  const profiles = computeProfiles(state);
  const gaps = computeLabelGaps(state, profiles);
  const releases = allReleaseStatuses(state, profiles, gaps);

  const suspects = Object.entries(state.suspects).map(([key, s]) => ({
    ...nodeSummary(state, key, profiles, gaps),
    since: s.since,
    reasons: s.reasons,
  }));

  // Allergen matrix: one row per product, computed vs declared on its label.
  const matrix = Object.values(state.nodes)
    .filter((n) => n.kind === 'product')
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((product) => {
      const labelKey = childrenOf(state, product.key).find((k) => state.nodes[k].kind === 'label');
      const declared = labelKey ? state.nodes[labelKey].declared : null;
      const cells = {};
      for (const a of ALLERGENS) {
        const contains = profiles[product.key].contains.includes(a);
        const may = profiles[product.key].may.includes(a);
        const declaredContains = declared ? declared.contains.includes(a) : false;
        const declaredMay = declared ? declared.may.includes(a) : false;
        let status = 'none';
        if (contains) status = declaredContains ? 'contains' : 'undeclared';
        else if (may) status = declaredMay || declaredContains ? 'may' : 'undeclared-may';
        else if (declaredContains) status = 'over';
        cells[a] = status;
      }
      return {
        key: product.key,
        name: product.name,
        labelKey,
        suspect: Boolean(state.suspects[product.key]),
        cells,
      };
    });

  // Trail roots: ingredients, for the "follow the crumbs" explorer.
  const ingredients = Object.values(state.nodes)
    .filter((n) => n.kind === 'ingredient')
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((n) => ({
      key: n.key,
      name: n.name,
      allergens: profiles[n.key],
      downstream: descendantsOf(state, n.key).length,
      trail: trailWithRuns(state, n.key),
    }));

  // Every node with its status, for the impact map. Names are shortened by
  // removing the kind prefix ("Recipe: ", "Label artwork: ", "SKU 4001 — ").
  const shortName = (name) =>
    name
      .replace(/^(Recipe|Label artwork):\s*/i, '')
      .replace(/^SKU\s*\d+\s*[—-]\s*/i, '')
      .replace(/\s*\((R-\d+|v\d+)\)$/i, '');
  const releaseReady = Object.fromEntries(releases.map((r) => [r.key, r.ready]));
  const mapNodes = Object.values(state.nodes)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((n) => ({
      key: n.key,
      kind: n.kind,
      name: n.name,
      short: shortName(n.name),
      suspect: Boolean(state.suspects[n.key]),
      blocking: n.kind === 'label' ? hasBlockingGap(gaps[n.key]) : false,
      blocked: n.kind === 'release' ? !releaseReady[n.key] : false,
    }));

  const counts = {};
  for (const n of Object.values(state.nodes)) counts[n.kind] = (counts[n.kind] || 0) + 1;

  return {
    projectKey: state.projectKey,
    loadedAt: state.loadedAt,
    counts,
    releases,
    suspects: suspects.sort((a, b) => a.since.localeCompare(b.since)),
    matrix,
    ingredients,
    mapNodes,
    edges: state.edges.filter(([f, to]) => state.nodes[f] && state.nodes[to]),
    log: state.log.slice(0, 50),
    sample: state.sample,
  };
};

/** The downstream "trail" from one item as a nested tree (for the explorer). */
export const buildTrail = (state, rootKey) => {
  const profiles = computeProfiles(state);
  const gaps = computeLabelGaps(state, profiles);
  const visit = (key, depth, path) => ({
    ...nodeSummary(state, key, profiles, gaps),
    depth,
    children:
      depth > 8 || path.includes(key)
        ? []
        : childrenOf(state, key).map((c) => visit(c, depth + 1, [...path, key])),
  });
  return visit(rootKey, 0, []);
};

/** Everything the issue panel needs for one issue. */
export const buildIssueView = (state, issueKey) => {
  const node = state.nodes[issueKey];
  if (!node) return { tracked: false };
  const profiles = computeProfiles(state);
  const gaps = computeLabelGaps(state, profiles);
  const view = {
    tracked: true,
    ...nodeSummary(state, issueKey, profiles, gaps),
    declared: node.declared || null,
    required: node.kind === 'label' ? requiredForLabel(state, issueKey, profiles) : null,
    suspectInfo: state.suspects[issueKey] || null,
    verifications: state.verifications[issueKey] || [],
    upstream: parentsOf(state, issueKey).map((k) => nodeSummary(state, k, profiles, gaps)),
    downstream: childrenOf(state, issueKey).map((k) => nodeSummary(state, k, profiles, gaps)),
    impactCount: descendantsOf(state, issueKey).length,
  };
  if (node.kind === 'release') view.release = releaseStatus(state, issueKey, profiles, gaps);
  return view;
};

/** Short plain-text explanation of label gaps (used in errors/agent answers). */
export const describeGaps = (state, labelKey) => {
  const profiles = computeProfiles(state);
  const g = labelGaps(requiredForLabel(state, labelKey, profiles), state.nodes[labelKey].declared);
  const parts = [];
  if (g.missingContains.length) parts.push(`undeclared: ${nameList(g.missingContains)}`);
  if (g.missingMay.length) parts.push(`missing precautionary: ${nameList(g.missingMay)}`);
  return parts.join('; ') || 'label matches product';
};

/**
 * What-if: simulate an ingredient gaining (or losing) an allergen on a deep
 * COPY of the state. Nothing is saved and nothing in Jira changes.
 * mode: 'contains' (default) | 'may' | 'remove'
 */
export const simulateIngredientChange = (state, ingredientKey, rawAllergen, rawMode) => {
  const node = state.nodes[ingredientKey];
  if (!node || node.kind !== 'ingredient') throw new Error('Pick a tracked ingredient.');
  const allergen = String(rawAllergen || '').toLowerCase().trim().replace(/\s+/g, '-').replace(/^tree-nut$/, 'tree-nuts');
  if (!ALLERGENS.includes(allergen)) throw new Error(`Unknown allergen "${rawAllergen}". Use one of: ${ALLERGENS.join(', ')}.`);
  const mode = ['contains', 'may', 'remove'].includes(String(rawMode).toLowerCase()) ? String(rawMode).toLowerCase() : 'contains';

  const copy = JSON.parse(JSON.stringify(state));
  const current = copy.nodes[ingredientKey].declared || { contains: [], may: [] };
  const next =
    mode === 'remove'
      ? { contains: current.contains.filter((a) => a !== allergen), may: current.may.filter((a) => a !== allergen) }
      : mode === 'may'
      ? { contains: current.contains, may: [...current.may, allergen] }
      : { contains: [...current.contains, allergen], may: current.may };

  const beforeProfiles = computeProfiles(copy);
  const beforeGaps = computeLabelGaps(copy, beforeProfiles);
  const beforeReleases = allReleaseStatuses(copy, beforeProfiles, beforeGaps);
  const result = applyDeclaredChange(copy, ingredientKey, normalise(next), 'simulation');
  const base = { ingredient: { key: node.key, name: node.name }, allergen, mode };
  if (!result) return { ...base, noChange: true };

  const afterProfiles = computeProfiles(copy);
  const afterGaps = computeLabelGaps(copy, afterProfiles);
  const afterReleases = allReleaseStatuses(copy, afterProfiles, afterGaps);
  const gapCount = (g) => (g ? g.missingContains.length + g.missingMay.length : 0);

  return {
    ...base,
    noChange: false,
    change: result.changeText,
    reverify: result.newlySuspect.map((k) => ({ key: k, kind: copy.nodes[k].kind, name: copy.nodes[k].name })),
    labels: Object.entries(afterGaps)
      .filter(([k, g]) => gapCount(g) > gapCount(beforeGaps[k]))
      .map(([k, g]) => ({
        key: k,
        name: copy.nodes[k].name,
        add: [...g.missingContains, ...g.missingMay.map((a) => `may contain ${a}`)],
      })),
    blockedRuns: afterReleases
      .filter((r) => !r.ready && beforeReleases.find((b) => b.key === r.key)?.ready)
      .map((r) => ({ key: r.key, name: r.name })),
    totalDownstream: descendantsOf(copy, ingredientKey).length,
  };
};
