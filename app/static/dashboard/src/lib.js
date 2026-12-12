/**
 * Small helpers shared by the dashboard views.
 */
import { router, requestJira } from '@forge/bridge';

export const ALLERGENS = ['milk', 'egg', 'fish', 'shellfish', 'tree-nuts', 'peanut', 'wheat', 'soy', 'sesame'];
export const ALLERGEN_NAMES = {
  milk: 'Milk', egg: 'Egg', fish: 'Fish', shellfish: 'Shellfish', 'tree-nuts': 'Tree nuts',
  peanut: 'Peanut', wheat: 'Wheat', soy: 'Soy', sesame: 'Sesame',
};
export const KIND_TITLES = {
  ingredient: 'Ingredient', recipe: 'Recipe', product: 'Product',
  label: 'Label artwork', haccp: 'HACCP control', release: 'Packaging run',
};

/** Open a Jira work item (same tab, like a normal Jira link). */
export const openIssue = (key) => router.navigate(`/browse/${key}`);

/** "3 min ago" */
export const timeAgo = (iso) => {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

/** Display names for account IDs, fetched once from Jira as the current user. */
const nameCache = {};
export const displayName = async (accountId) => {
  if (!accountId || accountId === 'system' || accountId === 'simulation') return null;
  if (!nameCache[accountId]) {
    nameCache[accountId] = requestJira(`/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((u) => u?.displayName || 'A teammate')
      .catch(() => 'A teammate');
  }
  return nameCache[accountId];
};

/** Strip kind prefixes from names for compact display. */
export const shortName = (name = '') =>
  name
    .replace(/^(Recipe|Label artwork):\s*/i, '')
    .replace(/^SKU\s*\d+\s*[—-]\s*/i, '')
    .replace(/\s*\((R-\d+|v\d+)\)$/i, '')
    .replace(/^Packaging run\s*/i, 'Run ')
    .replace(/\s+—\s+/, ' · ')
    .replace(/week\s*/i, 'wk ');
