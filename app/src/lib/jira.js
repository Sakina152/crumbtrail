/**
 * Thin helpers around the Jira Cloud REST API.
 *
 * asUser() calls run with the permissions of the person using the app, so Jira
 * itself enforces access. asApp() calls are used for Crumbtrail's own
 * bookkeeping (flag labels and audit comments); those changes are ignored by
 * our trigger (ignoreSelf), which prevents feedback loops. Before any asApp()
 * write that a user initiated, we check that user may edit issues in the project.
 */
import api, { route } from '@forge/api';

export const SUSPECT_LABEL = 'ct-suspect';

/** Call Jira and return parsed JSON, throwing a readable error on failure. */
const call = async (requester, path, options = {}) => {
  const res = await requester.requestJira(path, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 204) return null;
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Jira API ${res.status}: ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : null;
};

export const asUser = (path, options) => call(api.asUser(), path, options);
export const asApp = (path, options) => call(api.asApp(), path, options);

/**
 * Throw unless the current user can browse AND edit issues in the project.
 * Used before Crumbtrail writes to Jira on the user's behalf.
 */
export const assertCanEdit = async (projectKey) => {
  const data = await asUser(
    route`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=BROWSE_PROJECTS,EDIT_ISSUES`
  );
  const perms = data?.permissions || {};
  if (!perms.BROWSE_PROJECTS?.havePermission || !perms.EDIT_ISSUES?.havePermission) {
    throw new Error('You need permission to browse and edit issues in this project to do that.');
  }
};

/** Read one issue's summary and labels as the user (respects their access). */
export const getIssueBasics = async (issueKey, mode = 'user') => {
  const fn = mode === 'app' ? asApp : asUser;
  const issue = await fn(route`/rest/api/3/issue/${issueKey}?fields=summary,labels,issuetype,project`);
  return {
    key: issue.key,
    id: issue.id,
    summary: issue.fields.summary,
    labels: issue.fields.labels || [],
    projectKey: issue.fields.project?.key,
  };
};

/** Fetch labels for many issues at once with JQL (enhanced search endpoint). */
export const getLabelsForIssues = async (issueKeys, mode = 'user') => {
  const fn = mode === 'app' ? asApp : asUser;
  const result = {};
  // JQL "key in (...)" — chunk to keep the query reasonably short.
  for (let i = 0; i < issueKeys.length; i += 50) {
    const chunk = issueKeys.slice(i, i + 50);
    const data = await fn(route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: JSON.stringify({
        jql: `key in (${chunk.join(',')})`,
        fields: ['labels', 'summary'],
        maxResults: 100,
      }),
    });
    for (const issue of data.issues || []) {
      result[issue.key] = { labels: issue.fields.labels || [], summary: issue.fields.summary };
    }
  }
  return result;
};

/** Add/remove labels on an issue. */
export const updateLabels = async (issueKey, { add = [], remove = [] }, mode = 'app') => {
  const fn = mode === 'app' ? asApp : asUser;
  const ops = [...add.map((l) => ({ add: l })), ...remove.map((l) => ({ remove: l }))];
  if (!ops.length) return;
  await fn(route`/rest/api/3/issue/${issueKey}`, {
    method: 'PUT',
    body: JSON.stringify({ update: { labels: ops } }),
  });
};

// ---------------------------------------------------------------------------
// Atlassian Document Format (ADF) builders for comments and descriptions
// ---------------------------------------------------------------------------

export const adfText = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
export const adfParagraph = (...content) => ({ type: 'paragraph', content });
export const adfMention = (accountId) => ({ type: 'mention', attrs: { id: accountId } });
export const adfDoc = (...content) => ({ type: 'doc', version: 1, content });
export const adfPanel = (panelType, ...content) => ({ type: 'panel', attrs: { panelType }, content });
export const adfBullets = (items) => ({
  type: 'bulletList',
  content: items.map((item) => ({ type: 'listItem', content: [adfParagraph(adfText(item))] })),
});
export const adfTable = (rows) => ({
  type: 'table',
  attrs: { isNumberColumnEnabled: false, layout: 'default' },
  content: rows.map((cells, rowIndex) => ({
    type: 'tableRow',
    content: cells.map((cell) => ({
      type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
      content: [adfParagraph(adfText(String(cell || '—')))],
    })),
  })),
});

/** Post a comment (ADF document) on an issue as the app. */
export const addComment = async (issueKey, doc) =>
  asApp(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    body: JSON.stringify({ body: doc }),
  });

/** Run async jobs with limited parallelism (keeps us friendly to rate limits). */
export const runLimited = async (items, limit, worker) => {
  const results = [];
  let index = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      try {
        results[current] = await worker(items[current], current);
      } catch (err) {
        console.error('runLimited job failed', err.message);
        results[current] = { error: err.message };
      }
    }
  });
  await Promise.all(lanes);
  return results;
};
