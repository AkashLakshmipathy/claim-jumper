import type { Reveal } from './api';
import { DEFAULT_SHERIFF } from './map';
import { haulFor, shareOf } from './scoring';
import { H, W, cellOf, plotLabel } from './types';

/** 1st, 2nd, 3rd, 4th… */
export const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

/** Who drew a map, for a comment's first line. */
const drawnBy = (sheriff: string): string =>
  sheriff === DEFAULT_SHERIFF
    ? 'map by the Company'
    : `map by Sheriff u/${sheriff}`;

/** One-line summary of how the player's rank moved from filing to the split. */
export const rankStory = (before: number | null, after: number): string =>
  before === null
    ? ''
    : after === before
      ? `Held ${ordinal(after)} from filing to the split.`
      : after < before
        ? `Climbed from ${ordinal(before)} to ${ordinal(after)} as the crowd went elsewhere.`
        : `Jumped from ${ordinal(before)} to ${ordinal(after)} by late diggers.`;

/** The player's costliest claim jump: who jumped and the share lost, or null. */
export const jumpOf = (
  reveal: Reveal
): {
  cell: number;
  names: string[];
  /** This player's share of the plot when they filed, and at the split. */
  before: number;
  after: number;
} | null => {
  const costly = reveal.jumps
    .map((jump) => {
      const diggers = reveal.counts[jump.cell] ?? 0;
      const gold = reveal.map.gold[jump.cell] ?? 0;
      const lode = jump.cell === reveal.map.lode;
      return {
        ...jump,
        before: shareOf(gold, Math.max(1, diggers - jump.names.length), lode),
        after: shareOf(gold, diggers, lode),
      };
    })
    // A jump on the capped lode can cost nothing; skip those.
    .filter((jump) => jump.before > jump.after)
    .sort((a, b) => b.before - b.after - (a.before - a.after));
  return costly[0] ?? null;
};

export const jumpLine = (reveal: Reveal, me: 'you' | 'I'): string => {
  const jump = jumpOf(reveal);
  const first = jump?.names[0];
  if (!jump || first === undefined) return '';
  const more = jump.names.length - 1;
  // u/name links in the app; shared comments use the plain name so nobody is pinged.
  const who = me === 'you' ? `u/${first}` : first;
  // Leave out the numbers when a jump cost 2 gold or less.
  const cost =
    jump.before - jump.after > 2
      ? `: ${me === 'I' ? 'my' : 'your'} share fell from ${jump.before} to ${jump.after}`
      : '';
  return `${who}${more > 0 ? ` and ${more} more` : ''} jumped ${plotLabel(jump.cell)} after ${me} filed${cost}.`;
};

/** Colour for gold taken from one plot. */
const tier = (take: number): string =>
  take >= 20 ? '🟨' : take > 0 ? '🟫' : '⬛';

/**
 * One results-grid cell: the player's plots by payout, the lode, the rest
 * blank. Only used once the day is closed, so it spoils nothing.
 */
const mark = (reveal: Reveal, cell: number): string => {
  const picks = reveal.myPicks ?? [];
  if (cell === reveal.map.lode) return picks.includes(cell) ? '⭐' : '💰';
  if (!picks.includes(cell)) return '⬜';
  return tier(haulFor(reveal.map.gold, reveal.counts, [cell], reveal.map.lode));
};

/**
 * A new player's line about their practice dig. It says it was practice, and
 * names no plots.
 */
const practiceShareText = (reveal: Reveal): string | null => {
  if (!reveal.myPicks || reveal.myHaul === null) return null;
  const place =
    reveal.myRank !== null
      ? `: would have placed ${ordinal(reveal.myRank)} of ${reveal.field}`
      : '';
  const lode = reveal.myPicks.includes(reveal.map.lode);
  return [
    `**Claim Jumper · practice dig** · Day ${reveal.day}’s map  `,
    `⛏ ${reveal.myHaul} gold${place}${lode ? ' · found the Mother Lode ⭐' : ''}  `,
    'First dig done. Today’s map is next: who’s jumping my claims?',
  ].join('\n');
};

/** Markdown comment a player can post about a closed day. Null if they did not dig. */
export const shareText = (reveal: Reveal): string | null => {
  if (reveal.practice) return practiceShareText(reveal);
  const badge = reveal.mySheriff;
  if (badge) {
    const best = [...badge.traps].sort((a, b) => b.caught - a.caught)[0];
    const trap =
      best && best.caught > 0
        ? ` (my ${best.kind === 'fools' ? 'fool’s gold' : 'forged paper'} on ${plotLabel(best.cell)} caught ${best.caught})`
        : '';
    return [
      `**Claim Jumper · Day ${reveal.day}** · I drew this map ★  `,
      `My traps caught ${badge.caught} claim${badge.caught === 1 ? '' : 's'}${trap}. ${
        badge.solvers === 0
          ? 'Nobody solved my riddle.'
          : `${badge.solvers} solved my riddle.`
      }  `,
      `Sheriff’s pay: ${badge.wage + badge.bounty} gold (${badge.wage} wage, ${badge.bounty} bounty). Who walked into my traps?`,
    ].join('\n');
  }
  if (!reveal.myPicks || reveal.myHaul === null) return null;
  const rank =
    reveal.myRank !== null
      ? ` · ${ordinal(reveal.myRank)} of ${reveal.field}`
      : '';
  const story =
    reveal.myRank !== null ? rankStory(reveal.filedRank, reveal.myRank) : '';
  const lode = reveal.myPicks.includes(reveal.map.lode);
  const jumped = jumpLine(reveal, 'I');
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += mark(reveal, cellOf(x, y));
    rows.push(row);
  }
  const finders =
    reveal.solved === 1 ? 'Only one digger' : `${reveal.solved} diggers`;
  // The legend names only the marks this grid uses.
  const used = rows.join('');
  const legend = [
    ['⭐', 'my lode'],
    ['💰', 'the lode'],
    ['🟨', '20+'],
    ['🟫', 'some'],
    ['⬛', 'none'],
    ['⬜', 'not mine'],
  ]
    .filter(([mark]) => mark !== undefined && used.includes(mark))
    .map(([mark, means]) => `${mark} ${means}`)
    .join(' ');
  // Two trailing spaces make a Markdown line break.
  return [
    `**Claim Jumper · Day ${reveal.day}** · ${drawnBy(reveal.map.sheriff)}  `,
    `⛏ ${reveal.myHaul} gold${rank}${lode ? ' · found the Mother Lode ⭐' : ''}  `,
    ...(story ? [`${story}  `] : []),
    ...(jumped ? [`${jumped}  `] : []),
    '',
    ...rows.map((r) => `${r}  `),
    '',
    `${finders} found the lode at ${plotLabel(reveal.map.lode)}.  `,
    `^(${legend})`,
  ].join('\n');
};

/** Comment for filing on today's open map. Names no plots, so it spoils nothing. */
export const filedShareText = (filed: {
  day: number;
  sheriff: string;
  /** Gold under each picked plot. */
  gold: readonly number[];
  /** Diggers on each picked plot so far, the player included. */
  crowd: readonly number[];
  lode: boolean;
  /** Place in the race if the dig closed now, or null. */
  standing: { rank: number; of: number } | null;
}): string => {
  const { day, sheriff, gold, crowd, lode, standing } = filed;
  // The lode always outweighs other plots, so it's the max of the three.
  const lodeAt = lode ? gold.indexOf(Math.max(...gold)) : -1;
  const marks = gold.map((g, i) => (i === lodeAt ? '⭐' : tier(g)));
  const share = gold.reduce(
    (sum, g, i) => sum + shareOf(g, Math.max(1, crowd[i] ?? 1), i === lodeAt),
    0
  );
  const place =
    standing && standing.rank > 0
      ? ` · ${ordinal(standing.rank)} of ${standing.of} so far`
      : '';
  return [
    `**Claim Jumper · Day ${day}** · ${drawnBy(sheriff)}  `,
    `⛏ ${marks.join(' ')} · ${share} gold so far${place}  `,
    `${lode ? 'Struck the Mother Lode. ' : ''}Who’s jumping my claims before midnight UTC?  `,
    '^(No plots named. No spoilers.)',
  ].join('\n');
};
