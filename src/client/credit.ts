import { DEFAULT_SHERIFF } from '../shared/map';

/** Credit for a map: a player Sheriff by name, or the game's own. */
export const mapBy = (sheriff: string): string =>
  sheriff === DEFAULT_SHERIFF
    ? 'The Company\u2019s map'
    : `Sheriff u/${sheriff}`;
