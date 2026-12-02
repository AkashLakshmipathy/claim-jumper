/** Ranks earned by lifetime gold. Shown in the game and as subreddit flair. */
export const TITLES = [
  { min: 0, name: 'Tenderfoot' },
  { min: 60, name: 'Prospector' },
  { min: 250, name: 'Sourdough' },
  { min: 600, name: 'Forty-Niner' },
  { min: 1200, name: 'Bonanza King' },
] as const;

export const titleFor = (gold: number): string => {
  let name: string = TITLES[0].name;
  for (const t of TITLES) if (gold >= t.min) name = t.name;
  return name;
};

/** Gold still needed for the next title, or null at the top. */
export const toNextTitle = (
  gold: number
): { name: string; need: number } | null => {
  const next = TITLES.find((t) => t.min > gold);
  return next ? { name: next.name, need: next.min - gold } : null;
};

/** Flair text. Reddit flair CSV cannot hold commas, so none appear here. */
export const flairText = (gold: number, sheriff: boolean): string =>
  sheriff ? `★ Sheriff · ${gold} gold` : `⛏ ${titleFor(gold)} · ${gold} gold`;
