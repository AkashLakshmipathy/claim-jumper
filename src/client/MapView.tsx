import type { ReactNode } from 'react';
import { hashSeed, mulberry32 } from '../shared/rng';
import { DIG_MS, DIG_START, useCountUp } from './count';
import { CAMP_WORDS } from '../shared/scoring';
import {
  H,
  PLOTS,
  W,
  plotLabel,
  xOf,
  yOf,
  type LandmarkKind,
  type PublicMap,
  type SecretMap,
} from '../shared/types';

export type Layer = 'ground' | 'assay' | 'crowd';

/** Truth shown on top of the map once a day is over. */
export type Truth = { map: SecretMap; counts: number[] };

/** What the Sheriff sees while designing: the riddle walk and the tricks. */
export type Plan = {
  path: number[];
  lode: number | null;
  marks: { cell: number; label: string }[];
};

type Props = {
  map: PublicMap;
  layer: Layer;
  picks: readonly number[];
  onTap?: ((cell: number) => void) | undefined;
  truth?: Truth | undefined;
  plan?: Plan | undefined;
  /** Plots that carry signs from other players. One entry per sign. */
  signs?: readonly { cell: number }[] | undefined;
  /** Hide all evidence and show only the land. */
  bare?: boolean | undefined;
  /** Tapping a signpost reads it without staking the plot. */
  onSignTap?: ((cell: number) => void) | undefined;
  /** Gold dug up on the player's own plots, shown as soon as claims are filed. */
  found?: readonly { cell: number; gold: number; lode: boolean }[] | undefined;
  /** Dig the found gold up one plot at a time, as the claims are filed. */
  digging?: boolean | undefined;
  /** Plots ringed to draw the eye: where a first walk of the riddle may go. */
  pulse?: readonly number[] | undefined;
  /** Show assay papers on the clues view; without them it shows only diggers. */
  papers?: boolean | undefined;
};

/** Delay for a plot's part of the reveal, sweeping from the top-left corner. */
const sweep = (cell: number): string => `${(xOf(cell) + yOf(cell)) * 35}ms`;

const CELL = 100;
export const INK = '#2b2118';
const SEPIA = '#7a5c3a';
const GOLD = '#d1920f';
/** Fool's gold: a paler, greener brass than gold, and drawn as little cubes. */
const PYRITE = '#bcc04f';
const RED = '#a3301f';

const cx = (cell: number): number => xOf(cell) * CELL + CELL / 2;
const cy = (cell: number): number => yOf(cell) * CELL + CELL / 2;

/** Plain names, for the map key and the Sheriff's desk. The riddle never uses them. */
export const KIND_NAMES: Record<LandmarkKind, string> = {
  graveyard: 'Graveyard',
  chapel: 'Chapel',
  well: 'Well',
  gallows: 'Lone oak',
  mine: 'Mine',
  windmill: 'Windmill',
  saloon: 'Saloon',
  tower: 'Water tower',
};

/** Hand-inked landmark drawings, each inside a 44x44 box centred on 0,0. */
export const GLYPHS: Record<LandmarkKind, ReactNode> = {
  graveyard: (
    <>
      <path
        d="M-17 14v-12a6 6 0 0 1 12 0v12zM-1 14v-17a6 6 0 0 1 12 0v17zM13 14v-9a4 4 0 0 1 8 0v9z"
        fill="#efe3c8"
      />
      <path d="M-11 0v8M-14 3h6M5 -3v10M2 1h6M-21 14h44" />
    </>
  ),
  chapel: (
    <>
      <path
        d="M-14 16v-16l14 -10l14 10v16zM-4 16v-8a4 4 0 0 1 8 0v8"
        fill="#efe3c8"
      />
      <path d="M0 -10v-10M-4 -16h8" />
    </>
  ),
  well: (
    <>
      <path d="M-12 16v-10h24v10z" fill="#efe3c8" />
      <path d="M-12 6v-14M12 6v-14M-16 -8l16 -9l16 9zM0 -8v8M-12 11h24" />
      <rect x="-3" y="0" width="6" height="5" fill={INK} />
    </>
  ),
  gallows: (
    <>
      <path
        d="M-3 18v-14M3 18v-14M-3 4c-14 2 -18 -10 -10 -14c-2 -9 9 -13 13 -7c5 -7 16 -2 13 6c9 3 5 17 -6 15z"
        fill="#efe3c8"
      />
      <path d="M-14 18h28M0 4v-8M0 -1l-6 -5M0 -2l6 -5" />
    </>
  ),
  mine: (
    <>
      <path d="M-18 16l10 -26h16l10 26z" fill="#efe3c8" />
      <path d="M-9 16v-14h18v14z" fill={INK} />
      <path d="M-12 2h24M-9 2l-3 14M9 2l3 14" />
    </>
  ),
  windmill: (
    <>
      <path d="M-7 18l4 -20h6l4 20z" fill="#efe3c8" />
      <path d="M0 -4l-15 -13M0 -4l15 -13M0 -4l-13 11M0 -4l13 11" />
      <circle cx="0" cy="-4" r="2.4" fill={INK} />
    </>
  ),
  saloon: (
    <>
      <path d="M-17 16v-22h34v22zM-17 -6v-8h34v8" fill="#efe3c8" />
      <path d="M-5 16v-12h10v12M0 4v12M-13 -1h5v6h-5zM8 -1h5v6h-5z" />
    </>
  ),
  tower: (
    <>
      <path d="M-11 -2v-12q11 -6 22 0v12z" fill="#efe3c8" />
      <path d="M-9 -2l-5 20M9 -2l5 20M-11 8h22M-12 8l22 -10M12 8l-22 -10M-11 -8h22" />
    </>
  ),
};

/** Smooth river line through one point per row, running off both edges. */
const riverPath = (riverX: readonly number[]): string => {
  const pts = riverX.map((x, y) => ({
    x: x * CELL + CELL / 2,
    y: y * CELL + CELL / 2,
  }));
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) return '';
  let d = `M${first.x} ${-8} L${first.x} ${first.y - 30}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) continue;
    const midY = (a.y + b.y) / 2;
    d += ` C${a.x} ${midY} ${b.x} ${midY} ${b.x} ${b.y}`;
  }
  return `${d} L${last.x} ${H * CELL + 8}`;
};

/** Flecks of glitter. Positions are fixed for a given day and plot. */
export const Flecks = ({
  day,
  cell,
  look,
  pyrite,
}: {
  day: number;
  cell: number;
  look: number;
  pyrite: boolean;
}) => {
  const rng = mulberry32(hashSeed(`fleck-${day}-${cell}`));
  const x0 = xOf(cell) * CELL;
  const y0 = yOf(cell) * CELL;
  const color = pyrite ? PYRITE : GOLD;
  if (look === 0) {
    // Bare rock: a few dull scratches.
    return (
      <g
        stroke="#9a8a72"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.75"
      >
        {[0, 1, 2, 3].map((i) => {
          const x = x0 + 18 + rng() * 64;
          const y = y0 + 58 + rng() * 30;
          return (
            <path key={i} d={`M${x} ${y}l${5 + rng() * 6} ${-3 + rng() * 6}`} />
          );
        })}
      </g>
    );
  }
  const n = [0, 3, 7, 13][look] ?? 0;
  return (
    <g>
      {Array.from({ length: n }, (_, i) => {
        const x = x0 + 14 + rng() * 72;
        const y = y0 + 52 + rng() * 38;
        const r = 1.8 + rng() * (look === 3 ? 3.4 : 2.2);
        const star = look === 3 && i % 4 === 0;
        // Pyrite grows in cubes, gold in nuggets: the shape tells them apart
        // even where the colours are hard to see.
        if (pyrite) {
          const side = r * 1.9;
          return (
            <rect
              key={i}
              x={x - side / 2}
              y={y - side / 2}
              width={side}
              height={side}
              fill={color}
              stroke={INK}
              strokeWidth="0.6"
              transform={`rotate(${Math.round(rng() * 40)} ${x} ${y})`}
            />
          );
        }
        return star ? (
          <path
            key={i}
            d={`M${x} ${y - r * 2.4}L${x + r * 0.6} ${y - r * 0.6}L${x + r * 2.4} ${y}L${x + r * 0.6} ${y + r * 0.6}L${x} ${y + r * 2.4}L${x - r * 0.6} ${y + r * 0.6}L${x - r * 2.4} ${y}L${x - r * 0.6} ${y - r * 0.6}Z`}
            fill={color}
            stroke={INK}
            strokeWidth="0.6"
          />
        ) : (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={r}
            fill={color}
            stroke={INK}
            strokeWidth="0.5"
          />
        );
      })}
    </g>
  );
};

export const AssayTag = ({
  cell,
  lo,
  hi,
  smudged,
}: {
  cell: number;
  lo: number;
  hi: number;
  smudged: boolean;
}) => {
  // The paper spans most of the plot, with a gap to its neighbours; the range
  // and the seal each get their own space.
  const x = xOf(cell) * CELL + 4;
  const y = yOf(cell) * CELL + 48;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width="92"
        height="44"
        rx="2"
        fill="#fbf5e3"
        stroke={INK}
        strokeWidth="1.2"
        transform={`rotate(${(cell % 3) - 1} ${x + 46} ${y + 22})`}
      />
      {/* A set width, so the range fits its paper whatever serif the phone has. */}
      <text
        x={x + 35}
        y={y + 30}
        textAnchor="middle"
        fontSize="23"
        fontWeight="700"
        fill={INK}
        textLength={`${lo}–${hi}`.length * 12}
        lengthAdjust="spacingAndGlyphs"
      >
        {lo}&#8211;{hi}
      </text>
      {/*
        Two seals that differ in shape, not just shade, so they read on a phone:
        a clean ring with a tick is honest; a smeared blot with streaks is forged.
      */}
      {smudged ? (
        <g fill={RED}>
          <path
            d={`M${x + 74} ${y + 11}q9 -5 12 4q7 8 -3 13q-4 8 -12 3q-9 -3 -5 -12q0 -7 8 -8z`}
            opacity="0.75"
          />
          <path
            d={`M${x + 72} ${y + 33}l17 -3M${x + 75} ${y + 38}l13 -2`}
            stroke={RED}
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.6"
          />
        </g>
      ) : (
        <g
          fill="none"
          stroke={RED}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx={x + 80} cy={y + 22} r="9.5" strokeWidth="3" />
          <path d={`M${x + 75.5} ${y + 22.5}l3 3l6 -7`} strokeWidth="2.8" />
        </g>
      )}
    </g>
  );
};

/** A canvas tent, drawn with its door, at (x, y) for its top-left corner. */
export const Tent = ({ x, y }: { x: number; y: number }) => (
  <g strokeLinejoin="round" strokeLinecap="round">
    <path
      d={`M${x} ${y + 22}L${x + 13} ${y}L${x + 26} ${y + 22}Z`}
      fill="#f6efdc"
      stroke={INK}
      strokeWidth="2"
    />
    <path
      d={`M${x + 13} ${y + 22}L${x + 13} ${y + 9}L${x + 18} ${y + 22}`}
      fill={SEPIA}
      stroke={INK}
      strokeWidth="1.4"
    />
    <path
      d={`M${x + 13} ${y}l-3 -4M${x + 13} ${y}l3 -4`}
      stroke={INK}
      strokeWidth="1.6"
    />
  </g>
);

/**
 * How many dig a plot so far, as a small dark disc in its corner: the crowd
 * at a glance on the assay view, with no need to flip to the tents.
 */
export const DiggerBadge = ({
  cell,
  n,
  alone = false,
  corner = false,
}: {
  cell: number;
  n: number;
  /** No paper to pin it to: a bigger disc in the plot's lower half. */
  alone?: boolean;
  /** On the ground view: a small disc in the plot's lower-right corner. */
  corner?: boolean;
}) => {
  const x = xOf(cell) * CELL + (corner ? 87 : alone ? 50 : 90);
  const y = yOf(cell) * CELL + (corner ? 86 : alone ? 72 : 47);
  return (
    <g>
      <circle cx={x} cy={y} r={alone ? 16 : 11} fill={INK} />
      <text
        x={x}
        y={y + (alone ? 7 : 5.5)}
        textAnchor="middle"
        fontSize={alone ? 21 : 16}
        fontWeight="700"
        fill="#fbf5e3"
      >
        {n}
      </text>
    </g>
  );
};

/**
 * Where the townsfolk camp on one plot: a red wash and up to three tents, so
 * a crowded plot reads at a glance even when the map is small, and the
 * number of diggers seen there so far.
 */
const Camp = ({
  cell,
  tents,
  diggers,
}: {
  cell: number;
  tents: number;
  diggers: number | undefined;
}) => {
  const x = xOf(cell) * CELL;
  const y = yOf(cell) * CELL;
  const left = x + (CELL - (tents * 30 - 4)) / 2;
  return (
    <g>
      {tents > 0 && (
        <rect
          x={x}
          y={y}
          width={CELL}
          height={CELL}
          fill={RED}
          opacity={tents * 0.11}
        />
      )}
      {Array.from({ length: tents }, (_, i) => (
        <Tent key={i} x={left + i * 30} y={y + 52} />
      ))}
      {diggers !== undefined && diggers > 0 && (
        <text
          x={x + 50}
          y={y + 96}
          textAnchor="middle"
          fontSize="22"
          fontWeight="700"
          fill={INK}
          stroke="#efe3c8"
          strokeWidth="5"
          paintOrder="stroke"
        >
          {diggers}
        </text>
      )}
    </g>
  );
};

/**
 * What one plot holds, dug up: dust flies, the tally board pops out of the
 * ground and its number counts up. The Mother Lode throws sparks.
 */
const FoundGold = ({
  cell,
  gold,
  lode,
  delay,
  digging,
}: {
  cell: number;
  gold: number;
  lode: boolean;
  delay: number;
  digging: boolean;
}) => {
  const x = xOf(cell) * CELL;
  const y = yOf(cell) * CELL;
  const shown = useCountUp(gold, delay + 120, digging ? 420 : 0);
  const wait = { animationDelay: `${delay}ms` };
  return (
    <g>
      {digging && (
        <circle
          className="dust"
          style={wait}
          cx={x + 50}
          cy={y + 70}
          r="34"
          fill="#b89868"
        />
      )}
      {digging &&
        lode &&
        [0, 1, 2, 3, 4, 5].map((k) => (
          <path
            key={k}
            className="spark"
            style={{ animationDelay: `${delay + 160}ms` }}
            d={`M${x + 50} ${y + 70}l0 -54`}
            stroke={GOLD}
            strokeWidth="5"
            strokeLinecap="round"
            transform={`rotate(${k * 60 + 30} ${x + 50} ${y + 70})`}
          />
        ))}
      <g className="dig" style={wait}>
        <rect
          x={x + 6}
          y={y + 48}
          width="88"
          height="44"
          rx="3"
          fill={lode ? GOLD : '#fbf5e3'}
          stroke={INK}
          strokeWidth="2"
        />
        <text
          x={x + 50}
          y={y + 81}
          textAnchor="middle"
          fontSize="30"
          fontWeight="700"
          fill={INK}
        >
          {shown}
        </text>
      </g>
    </g>
  );
};

export const Stake = ({ cell, n }: { cell: number; n: number }) => {
  // Sized so the number stays readable when the map is about 330px wide.
  const x = xOf(cell) * CELL + 80;
  const y = yOf(cell) * CELL + 8;
  return (
    <g className="stake">
      <path
        d={`M${x} ${y}v38`}
        stroke={INK}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d={`M${x} ${y}l-38 13l38 14z`}
        fill={RED}
        stroke={INK}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <text
        x={x - 13}
        y={y + 20}
        textAnchor="middle"
        fontSize="18"
        fontWeight="700"
        fill="#fbf5e3"
      >
        {n}
      </text>
    </g>
  );
};

export const MapView = ({
  map,
  layer,
  picks,
  onTap,
  truth,
  plan,
  bare,
  signs,
  onSignTap,
  found,
  digging,
  pulse,
  papers = true,
}: Props) => {
  const { terrain, plots, day } = map;
  const cells = Array.from({ length: PLOTS }, (_, i) => i);
  const maxCount = truth ? Math.max(1, ...truth.counts) : 1;
  const railY = terrain.railY * CELL + CELL / 2;

  return (
    <svg
      className="map"
      viewBox="-30 -30 560 560"
      role="group"
      aria-label={`Survey map for day ${day}`}
      fontFamily="Georgia, 'Iowan Old Style', 'Times New Roman', serif"
    >
      <defs>
        <filter id="paper" x="0" y="0" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.035"
            numOctaves="4"
            seed={7}
            result="n"
          />
          <feColorMatrix
            in="n"
            type="matrix"
            values="0 0 0 0 0.42  0 0 0 0 0.30  0 0 0 0 0.16  0 0 0 0.9 -0.36"
          />
          <feComposite operator="in" in2="SourceGraphic" />
        </filter>
        <clipPath id="land">
          <rect x="0" y="0" width={W * CELL} height={H * CELL} />
        </clipPath>
      </defs>

      <rect x="-30" y="-30" width="560" height="560" fill="#e6d6b4" />
      <rect x="0" y="0" width={W * CELL} height={H * CELL} fill="#efe3c8" />
      <rect
        x="0"
        y="0"
        width={W * CELL}
        height={H * CELL}
        fill="#efe3c8"
        filter="url(#paper)"
        opacity="0.55"
      />

      {/* Heat from the crowd, once the truth is out. */}
      {truth &&
        cells.map((cell) => (
          <rect
            key={`h${cell}`}
            x={xOf(cell) * CELL}
            y={yOf(cell) * CELL}
            width={CELL}
            height={CELL}
            fill={RED}
            className="heat"
            style={{
              animationDelay: sweep(cell),
              opacity: ((truth.counts[cell] ?? 0) / maxCount) * 0.42,
            }}
          />
        ))}

      {/* River and railway. */}
      <g clipPath="url(#land)">
        <path
          d={riverPath(terrain.riverX)}
          fill="none"
          stroke="#7da3b3"
          strokeWidth="30"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d={riverPath(terrain.riverX)}
          fill="none"
          stroke="#dcebee"
          strokeWidth="2"
          strokeDasharray="14 18"
          opacity="0.9"
        />
      </g>
      <g stroke={INK} opacity={truth ? 0.3 : 1}>
        <path
          d={`M0 ${railY - 7}H${W * CELL}M0 ${railY + 7}H${W * CELL}`}
          strokeWidth="2.4"
        />
        {Array.from({ length: 25 }, (_, i) => (
          <path
            key={i}
            d={`M${10 + i * 20} ${railY - 12}v24`}
            strokeWidth="3"
          />
        ))}
      </g>

      {/* Evidence. */}
      {!truth &&
        !bare &&
        layer === 'ground' &&
        cells.map((cell) => {
          const plot = plots[cell];
          return plot ? (
            <Flecks
              key={`f${cell}`}
              day={day}
              cell={cell}
              look={plot.look}
              pyrite={plot.pyrite}
            />
          ) : null;
        })}
      {!truth &&
        !bare &&
        layer === 'assay' &&
        papers &&
        cells.map((cell) => {
          const plot = plots[cell];
          return plot ? (
            <AssayTag
              key={`a${cell}`}
              cell={cell}
              lo={plot.assayLo}
              hi={plot.assayHi}
              smudged={plot.smudged}
            />
          ) : null;
        })}
      {/* The crowd rides along on every view: glitter or papers, and diggers. */}
      {!truth &&
        !bare &&
        layer === 'ground' &&
        map.diggers &&
        cells.map((cell) => {
          const n = map.diggers?.[cell] ?? 0;
          return n > 0 ? (
            <DiggerBadge key={`n${cell}`} cell={cell} n={n} corner />
          ) : null;
        })}
      {!truth &&
        !bare &&
        layer === 'assay' &&
        map.diggers &&
        cells.map((cell) => {
          const n = map.diggers?.[cell] ?? 0;
          return n > 0 ? (
            <DiggerBadge key={`n${cell}`} cell={cell} n={n} alone={!papers} />
          ) : null;
        })}
      {!truth &&
        !bare &&
        layer === 'crowd' &&
        cells.map((cell) => (
          <Camp
            key={`c${cell}`}
            cell={cell}
            tents={map.camps?.[cell] ?? 0}
            diggers={map.diggers?.[cell]}
          />
        ))}

      {/* Landmarks. */}
      <g
        fill="none"
        stroke={INK}
        opacity={truth ? 0.6 : 1}
        strokeWidth="2.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {terrain.landmarks.map((l) => (
          <g
            key={`${l.kind}-${l.cell}`}
            transform={
              truth
                ? `translate(${xOf(l.cell) * CELL + 84} ${yOf(l.cell) * CELL + 15}) scale(0.4)`
                : picks.includes(l.cell)
                  ? `translate(${cx(l.cell) - 28} ${cy(l.cell) - 14}) scale(0.72)`
                  : `translate(${cx(l.cell) - 14} ${cy(l.cell) - 20}) scale(0.92)`
            }
          >
            {GLYPHS[l.kind]}
          </g>
        ))}
      </g>

      {/* Survey grid and labels. */}
      <g stroke={SEPIA} strokeWidth="1.3" strokeDasharray="5 5" opacity="0.8">
        {[1, 2, 3, 4].map((i) => (
          <path
            key={i}
            d={`M${i * CELL} 0V${H * CELL}M0 ${i * CELL}H${W * CELL}`}
          />
        ))}
      </g>
      <rect
        x="0"
        y="0"
        width={W * CELL}
        height={H * CELL}
        fill="none"
        stroke={INK}
        strokeWidth="3"
      />
      <g fontSize="15" fill={SEPIA} textAnchor="middle" fontWeight="700">
        {'ABCDE'.split('').map((c, i) => (
          <text key={c} x={i * CELL + 50} y={H * CELL + 21}>
            {c}
          </text>
        ))}
        {[1, 2, 3, 4, 5].map((n, i) => (
          <text key={n} x={-15} y={i * CELL + 56}>
            {n}
          </text>
        ))}
        <path d="M250 -24l-6 12h12z" fill={INK} />
        <text x="266" y="-11" fill={INK}>
          N
        </text>
      </g>

      {/* The truth. */}
      {truth && (
        <>
          <path
            d={truth.map.path
              .map((c, i) => `${i === 0 ? 'M' : 'L'}${cx(c)} ${cy(c)}`)
              .join(' ')}
            fill="none"
            stroke={INK}
            strokeWidth="4"
            strokeDasharray="3 9"
            strokeLinecap="round"
            className="trail"
          />
          {cells.map((cell) => {
            const gold = truth.map.gold[cell] ?? 0;
            const count = truth.counts[cell] ?? 0;
            const isLode = cell === truth.map.lode;
            const x = xOf(cell) * CELL;
            const y = yOf(cell) * CELL;
            // Sized to stay readable when the whole map is about 300px wide.
            return (
              <g
                key={`t${cell}`}
                className="truth-cell"
                style={{ animationDelay: sweep(cell) }}
              >
                <text
                  x={x + 50}
                  y={y + 60}
                  textAnchor="middle"
                  fontSize={isLode ? 40 : 34}
                  fontWeight="700"
                  fill={count === 0 ? '#ab9c86' : gold === 0 ? '#8a7a66' : INK}
                  stroke="#efe3c8"
                  strokeWidth="6"
                  paintOrder="stroke"
                >
                  {gold}
                </text>
                {count > 0 && (
                  <text
                    x={x + 50}
                    y={y + 91}
                    textAnchor="middle"
                    fontSize="23"
                    fontWeight="700"
                    fill={SEPIA}
                    stroke="#efe3c8"
                    strokeWidth="5"
                    paintOrder="stroke"
                  >
                    {`÷${count}`}
                  </text>
                )}
                {isLode && (
                  <path
                    className="lode-star"
                    d={`M${x + 13} ${y + 3}l3.5 7.5l8 0.7l-6 5.5l2 8l-7.5 -4.7l-7.5 4.7l2 -8l-6 -5.5l8 -0.7z`}
                    fill={GOLD}
                    stroke={INK}
                    strokeWidth="1.6"
                  />
                )}
              </g>
            );
          })}
        </>
      )}

      {/* The Sheriff's plan. */}
      {plan && (
        <>
          {plan.path.length > 1 && (
            <path
              d={plan.path
                .map((c, i) => `${i === 0 ? 'M' : 'L'}${cx(c)} ${cy(c)}`)
                .join(' ')}
              fill="none"
              stroke={RED}
              strokeWidth="4"
              strokeDasharray="3 9"
              strokeLinecap="round"
            />
          )}
          {plan.lode !== null && (
            <path
              d={`M${cx(plan.lode)} ${cy(plan.lode) - 22}l6 14l15 1l-11 10l4 15l-14 -9l-14 9l4 -15l-11 -10l15 -1z`}
              fill={GOLD}
              stroke={INK}
              strokeWidth="1.8"
            />
          )}
          {plan.marks.map((mark) => {
            // Above the assay paper when papers are shown, below the landmark
            // otherwise, and at the top of the plot over a finished day's numbers.
            const top =
              yOf(mark.cell) * CELL +
              (truth ? 4 : layer !== 'ground' && !bare ? 18 : 70);
            // While playing, a label keeps to the plot's left side, so the
            // digger count in the right-hand corner stays readable. Over a
            // finished day it is centred at the top.
            const natural = mark.label.length * 11 + 12;
            const width = Math.min(truth ? 96 : 74, natural);
            const long = mark.label.length > 8;
            const left =
              xOf(mark.cell) * CELL + (truth ? (CELL - width) / 2 : 4);
            const squeeze = natural > width ? width - 10 : undefined;
            return (
              <g key={`m${mark.cell}`}>
                <rect
                  x={left}
                  y={top}
                  width={width}
                  height="27"
                  rx="2"
                  fill={INK}
                />
                <text
                  x={left + width / 2}
                  y={top + 20}
                  textAnchor="middle"
                  fontSize={long ? 15 : 18}
                  fontWeight="700"
                  fill="#fbf5e3"
                  textLength={squeeze}
                  lengthAdjust={squeeze ? 'spacingAndGlyphs' : undefined}
                >
                  {mark.label}
                </text>
              </g>
            );
          })}
        </>
      )}

      {/* Rings that draw the eye to a plot. */}
      {pulse?.map((cell) => (
        <circle
          key={`p${cell}`}
          className="pulse-ring"
          cx={cx(cell)}
          cy={cy(cell)}
          r="43"
          fill="none"
          stroke={RED}
          strokeWidth="5"
        />
      ))}

      {/* Signposts: one board per plot, with the number of signs on it. */}
      {signs &&
        [...new Set(signs.map((s) => s.cell))].map((cell) => {
          const n = signs.filter((s) => s.cell === cell).length;
          const x = xOf(cell) * CELL + 3;
          const y = yOf(cell) * CELL + 4;
          return (
            <g key={`g${cell}`} className="signpost">
              <path
                d={`M${x + 13} ${y + 14}v18`}
                stroke={INK}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <rect
                x={x}
                y={y}
                width="27"
                height="17"
                rx="1.5"
                fill="#c9a56a"
                stroke={INK}
                strokeWidth="1.6"
              />
              <text
                x={x + 13.5}
                y={y + 13}
                textAnchor="middle"
                fontSize="12"
                fontWeight="700"
                fill={INK}
              >
                {n > 1 ? n : '!'}
              </text>
            </g>
          );
        })}

      {/* Stakes, or on a results map a plain outline, so no flag covers a number. */}
      {truth
        ? picks.map((cell) => (
            <rect
              key={`o${cell}`}
              x={xOf(cell) * CELL + 3}
              y={yOf(cell) * CELL + 3}
              width={CELL - 6}
              height={CELL - 6}
              rx="3"
              fill="none"
              stroke={RED}
              strokeWidth="5"
            />
          ))
        : picks.map((cell, i) => (
            <Stake key={`s${cell}`} cell={cell} n={i + 1} />
          ))}

      {/* Tap targets, one button per plot. */}
      {onTap &&
        cells.map((cell) => {
          const plot = plots[cell];
          const staked = picks.includes(cell);
          return (
            <rect
              key={`b${cell}`}
              className="plot-hit"
              x={xOf(cell) * CELL + 2}
              y={yOf(cell) * CELL + 2}
              width={CELL - 4}
              height={CELL - 4}
              rx="3"
              role="button"
              tabIndex={0}
              aria-pressed={staked}
              aria-label={`Plot ${plotLabel(cell)}${plot ? `, assay ${plot.assayLo} to ${plot.assayHi}` : ''}${map.camps ? `, ${CAMP_WORDS[map.camps[cell] ?? 0] ?? 'no tents'}${map.diggers ? `, ${map.diggers[cell] ?? 0} digging` : ''}` : ''}${staked ? ', staked' : ''}`}
              onClick={() => onTap(cell)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onTap(cell);
                }
              }}
            />
          );
        })}

      {/* Signposts can be read without staking: a small target over each board. */}
      {onSignTap &&
        signs &&
        [...new Set(signs.map((s) => s.cell))].map((cell) => (
          <rect
            key={`r${cell}`}
            className="plot-hit sign-hit"
            x={xOf(cell) * CELL + 2}
            y={yOf(cell) * CELL + 2}
            width="40"
            height="40"
            role="button"
            tabIndex={0}
            aria-label={`Read the sign on plot ${plotLabel(cell)}`}
            onClick={() => onSignTap(cell)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSignTap(cell);
              }
            }}
          />
        ))}

      {/* Gold dug up on the player's own plots, one after another. */}
      {found?.map((f, i) => (
        <FoundGold
          key={`d${f.cell}`}
          cell={f.cell}
          gold={f.gold}
          lode={f.lode}
          delay={digging ? DIG_START + i * DIG_MS : 0}
          digging={digging ?? false}
        />
      ))}
    </svg>
  );
};
