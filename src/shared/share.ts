import type { Reveal } from './api';
import { haulFor } from './scoring';
import { H, W, cellOf, plotLabel } from './types';

/**
 * One cell of the share grid. Only the player's own plots are coloured, so
 * the grid shows how their picks paid without listing the whole map.
 */
const mark = (reveal: Reveal, cell: number): string => {
  const picks = reveal.myPicks ?? [];
  if (!picks.includes(cell)) return '⬜';
  if (cell === reveal.map.lode) return '⭐';
  const take = haulFor(reveal.map.gold, reveal.counts, [cell]);
  if (take >= 20) return '🟨';
  return take > 0 ? '🟫' : '⬛';
};

/** Markdown comment a player can post after a closed day. Null if they did not dig. */
export const shareText = (reveal: Reveal): string | null => {
  if (reveal.practice || !reveal.myPicks || reveal.myHaul === null) return null;
  const rank = reveal.myRank !== null ? ` · rank ${reveal.myRank} of ${reveal.players}` : '';
  const lode = reveal.myPicks.includes(reveal.map.lode) ? ' · found the Mother Lode' : '';
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += mark(reveal, cellOf(x, y));
    rows.push(row);
  }
  const plots = reveal.myPicks.map((c) => plotLabel(c)).join(' ');
  // Two trailing spaces make a Markdown line break.
  return [
    `**Claim Jumper · Day ${reveal.day}**  `,
    `⛏ ${reveal.myHaul} gold${rank}${lode}  `,
    '',
    ...rows.map((r) => `${r}  `),
    '',
    `^(Dug ${plots} · ⭐ lode 🟨 20+ 🟫 some ⬛ none)`,
  ].join('\n');
};
