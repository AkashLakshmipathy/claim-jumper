/* eslint-disable react-refresh/only-export-components -- a one-off page, not a component module */
// Local only: artwork for the Devpost page and the subreddit, drawn with the
// game's own map. Open /promo.html?kind=thumb, banner or icon. Not shipped.
import '@fontsource/rye/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import './index.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { generateMap, toPublicMap } from '../shared/map';
import { MapView } from './MapView';

/** A day far ahead, so the artwork spoils no real day's riddle. */
const DAY = 412;
const secret = generateMap(DAY);
// Without the digger counts: at thumbnail size the map reads cleaner.
const { diggers: _counts, ...map } = toPublicMap(secret);

/** Three claims: the Mother Lode and the two richest plots near the trail. */
const others = secret.gold
  .map((gold, cell) => ({ gold, cell }))
  .filter(({ cell }) => cell !== secret.lode && !secret.path.includes(cell))
  .sort((a, b) => b.gold - a.gold)
  .slice(0, 2)
  .map(({ cell }) => cell);
const picks = [secret.lode, ...others];
const found = picks.map((cell) => ({
  cell,
  gold: secret.gold[cell] ?? 0,
  lode: cell === secret.lode,
}));

const Map = ({ size }: { size: number }) => (
  <div className="art-map" style={{ width: size, height: size }}>
    <MapView
      map={map}
      layer="ground"
      picks={picks}
      plan={{ path: secret.path, lode: null, marks: [] }}
      found={found}
    />
  </div>
);

const STYLE = `
html, body, #root { height: auto; margin: 0; }
body { background: #e2d2ae; }
.art {
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(ellipse at 30% 40%, rgba(255, 248, 225, 0.75), transparent 60%),
    repeating-linear-gradient(0deg, rgba(107, 79, 51, 0.05) 0 1px, transparent 1px 4px),
    #e2d2ae;
  box-shadow: inset 0 0 120px rgba(107, 79, 51, 0.35);
  color: var(--ink);
}
.art-map { container-type: size; display: flex; align-items: center; justify-content: center; }
.kicker {
  font-family: var(--text);
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--sepia);
}
.title {
  font-family: var(--display);
  line-height: 0.92;
  margin: 0;
  color: var(--ink);
  text-shadow: 4px 4px 0 rgba(163, 48, 31, 0.28);
}
.hook {
  font-family: var(--hand);
  font-style: italic;
  color: var(--red-deep);
  margin: 0;
}
.ticket {
  position: relative;
  background: var(--card);
  border: 2.5px solid var(--ink);
  border-radius: 4px;
  box-shadow: 6px 6px 0 var(--shadow);
}
.stamp-big {
  display: inline-block;
  border: 4px solid var(--red);
  border-radius: 6px;
  color: var(--red);
  font-family: var(--display);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  transform: rotate(-6deg);
  opacity: 0.9;
}
.steps { list-style: none; margin: 0; padding: 0; }
.steps li { display: flex; align-items: center; }
.num {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--red);
  color: #fbf5e3;
  font-family: var(--display);
}
`;

const Thumbnail = () => (
  <div className="art" style={{ width: 1500, height: 1000 }}>
    <div
      style={{
        position: 'absolute',
        left: 40,
        top: 55,
        transform: 'rotate(-2.2deg)',
      }}
    >
      <Map size={890} />
    </div>
    <div
      style={{
        position: 'absolute',
        left: 980,
        top: 70,
        width: 470,
        display: 'flex',
        flexDirection: 'column',
        gap: 26,
      }}
    >
      <div className="kicker" style={{ fontSize: 18, letterSpacing: '0.16em' }}>
        A new treasure map daily
      </div>
      <h1 className="title" style={{ fontSize: 98 }}>
        Claim
        <br />
        Jumper
      </h1>
      <p className="hook" style={{ fontSize: 50, lineHeight: 1.05 }}>
        Who jumped your claim?
      </p>
      <div className="ticket" style={{ padding: '22px 24px 20px' }}>
        <span
          className="stamp-big"
          style={{ fontSize: 30, padding: '4px 14px' }}
        >
          Claim jumped!
        </span>
        <p
          style={{
            margin: '16px 0 6px',
            fontFamily: 'var(--display)',
            fontSize: 38,
            color: 'var(--red-deep)',
          }}
        >
          1st → 4th
        </p>
        <p style={{ margin: 0, fontSize: 22, lineHeight: 1.3 }}>
          Someone dug your plot after you filed.
          <br />
          Your share: <strong>23 → 11 gold</strong>
        </p>
      </div>
      <ol className="steps" style={{ display: 'grid', gap: 12, fontSize: 24 }}>
        {[
          'Follow the riddle to the gold',
          'Stake two more: gold is split',
          'Top digger draws the next map',
        ].map((text, i) => (
          <li key={text} style={{ gap: 14 }}>
            <span
              className="num"
              style={{ width: 38, height: 38, fontSize: 21 }}
            >
              {i + 1}
            </span>
            {text}
          </li>
        ))}
      </ol>
    </div>
    <div
      className="kicker"
      style={{
        position: 'absolute',
        right: 50,
        bottom: 34,
        fontSize: 18,
        color: 'var(--ink)',
      }}
    >
      Plays inside Reddit · r/DailyGoldRush
    </div>
  </div>
);

/** Reddit's banner: the title in the middle, the map running off both edges. */
const Banner = () => (
  <div className="art" style={{ width: 1920, height: 384 }}>
    {[
      { left: -400, top: -230, rotate: -3 },
      { left: 1580, top: -380, rotate: 2.5 },
    ].map((at) => (
      <div
        key={at.left}
        style={{
          position: 'absolute',
          left: at.left,
          top: at.top,
          transform: `rotate(${at.rotate}deg)`,
          opacity: 0.9,
        }}
      >
        <Map size={760} />
      </div>
    ))}
    <div
      style={{
        position: 'absolute',
        left: 380,
        right: 380,
        top: 0,
        bottom: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        textAlign: 'center',
      }}
    >
      <div className="kicker" style={{ fontSize: 18 }}>
        A new treasure map every day
      </div>
      <h1 className="title" style={{ fontSize: 100 }}>
        Claim Jumper
      </h1>
      <p className="hook" style={{ fontSize: 38 }}>
        Follow the riddle. Stake your claim. Who jumped yours?
      </p>
    </div>
  </div>
);

/** The community icon: a claim flag over the Mother Lode, readable when tiny. */
const Icon = () => (
  <div className="art" style={{ width: 256, height: 256, boxShadow: 'none' }}>
    <svg viewBox="0 0 256 256" width="256" height="256">
      <circle
        cx="128"
        cy="128"
        r="118"
        fill="#efe3c8"
        stroke="#2b2118"
        strokeWidth="8"
      />
      <path
        d="M70 178 C 92 150, 112 196, 140 168"
        fill="none"
        stroke="#2b2118"
        strokeWidth="7"
        strokeDasharray="3 13"
        strokeLinecap="round"
      />
      <path
        d="M168 160l9 19l21 2l-16 14l5 21l-19 -11l-19 11l5 -21l-16 -14l21 -2z"
        fill="#d1920f"
        stroke="#2b2118"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <path
        d="M100 196V52"
        stroke="#2b2118"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d="M100 54l82 28l-82 30z"
        fill="#a3301f"
        stroke="#2b2118"
        strokeWidth="6"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

const kind = new URLSearchParams(window.location.search).get('kind') ?? 'thumb';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <style>{STYLE}</style>
      {kind === 'banner' ? (
        <Banner />
      ) : kind === 'icon' ? (
        <Icon />
      ) : (
        <Thumbnail />
      )}
    </StrictMode>
  );
}
