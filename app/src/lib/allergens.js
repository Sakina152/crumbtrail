/**
 * Allergen model for Crumbtrail.
 *
 * Allergen information lives directly on Jira issues as plain labels, so it is
 * visible, searchable (JQL) and editable with Jira's normal UI:
 *
 *   contains-sesame       -> the item definitely contains sesame
 *   may-contain-peanut    -> precautionary ("may contain") statement
 *
 * We use the nine major allergens recognised by US law (FALCPA + FASTER Act).
 * They cover the most common recall causes and keep the demo easy to follow.
 */

export const ALLERGENS = [
  'milk',
  'egg',
  'fish',
  'shellfish',
  'tree-nuts',
  'peanut',
  'wheat',
  'soy',
  'sesame',
];

/** Human-friendly names used in the UI and in Jira comments. */
export const ALLERGEN_NAMES = {
  milk: 'Milk',
  egg: 'Egg',
  fish: 'Fish',
  shellfish: 'Shellfish',
  'tree-nuts': 'Tree nuts',
  peanut: 'Peanut',
  wheat: 'Wheat',
  soy: 'Soy',
  sesame: 'Sesame',
};

const CONTAINS_PREFIX = 'contains-';
const MAY_PREFIX = 'may-contain-';

/** An empty allergen profile. Always create a fresh object (never share). */
export const emptyProfile = () => ({ contains: [], may: [] });

/**
 * Read an allergen profile out of a list of Jira labels.
 * Unknown allergen names are ignored so typos do not break the engine.
 */
export const profileFromLabels = (labels = []) => {
  const contains = new Set();
  const may = new Set();
  for (const raw of labels) {
    const label = String(raw).toLowerCase();
    // Check the longer prefix first: "may-contain-x" must not match "contains-".
    if (label.startsWith(MAY_PREFIX)) {
      const name = label.slice(MAY_PREFIX.length);
      if (ALLERGENS.includes(name)) may.add(name);
    } else if (label.startsWith(CONTAINS_PREFIX)) {
      const name = label.slice(CONTAINS_PREFIX.length);
      if (ALLERGENS.includes(name)) contains.add(name);
    }
  }
  return normalise({ contains: [...contains], may: [...may] });
};

/** Turn a profile back into Jira labels (used by the sample loader and demo). */
export const labelsFromProfile = (profile) => [
  ...profile.contains.map((a) => CONTAINS_PREFIX + a),
  ...profile.may.map((a) => MAY_PREFIX + a),
];

/** Is this label one of ours (an allergen label)? */
export const isAllergenLabel = (label) =>
  String(label).startsWith(CONTAINS_PREFIX) || String(label).startsWith(MAY_PREFIX);

/**
 * Normalise a profile: sort in canonical order and drop "may contain X"
 * when the item already definitely "contains X" (contains wins).
 */
export const normalise = (profile) => {
  const contains = ALLERGENS.filter((a) => profile.contains.includes(a));
  const may = ALLERGENS.filter((a) => profile.may.includes(a) && !contains.includes(a));
  return { contains, may };
};

/** Union of several profiles, e.g. all ingredients of a recipe. */
export const unionProfiles = (profiles) =>
  normalise({
    contains: profiles.flatMap((p) => p.contains),
    may: profiles.flatMap((p) => p.may),
  });

export const sameProfile = (a, b) =>
  JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));

/** What changed between two profiles. Used to explain alerts to humans. */
export const diffProfiles = (before, after) => ({
  addedContains: after.contains.filter((a) => !before.contains.includes(a)),
  removedContains: before.contains.filter((a) => !after.contains.includes(a)),
  addedMay: after.may.filter((a) => !before.may.includes(a)),
  removedMay: before.may.filter((a) => !after.may.includes(a)),
});

/**
 * Compare what a product really contains (computed from its recipe) with
 * what its label declares. Returns the gaps.
 *
 * - missingContains: allergen present but NOT declared -> recall risk (critical)
 * - missingMay: precautionary statement missing -> must be fixed before release
 * - overDeclared: label declares something the product no longer contains (info only)
 */
export const labelGaps = (required, declared) => {
  const missingContains = required.contains.filter((a) => !declared.contains.includes(a));
  const missingMay = required.may.filter(
    (a) => !declared.may.includes(a) && !declared.contains.includes(a)
  );
  const overDeclared = declared.contains.filter(
    (a) => !required.contains.includes(a) && !required.may.includes(a)
  );
  return { missingContains, missingMay, overDeclared };
};

export const hasBlockingGap = (gaps) =>
  gaps.missingContains.length > 0 || gaps.missingMay.length > 0;

/** "Sesame, Peanut" style list for messages. */
export const nameList = (allergens) => allergens.map((a) => ALLERGEN_NAMES[a] || a).join(', ');

/** One-line human description of a profile change, e.g. "+Sesame, +may contain Peanut". */
export const describeDiff = (d) => {
  const parts = [
    ...d.addedContains.map((a) => `+${ALLERGEN_NAMES[a]}`),
    ...d.addedMay.map((a) => `+may contain ${ALLERGEN_NAMES[a]}`),
    ...d.removedContains.map((a) => `−${ALLERGEN_NAMES[a]}`),
    ...d.removedMay.map((a) => `−may contain ${ALLERGEN_NAMES[a]}`),
  ];
  return parts.length ? parts.join(', ') : 'no allergen change';
};
