/**
 * Small UI building blocks shared by the project page and the issue panel.
 * Only @forge/react (UI Kit) components may be used here.
 */
import React from 'react';
import { Inline, Lozenge, Link, Text, Box, xcss, Tooltip } from '@forge/react';

export const ALLERGENS = ['milk', 'egg', 'fish', 'shellfish', 'tree-nuts', 'peanut', 'wheat', 'soy', 'sesame'];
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

export const KIND_TITLES = {
  ingredient: 'Ingredient',
  recipe: 'Recipe',
  product: 'Product',
  label: 'Label artwork',
  haccp: 'HACCP control',
  release: 'Packaging run',
};

export const KIND_OPTIONS = Object.entries(KIND_TITLES).map(([value, label]) => ({ value, label }));

/** Card-like container used across screens. */
export const cardStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface',
});

export const dangerCardStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width.outline',
  borderStyle: 'solid',
  borderColor: 'color.border.danger',
  backgroundColor: 'color.background.danger',
});

export const okCardStyle = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border.success',
  backgroundColor: 'elevation.surface',
});

/** Indentation styles for the trail tree, one per depth level. */
const INDENTS = ['space.0', 'space.300', 'space.600', 'space.800', 'space.1000', 'space.1000'];
export const indentStyles = INDENTS.map((space) => xcss({ paddingInlineStart: space }));

/** Link to a Jira issue by key. */
export const IssueLink = ({ issueKey }) => <Link href={`/browse/${issueKey}`}>{issueKey}</Link>;

export const KindLozenge = ({ kind }) => <Lozenge appearance="new">{KIND_TITLES[kind] || kind}</Lozenge>;

/** Shows an allergen profile as coloured lozenges. */
export const AllergenTags = ({ profile, emptyText = 'No allergens' }) => {
  if (!profile || (!profile.contains.length && !profile.may.length)) {
    return <Text color="color.text.subtlest">{emptyText}</Text>;
  }
  return (
    <Inline space="space.050" shouldWrap>
      {profile.contains.map((a) => (
        <Lozenge key={`c-${a}`} appearance="inprogress" isBold>
          {ALLERGEN_NAMES[a]}
        </Lozenge>
      ))}
      {profile.may.map((a) => (
        <Tooltip key={`m-${a}`} content="Precautionary: may contain">
          <Lozenge appearance="moved">{`May: ${ALLERGEN_NAMES[a]}`}</Lozenge>
        </Tooltip>
      ))}
    </Inline>
  );
};

/** Status lozenge for any tracked item. */
export const ItemStatus = ({ item }) => {
  if (item.blocking) return <Lozenge appearance="removed" isBold>Label mismatch</Lozenge>;
  if (item.suspect) return <Lozenge appearance="moved" isBold>Needs re-verification</Lozenge>;
  return <Lozenge appearance="success">Verified</Lozenge>;
};

/** "3 min ago" style relative time. */
export const timeAgo = (iso) => {
  if (!iso) return '';
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

/** One row of an upstream/downstream item list. */
export const ItemRow = ({ item }) => (
  <Box xcss={cardStyle}>
    <Inline space="space.100" alignBlock="center" shouldWrap spread="space-between">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <IssueLink issueKey={item.key} />
        <Text>{item.name}</Text>
      </Inline>
      <Inline space="space.050" alignBlock="center">
        <KindLozenge kind={item.kind} />
        <ItemStatus item={item} />
      </Inline>
    </Inline>
  </Box>
);
