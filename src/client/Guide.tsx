import { useEffect, useState, type ReactNode } from 'react';
import { AssayTag, Flecks, GLYPHS, INK, KIND_NAMES, Stake } from './MapView';
import type { LandmarkKind } from '../shared/types';
import { LODE_SHARE_CAP } from '../shared/scoring';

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

/** The legend: every mark the map can carry, drawn exactly as the map draws it. */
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
    <h3>Landmarks on this map</h3>
    <p className="fine">
      The riddle never names them plainly. Match its words to these shapes.
    </p>
    <ul className="key-grid">
      {LANDMARKS.filter((k) => !kinds || kinds.includes(k)).map((kind) => (
        <li key={kind}>
          <Glyph kind={kind} />
          <span>{KIND_NAMES[kind]}</span>
        </li>
      ))}
    </ul>

    <h3>The land</h3>
    <ul className="key-list">
      <li>
        <svg className="glyph" viewBox="0 0 52 52" aria-hidden="true">
          <path
            d="M26 0C26 20 14 30 26 52"
            fill="none"
            stroke="#7da3b3"
            strokeWidth="14"
          />
        </svg>
        <span>The river. It runs north to south through every row.</span>
      </li>
      <li>
        <svg className="glyph" viewBox="0 0 52 52" aria-hidden="true">
          <g stroke={INK}>
            <path d="M0 19H52M0 33H52" strokeWidth="2.4" />
            <path d="M6 14v24M18 14v24M30 14v24M42 14v24" strokeWidth="3" />
          </g>
        </svg>
        <span>The railway. It crosses west to east along one row.</span>
      </li>
      <li>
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
        <span>
          North is up. Sunrise is east (right), sunset is west (left). Rows 1 to
          5 run north to south.
        </span>
      </li>
    </ul>

    <h3>Ground</h3>
    <ul className="key-grid four">
      {GROUND.map((g) => (
        <li key={g.look}>
          <Swatch>
            <Flecks day={SAMPLE_DAY} cell={0} look={g.look} pyrite={false} />
          </Swatch>
          <span>{g.label}</span>
        </li>
      ))}
    </ul>
    <ul className="key-list">
      <li>
        <Swatch>
          <Flecks day={SAMPLE_DAY} cell={0} look={3} pyrite />
        </Swatch>
        <span>
          Paler, brassy glitter is pyrite: fool&rsquo;s gold, worth nothing.
        </span>
      </li>
    </ul>

    {!simple && (
      <>
        <h3>Assay papers (the Assays view)</h3>
        <ul className="key-list">
          <li>
            <Swatch>
              <AssayTag cell={0} lo={30} hi={50} smudged={false} />
            </Swatch>
            <span>
              The gold near the surface lies in this range. A clean ring seal
              means the paper is honest. The Mother Lode lies deeper than any
              assay reaches.
            </span>
          </li>
          <li>
            <Swatch>
              <AssayTag cell={0} lo={50} hi={70} smudged />
            </Swatch>
            <span>
              A smudged seal means a forged paper. The number is a lie, high or
              low.
            </span>
          </li>
        </ul>

        <h3>Marks</h3>
        <ul className="key-list">
          <li>
            <Swatch full>
              <Stake cell={0} n={1} />
            </Swatch>
            <span>
              Your stake, numbered in the order you placed it. Tap it again to
              pull it.
            </span>
          </li>
          <li>
            <Signpost />
            <span>
              A sign left by another player. Tap the board to read it and check
              their record. Tapping the board does not stake the plot.
            </span>
          </li>
        </ul>
      </>
    )}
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
        Gold in a plot is <strong>split between everyone who digs it</strong>.
        Thirty locals dig too. A rich plot that everyone picks pays little; a
        quiet one can pay it all.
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
        Switch between <strong>Ground</strong> (how much glitters) and{' '}
        <strong>Assays</strong> (the gold on paper). The Sheriff plants lies:
        fool&rsquo;s gold that glitters pale, rich veins under bare rock, forged
        papers with a smudged seal. Tap <strong>Key</strong> any time to see
        every mark.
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
        The verse starts at a landmark and walks the map, to the river, the
        railway, or a number of strides. Some turns are told from where you
        face: &ldquo;bear left&rdquo;. Where it ends lies the{' '}
        <strong>Mother Lode</strong>, by far the richest plot on the map. Each
        finder takes at most {LODE_SHARE_CAP} gold from it, so your other two
        claims still decide the day. Its ground looks like any other plot. Tap a
        line of the riddle to strike it off as you walk it.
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
