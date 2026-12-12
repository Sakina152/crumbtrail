/**
 * Crumbtrail issue panel (shown on any Jira work item).
 *
 * - Untracked item: lets the user add it to the trace graph (choose kind and
 *   connect it to existing items) — this is how teams use their own data.
 * - Tracked item: shows its allergens, alerts, label gaps, release gate,
 *   upstream/downstream trail and sign-off history, with actions.
 */
import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Strong,
  Button,
  Lozenge,
  SectionMessage,
  Spinner,
  Select,
  Label,
  Textfield,
  User,
  List,
  ListItem,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  KIND_OPTIONS,
  KIND_TITLES,
  AllergenTags,
  ItemStatus,
  ItemRow,
  IssueLink,
  KindLozenge,
  cardStyle,
  timeAgo,
  ALLERGEN_NAMES,
} from './common';

const names = (list) => list.map((a) => ALLERGEN_NAMES[a]).join(', ');

/** Form for adding an untracked work item to the trace graph. */
const TrackForm = ({ view, busy, onTrack }) => {
  const [kind, setKind] = useState(null);
  const [inputs, setInputs] = useState([]);
  const [outputs, setOutputs] = useState([]);
  return (
    <Stack space="space.150">
      <Text>
        This work item isn't part of a Crumbtrail trace yet. Tell Crumbtrail what it is and how it connects —
        allergens are read from labels like <Strong>contains-sesame</Strong> or <Strong>may-contain-peanut</Strong>.
      </Text>
      <Stack space="space.050">
        <Label labelFor="ct-kind">What is this?</Label>
        <Select id="ct-kind" options={KIND_OPTIONS} onChange={(o) => setKind(o?.value)} placeholder="e.g. Ingredient" />
      </Stack>
      {view.options.length > 0 && (
        <>
          <Stack space="space.050">
            <Label labelFor="ct-inputs">Made from / fed by (upstream)</Label>
            <Select id="ct-inputs" isMulti options={view.options} onChange={(o) => setInputs((o || []).map((x) => x.value))} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="ct-outputs">Feeds into (downstream)</Label>
            <Select id="ct-outputs" isMulti options={view.options} onChange={(o) => setOutputs((o || []).map((x) => x.value))} />
          </Stack>
        </>
      )}
      <Inline>
        <Button appearance="primary" isDisabled={!kind || busy} onClick={() => onTrack({ kind, inputs, outputs })}>
          Track with Crumbtrail
        </Button>
      </Inline>
    </Stack>
  );
};

const App = () => {
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');

  const run = useCallback(async (name, payload) => {
    setBusy(true);
    setError(null);
    try {
      const res = await invoke(name, payload);
      if (res?.error) setError(res.error);
      else setView(res);
    } catch (e) {
      setError(e.message || String(e));
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    run('getIssueView');
  }, [run]);

  if (!view && !error) return <Spinner />;

  const errorBox = error && (
    <SectionMessage appearance="error">
      <Text>{error}</Text>
    </SectionMessage>
  );

  if (view && !view.tracked) {
    return (
      <Stack space="space.200">
        {errorBox}
        <TrackForm view={view} busy={busy} onTrack={(p) => run('trackIssue', p)} />
      </Stack>
    );
  }
  if (!view) return errorBox;

  const gap = view.labelGap;
  const latestReason = view.suspectInfo?.reasons?.[view.suspectInfo.reasons.length - 1];

  return (
    <Stack space="space.200">
      {errorBox}

      {/* Identity & status */}
      <Inline space="space.100" alignBlock="center" shouldWrap spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <KindLozenge kind={view.kind} />
          <ItemStatus item={view} />
        </Inline>
        <Inline space="space.100" alignBlock="center">
          {busy && <Spinner size="small" />}
          <Button appearance="subtle" isDisabled={busy} onClick={() => run('getIssueView')}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      {/* Allergens */}
      {view.kind === 'label' ? (
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text><Strong>Label declares:</Strong></Text>
            <AllergenTags profile={view.declared} emptyText="Nothing declared" />
          </Inline>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text><Strong>Product requires:</Strong></Text>
            <AllergenTags profile={view.required} />
          </Inline>
        </Stack>
      ) : (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text>
            <Strong>{view.kind === 'ingredient' ? 'Supplier spec (from labels):' : view.kind === 'haccp' ? 'Allergens on this line:' : 'Contains (computed):'}</Strong>
          </Text>
          <AllergenTags profile={view.allergens} />
        </Inline>
      )}

      {/* Label mismatch: must be fixed before sign-off */}
      {view.blocking && (
        <SectionMessage appearance="error" title="Label does not match the product">
          <Stack space="space.100">
            {gap.missingContains.length > 0 && <Text>{`Undeclared allergen(s): ${names(gap.missingContains)}`}</Text>}
            {gap.missingMay.length > 0 && <Text>{`Missing precautionary statement: may contain ${names(gap.missingMay)}`}</Text>}
            <Text>Update the artwork, then add the matching labels to this work item.</Text>
            <Inline>
              <Button appearance="primary" isDisabled={busy} onClick={() => run('applyRequiredDeclarations')}>
                Add missing declarations
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      )}

      {/* Re-verification needed */}
      {view.suspect && (
        <SectionMessage appearance="warning" title="Needs re-verification">
          <Stack space="space.100">
            {view.suspectInfo.reasons.map((r, i) => (
              <Text key={i}>{`• ${r.message}`}</Text>
            ))}
            <Text color="color.text.subtlest">{`Flagged ${timeAgo(view.suspectInfo.since)}`}</Text>
            {!view.blocking && (
              <Stack space="space.100">
                <Textfield
                  placeholder="Optional sign-off note (e.g. swab test passed, spec reviewed)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <Inline>
                  <Button appearance="primary" isDisabled={busy} onClick={() => run('reverify', { note })}>
                    Re-verify &amp; sign off
                  </Button>
                </Inline>
              </Stack>
            )}
          </Stack>
        </SectionMessage>
      )}

      {/* Release gate */}
      {view.release && (
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Heading size="xsmall">Release gate</Heading>
              {view.release.ready ? (
                <Lozenge appearance="success" isBold>READY TO SHIP</Lozenge>
              ) : (
                <Lozenge appearance="removed" isBold>BLOCKED</Lozenge>
              )}
            </Inline>
            <Text>{`${view.release.scopeSize} upstream items checked.`}</Text>
            {view.release.blockers.length > 0 && (
              <List type="unordered">
                {view.release.blockers.map((b, i) => (
                  <ListItem key={i}>
                    <Text>
                      <IssueLink issueKey={b.key} /> {b.message}
                    </Text>
                  </ListItem>
                ))}
              </List>
            )}
          </Stack>
        </Box>
      )}

      {!view.suspect && !view.blocking && !view.release && (
        <Text color="color.text.subtlest">{`No open alerts. A change here would reach ${view.impactCount} downstream item(s).`}</Text>
      )}

      {/* Trail */}
      {view.upstream.length > 0 && (
        <Stack space="space.075">
          <Heading size="xxsmall">Upstream</Heading>
          {view.upstream.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </Stack>
      )}
      {view.downstream.length > 0 && (
        <Stack space="space.075">
          <Heading size="xxsmall">{`Downstream (${view.impactCount} item(s) affected by a change here)`}</Heading>
          {view.downstream.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </Stack>
      )}

      {/* Sign-off history */}
      {view.verifications.length > 0 && (
        <Stack space="space.075">
          <Heading size="xxsmall">Sign-off history</Heading>
          {view.verifications.slice(0, 5).map((v, i) => (
            <Inline key={i} space="space.100" alignBlock="center" shouldWrap>
              <User accountId={v.by} />
              <Text>{`${timeAgo(v.at)}${v.note ? ` — "${v.note}"` : ''}`}</Text>
            </Inline>
          ))}
        </Stack>
      )}

      <Inline>
        <Button appearance="subtle" isDisabled={busy} onClick={() => run('untrackIssue')}>
          {`Stop tracking this ${(KIND_TITLES[view.kind] || 'item').toLowerCase()}`}
        </Button>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
