import type { Reveal } from './api';
import { haulFor } from './scoring';
import { H, W, cellOf, plotLabel } from './types';

/** Colour for gold taken from one plot. */
const tier = (take: number): string =>
  take >= 20 ? '🟨' : take > 0 ? '🟫' : '⬛';

/**
 * One cell of the results grid. The player's own plots show how they paid,
 * the Mother Lode shows where it lay, the rest stay blank. The day is closed,
 * so nothing here spoils anyone's dig.
 */
const mark = (reveal: Reveal, cell: number): string => {
  const picks = reveal.myPicks ?? [];
  if (cell === reveal.map.lode) return picks.includes(cell) ? '⭐' : '💰';
  if (!picks.includes(cell)) return '⬜';
  return tier(haulFor(reveal.map.gold, reveal.counts, [cell], reveal.map.lode));
};

/** Markdown comment a player can post about a closed day. Null if they did not dig. */
export const shareText = (reveal: Reveal): string | null => {
  if (reveal.practice) return null;
  const badge = reveal.mySheriff;
  if (badge) {
    return [
      `**Claim Jumper · Day ${reveal.day}** · I drew this map ★  `,
      `My traps caught ${badge.caught} claim${badge.caught === 1 ? '' : 's'}. ${
        badge.solvers === 0
          ? 'Nobody solved my riddle.'
          : `${badge.solvers} solved my riddle.`
      }  `,
      `Bounty: ${badge.bounty} gold.`,
    ].join('\n');
  }
  if (!reveal.myPicks || reveal.myHaul === null) return null;
  const rank =
    reveal.myRank !== null
      ? ` · rank ${reveal.myRank} of ${reveal.players}`
      : '';
  const lode = reveal.myPicks.includes(reveal.map.lode);
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += mark(reveal, cellOf(x, y));
    rows.push(row);
  }
  const finders =
    reveal.solved === 1 ? 'Only one digger' : `${reveal.solved} diggers`;
  // Two trailing spaces make a Markdown line break.
  return [
    `**Claim Jumper · Day ${reveal.day}**  `,
    `⛏ ${reveal.myHaul} gold${rank}${lode ? ' · found the Mother Lode ⭐' : ''}  `,
    '',
    ...rows.map((r) => `${r}  `),
    '',
    `${finders} found the lode at ${plotLabel(reveal.map.lode)}.  `,
    `^(⭐ my lode 💰 the lode 🟨 20+ 🟫 some ⬛ none)`,
  ].join('\n');
};

/**
 * Markdown comment for the moment a player files, on today's open map. It
 * names no plots: only what the player struck, so it spoils nothing.
 */
export const filedShareText = (
  day: number,
  gold: readonly number[],
  lode: boolean
): string => {
  // The lode is far richer than any other plot, so it is the largest of the three.
  const lodeAt = lode ? gold.indexOf(Math.max(...gold)) : -1;
  const marks = gold.map((g, i) => (i === lodeAt ? '⭐' : tier(g)));
  const total = gold.reduce((a, b) => a + b, 0);
  return [
    `**Claim Jumper · Day ${day}** · claims filed  `,
    `⛏ ${marks.join(' ')}  `,
    lode
      ? 'Struck the Mother Lode. Who else read the riddle right?  '
      : `${total} gold in the ground. The split comes at midnight UTC.  `,
    '^(No plots named. No spoilers.)',
  ].join('\n');
};
