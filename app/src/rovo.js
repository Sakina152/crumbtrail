/**
 * Rovo actions for the "Food Safety Auditor" agent.
 *
 * These are read-only tools: they answer questions about the trace graph
 * and can run a "what-if" simulation on a copy of the data. They never change
 * Jira or Crumbtrail data, so they are safe for any agent to call.
 *
 * Rovo passes the action's inputs as properties of `payload`, plus a
 * `payload.context` object describing where the user is (e.g. the issue open
 * in Jira). Each action returns a JSON-serialisable object for the agent.
 */
import api, { route } from '@forge/api';
import { loadState, listProjects, projectKeyOf } from './lib/store';
import {
  KIND_INFO,
  computeProfiles,
  computeLabelGaps,
  allReleaseStatuses,
  applyDeclaredChange,
  descendantsOf,
} from './lib/engine';
import { buildIssueView } from './lib/service';
import { ALLERGENS, nameList, normalise } from './lib/allergens';

/** Work out which project the user means: explicit input, current issue, or the only/first set-up project. */
const resolveProject = async (payload) => {
  const explicit = String(payload?.projectKey || '').trim().toUpperCase();
  if (explicit) return explicit;
  const ctxIssue = payload?.context?.jira?.issueKey || payload?.issueKey;
  if (ctxIssue) return projectKeyOf(String(ctxIssue).toUpperCase());
  const ctxProject = payload?.context?.jira?.projectKey;
  if (ctxProject) return ctxProject;
  const projects = await listProjects();
  return projects[0] || null;
};

/** Only answer for projects the asking user can actually see in Jira. */
const canBrowse = async (projectKey) => {
  try {
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=BROWSE_PROJECTS`, {
        headers: { Accept: 'application/json' },
      });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.permissions?.BROWSE_PROJECTS?.havePermission);
  } catch (err) {
    console.error('Permission check failed', err.message);
    return false;
  }
};

const loadForUser = async (payload) => {
  const projectKey = await resolveProject(payload);
  if (!projectKey) return { error: 'Crumbtrail is not set up in any project yet. Open the Crumbtrail tab in a Jira space and load the sample factory.' };
  if (!(await canBrowse(projectKey))) return { error: `You don't have access to project ${projectKey}, or it does not exist.` };
  const state = await loadState(projectKey);
  if (!state) return { error: `Crumbtrail is not set up in project ${projectKey}.` };
  return { state, projectKey };
};

/** Find a node by issue key or by (partial) name, e.g. "run #42" or "harissa". */
const findNode = (state, ref, kind) => {
  if (!ref) return null;
  const text = String(ref).trim();
  const byKey = state.nodes[text.toUpperCase()];
  if (byKey && (!kind || byKey.kind === kind)) return byKey;
  const needle = text.toLowerCase().replace(/^(packaging\s+)?run\s*/, '');
  const candidates = Object.values(state.nodes).filter((n) => !kind || n.kind === kind);
  return (
    candidates.find((n) => n.name.toLowerCase().includes(text.toLowerCase())) ||
    candidates.find((n) => n.name.toLowerCase().includes(needle)) ||
    null
  );
};

const describeProfile = (p) => {
  if (!p || (!p.contains.length && !p.may.length)) return 'no major allergens';
  const parts = [];
  if (p.contains.length) parts.push(`contains ${nameList(p.contains)}`);
  if (p.may.length) parts.push(`may contain ${nameList(p.may)}`);
  return parts.join('; ');
};

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Release gate status for one packaging run, or all of them. */
export const getReleaseStatus = async (payload) => {
  const loaded = await loadForUser(payload);
  if (loaded.error) return loaded;
  const { state, projectKey } = loaded;
  const profiles = computeProfiles(state);
  const gaps = computeLabelGaps(state, profiles);
  let releases = allReleaseStatuses(state, profiles, gaps);
  if (payload.release) {
    const node = findNode(state, payload.release, 'release');
    if (!node) return { error: `No packaging run matching "${payload.release}" in ${projectKey}.` };
    releases = releases.filter((r) => r.key === node.key);
  }
  return {
    projectKey,
    packagingRuns: releases.map((r) => ({
      issueKey: r.key,
      name: r.name,
      status: r.ready ? 'READY TO SHIP' : 'BLOCKED',
      allergensOnRun: describeProfile(r.allergens),
      products: r.products.map((k) => `${k} ${state.nodes[k].name}`),
      itemsChecked: r.scopeSize,
      blockers: r.blockers.map((b) => ({
        issueKey: b.key,
        item: `${KIND_INFO[b.kind].title}: ${state.nodes[b.key].name}`,
        severity: b.severity === 'critical' ? 'CRITICAL (label mismatch)' : 'needs re-verification',
        reason: b.message,
      })),
    })),
  };
};

/** Everything about one item: allergens, alerts, upstream/downstream and sign-offs. */
export const getItemTrail = async (payload) => {
  const loaded = await loadForUser(payload);
  if (loaded.error) return loaded;
  const { state } = loaded;
  const ref = payload.item || payload.issueKey || payload?.context?.jira?.issueKey;
  const node = findNode(state, ref);
  if (!node) return { error: `No tracked item matching "${ref}".` };
  const view = buildIssueView(state, node.key);
  return {
    issueKey: node.key,
    name: node.name,
    kind: KIND_INFO[node.kind].title,
    allergens: describeProfile(view.allergens),
    labelRequires: view.required ? describeProfile(view.required) : undefined,
    status: view.blocking ? 'LABEL MISMATCH' : view.suspect ? 'NEEDS RE-VERIFICATION' : 'VERIFIED',
    alertReasons: (view.suspectInfo?.reasons || []).map((r) => r.message),
    upstream: view.upstream.map((u) => `${u.key} ${u.kindTitle}: ${u.name}`),
    downstream: view.downstream.map((d) => `${d.key} ${d.kindTitle}: ${d.name}`),
    totalDownstreamImpact: view.impactCount,
    signOffs: view.verifications.slice(0, 5).map((v) => ({ at: v.at, note: v.note || '' })),
  };
};

/** All open alerts in the project. */
export const listOpenAlerts = async (payload) => {
  const loaded = await loadForUser(payload);
  if (loaded.error) return loaded;
  const { state, projectKey } = loaded;
  const profiles = computeProfiles(state);
  const gaps = computeLabelGaps(state, profiles);
  const alerts = Object.entries(state.suspects).map(([key, s]) => ({
    issueKey: key,
    item: `${KIND_INFO[state.nodes[key].kind].title}: ${state.nodes[key].name}`,
    since: s.since,
    labelMismatch: state.nodes[key].kind === 'label' ? gaps[key].missingContains.length + gaps[key].missingMay.length > 0 : false,
    reason: s.reasons[s.reasons.length - 1].message,
  }));
  return { projectKey, openAlerts: alerts.length, alerts };
};

/** Product-by-product allergen matrix (computed vs declared). */
export const getAllergenMatrix = async (payload) => {
  const loaded = await loadForUser(payload);
  if (loaded.error) return loaded;
  const { state, projectKey } = loaded;
  const profiles = computeProfiles(state);
  const gaps = computeLabelGaps(state, profiles);
  let products = Object.values(state.nodes).filter((n) => n.kind === 'product');
  if (payload.product) {
    const node = findNode(state, payload.product, 'product');
    if (!node) return { error: `No product matching "${payload.product}".` };
    products = [node];
  }
  return {
    projectKey,
    products: products.map((p) => {
      const labelKey = state.edges.find(([f, t]) => f === p.key && state.nodes[t]?.kind === 'label')?.[1];
      const g = labelKey ? gaps[labelKey] : null;
      return {
        issueKey: p.key,
        name: p.name,
        actuallyContains: describeProfile(profiles[p.key]),
        label: labelKey ? `${labelKey} declares ${describeProfile(state.nodes[labelKey].declared)}` : 'no label linked',
        undeclared: g ? nameList(g.missingContains) || 'none' : 'n/a',
        missingPrecautionary: g ? nameList(g.missingMay) || 'none' : 'n/a',
      };
    }),
  };
};

/**
 * What-if: simulate a supplier adding (or removing) an allergen on an
 * ingredient, on a COPY of the data. Nothing is saved or changed in Jira.
 */
export const simulateChange = async (payload) => {
  const loaded = await loadForUser(payload);
  if (loaded.error) return loaded;
  const { state } = loaded;
  const node = findNode(state, payload.ingredient, 'ingredient');
  if (!node) return { error: `No ingredient matching "${payload.ingredient}".` };
  const allergen = String(payload.allergen || '').toLowerCase().trim().replace(/\s+/g, '-').replace(/^tree-nut$/, 'tree-nuts');
  if (!ALLERGENS.includes(allergen)) {
    return { error: `Unknown allergen "${payload.allergen}". Use one of: ${ALLERGENS.join(', ')}.` };
  }
  const mode = String(payload.mode || 'contains').toLowerCase();
  const copy = JSON.parse(JSON.stringify(state));
  const current = copy.nodes[node.key].declared;
  const next =
    mode === 'remove'
      ? { contains: current.contains.filter((a) => a !== allergen), may: current.may.filter((a) => a !== allergen) }
      : mode === 'may'
      ? { contains: current.contains, may: [...current.may, allergen] }
      : { contains: [...current.contains, allergen], may: current.may };

  const beforeProfiles = computeProfiles(copy);
  const beforeReleases = allReleaseStatuses(copy, beforeProfiles, computeLabelGaps(copy, beforeProfiles));
  const result = applyDeclaredChange(copy, node.key, normalise(next), 'simulation');
  if (!result) return { ingredient: `${node.key} ${node.name}`, outcome: 'No change: the ingredient already has that allergen status.' };
  const afterProfiles = computeProfiles(copy);
  const afterGaps = computeLabelGaps(copy, afterProfiles);
  const afterReleases = allReleaseStatuses(copy, afterProfiles, afterGaps);

  const labelsNeedingUpdate = Object.entries(afterGaps)
    .filter(([, g]) => g.missingContains.length || g.missingMay.length)
    .map(([k, g]) => `${k} ${copy.nodes[k].name}: add ${[...g.missingContains, ...g.missingMay.map((a) => `may contain ${a}`)].join(', ')}`);

  return {
    simulation: true,
    note: 'This is a what-if analysis on a copy of the data. Nothing was changed.',
    ingredient: `${node.key} ${node.name}`,
    change: result.changeText,
    itemsNeedingReverification: result.newlySuspect.map((k) => `${k} ${KIND_INFO[copy.nodes[k].kind].title}: ${copy.nodes[k].name}`),
    labelsNeedingUpdate,
    packagingRunsThatWouldBeBlocked: afterReleases
      .filter((r) => !r.ready && beforeReleases.find((b) => b.key === r.key)?.ready)
      .map((r) => `${r.key} ${r.name}`),
    totalDownstreamItems: descendantsOf(copy, node.key).length,
  };
};
