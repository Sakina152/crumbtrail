/**
 * Persistence for Crumbtrail, using Forge Key-Value Storage (KVS).
 *
 * We keep ONE document per Jira project. A food plant's trace graph is small
 * (tens to a few hundred items), so a single document is simple, fast and
 * well inside the KVS value limit (240 KiB). Shape:
 *
 * {
 *   projectKey: 'CG',
 *   loadedAt: ISO date,
 *   nodes: { [issueKey]: { key, kind, name, declared: {contains, may} } },
 *   edges: [[fromKey, toKey], ...],          // "from feeds into to"
 *   suspects: { [issueKey]: { since, reasons: [{ cause, message, at }] } },
 *   verifications: { [issueKey]: [{ by, at, note }] },
 *   log: [{ at, actor, issueKey, text, level }],   // newest first, capped
 *   sample: { ...keys of sample issues, used by the guided demo }
 * }
 */
import { kvs } from '@forge/kvs';

const LOG_LIMIT = 150;
const INDEX_KEY = 'crumbtrail:projects';

const keyFor = (projectKey) => `crumbtrail:state:${projectKey}`;

/** Load the state for a project, or null if Crumbtrail is not set up there. */
export const loadState = async (projectKey) => {
  if (!projectKey) return null;
  const state = await kvs.get(keyFor(projectKey));
  return state || null;
};

/** Save the state (trimming the activity log so the document stays small). */
export const saveState = async (state) => {
  state.log = (state.log || []).slice(0, LOG_LIMIT);
  await kvs.set(keyFor(state.projectKey), state);
  // Keep a small index of projects using Crumbtrail (used by the Rovo agent
  // when the user doesn't say which project they mean).
  const index = (await kvs.get(INDEX_KEY)) || [];
  if (!index.includes(state.projectKey)) await kvs.set(INDEX_KEY, [...index, state.projectKey]);
  return state;
};

/** Make sure a project with data is in the index (for data saved before the index existed). */
export const ensureIndexed = async (projectKey) => {
  const index = (await kvs.get(INDEX_KEY)) || [];
  if (!index.includes(projectKey)) await kvs.set(INDEX_KEY, [...index, projectKey]);
};

/** Project keys where Crumbtrail has data. */
export const listProjects = async () => (await kvs.get(INDEX_KEY)) || [];

export const deleteState = async (projectKey) => kvs.delete(keyFor(projectKey));

/** A brand new, empty state for a project. */
export const newState = (projectKey) => ({
  projectKey,
  loadedAt: new Date().toISOString(),
  nodes: {},
  edges: [],
  suspects: {},
  verifications: {},
  log: [],
  sample: null,
});

/** Add an activity log entry (newest first). */
export const addLog = (state, entry) => {
  state.log = [{ at: new Date().toISOString(), level: 'info', ...entry }, ...(state.log || [])];
};

/** Jira issue keys look like "ABC-123"; the project key is the part before the dash. */
export const projectKeyOf = (issueKey) => String(issueKey).replace(/-\d+$/, '');
