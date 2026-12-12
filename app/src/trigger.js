/**
 * Jira "issue updated" trigger.
 *
 * Fires whenever someone edits an issue. If the issue is a tracked ingredient
 * or label, we re-read its labels and let the engine propagate any allergen
 * change. Edits made by Crumbtrail itself are filtered out in the manifest
 * (ignoreSelf), so flagging issues never loops back into this function.
 */
import { loadState, projectKeyOf } from './lib/store';
import { DECLARING_KINDS } from './lib/engine';
import { syncIssues } from './lib/service';

export const onIssueUpdated = async (event) => {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;
  const state = await loadState(projectKeyOf(issueKey));
  const node = state?.nodes[issueKey];
  if (!node || !DECLARING_KINDS.includes(node.kind)) return;
  try {
    const results = await syncIssues(state, [issueKey], event.atlassianId || 'system', 'app');
    if (results.length) {
      console.log(`Crumbtrail processed change on ${issueKey}: ${results[0].changeText}, ${results[0].newlySuspect.length} new alert(s).`);
    }
  } catch (err) {
    console.error(`Crumbtrail failed to process ${issueKey}`, err);
  }
};
