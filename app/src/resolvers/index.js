/**
 * Backend functions the UI calls with invoke('<name>', payload).
 * Every function derives the project / issue from the Forge context (never
 * from the payload alone) so a user cannot act on a project they're not in.
 */
import Resolver from '@forge/resolver';
import { loadState, saveState, newState, addLog, projectKeyOf, ensureIndexed } from '../lib/store';
import { profileFromLabels, labelsFromProfile, labelGaps, hasBlockingGap, nameList } from '../lib/allergens';
import {
  KINDS,
  KIND_INFO,
  DECLARING_KINDS,
  computeProfiles,
  computeLabelGaps,
  requiredForLabel,
  releaseStatus,
  reverify,
  wouldCreateCycle,
} from '../lib/engine';
import { syncIssues, unflagVerified, buildProjectView, buildIssueView, buildTrail, simulateIngredientChange } from '../lib/service';
import { loadSampleFactory, applyDemoChange, resetSample } from '../lib/sample';
import {
  assertCanEdit,
  getIssueBasics,
  updateLabels,
  addComment,
  adfDoc,
  adfParagraph,
  adfText,
  adfMention,
  adfTable,
  adfPanel,
} from '../lib/jira';

const resolver = new Resolver();

/** Project key for project-page and issue-panel contexts. */
const projectFromContext = (context) => {
  const ext = context.extension || {};
  if (ext.project?.key) return ext.project.key;
  if (ext.issue?.key) return projectKeyOf(ext.issue.key);
  throw new Error('Crumbtrail must be opened from a Jira project or issue.');
};

/** Wrap a handler so errors reach the UI as { error } instead of a crash. */
const safe = (fn) => async (req) => {
  try {
    return await fn(req);
  } catch (err) {
    console.error(err);
    return { error: err.message || String(err) };
  }
};

/**
 * The work item an action targets: the issue the panel is open on, or (from the
 * project page) an issue key in the payload, which must belong to the project
 * in the current context.
 */
const targetIssue = (payload, context) => {
  const ext = context.extension || {};
  if (ext.issue?.key) return ext.issue.key;
  const key = String(payload?.issueKey || '').toUpperCase();
  if (!key || projectKeyOf(key) !== projectFromContext(context)) {
    throw new Error('That item belongs to another project.');
  }
  return key;
};

const requireState = async (projectKey) => {
  const state = await loadState(projectKey);
  if (!state) throw new Error('Crumbtrail is not set up in this project yet.');
  return state;
};

// ---------------------------------------------------------------------------
// Project page
// ---------------------------------------------------------------------------

resolver.define(
  'getProjectView',
  safe(async ({ context }) => {
    const projectKey = projectFromContext(context);
    const state = await loadState(projectKey);
    if (!state) return { projectKey, setUp: false };
    await ensureIndexed(projectKey);
    return { setUp: true, ...buildProjectView(state) };
  })
);

resolver.define(
  'loadSample',
  safe(async ({ context }) => {
    const projectKey = projectFromContext(context);
    await assertCanEdit(projectKey);
    const existing = await loadState(projectKey);
    if (existing && Object.keys(existing.nodes).length) {
      throw new Error('Crumbtrail already has data in this project.');
    }
    const state = await loadSampleFactory(projectKey, context.accountId);
    return { setUp: true, ...buildProjectView(state) };
  })
);

resolver.define(
  'applyDemoChange',
  safe(async ({ context }) => {
    const projectKey = projectFromContext(context);
    await assertCanEdit(projectKey);
    const state = await requireState(projectKey);
    const key = await applyDemoChange(state);
    // Our own (app) edit is ignored by the trigger, so process it right away.
    await syncIssues(state, [key], context.accountId, 'app');
    return { setUp: true, ...buildProjectView(state) };
  })
);

resolver.define(
  'resetSample',
  safe(async ({ context }) => {
    const projectKey = projectFromContext(context);
    await assertCanEdit(projectKey);
    const state = await requireState(projectKey);
    await resetSample(state, context.accountId);
    return { setUp: true, ...buildProjectView(state) };
  })
);

/** Re-read every tracked item from Jira (catches edits made while triggers were missed, e.g. CSV imports). */
resolver.define(
  'rescanAll',
  safe(async ({ context }) => {
    const projectKey = projectFromContext(context);
    const state = await requireState(projectKey);
    const results = await syncIssues(state, Object.keys(state.nodes), context.accountId, 'user');
    return { setUp: true, changes: results.length, ...buildProjectView(state) };
  })
);

resolver.define(
  'getTrail',
  safe(async ({ payload, context }) => {
    const state = await requireState(projectFromContext(context));
    if (!state.nodes[payload.rootKey]) throw new Error('Unknown item.');
    return buildTrail(state, payload.rootKey);
  })
);

/** What-if simulation for the project page (read-only). */
resolver.define(
  'simulate',
  safe(async ({ payload, context }) => {
    const state = await requireState(projectFromContext(context));
    return simulateIngredientChange(state, payload.ingredientKey, payload.allergen, payload.mode);
  })
);

/** Post a signed audit-evidence summary on a READY packaging run. */
resolver.define(
  'postEvidence',
  safe(async ({ payload, context }) => {
    const projectKey = projectFromContext(context);
    await assertCanEdit(projectKey);
    const state = await requireState(projectKey);
    const releaseKey = payload.releaseKey;
    if (state.nodes[releaseKey]?.kind !== 'release') throw new Error('That is not a packaging run.');
    const profiles = computeProfiles(state);
    const gaps = computeLabelGaps(state, profiles);
    const status = releaseStatus(state, releaseKey, profiles, gaps);
    if (!status.ready) throw new Error('This packaging run is blocked; resolve the alerts first.');

    const rows = [['Product', 'Contains', 'May contain', 'Label', 'Last sign-off']];
    for (const productKey of status.products) {
      const labelKey = state.edges.find(([f, t]) => f === productKey && state.nodes[t]?.kind === 'label')?.[1];
      const lastSignOff = (state.verifications[labelKey] || [])[0] || (state.verifications[productKey] || [])[0];
      rows.push([
        `${productKey} ${state.nodes[productKey].name}`,
        nameList(profiles[productKey].contains) || 'none',
        nameList(profiles[productKey].may) || 'none',
        labelKey ? `${labelKey} matches` : 'no label linked',
        lastSignOff ? new Date(lastSignOff.at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'original approval',
      ]);
    }
    await addComment(
      releaseKey,
      adfDoc(
        adfPanel(
          'success',
          adfParagraph(adfText('Crumbtrail: allergen release evidence', [{ type: 'strong' }])),
          adfParagraph(
            adfText(`All ${status.scopeSize} upstream items verified; every label matches its product. Recorded by `),
            adfMention(context.accountId),
            adfText(` on ${new Date().toISOString().slice(0, 10)}.`)
          )
        ),
        adfTable(rows)
      )
    );
    addLog(state, { actor: context.accountId, issueKey: releaseKey, level: 'success', text: `Release evidence posted on ${status.name}.` });
    await saveState(state);
    return { setUp: true, ...buildProjectView(state) };
  })
);

/** Details of one item for the project page's side drawer. */
resolver.define(
  'getNodeView',
  safe(async ({ payload, context }) => {
    const issueKey = targetIssue(payload, context);
    const state = await requireState(projectKeyOf(issueKey));
    if (!state.nodes[issueKey]) throw new Error(`${issueKey} is not tracked by Crumbtrail.`);
    return { issueKey, ...buildIssueView(state, issueKey) };
  })
);

// ---------------------------------------------------------------------------
// Issue panel
// ---------------------------------------------------------------------------

/** Options for the "track this issue" form: other tracked items to connect to. */
const connectOptions = (state, exceptKey) =>
  Object.values(state?.nodes || {})
    .filter((n) => n.key !== exceptKey)
    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name))
    .map((n) => ({ label: `${n.key} · ${KIND_INFO[n.kind].title}: ${n.name}`, value: n.key }));

resolver.define(
  'getIssueView',
  safe(async ({ context }) => {
    const issueKey = context.extension.issue.key;
    const state = await loadState(projectKeyOf(issueKey));
    if (state?.nodes[issueKey] && DECLARING_KINDS.includes(state.nodes[issueKey].kind)) {
      // Scan on open: picks up an edit even if the trigger hasn't run yet.
      await syncIssues(state, [issueKey], context.accountId, 'user');
    }
    if (!state || !state.nodes[issueKey]) {
      return { tracked: false, issueKey, setUp: Boolean(state), options: connectOptions(state, issueKey) };
    }
    return { issueKey, ...buildIssueView(state, issueKey) };
  })
);

resolver.define(
  'trackIssue',
  safe(async ({ payload, context }) => {
    const issueKey = context.extension.issue.key;
    const projectKey = projectKeyOf(issueKey);
    await assertCanEdit(projectKey);
    const { kind, inputs = [], outputs = [] } = payload;
    if (!KINDS.includes(kind)) throw new Error('Pick what kind of item this is.');
    const state = (await loadState(projectKey)) || newState(projectKey);
    const issue = await getIssueBasics(issueKey, 'user');
    state.nodes[issueKey] = {
      key: issueKey,
      kind,
      name: issue.summary,
      declared: DECLARING_KINDS.includes(kind) ? profileFromLabels(issue.labels) : null,
    };
    const newEdges = [
      ...inputs.map((k) => [k, issueKey]),
      ...outputs.map((k) => [issueKey, k]),
    ];
    for (const [from, to] of newEdges) {
      if (!state.nodes[from] || !state.nodes[to]) continue;
      if (state.edges.some(([f, t]) => f === from && t === to)) continue;
      if (wouldCreateCycle(state, from, to)) throw new Error(`Linking ${from} → ${to} would create a loop.`);
      state.edges.push([from, to]);
    }
    addLog(state, {
      actor: context.accountId,
      issueKey,
      text: `${issue.summary} is now tracked as ${KIND_INFO[kind].title.toLowerCase()} (${newEdges.length} link(s)).`,
    });
    await saveState(state);
    await updateLabels(issueKey, { add: ['crumbtrail', KIND_INFO[kind].label] }, 'app');
    return { issueKey, ...buildIssueView(state, issueKey) };
  })
);

resolver.define(
  'untrackIssue',
  safe(async ({ context }) => {
    const issueKey = context.extension.issue.key;
    const projectKey = projectKeyOf(issueKey);
    await assertCanEdit(projectKey);
    const state = await requireState(projectKey);
    const node = state.nodes[issueKey];
    if (!node) return { tracked: false, issueKey, setUp: true, options: connectOptions(state, issueKey) };
    delete state.nodes[issueKey];
    delete state.suspects[issueKey];
    state.edges = state.edges.filter(([f, t]) => f !== issueKey && t !== issueKey);
    addLog(state, { actor: context.accountId, issueKey, text: `${node.name} is no longer tracked.` });
    await saveState(state);
    await updateLabels(issueKey, { remove: [KIND_INFO[node.kind].label, 'ct-suspect'] }, 'app');
    return { tracked: false, issueKey, setUp: true, options: connectOptions(state, issueKey) };
  })
);

/** Re-verify (sign off) an item. Works from the issue panel or the project page. */
resolver.define(
  'reverify',
  safe(async ({ payload, context }) => {
    const projectKey = projectFromContext(context);
    const issueKey = targetIssue(payload, context);
    await assertCanEdit(projectKey);
    const state = await requireState(projectKey);
    // Make sure we judge the latest label data before signing off.
    await syncIssues(state, [issueKey], context.accountId, 'user');
    const { wasSuspect } = reverify(state, issueKey, context.accountId, payload.note);
    await saveState(state);
    if (wasSuspect) await unflagVerified(state, issueKey, context.accountId, payload.note);
    return payload.view === 'project'
      ? { setUp: true, ...buildProjectView(state) }
      : { issueKey, ...buildIssueView(state, issueKey) };
  })
);

/**
 * For label artwork with gaps: add the missing allergen declarations to the
 * Jira issue (models "artwork updated by the packaging team").
 */
resolver.define(
  'applyRequiredDeclarations',
  safe(async ({ payload, context }) => {
    const issueKey = targetIssue(payload, context);
    const projectKey = projectKeyOf(issueKey);
    await assertCanEdit(projectKey);
    const state = await requireState(projectKey);
    const node = state.nodes[issueKey];
    if (node?.kind !== 'label') throw new Error('Only label artwork items have declarations.');
    const profiles = computeProfiles(state);
    const required = requiredForLabel(state, issueKey, profiles);
    const gaps = labelGaps(required, node.declared);
    if (hasBlockingGap(gaps)) {
      const add = labelsFromProfile({ contains: gaps.missingContains, may: gaps.missingMay });
      await updateLabels(issueKey, { add }, 'app');
      await syncIssues(state, [issueKey], context.accountId, 'app');
    }
    return payload?.view === 'project'
      ? { setUp: true, ...buildProjectView(state) }
      : { issueKey, ...buildIssueView(state, issueKey) };
  })
);

export const handler = resolver.getDefinitions();

