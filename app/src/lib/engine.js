/**
 * The Crumbtrail engine.
 *
 * The trace graph is a directed graph of Jira issues. An edge [A, B] means
 * "A feeds into B". The supported item kinds and their usual flow are:
 *
 *   ingredient ──► recipe ──► product ──► label
 *                    │           └──────► release (packaging run)
 *                    └──► haccp (allergen control point on a line)
 *
 * What the engine does:
 *  1. Rolls allergens DOWN the graph (ingredient -> recipe -> product).
 *  2. When an item changes, marks everything downstream as "suspect"
 *     (needs re-verification) with a human-readable reason.
 *  3. Compares each product's real allergens with its label's declarations.
 *  4. Decides whether each packaging run (release) is READY or BLOCKED.
 *
 * All functions here are pure (no Jira calls) so they are easy to test.
 */
import {
  emptyProfile,
  unionProfiles,
  sameProfile,
  diffProfiles,
  describeDiff,
  labelGaps,
  hasBlockingGap,
  nameList,
} from './allergens';
import { addLog } from './store';

export const KINDS = ['ingredient', 'recipe', 'product', 'label', 'haccp', 'release'];

export const KIND_INFO = {
  ingredient: { title: 'Ingredient', plural: 'Ingredients', label: 'ct-ingredient' },
  recipe: { title: 'Recipe', plural: 'Recipes', label: 'ct-recipe' },
  product: { title: 'Product', plural: 'Products', label: 'ct-product' },
  label: { title: 'Label artwork', plural: 'Labels', label: 'ct-label' },
  haccp: { title: 'HACCP control', plural: 'HACCP controls', label: 'ct-haccp' },
  release: { title: 'Packaging run', plural: 'Packaging runs', label: 'ct-release' },
};

/** Kinds whose allergens come from their own Jira labels (the "source of truth"). */
export const DECLARING_KINDS = ['ingredient', 'label'];

// ---------------------------------------------------------------------------
// Graph helpers
// ---------------------------------------------------------------------------

export const childrenOf = (state, key) =>
  state.edges.filter(([from]) => from === key).map(([, to]) => to).filter((k) => state.nodes[k]);

export const parentsOf = (state, key) =>
  state.edges.filter(([, to]) => to === key).map(([from]) => from).filter((k) => state.nodes[k]);

/** All items reachable downstream of `key` (breadth-first, no duplicates). */
export const descendantsOf = (state, key) => {
  const seen = new Set();
  const queue = [key];
  while (queue.length) {
    const current = queue.shift();
    for (const child of childrenOf(state, current)) {
      if (!seen.has(child) && child !== key) {
        seen.add(child);
        queue.push(child);
      }
    }
  }
  return [...seen];
};

/** All items upstream of `key`. */
export const ancestorsOf = (state, key) => {
  const seen = new Set();
  const queue = [key];
  while (queue.length) {
    const current = queue.shift();
    for (const parent of parentsOf(state, current)) {
      if (!seen.has(parent) && parent !== key) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }
  return [...seen];
};

/** Would adding edge from -> to create a cycle? (to must not already reach from) */
export const wouldCreateCycle = (state, from, to) =>
  from === to || descendantsOf(state, to).includes(from);

// ---------------------------------------------------------------------------
// Allergen roll-up
// ---------------------------------------------------------------------------

/**
 * Compute the effective allergen profile of every node.
 * - ingredient: its own declared labels
 * - recipe / product / haccp / release: union of everything feeding into it
 *   (labels are excluded, they declare rather than contain)
 * - label: what it declares (its own labels)
 * Memoised depth-first search; cycles are guarded against.
 */
export const computeProfiles = (state) => {
  const memo = {};
  const visiting = new Set();

  const profileOf = (key) => {
    if (memo[key]) return memo[key];
    const node = state.nodes[key];
    if (!node) return emptyProfile();
    if (DECLARING_KINDS.includes(node.kind)) {
      memo[key] = node.declared || emptyProfile();
      return memo[key];
    }
    if (visiting.has(key)) return emptyProfile(); // cycle guard
    visiting.add(key);
    const inputs = parentsOf(state, key)
      .filter((p) => state.nodes[p].kind !== 'label')
      .map(profileOf);
    visiting.delete(key);
    memo[key] = unionProfiles(inputs);
    return memo[key];
  };

  for (const key of Object.keys(state.nodes)) profileOf(key);
  return memo;
};

/**
 * For a label node: what its product(s) actually require it to declare.
 * A label normally has exactly one product parent.
 */
export const requiredForLabel = (state, labelKey, profiles) =>
  unionProfiles(
    parentsOf(state, labelKey)
      .filter((p) => state.nodes[p].kind === 'product')
      .map((p) => profiles[p])
  );

/** Gaps for every label node: { [labelKey]: { missingContains, missingMay, overDeclared } } */
export const computeLabelGaps = (state, profiles) => {
  const result = {};
  for (const node of Object.values(state.nodes)) {
    if (node.kind !== 'label') continue;
    result[node.key] = labelGaps(requiredForLabel(state, node.key, profiles), node.declared);
  }
  return result;
};

// ---------------------------------------------------------------------------
// Change processing
// ---------------------------------------------------------------------------

/** Mark a node suspect, appending a reason (deduplicated by message). */
const markSuspect = (state, key, cause, message) => {
  const now = new Date().toISOString();
  const entry = state.suspects[key] || { since: now, reasons: [] };
  if (!entry.reasons.some((r) => r.message === message)) {
    entry.reasons.push({ cause, message, at: now });
  }
  state.suspects[key] = entry;
};

/** Kind-specific explanation shown on a downstream item when something upstream changed. */
const reasonFor = (state, node, sourceNode, changeText, before, after) => {
  const src = `${sourceNode.key} (${sourceNode.name})`;
  switch (node.kind) {
    case 'recipe':
      return `Ingredient ${src} changed: ${changeText}. Re-verify the recipe's allergen profile.`;
    case 'product': {
      const d = describeDiff(diffProfiles(before, after));
      return `Allergen profile changed (${d}) because ${src} changed. Re-verify product specification.`;
    }
    case 'label':
      return `Product allergens changed upstream (${src}: ${changeText}). Label artwork must be re-checked.`;
    case 'haccp': {
      const added = diffProfiles(before, after);
      const newOnLine = [...added.addedContains, ...added.addedMay];
      return newOnLine.length
        ? `New allergen(s) on this line: ${nameList(newOnLine)} (via ${src}). Re-validate changeover cleaning and swab tests.`
        : `Allergens on this line changed (via ${src}). Re-validate the control.`;
    }
    default:
      return `Upstream change in ${src}: ${changeText}.`;
  }
};

/**
 * Apply a new declared allergen profile to an item and propagate the impact.
 *
 * Returns null when nothing changed (this makes processing idempotent, which
 * matters because the same edit can reach us via the trigger AND a re-scan).
 * Otherwise returns { changeText, newlySuspect: [keys], affected: [keys] }.
 */
export const applyDeclaredChange = (state, issueKey, newDeclared, actor) => {
  const node = state.nodes[issueKey];
  if (!node || !DECLARING_KINDS.includes(node.kind)) return null;
  if (sameProfile(node.declared || emptyProfile(), newDeclared)) return null;

  const before = computeProfiles(state);
  const oldDeclared = node.declared || emptyProfile();
  node.declared = newDeclared;
  const after = computeProfiles(state);

  const diff = diffProfiles(oldDeclared, newDeclared);
  const changeText = describeDiff(diff);
  const previouslySuspect = new Set(Object.keys(state.suspects));
  const affected = [];

  if (node.kind === 'ingredient') {
    // Everything downstream whose effective allergens changed becomes suspect.
    for (const key of descendantsOf(state, issueKey)) {
      const target = state.nodes[key];
      if (target.kind === 'release') {
        affected.push(key); // releases are gated (computed), never "re-verified"
        continue;
      }
      // Labels do not "contain" anything; they are affected when their product changes.
      const changed =
        target.kind === 'label'
          ? !sameProfile(
              requiredForLabel(state, key, before),
              requiredForLabel(state, key, after)
            )
          : !sameProfile(before[key], after[key]);
      if (!changed) continue;
      affected.push(key);
      markSuspect(state, key, issueKey, reasonFor(state, target, node, changeText, before[key], after[key]));
    }
    addLog(state, {
      actor,
      issueKey,
      level: affected.length ? 'warning' : 'info',
      text: `${node.name}: ${changeText}. ${affected.length} downstream item(s) affected.`,
    });
  } else if (node.kind === 'label') {
    // A label's declarations changed. If this opens a NEW gap, flag it.
    const required = requiredForLabel(state, issueKey, after);
    const gaps = labelGaps(required, newDeclared);
    if (diff.removedContains.length || diff.removedMay.length) {
      if (hasBlockingGap(gaps)) {
        markSuspect(
          state,
          issueKey,
          issueKey,
          `Declaration removed (${changeText}) but the product still requires it.`
        );
        affected.push(issueKey);
      }
    }
    addLog(state, {
      actor,
      issueKey,
      level: hasBlockingGap(gaps) ? 'warning' : 'success',
      text: `Label ${node.name} declarations updated: ${changeText}.${
        hasBlockingGap(gaps) ? ' Still missing declarations.' : ' Label now matches the product.'
      }`,
    });
  }

  const newlySuspect = Object.keys(state.suspects).filter((k) => !previouslySuspect.has(k));
  return { changeText, affected, newlySuspect };
};

/**
 * A person confirms an item is safe after review. Labels cannot be signed off
 * while they still miss a declaration — that would defeat the purpose.
 */
export const reverify = (state, issueKey, accountId, note) => {
  const node = state.nodes[issueKey];
  if (!node) throw new Error(`${issueKey} is not tracked by Crumbtrail.`);
  if (node.kind === 'label') {
    const profiles = computeProfiles(state);
    const gaps = labelGaps(requiredForLabel(state, issueKey, profiles), node.declared);
    if (hasBlockingGap(gaps)) {
      const missing = [
        ...gaps.missingContains.map((a) => `contains-${a}`),
        ...gaps.missingMay.map((a) => `may-contain-${a}`),
      ];
      throw new Error(
        `Label still does not declare everything the product contains. Update the artwork and add the label(s): ${missing.join(', ')}.`
      );
    }
  }
  const wasSuspect = Boolean(state.suspects[issueKey]);
  delete state.suspects[issueKey];
  state.verifications[issueKey] = [
    { by: accountId, at: new Date().toISOString(), note: note || '' },
    ...(state.verifications[issueKey] || []),
  ];
  addLog(state, {
    actor: accountId,
    issueKey,
    level: 'success',
    text: `${node.name} re-verified${wasSuspect ? ' — alert cleared' : ''}.`,
  });
  return { wasSuspect };
};

// ---------------------------------------------------------------------------
// Release gate
// ---------------------------------------------------------------------------

/**
 * Everything a packaging run depends on: its products and their whole
 * upstream chain, plus each product's label and the HACCP controls of the
 * recipes involved.
 */
export const releaseScope = (state, releaseKey) => {
  const scope = new Set(ancestorsOf(state, releaseKey));
  for (const key of [...scope]) {
    const node = state.nodes[key];
    for (const child of childrenOf(state, key)) {
      const kind = state.nodes[child].kind;
      if ((node.kind === 'product' && kind === 'label') || (node.kind === 'recipe' && kind === 'haccp')) {
        scope.add(child);
      }
    }
  }
  return [...scope];
};

/** READY / BLOCKED decision for one release, with every blocking reason. */
export const releaseStatus = (state, releaseKey, profiles, gaps) => {
  const blockers = [];
  const scope = releaseScope(state, releaseKey);
  for (const key of scope) {
    const node = state.nodes[key];
    if (node.kind === 'label' && gaps[key] && hasBlockingGap(gaps[key])) {
      const g = gaps[key];
      const parts = [];
      if (g.missingContains.length) parts.push(`undeclared ${nameList(g.missingContains)}`);
      if (g.missingMay.length) parts.push(`missing "may contain ${nameList(g.missingMay)}"`);
      blockers.push({ key, kind: node.kind, severity: 'critical', message: `Label mismatch: ${parts.join('; ')}.` });
    }
    if (state.suspects[key]) {
      blockers.push({
        key,
        kind: node.kind,
        severity: 'review',
        message: state.suspects[key].reasons[state.suspects[key].reasons.length - 1].message,
      });
    }
  }
  const products = parentsOf(state, releaseKey).filter((k) => state.nodes[k].kind === 'product');
  return {
    key: releaseKey,
    name: state.nodes[releaseKey].name,
    ready: blockers.length === 0,
    products,
    allergens: profiles[releaseKey],
    blockers,
    scopeSize: scope.length,
  };
};

/** Every release's status, blocked ones first. */
export const allReleaseStatuses = (state, profiles, gaps) =>
  Object.values(state.nodes)
    .filter((n) => n.kind === 'release')
    .map((n) => releaseStatus(state, n.key, profiles, gaps))
    .sort((a, b) => Number(a.ready) - Number(b.ready) || a.name.localeCompare(b.name));
