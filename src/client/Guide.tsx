import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AssayTag,
  DiggerBadge,
  Flecks,
  GLYPHS,
  INK,
  KIND_NAMES,
  Stake,
  MapView,
  Tent,
} from './MapView';
import type { LandmarkKind } from '../shared/types';
import { setSound, soundOn } from './sound';
import { generateMap, toPublicMap } from '../shared/map';
import {
  COUNT_NAMES,
  DIR_NAMES,
  EDGE_NAMES,
  FEATURE_NAMES,
  TURN_NAMES,
} from '../shared/riddle';

/** Fixed day for the sample drawings, so they never change. */
const SAMPLE_DAY = 7;

const LANDMARKS: readonly LandmarkKind[] = [
  'gallows',
  'well',
  'tower',
  'chapel',
  'graveyard',
  'mine',
  'windmill',
  'saloon',
];

const GROUND = [
  { look: 0, label: 'Bare rock' },
  { look: 1, label: 'A few flecks' },
  { look: 2, label: 'Good colour' },
  { look: 3, label: 'Glittering' },
] as const;

/** One plot-sized swatch, cropped to the lower half where evidence is drawn. */
const Swatch = ({
  children,
  full,
}: {
  children: ReactNode;
  full?: boolean;
}) => (
  <svg
    className="swatch"
    viewBox={full ? '0 0 100 100' : '0 44 100 56'}
    aria-hidden="true"
  >
    <rect
      x="0"
      y="0"
      width="100"
      height="100"
      fill="#efe3c8"
      stroke={INK}
      strokeWidth="2"
    />
    {children}
  </svg>
);

const Glyph = ({ kind }: { kind: LandmarkKind }) => (
  <svg className="glyph" viewBox="-26 -26 52 52" aria-hidden="true">
    <g
      fill="none"
      stroke={INK}
      strokeWidth="2.2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {GLYPHS[kind]}
    </g>
  </svg>
);

const Signpost = () => (
  <svg className="glyph" viewBox="-4 -4 36 44" aria-hidden="true">
    <path d="M13 14v20" stroke={INK} strokeWidth="3" strokeLinecap="round" />
    <rect
      x="0"
      y="0"
      width="27"
      height="17"
      rx="1.5"
      fill="#c9a56a"
      stroke={INK}
      strokeWidth="1.6"
    />
    <text
      x="13.5"
      y="13"
      textAnchor="middle"
      fontSize="12"
      fontWeight="700"
      fill={INK}
    >
      !
    </text>
  </svg>
);

export const Sheet = ({
  title,
  onClose,
  children,
  foot,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode;
}) => {
  // Escape closes the sheet, as on any dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="sheet-back"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <section className="sheet">
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="sheet-x" onClick={onClose} aria-label="Close">
            &times;
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </section>
    </div>
  );
};

/**
 * What the day's winner gets to do, shown before anyone has won: the riddle's
 * path and star, the traps, and the three steps of the Sheriff's desk.
 */
export const BadgeSheet = ({
  onClose,
  onTry,
}: {
  onClose: () => void;
  /** Open the Sheriff's desk as a try-out that posts nothing. */
  onTry?: (() => void) | undefined;
}) => {
  // A sample of a Sheriff's work: a generated map with its riddle path and traps.
  const SAMPLE = useMemo(() => generateMap(12), []);
  return (
    <Sheet title="Wear the badge" onClose={onClose}>
      <p className="tut-text">
        The richest prospector of each day becomes the <strong>Sheriff</strong>{' '}
        and draws a later day&rsquo;s map for the whole town.
      </p>
      <div className="badge-art">
        <MapView
          map={toPublicMap(SAMPLE)}
          layer="ground"
          picks={[]}
          bare
          plan={{
            path: SAMPLE.path,
            lode: SAMPLE.lode,
            marks: SAMPLE.tricks.flatMap((t, cell) =>
              t === 'fools'
                ? [{ cell, label: 'FOOL’S' }]
                : t === 'vein'
                  ? [{ cell, label: 'VEIN' }]
                  : t === 'forgedHigh' || t === 'forgedLow'
                    ? [{ cell, label: 'FORGED' }]
                    : []
            ),
          }}
        />
      </div>
      <ol className="key-list badge-steps">
        <li>
          <strong>1. Land.</strong> Place the landmarks: two of a kind make a
          harder riddle.
        </li>
        <li>
          <strong>2. Riddle.</strong> Pick a start and the legs. The game checks
          it has exactly one answer and writes it in verse.
        </li>
        <li>
          <strong>3. Gold.</strong> Hide fool&rsquo;s gold, a buried vein and
          forged papers. You draw the day&rsquo;s middle haul as a wage, plus a
          bounty for every claim your traps catch.
        </li>
      </ol>
      {onTry && (
        <button className="cta wide" onClick={onTry}>
          Try the Sheriff&rsquo;s desk
        </button>
      )}
    </Sheet>
  );
};

/** One tile of the key: a picture and a few words. */
const Tile = ({ art, label }: { art: ReactNode; label: string }) => (
  <li>
    {art}
    <span>{label}</span>
  </li>
);

const RiverIcon = () => (
  <svg className="glyph" viewBox="0 0 52 52" aria-hidden="true">
    <path
      d="M26 0C26 20 14 30 26 52"
      fill="none"
      stroke="#7da3b3"
      strokeWidth="14"
    />
  </svg>
);

const RailIcon = () => (
  <svg className="glyph" viewBox="0 0 52 52" aria-hidden="true">
    <g stroke={INK}>
      <path d="M0 19H52M0 33H52" strokeWidth="2.4" />
      <path d="M6 14v24M18 14v24M30 14v24M42 14v24" strokeWidth="3" />
    </g>
  </svg>
);

const NorthIcon = () => (
  <svg className="glyph" viewBox="0 0 52 52" aria-hidden="true">
    <path d="M26 6l-9 18h18z" fill={INK} />
    <text
      x="26"
      y="44"
      textAnchor="middle"
      fontSize="16"
      fontWeight="700"
      fill={INK}
    >
      N
    </text>
  </svg>
);

/**
 * The legend as picture tiles: every mark the map can carry, drawn exactly as
 * the map draws it, each with a few words. Only what the player has met.
 */
/** The dig's sounds, on or off, remembered on this device. */
const SoundSwitch = () => {
  const [on, setOn] = useState(soundOn);
  return (
    <button
      className="link"
      aria-pressed={on}
      onClick={() => {
        setSound(!on);
        setOn(!on);
      }}
    >
      Sound when you dig: {on ? 'on' : 'off'}
    </button>
  );
};

export const MapKey = ({
  onClose,
  kinds,
  simple,
}: {
  onClose: () => void;
  /** Landmarks standing on the map in view. All of them when absent. */
  kinds?: readonly LandmarkKind[] | undefined;
  /** Leave out assay papers and signs, for a player who has not met them. */
  simple?: boolean | undefined;
}) => (
  <Sheet title="Map key" onClose={onClose}>
    <h3>Landmarks</h3>
    <ul className="key-grid">
      {LANDMARKS.filter((k) => !kinds || kinds.includes(k)).map((kind) => (
        <Tile key={kind} art={<Glyph kind={kind} />} label={KIND_NAMES[kind]} />
      ))}
    </ul>
    <p className="fine">The riddle never names them plainly.</p>

    <h3>The land</h3>
    <ul className="key-grid">
      <Tile art={<RiverIcon />} label="River" />
      <Tile art={<RailIcon />} label="Railway" />
      <Tile art={<NorthIcon />} label="North is up" />
    </ul>

    <h3>Ground</h3>
    <ul className="key-grid">
      {GROUND.map((g) => (
        <Tile
          key={g.look}
          art={
            <Swatch>
              <Flecks day={SAMPLE_DAY} cell={0} look={g.look} pyrite={false} />
            </Swatch>
          }
          label={g.label}
        />
      ))}
      <Tile
        art={
          <Swatch>
            <Flecks day={SAMPLE_DAY} cell={0} look={3} pyrite />
          </Swatch>
        }
        label="Pale: fool’s gold"
      />
    </ul>

    {!simple && (
      <>
        <h3>Assay papers</h3>
        <ul className="key-grid">
          <Tile
            art={
              <Swatch>
                <AssayTag cell={0} lo={30} hi={50} smudged={false} />
              </Swatch>
            }
            label="Ringed tick: honest"
          />
          <Tile
            art={
              <Swatch>
                <AssayTag cell={0} lo={50} hi={70} smudged />
              </Swatch>
            }
            label="Red blot: forged"
          />
        </ul>
      </>
    )}

    <h3>Riddle words</h3>
    <p className="fine">
      Directions, features and numbers come in frontier talk. Landmarks you must
      work out yourself.
    </p>
    <dl className="glossary">
      {(['N', 'E', 'S', 'W'] as const).map((d) => (
        <div key={d}>
          <dt>{{ N: 'North', E: 'East', S: 'South', W: 'West' }[d]}</dt>
          <dd>{DIR_NAMES[d].join(' · ')}</dd>
        </div>
      ))}
      <div>
        <dt>Turns</dt>
        <dd>
          your gun hand is your right · {TURN_NAMES.back.join(' · ')} = turn
          around · {TURN_NAMES.same.join(' · ')} = straight on
        </dd>
      </div>
      <div>
        <dt>River</dt>
        <dd>{FEATURE_NAMES.river.join(' · ')}</dd>
      </div>
      <div>
        <dt>Railway</dt>
        <dd>{FEATURE_NAMES.rail.join(' · ')}</dd>
      </div>
      <div>
        <dt>Beside</dt>
        <dd>
          the plots touching yours to the north, south, east or west; never
          diagonal
        </dd>
      </div>
      <div>
        <dt>Map edge</dt>
        <dd>{EDGE_NAMES.join(' · ')}</dd>
      </div>
      {[1, 2, 3, 4].map((n) => (
        <div key={n}>
          <dt>
            {n} stride{n === 1 ? '' : 's'}
          </dt>
          <dd>{(COUNT_NAMES[n] ?? []).join(' · ')}</dd>
        </div>
      ))}
    </dl>

    <h3>Marks</h3>
    <ul className="key-grid">
      <Tile
        art={
          <Swatch full>
            <Stake cell={0} n={1} />
          </Swatch>
        }
        label="Your stake"
      />
      <Tile
        art={
          <Swatch>
            <Tent x={22} y={62} />
            <Tent x={52} y={62} />
          </Swatch>
        }
        label="Crowd: diggers’ tents"
      />
      {!simple && (
        <Tile
          art={
            <Swatch full>
              <DiggerBadge cell={0} n={4} />
            </Swatch>
          }
          label="Diggers so far, on Assays"
        />
      )}
      {!simple && <Tile art={<Signpost />} label="A player’s sign" />}
    </ul>
    <SoundSwitch />
  </Sheet>
);

type Page = { title: string; art: ReactNode; text: ReactNode };

const PAGES: readonly Page[] = [
  {
    title: 'Stake three claims',
    art: (
      <svg className="tut-art" viewBox="0 0 300 124" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(${i * 100} 0)`}>
            <rect
              x="4"
              y="4"
              width="92"
              height="92"
              fill="#efe3c8"
              stroke={INK}
              strokeWidth="2"
            />
            <Stake cell={0} n={i + 1} />
            <text
              x="40"
              y="82"
              textAnchor="middle"
              fontSize="19"
              fontWeight="700"
              fill={INK}
            >
              {['40 ÷ 4', '30 ÷ 1', '0 ÷ 9'][i]}
            </text>
          </g>
        ))}
        <text
          x="150"
          y="118"
          textAnchor="middle"
          fontSize="15"
          fontWeight="700"
          fill={INK}
        >
          Your haul: 10 + 30 + 0 = 40 gold
        </text>
      </svg>
    ),
    text: (
      <>
        Each day, tap <strong>3 plots</strong> on the map and file your claims.
        Gold in a plot is <strong>split between everyone who digs it</strong>:
        twenty townsfolk, five of them named rivals, and every player. Tap{' '}
        <strong>Crowd</strong> to see who digs where so far. The crowd grows all
        day, so a late filer sees more of it.
      </>
    ),
  },
  {
    title: 'Read the evidence',
    art: (
      <svg className="tut-art" viewBox="0 44 200 56" aria-hidden="true">
        <rect
          x="0"
          y="0"
          width="100"
          height="100"
          fill="#efe3c8"
          stroke={INK}
          strokeWidth="2"
        />
        <Flecks day={SAMPLE_DAY} cell={0} look={3} pyrite />
        <g transform="translate(100 0)">
          <rect
            x="0"
            y="0"
            width="100"
            height="100"
            fill="#efe3c8"
            stroke={INK}
            strokeWidth="2"
          />
          <AssayTag cell={0} lo={50} hi={70} smudged />
        </g>
      </svg>
    ),
    text: (
      <>
        Under the map, switch what it shows: <strong>Ground</strong> (how much
        glitters) and, from your first real day, <strong>Assays</strong> (the
        gold on paper). The Sheriff plants lies: fool&rsquo;s gold that glitters
        pale, rich veins under bare rock, forged papers with a red blot for a
        seal. Tap <strong>Key</strong> to see every mark.
      </>
    ),
  },
  {
    title: 'Solve the riddle',
    art: (
      <svg className="tut-art" viewBox="0 0 300 100" aria-hidden="true">
        <g
          fill="none"
          stroke={INK}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
          transform="translate(50 50)"
        >
          {GLYPHS.gallows}
        </g>
        <path
          d="M80 50H220"
          stroke={INK}
          strokeWidth="4"
          strokeDasharray="3 9"
          strokeLinecap="round"
        />
        <path
          d="M250 28l6 14l15 1l-11 10l4 15l-14 -9l-14 9l4 -15l-11 -10l15 -1z"
          fill="#d1920f"
          stroke={INK}
          strokeWidth="1.8"
        />
      </svg>
    ),
    text: (
      <>
        The verse starts at a landmark and walks the map. Where it ends lies the{' '}
        <strong>Mother Lode</strong>, the richest plot, though its ground looks
        plain. Tap <strong>Trace on map</strong> and tap each turn to walk it;
        the trail follows you. Stuck on the frontier talk? Tap{' '}
        <strong>Plain words</strong>.
      </>
    ),
  },
  {
    title: 'Come back tomorrow',
    art: (
      <svg className="tut-art" viewBox="0 0 300 100" aria-hidden="true">
        <text
          x="150"
          y="44"
          textAnchor="middle"
          fontSize="30"
          fontWeight="700"
          fill={INK}
        >
          00:00 UTC
        </text>
        <text x="150" y="76" textAnchor="middle" fontSize="15" fill={INK}>
          the dig closes · the truth comes out
        </text>
      </svg>
    ),
    text: (
      <>
        The moment you file, you see the gold under your three plots. At
        midnight UTC the dig closes and the gold is split: you see how many dug
        each plot, and your haul. The{' '}
        <strong>richest prospector becomes Sheriff</strong>, and hides the gold
        for a later day.
      </>
    ),
  },
];

/** Four cards for a first visit. Can be reopened from the header. */
export const Tutorial = ({
  onClose,
  last,
}: {
  onClose: () => void;
  last: string;
}) => {
  const [page, setPage] = useState(0);
  const current = PAGES[page];
  if (!current) return null;
  const end = page === PAGES.length - 1;
  return (
    <Sheet
      title={current.title}
      onClose={onClose}
      foot={
        <>
          <span
            className="dots"
            aria-label={`Card ${page + 1} of ${PAGES.length}`}
          >
            {PAGES.map((p, i) => (
              <span key={p.title} className={i === page ? 'on' : ''} />
            ))}
          </span>
          {page > 0 && (
            <button
              className="cta ghost small"
              onClick={() => setPage(page - 1)}
            >
              Back
            </button>
          )}
          <button
            className="cta small"
            onClick={() => (end ? onClose() : setPage(page + 1))}
          >
            {end ? last : 'Next'}
          </button>
        </>
      }
    >
      {current.art}
      <p className="tut-text">{current.text}</p>
    </Sheet>
  );
};
