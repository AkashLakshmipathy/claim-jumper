import type { SecretMap } from './types';

type Claim = 'rich' | 'poor' | 'trap' | 'lode' | 'assayTrue' | 'assayFalse';

/**
 * The fixed phrases a player can paint on a sign. Fixed phrases need no
 * moderation, and each one makes a claim the game can check at the reveal.
 */
export const PHRASES: readonly { text: string; claim: Claim }[] = [
  { text: 'Struck gold here', claim: 'rich' },
  { text: 'Dry hole', claim: 'poor' },
  { text: 'Sheriff’s trap', claim: 'trap' },
  { text: 'The Mother Lode is here', claim: 'lode' },
  { text: 'Trust the assay', claim: 'assayTrue' },
  { text: 'The assay lies', claim: 'assayFalse' },
];

export const validPhrase = (phrase: number): boolean =>
  Number.isInteger(phrase) && phrase >= 0 && phrase < PHRASES.length;

export const RICH_GOLD = 25;
export const POOR_GOLD = 10;

/** Was the sign telling the truth about its plot? */
export const signIsTrue = (
  phrase: number,
  map: SecretMap,
  cell: number
): boolean => {
  const gold = map.gold[cell] ?? 0;
  const trick = map.tricks[cell] ?? 'none';
  const forged = trick === 'forgedHigh' || trick === 'forgedLow';
  switch (PHRASES[phrase]?.claim) {
    case 'rich':
      return gold >= RICH_GOLD;
    case 'poor':
      return gold <= POOR_GOLD;
    case 'trap':
      return trick === 'fools' || trick === 'forgedHigh';
    case 'lode':
      return cell === map.lode;
    case 'assayTrue':
      return !forged;
    case 'assayFalse':
      return forged;
    default:
      return false;
  }
};

/** Does the sign invite people to dig its plot? */
export const signLures = (phrase: number): boolean => {
  const claim = PHRASES[phrase]?.claim;
  return claim === 'rich' || claim === 'lode';
};
