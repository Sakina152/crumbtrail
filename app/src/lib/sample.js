/**
 * "Sunrise Foods" — a fictional dips & bakery plant used as sample data.
 *
 * Creates ~32 real Jira issues in the chosen project (standard issue type,
 * tagged with labels) and links them, so judges and new users can see the
 * whole flow without any setup. Everything is regular Jira data: you can open,
 * edit and search every item.
 *
 * The guided demo then applies a supplier reformulation to the harissa spice
 * blend (it now contains sesame and may contain peanut) and Crumbtrail follows
 * the trail to every recipe, product, label, HACCP control and packaging run.
 */
import { route } from '@forge/api';
import { labelsFromProfile, emptyProfile, profileFromLabels } from './allergens';
import { KIND_INFO } from './engine';
import { newState, saveState, addLog } from './store';
import {
  asUser,
  asApp,
  updateLabels,
  runLimited,
  adfDoc,
  adfParagraph,
  adfText,
  SUSPECT_LABEL,
} from './jira';

const P = (contains = [], may = []) => ({ contains, may });

// id, kind, summary, allergens (only for ingredients & labels), description
const ITEMS = [
  // Ingredients (with their supplier)
  ['tahini', 'ingredient', 'Tahini paste — Levant Mills', P(['sesame']), 'Supplier spec TAH-07 v4. Single-origin hulled sesame.'],
  ['chickpea', 'ingredient', 'Cooked chickpeas — Prairie Pulse Co.', P(), 'Supplier spec CHK-02 v2.'],
  ['oil', 'ingredient', 'High-oleic sunflower oil — Golden Fields', P(), 'Supplier spec OIL-11 v1.'],
  ['harissa', 'ingredient', 'Harissa spice blend — Atlas Spice Co.', P(), 'Supplier spec HAR-03 v5. Chilli, garlic, caraway, coriander, cumin.'],
  ['flour', 'ingredient', 'Wheat flour T55 — Northmill', P(['wheat']), 'Supplier spec FLR-55 v3.'],
  ['lentil', 'ingredient', 'Red lentil flour — Prairie Pulse Co.', P(), 'Supplier spec LEN-04 v2. Dedicated gluten-free mill.'],
  ['lecithin', 'ingredient', 'Soy lecithin — Emulsa', P(['soy']), 'Supplier spec LEC-01 v1.'],
  ['milk', 'ingredient', 'Whole milk powder — Valley Dairy', P(['milk']), 'Supplier spec MLK-26 v2.'],
  ['egg', 'ingredient', 'Free-range egg powder — Hilltop Farms', P(['egg']), 'Supplier spec EGG-09 v1.'],
  ['butter', 'ingredient', 'Unsalted butter — Valley Dairy', P(['milk']), 'Supplier spec BTR-12 v3.'],
  // Recipes
  ['r-hummus', 'recipe', 'Recipe: Classic Hummus (R-101)'],
  ['r-harissa', 'recipe', 'Recipe: Harissa Hummus (R-102)'],
  ['r-crackers', 'recipe', 'Recipe: Spicy Lentil Crackers (R-201)'],
  ['r-dip', 'recipe', 'Recipe: Smoky Pepper Dip (R-103)'],
  ['r-shortbread', 'recipe', 'Recipe: Butter Shortbread (R-202)'],
  // Products (SKUs)
  ['p-hummus', 'product', 'SKU 4001 — Classic Hummus 200g'],
  ['p-harissa', 'product', 'SKU 4002 — Harissa Hummus 200g'],
  ['p-crackers', 'product', 'SKU 5001 — Spicy Lentil Crackers 150g'],
  ['p-dip', 'product', 'SKU 4003 — Smoky Pepper Dip 180g'],
  ['p-shortbread', 'product', 'SKU 5002 — Butter Shortbread 120g'],
  ['p-box', 'product', 'SKU 9001 — Party Snack Box'],
  // Label artwork (declarations currently correct)
  ['l-hummus', 'label', 'Label artwork: Classic Hummus 200g (v3)', P(['sesame'])],
  ['l-harissa', 'label', 'Label artwork: Harissa Hummus 200g (v2)', P(['sesame'])],
  ['l-crackers', 'label', 'Label artwork: Spicy Lentil Crackers 150g (v4)', P(['wheat', 'soy'])],
  ['l-dip', 'label', 'Label artwork: Smoky Pepper Dip 180g (v1)', P(['milk'])],
  ['l-shortbread', 'label', 'Label artwork: Butter Shortbread 120g (v2)', P(['milk', 'egg', 'wheat'])],
  ['l-box', 'label', 'Label artwork: Party Snack Box (v1)', P(['milk', 'wheat', 'soy', 'sesame'])],
  // HACCP critical control points (allergen changeovers)
  ['h-line2', 'haccp', 'CCP-3 Allergen changeover — Line 2 (dips)'],
  ['h-line1', 'haccp', 'CCP-5 Allergen changeover — Line 1 (bakery)'],
  // Packaging runs
  ['rel-42', 'release', 'Packaging run #42 — Line 2, week 51'],
  ['rel-43', 'release', 'Packaging run #43 — Line 1, week 51'],
  ['rel-44', 'release', 'Packaging run #44 — Line 2, week 52'],
];

// [from, to] — "from feeds into to"
const EDGES = [
  ['tahini', 'r-hummus'], ['chickpea', 'r-hummus'], ['oil', 'r-hummus'],
  ['tahini', 'r-harissa'], ['chickpea', 'r-harissa'], ['oil', 'r-harissa'], ['harissa', 'r-harissa'],
  ['lentil', 'r-crackers'], ['flour', 'r-crackers'], ['oil', 'r-crackers'], ['harissa', 'r-crackers'], ['lecithin', 'r-crackers'],
  ['milk', 'r-dip'], ['oil', 'r-dip'], ['harissa', 'r-dip'],
  ['flour', 'r-shortbread'], ['butter', 'r-shortbread'], ['egg', 'r-shortbread'],
  ['r-hummus', 'p-hummus'], ['r-harissa', 'p-harissa'], ['r-crackers', 'p-crackers'], ['r-dip', 'p-dip'], ['r-shortbread', 'p-shortbread'],
  ['r-harissa', 'p-box'], ['r-crackers', 'p-box'], ['r-dip', 'p-box'],
  ['p-hummus', 'l-hummus'], ['p-harissa', 'l-harissa'], ['p-crackers', 'l-crackers'], ['p-dip', 'l-dip'], ['p-shortbread', 'l-shortbread'], ['p-box', 'l-box'],
  ['r-hummus', 'h-line2'], ['r-harissa', 'h-line2'], ['r-dip', 'h-line2'],
  ['r-crackers', 'h-line1'], ['r-shortbread', 'h-line1'],
  ['p-harissa', 'rel-42'], ['p-dip', 'rel-42'], ['p-box', 'rel-42'],
  ['p-crackers', 'rel-43'], ['p-shortbread', 'rel-43'],
  ['p-hummus', 'rel-44'],
];

/** The reformulation the guided demo applies to the harissa blend. */
export const DEMO_CHANGE = {
  itemId: 'harissa',
  newProfile: P(['sesame'], ['peanut']),
  story:
    'Atlas Spice Co. switched to a new blending facility. The updated spec (HAR-03 v6) adds sesame seeds and a "may contain peanut" warning.',
};

/** Pick a standard (non sub-task) issue type in the project, preferring "Task". */
const pickIssueType = async (projectKey) => {
  const project = await asUser(route`/rest/api/3/project/${projectKey}`);
  const types = (project.issueTypes || []).filter((t) => !t.subtask);
  if (!types.length) throw new Error('This project has no standard issue types to create items with.');
  return (types.find((t) => t.name === 'Task') || types[0]).id;
};

/** Pick a link type for visual links in Jira ("Relates" is present on every site by default). */
const pickLinkType = async () => {
  const data = await asUser(route`/rest/api/3/issueLinkType`);
  const types = data.issueLinkTypes || [];
  return (types.find((t) => t.name === 'Relates') || types[0])?.name;
};

/**
 * Create the sample factory in the given project and return the new state.
 * Issues are created as the current user, so Jira enforces their permissions.
 */
export const loadSampleFactory = async (projectKey, accountId) => {
  const issueTypeId = await pickIssueType(projectKey);

  // 1. Bulk-create all issues (Jira allows up to 50 per request).
  const issueUpdates = ITEMS.map(([, kind, summary, profile, description]) => ({
    fields: {
      project: { key: projectKey },
      issuetype: { id: issueTypeId },
      summary,
      labels: ['crumbtrail', KIND_INFO[kind].label, ...labelsFromProfile(profile || emptyProfile())],
      description: adfDoc(
        adfParagraph(adfText(`${KIND_INFO[kind].title} — Sunrise Foods sample data for Crumbtrail.`)),
        ...(description ? [adfParagraph(adfText(description))] : [])
      ),
    },
  }));
  const created = await asUser(route`/rest/api/3/issue/bulk`, {
    method: 'POST',
    body: JSON.stringify({ issueUpdates }),
  });
  if (created.errors && created.errors.length) {
    throw new Error(`Jira refused some sample issues: ${JSON.stringify(created.errors[0]).slice(0, 300)}`);
  }
  const keyById = {};
  ITEMS.forEach(([id], i) => {
    keyById[id] = created.issues[i].key;
  });

  // 2. Build Crumbtrail's own graph.
  const state = newState(projectKey);
  for (const [id, kind, summary, profile] of ITEMS) {
    state.nodes[keyById[id]] = {
      key: keyById[id],
      kind,
      name: summary,
      declared: ['ingredient', 'label'].includes(kind) ? profile || emptyProfile() : null,
    };
  }
  state.edges = EDGES.map(([from, to]) => [keyById[from], keyById[to]]);
  state.sample = { keyById, demoTarget: keyById[DEMO_CHANGE.itemId], story: DEMO_CHANGE.story };
  addLog(state, {
    actor: accountId,
    level: 'success',
    text: `Sample factory "Sunrise Foods" loaded: ${ITEMS.length} items, ${EDGES.length} trace links.`,
  });
  await saveState(state);

  // 3. Mirror the trace links as Jira issue links (nice to see in Jira; not
  //    required by the engine, so failures here are logged but not fatal).
  const linkType = await pickLinkType();
  if (linkType) {
    await runLimited(EDGES, 8, ([from, to]) =>
      asUser(route`/rest/api/3/issueLink`, {
        method: 'POST',
        body: JSON.stringify({
          type: { name: linkType },
          outwardIssue: { key: keyById[to] },
          inwardIssue: { key: keyById[from] },
        }),
      })
    );
  }
  return state;
};

/**
 * Guided demo, step 1: apply the supplier reformulation to the harissa blend.
 * This is a real edit of the Jira issue's labels; Crumbtrail then processes it
 * exactly like a manual edit.
 */
export const applyDemoChange = async (state) => {
  const key = state.sample?.demoTarget;
  if (!key || !state.nodes[key]) throw new Error('The sample factory is not loaded in this project.');
  const current = await asApp(route`/rest/api/3/issue/${key}?fields=labels`);
  const labels = current.fields.labels || [];
  const desired = labelsFromProfile(DEMO_CHANGE.newProfile);
  await updateLabels(key, {
    add: desired.filter((l) => !labels.includes(l)),
    remove: labels.filter((l) => /^(contains-|may-contain-)/.test(l) && !desired.includes(l)),
  });
  return key;
};

/**
 * Reset the sample factory to its original, all-green state so the demo can be
 * replayed. Restores allergen labels in Jira, removes alert flags and clears
 * alerts and sign-offs in Crumbtrail.
 */
export const resetSample = async (state, accountId) => {
  if (!state.sample) throw new Error('Only the sample factory can be reset.');
  const { keyById } = state.sample;
  const jobs = ITEMS.map(([id, kind, , profile]) => ({ key: keyById[id], kind, profile }));
  await runLimited(jobs, 6, async ({ key, kind, profile }) => {
    const issue = await asApp(route`/rest/api/3/issue/${key}?fields=labels`);
    const labels = issue.fields.labels || [];
    const desired = ['ingredient', 'label'].includes(kind) ? labelsFromProfile(profile || emptyProfile()) : [];
    await updateLabels(key, {
      add: desired.filter((l) => !labels.includes(l)),
      remove: labels.filter(
        (l) => l === SUSPECT_LABEL || (/^(contains-|may-contain-)/.test(l) && !desired.includes(l))
      ),
    });
    if (state.nodes[key] && state.nodes[key].declared) {
      state.nodes[key].declared = profileFromLabels(desired);
    }
  });
  state.suspects = {};
  state.verifications = {};
  addLog(state, { actor: accountId, level: 'info', text: 'Sample factory reset to its original state.' });
  await saveState(state);
  return state;
};
