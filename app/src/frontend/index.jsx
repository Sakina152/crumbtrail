/**
 * Crumbtrail project page (Jira > project > "Crumbtrail" tab).
 *
 * Tabs:
 *  - Release gates : is each packaging run safe to ship? (READY / BLOCKED + why)
 *  - Alerts        : every item that needs re-verification after a change
 *  - Allergen matrix: what each product really contains vs. what its label says
 *  - Follow the crumbs: pick an ingredient and see its whole downstream trail
 *  - Activity      : audit log
 *  - Guided demo   : one-click supplier change for the sample factory
 */
import React, { useEffect, useState, useCallback, useRef } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Strong,
  Button,
  ButtonGroup,
  Lozenge,
  Badge,
  SectionMessage,
  Spinner,
  Tabs,
  TabList,
  Tab,
  TabPanel,
  DynamicTable,
  Select,
  User,
  List,
  ListItem,
  Tooltip,
  Label,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  ALLERGENS,
  ALLERGEN_NAMES,
  KIND_TITLES,
  IssueLink,
  KindLozenge,
  AllergenTags,
  ItemStatus,
  cardStyle,
  dangerCardStyle,
  okCardStyle,
  timeAgo,
} from './common';

const heroStyle = xcss({
  padding: 'space.300',
  borderRadius: 'border.radius.200',
  backgroundColor: 'color.background.accent.orange.subtlest',
});

// ---------------------------------------------------------------------------
// Release gates
// ---------------------------------------------------------------------------

const ReleaseCard = ({ release, busy, onReverify, onEvidence }) => (
  <Box xcss={release.ready ? okCardStyle : dangerCardStyle}>
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center" shouldWrap>
        <Inline space="space.100" alignBlock="center">
          <IssueLink issueKey={release.key} />
          <Heading size="small">{release.name}</Heading>
        </Inline>
        {release.ready ? (
          <Lozenge appearance="success" isBold>READY TO SHIP</Lozenge>
        ) : (
          <Lozenge appearance="removed" isBold>{`BLOCKED · ${release.blockers.length}`}</Lozenge>
        )}
      </Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>Products:</Text>
        {release.products.map((p) => (
          <IssueLink key={p} issueKey={p} />
        ))}
        <Text color="color.text.subtlest">{`· ${release.scopeSize} upstream items checked`}</Text>
      </Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>Allergens on this run:</Text>
        <AllergenTags profile={release.allergens} />
      </Inline>
      {release.blockers.length > 0 && (
        <Stack space="space.100">
          {release.blockers.map((b, i) => (
            <Box key={`${b.key}-${i}`} xcss={cardStyle}>
              <Inline spread="space-between" alignBlock="center" shouldWrap space="space.100">
                <Stack space="space.050">
                  <Inline space="space.100" alignBlock="center">
                    <IssueLink issueKey={b.key} />
                    <KindLozenge kind={b.kind} />
                    {b.severity === 'critical' ? (
                      <Lozenge appearance="removed" isBold>Critical</Lozenge>
                    ) : (
                      <Lozenge appearance="moved">Review</Lozenge>
                    )}
                  </Inline>
                  <Text>{b.message}</Text>
                </Stack>
                {b.severity === 'review' && (
                  <Button isDisabled={busy} onClick={() => onReverify(b.key)}>
                    Re-verify
                  </Button>
                )}
                {b.severity === 'critical' && (
                  <Text color="color.text.danger">Update the label artwork first</Text>
                )}
              </Inline>
            </Box>
          ))}
        </Stack>
      )}
      {release.ready && (
        <Inline>
          <Button isDisabled={busy} onClick={() => onEvidence(release.key)}>
            Post release evidence to Jira
          </Button>
        </Inline>
      )}
    </Stack>
  </Box>
);

// ---------------------------------------------------------------------------
// Allergen matrix
// ---------------------------------------------------------------------------

const MatrixCell = ({ status }) => {
  switch (status) {
    case 'contains':
      return <Lozenge appearance="inprogress">Contains</Lozenge>;
    case 'may':
      return <Lozenge appearance="moved">May</Lozenge>;
    case 'undeclared':
      return (
        <Tooltip content="Product contains it but the label does not declare it">
          <Lozenge appearance="removed" isBold>Undeclared</Lozenge>
        </Tooltip>
      );
    case 'undeclared-may':
      return (
        <Tooltip content="Precautionary statement missing from the label">
          <Lozenge appearance="removed">No warning</Lozenge>
        </Tooltip>
      );
    case 'over':
      return (
        <Tooltip content="Label declares it, but the product no longer contains it">
          <Lozenge>Over-declared</Lozenge>
        </Tooltip>
      );
    default:
      return <Text color="color.text.subtlest">–</Text>;
  }
};

const AllergenMatrix = ({ matrix }) => {
  const head = {
    cells: [
      { key: 'product', content: 'Product' },
      { key: 'label', content: 'Label' },
      ...ALLERGENS.map((a) => ({ key: a, content: ALLERGEN_NAMES[a] })),
    ],
  };
  const rows = matrix.map((row) => ({
    key: row.key,
    cells: [
      {
        key: 'product',
        content: (
          <Stack space="space.025">
            <IssueLink issueKey={row.key} />
            <Text size="small">{row.name}</Text>
          </Stack>
        ),
      },
      { key: 'label', content: row.labelKey ? <IssueLink issueKey={row.labelKey} /> : <Text>none</Text> },
      ...ALLERGENS.map((a) => ({ key: a, content: <MatrixCell status={row.cells[a]} /> })),
    ],
  }));
  return (
    <Stack space="space.150">
      <Text>
        Computed live from every ingredient through each recipe, compared with what each label declares.
      </Text>
      <DynamicTable head={head} rows={rows} />
    </Stack>
  );
};

// ---------------------------------------------------------------------------
// Status tiles
// ---------------------------------------------------------------------------

const tileStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  backgroundColor: 'elevation.surface.sunken',
  minWidth: '160px',
});
const tileDangerStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  backgroundColor: 'color.background.danger',
  minWidth: '160px',
});
const tileWarnStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  backgroundColor: 'color.background.warning',
  minWidth: '160px',
});

const Tile = ({ value, label, tone }) => (
  <Box xcss={tone === 'danger' ? tileDangerStyle : tone === 'warning' ? tileWarnStyle : tileStyle}>
    <Stack space="space.050">
      <Heading size="xlarge">{String(value)}</Heading>
      <Text>{label}</Text>
    </Stack>
  </Box>
);

// ---------------------------------------------------------------------------
// Impact map: five columns from supplier to packaging line
// ---------------------------------------------------------------------------

const MAP_COLUMNS = [
  { title: 'Ingredients', kinds: ['ingredient'] },
  { title: 'Recipes', kinds: ['recipe'] },
  { title: 'Products', kinds: ['product'] },
  { title: 'Labels & HACCP', kinds: ['label', 'haccp'] },
  { title: 'Packaging runs', kinds: ['release'] },
];

const columnStyle = xcss({ width: '19%', minWidth: '150px' });
const nodeBase = { padding: 'space.100', borderRadius: 'border.radius.100', borderWidth: 'border.width', borderStyle: 'solid' };
const nodeStyles = {
  ok: xcss({ ...nodeBase, borderColor: 'color.border.success', backgroundColor: 'elevation.surface' }),
  warn: xcss({ ...nodeBase, borderColor: 'color.border.warning', backgroundColor: 'color.background.warning' }),
  danger: xcss({ ...nodeBase, borderColor: 'color.border.danger', backgroundColor: 'color.background.danger' }),
  dim: xcss({ ...nodeBase, borderColor: 'color.border.disabled', backgroundColor: 'color.background.disabled' }),
};

const nodeTone = (n) => {
  if (n.blocking || n.blocked) return 'danger';
  if (n.suspect) return 'warn';
  return 'ok';
};

const nodeBadge = (n) => {
  if (n.blocking) return <Lozenge appearance="removed" isBold>Mismatch</Lozenge>;
  if (n.blocked) return <Lozenge appearance="removed" isBold>Blocked</Lozenge>;
  if (n.suspect) return <Lozenge appearance="moved">Review</Lozenge>;
  if (n.kind === 'release') return <Lozenge appearance="success" isBold>Ready</Lozenge>;
  return null;
};

const ImpactMap = ({ nodes, ingredients, selected, onSelect }) => {
  const trail = new Set(selected ? [selected, ...(ingredients.find((i) => i.key === selected)?.trail || [])] : []);
  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>
          {selected
            ? `Following the crumbs from ${selected}: ${trail.size - 1} downstream item(s). Click another ingredient, or `
            : 'Click an ingredient to follow its crumbtrail all the way to the packaging line.'}
        </Text>
        {selected && (
          <Button appearance="subtle" spacing="compact" onClick={() => onSelect(null)}>
            show everything
          </Button>
        )}
      </Inline>
      <Inline space="space.150" alignBlock="start">
        {MAP_COLUMNS.map((col) => (
          <Box key={col.title} xcss={columnStyle}>
            <Stack space="space.075">
              <Heading size="xxsmall">{col.title}</Heading>
              {nodes
                .filter((n) => col.kinds.includes(n.kind))
                .map((n) => {
                  const dimmed = selected && !trail.has(n.key);
                  if (n.kind === 'ingredient') {
                    return (
                      <Button
                        key={n.key}
                        shouldFitContainer
                        appearance={selected === n.key ? 'primary' : n.suspect ? 'warning' : 'default'}
                        onClick={() => onSelect(selected === n.key ? null : n.key)}
                      >
                        {n.short.split(' — ')[0]}
                      </Button>
                    );
                  }
                  return (
                    <Box key={n.key} xcss={dimmed ? nodeStyles.dim : nodeStyles[nodeTone(n)]}>
                      <Stack space="space.025">
                        <Inline space="space.050" alignBlock="center" shouldWrap>
                          <IssueLink issueKey={n.key} />
                          {n.kind === 'haccp' && <Lozenge>HACCP</Lozenge>}
                          {!dimmed && nodeBadge(n)}
                        </Inline>
                        <Text size="small" color={dimmed ? 'color.text.disabled' : 'color.text'}>{n.short}</Text>
                      </Stack>
                    </Box>
                  );
                })}
            </Stack>
          </Box>
        ))}
      </Inline>
    </Stack>
  );
};

// ---------------------------------------------------------------------------
// What-if simulator (read-only)
// ---------------------------------------------------------------------------

const MODE_OPTIONS = [
  { label: 'now CONTAINS it', value: 'contains' },
  { label: 'now MAY CONTAIN it', value: 'may' },
  { label: 'no longer contains it', value: 'remove' },
];

const WhatIf = ({ ingredients }) => {
  const [ingredient, setIngredient] = useState(null);
  const [allergen, setAllergen] = useState(null);
  const [mode, setMode] = useState(MODE_OPTIONS[0]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);

  const ingredientOptions = ingredients.map((i) => ({ label: i.name, value: i.key }));
  const allergenOptions = ALLERGENS.map((a) => ({ label: ALLERGEN_NAMES[a], value: a }));

  const simulate = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    const res = await invoke('simulate', { ingredientKey: ingredient.value, allergen: allergen.value, mode: mode.value });
    if (res?.error) setError(res.error);
    else setResult(res);
    setRunning(false);
  };

  return (
    <Stack space="space.200">
      <Text>
        A supplier sends a new specification. Before you accept it, see exactly what it would touch.{' '}
        <Strong>Nothing is changed</Strong>: this runs on a copy of your trace graph.
      </Text>
      <Inline space="space.150" alignBlock="end" shouldWrap>
        <Box xcss={xcss({ minWidth: '260px' })}>
          <Stack space="space.050">
            <Label labelFor="wi-ingredient">If this ingredient…</Label>
            <Select id="wi-ingredient" options={ingredientOptions} value={ingredient} onChange={setIngredient} placeholder="Choose ingredient" />
          </Stack>
        </Box>
        <Box xcss={xcss({ minWidth: '200px' })}>
          <Stack space="space.050">
            <Label labelFor="wi-mode">…</Label>
            <Select id="wi-mode" options={MODE_OPTIONS} value={mode} onChange={setMode} />
          </Stack>
        </Box>
        <Box xcss={xcss({ minWidth: '160px' })}>
          <Stack space="space.050">
            <Label labelFor="wi-allergen">allergen</Label>
            <Select id="wi-allergen" options={allergenOptions} value={allergen} onChange={setAllergen} placeholder="e.g. Peanut" />
          </Stack>
        </Box>
        <Button appearance="primary" isDisabled={!ingredient || !allergen || running} onClick={simulate}>
          {running ? 'Simulating…' : 'Simulate'}
        </Button>
      </Inline>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      {result && result.noChange && (
        <SectionMessage appearance="information"><Text>No change: the ingredient already has that allergen status.</Text></SectionMessage>
      )}
      {result && !result.noChange && (
        <Stack space="space.200">
          <SectionMessage
            appearance={result.blockedRuns.length || result.labels.length ? 'warning' : 'success'}
            title={`${result.ingredient.name}: ${result.change}`}
          >
            <Text>
              {`${result.reverify.length} item(s) would need re-verification, ${result.labels.length} label(s) would need new artwork and ${result.blockedRuns.length} packaging run(s) would be blocked.`}
            </Text>
          </SectionMessage>
          {result.blockedRuns.length > 0 && (
            <Stack space="space.075">
              <Heading size="xxsmall">Packaging runs that would be blocked</Heading>
              {result.blockedRuns.map((r) => (
                <Box key={r.key} xcss={dangerCardStyle}>
                  <Inline space="space.100" alignBlock="center"><IssueLink issueKey={r.key} /><Text>{r.name}</Text></Inline>
                </Box>
              ))}
            </Stack>
          )}
          {result.labels.length > 0 && (
            <Stack space="space.075">
              <Heading size="xxsmall">Label artwork that would need updating</Heading>
              {result.labels.map((l) => (
                <Box key={l.key} xcss={cardStyle}>
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <IssueLink issueKey={l.key} />
                    <Text>{l.name}</Text>
                    <Lozenge appearance="removed">{`add: ${l.add.join(', ')}`}</Lozenge>
                  </Inline>
                </Box>
              ))}
            </Stack>
          )}
          {result.reverify.length > 0 && (
            <Stack space="space.075">
              <Heading size="xxsmall">Items that would need re-verification</Heading>
              <Inline space="space.100" shouldWrap>
                {result.reverify.map((i) => (
                  <Box key={i.key} xcss={cardStyle}>
                    <Inline space="space.050" alignBlock="center">
                      <IssueLink issueKey={i.key} />
                      <KindLozenge kind={i.kind} />
                    </Inline>
                  </Box>
                ))}
              </Inline>
            </Stack>
          )}
        </Stack>
      )}
    </Stack>
  );
};

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

const App = () => {
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState(0);
  const [mapSelected, setMapSelected] = useState(null);
  const busyRef = useRef(false);

  /** Call a resolver that returns the full project view, with busy/error handling. */
  const run = useCallback(async (name, payload, successNotice, goToTab) => {
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invoke(name, payload);
      if (res?.error) setError(res.error);
      else {
        setView(res);
        if (successNotice) setNotice(typeof successNotice === 'function' ? successNotice(res) : successNotice);
        if (typeof goToTab === 'number') setTab(goToTab);
      }
    } catch (e) {
      setError(e.message || String(e));
    }
    busyRef.current = false;
    setBusy(false);
  }, []);

  useEffect(() => {
    run('getProjectView');
  }, [run]);

  // Quietly refresh every 15 seconds so edits made elsewhere in Jira (picked
  // up by the trigger) appear without reloading the page.
  useEffect(() => {
    const timer = setInterval(async () => {
      if (busyRef.current) return;
      try {
        const res = await invoke('getProjectView');
        if (res && !res.error && !busyRef.current) setView(res);
      } catch (e) {
        // ignore background refresh errors
      }
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  if (!view && !error) {
    return (
      <Inline alignInline="center">
        <Spinner size="large" />
      </Inline>
    );
  }

  const header = (
    <Box xcss={heroStyle}>
      <Stack space="space.100">
        <Heading size="medium">Every recall leaves a crumbtrail.</Heading>
        <Text>
          Crumbtrail follows each ingredient change to every recipe, product,
          label and packaging run — <Strong>before it ships</Strong>.
        </Text>
      </Stack>
    </Box>
  );

  const messages = (
    <>
      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance="success">
          <Text>{notice}</Text>
        </SectionMessage>
      )}
    </>
  );

  // ---- Not set up yet: onboarding ----
  if (!view?.setUp) {
    return (
      <Stack space="space.300">
        {header}
        {messages}
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Heading size="medium">Get started in one click</Heading>
            <Text>
              Load <Strong>Sunrise Foods</Strong>, a sample dips &amp; bakery plant. Crumbtrail creates about 30 regular
              Jira work items in this space and links them into a trace graph:
            </Text>
            <List type="unordered">
              <ListItem>10 supplier ingredients with allergen specs</ListItem>
              <ListItem>5 recipes and 6 products (SKUs)</ListItem>
              <ListItem>6 label artworks, 2 HACCP allergen-changeover controls</ListItem>
              <ListItem>3 packaging runs ready to ship</ListItem>
            </List>
            <Text>
              Allergens are plain Jira labels such as <Strong>contains-sesame</Strong> or{' '}
              <Strong>may-contain-peanut</Strong>, so you can edit them with normal Jira tools.
            </Text>
            <Inline space="space.100" alignBlock="center">
              <Button appearance="primary" isDisabled={busy} onClick={() => run('loadSample', {}, 'Sunrise Foods is loaded. Every packaging run starts green — now try the Guided demo tab.')}>
                {busy ? 'Creating sample factory…' : 'Load sample factory'}
              </Button>
              {busy && <Spinner />}
            </Inline>
            <Text color="color.text.subtlest">
              Prefer your own data? Open any work item and use the Crumbtrail panel to start tracking it.
            </Text>
          </Stack>
        </Box>
      </Stack>
    );
  }

  const blocked = view.releases.filter((r) => !r.ready).length;
  const critical = view.matrix.reduce(
    (n, row) => n + Object.values(row.cells).filter((c) => c === 'undeclared' || c === 'undeclared-may').length,
    0
  );

  const reverify = (issueKey) => run('reverify', { issueKey, view: 'project' }, `${issueKey} re-verified and signed off.`);
  const evidence = (releaseKey) =>
    run('postEvidence', { releaseKey }, `Release evidence posted as a comment on ${releaseKey}.`);

  const alertRows = view.suspects.map((s) => ({
    key: s.key,
    cells: [
      { key: 'item', content: <Stack space="space.025"><IssueLink issueKey={s.key} /><Text size="small">{s.name}</Text></Stack> },
      { key: 'kind', content: <KindLozenge kind={s.kind} /> },
      { key: 'why', content: <Text>{s.reasons[s.reasons.length - 1].message}</Text> },
      { key: 'since', content: <Text>{timeAgo(s.since)}</Text> },
      {
        key: 'action',
        content: s.blocking ? (
          <Text color="color.text.danger">Fix label first</Text>
        ) : (
          <Button isDisabled={busy} onClick={() => reverify(s.key)}>Re-verify</Button>
        ),
      },
    ],
  }));

  const sampleTarget = view.sample?.demoTarget;

  return (
    <Stack space="space.300">
      {header}
      {messages}

      {/* Status tiles */}
      <Inline space="space.200" shouldWrap alignBlock="stretch">
        <Tile value={blocked} label={blocked === 1 ? 'packaging run blocked' : 'packaging runs blocked'} tone={blocked ? 'danger' : null} />
        <Tile value={critical} label="label mismatches (recall risk)" tone={critical ? 'danger' : null} />
        <Tile value={view.suspects.length} label="items to re-verify" tone={view.suspects.length ? 'warning' : null} />
        <Tile value={view.mapNodes.length} label="items traced in Jira" />
      </Inline>
      <Inline space="space.100" alignBlock="center" spread="space-between" shouldWrap>
        <Text color="color.text.subtlest">
          {Object.entries(view.counts).map(([k, n]) => `${n} ${KIND_TITLES[k].toLowerCase()}${n > 1 ? 's' : ''}`).join(' · ')}
          {' · updates automatically'}
        </Text>
        <Inline space="space.100" alignBlock="center">
          {busy && <Spinner />}
          <Button isDisabled={busy} onClick={() => run('rescanAll', {}, (r) => `Re-scan complete: ${r.changes} change(s) found in Jira.`)}>
            Re-scan Jira
          </Button>
        </Inline>
      </Inline>

      <Tabs id="crumbtrail-tabs" selected={tab} onChange={(index) => setTab(index)}>
        <TabList>
          <Tab>Release gates</Tab>
          <Tab>Impact map</Tab>
          <Tab>What if?</Tab>
          <Tab>
            <Inline space="space.050" alignBlock="center">
              <Text>Alerts</Text>
              <Badge appearance={view.suspects.length ? 'important' : 'default'}>{view.suspects.length}</Badge>
            </Inline>
          </Tab>
          <Tab>Allergen matrix</Tab>
          <Tab>Activity</Tab>
          <Tab>Guided demo</Tab>
        </TabList>

        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            <Stack space="space.200">
              {view.releases.length === 0 && <Text>No packaging runs are tracked yet.</Text>}
              {view.releases.map((r) => (
                <ReleaseCard key={r.key} release={r} busy={busy} onReverify={reverify} onEvidence={evidence} />
              ))}
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            <ImpactMap
              nodes={view.mapNodes}
              ingredients={view.ingredients}
              selected={mapSelected}
              onSelect={setMapSelected}
            />
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            <WhatIf ingredients={view.ingredients} />
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            {alertRows.length === 0 ? (
              <SectionMessage appearance="success" title="No open alerts">
                <Text>Every tracked item is verified against its latest upstream data.</Text>
              </SectionMessage>
            ) : (
              <DynamicTable
                head={{
                  cells: [
                    { key: 'item', content: 'Item' },
                    { key: 'kind', content: 'Kind' },
                    { key: 'why', content: 'Why it needs review' },
                    { key: 'since', content: 'Since' },
                    { key: 'action', content: '' },
                  ],
                }}
                rows={alertRows}
              />
            )}
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            <AllergenMatrix matrix={view.matrix} />
          </Box>
        </TabPanel>


        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            <Stack space="space.100">
              {view.log.map((entry, i) => (
                <Box key={i} xcss={cardStyle}>
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Lozenge appearance={entry.level === 'warning' ? 'moved' : entry.level === 'success' ? 'success' : 'default'}>
                      {timeAgo(entry.at)}
                    </Lozenge>
                    {entry.issueKey && <IssueLink issueKey={entry.issueKey} />}
                    <Text>{entry.text}</Text>
                    {entry.actor && entry.actor !== 'system' && <User accountId={entry.actor} />}
                  </Inline>
                </Box>
              ))}
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box xcss={xcss({ paddingBlock: 'space.200', width: '100%' })}>
            {sampleTarget ? (
              <Stack space="space.200">
                <SectionMessage appearance="discovery" title="Scenario: a supplier quietly reformulates">
                  <Text>{view.sample.story}</Text>
                </SectionMessage>
                <Text>
                  <Strong>Option A — do it like a real user:</Strong> open <IssueLink issueKey={sampleTarget} /> and add the
                  labels <Strong>contains-sesame</Strong> and <Strong>may-contain-peanut</Strong>. Crumbtrail's Jira
                  trigger picks the edit up within seconds (press Re-scan Jira if you are impatient).
                </Text>
                <Text>
                  <Strong>Option B — one click:</Strong> Crumbtrail edits the same labels for you.
                </Text>
                <ButtonGroup>
                  <Button
                    appearance="primary"
                    isDisabled={busy}
                    onClick={() =>
                      run('applyDemoChange', {}, 'Supplier change applied: Atlas Spice Co. now ships harissa with sesame and a peanut warning.', 0)
                    }
                  >
                    Apply supplier change
                  </Button>
                  <Button
                    appearance="subtle"
                    isDisabled={busy}
                    onClick={() => run('resetSample', {}, 'Sample factory reset: all packaging runs are green again.', 0)}
                  >
                    Reset demo
                  </Button>
                </ButtonGroup>
                <Text>
                  Then: open a flagged label, click <Strong>Add missing declarations</Strong> (the artwork update),
                  re-verify the affected items, and watch the packaging run turn <Strong>READY</Strong>.
                </Text>
              </Stack>
            ) : (
              <Text>The guided demo is available when the sample factory is loaded.</Text>
            )}
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
