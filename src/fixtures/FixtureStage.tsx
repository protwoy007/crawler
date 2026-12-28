import React, { useEffect, useRef, useState } from 'react';
import type { FixtureId, PageInfo } from '../types/models';

export interface FixtureMeta {
  id: FixtureId;
  label: string;
  isDark: boolean;
  pageOverride: Partial<Pick<PageInfo, 'title' | 'url' | 'description' | 'language' | 'datetime'>>;
}

export const FIXTURES: FixtureMeta[] = [
  {
    id: 'light-article',
    label: 'Light article (orb-weaver monograph)',
    isDark: false,
    pageOverride: {
      title: 'The golden silk of Trichonephila clavipes',
      url: 'https://specimen.example/monographs/orb-weaver-silk',
      description: 'Field notes on dragline mechanics, leg gait, and optical pigments.',
      language: 'en',
      datetime: '2026-12-28',
    },
  },
  {
    id: 'dark-editorial',
    label: 'Dark editorial (nocturnal web study)',
    isDark: true,
    pageOverride: {
      title: 'Nocturnal silk tension and amber bands',
      url: 'https://specimen.example/monographs/nocturnal-web',
      description: 'Observations of golden orb-weavers suspended against dark foliage.',
      language: 'en',
      datetime: '2026-12-21',
    },
  },
  {
    id: 'infinite-scroll',
    label: 'Infinite scroll feed',
    isDark: false,
    pageOverride: {
      title: 'Field log archive (infinite stream)',
      url: 'https://specimen.example/logs/stream',
      description: 'Appends new archival entries automatically as the reader scrolls down.',
      language: 'en',
    },
  },
  {
    id: 'virtualized-list',
    label: 'Virtualized catalog (120 items)',
    isDark: false,
    pageOverride: {
      title: 'Cabinet index — 120 numbered specimens',
      url: 'https://specimen.example/catalog/virtualized',
      description: 'Windowed DOM list proving items are captured before they leave view.',
      language: 'en',
    },
  },
  {
    id: 'inner-scroll',
    label: 'Inner scroll container',
    isDark: false,
    pageOverride: {
      title: 'Bound herbarium notes (inner scroll)',
      url: 'https://specimen.example/journal/inner-box',
      description: 'Tests automatic discovery of the largest scrollable inner container.',
      language: 'en',
    },
  },
  {
    id: 'shadow-dom',
    label: 'Shadow DOM web component',
    isDark: false,
    pageOverride: {
      title: 'Encapsulated specimen card (Shadow DOM)',
      url: 'https://specimen.example/lab/shadow-dom',
      description: 'Extracts headings, paragraphs, and links from inside an open shadow root.',
      language: 'en',
    },
  },
  {
    id: 'form-secrets',
    label: 'Form & secrets (Ask first + redaction)',
    isDark: false,
    pageOverride: {
      title: 'Account & payment form fixture',
      url: 'https://bank.example/checkout?token=SHOULD_STRIP&keep=specimen',
      description: 'Verifies Ask-first guard, zero form value reads, and secret redaction.',
      language: 'en',
    },
  },
  {
    id: 'hostile-strings',
    label: 'Hostile strings (XSS & CSV guard)',
    isDark: false,
    pageOverride: {
      title: 'Hostile input resilience test',
      url: 'https://specimen.example/security/hostile',
      description: 'Verifies script payloads render only as inert plain text.',
      language: 'en',
    },
  },
  {
    id: 'restricted-page',
    label: 'Restricted browser page (chrome://)',
    isDark: false,
    pageOverride: {
      title: 'Browser extensions settings',
      url: 'chrome://extensions',
      description: 'Simulated restricted internal browser address.',
      language: 'en',
    },
  },
];

// Deterministic inline SVG data-URI botanical plates (zero external network failures)
function makeSpecimenPlateUri(bg: string, accent: string, title: string, ringColor: string): string {
  const safeTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="420" viewBox="0 0 840 420">
    <rect width="840" height="420" fill="${bg}"/>
    <rect x="24" y="24" width="792" height="372" fill="none" stroke="${ringColor}" stroke-width="1.5"/>
    <g transform="translate(420 210)" fill="none" stroke="${accent}" stroke-width="1.3">
      <circle r="36" opacity="0.9"/>
      <circle r="72" opacity="0.78"/>
      <circle r="110" opacity="0.62"/>
      <circle r="148" opacity="0.46"/>
      <line x1="-180" y1="0" x2="180" y2="0" opacity="0.4"/>
      <line x1="0" y1="-165" x2="0" y2="165" opacity="0.4"/>
      <line x1="-125" y1="-125" x2="125" y2="125" opacity="0.35"/>
      <line x1="125" y1="-125" x2="-125" y2="125" opacity="0.35"/>
      <ellipse cx="0" cy="-22" rx="9" ry="16" fill="${ringColor}" stroke="${accent}" stroke-width="1.6"/>
      <circle cx="0" cy="4" r="6" fill="${ringColor}" stroke="${accent}" stroke-width="1.4"/>
    </g>
    <text x="48" y="64" fill="${ringColor}" font-family="Georgia, serif" font-size="18">${safeTitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PLATE_LIGHT_WEB = makeSpecimenPlateUri('#E7EDEB', '#76520A', 'Plate I — Radial dragline tension geometry', '#1E3034');
const PLATE_LIGHT_TARSUS = makeSpecimenPlateUri('#DCE5E2', '#9C2743', 'Plate II — Banded tibia & sensory setae', '#1B2D31');
const PLATE_DARK_WEB = makeSpecimenPlateUri('#1E3034', '#E8B84B', 'Plate I — Nocturnal orb geometry', '#EEF1EA');

function ShadowSpecimenHost() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host || host.shadowRoot) return;
    const root = host.attachShadow({ mode: 'open' });
    const wrapper = document.createElement('section');
    wrapper.style.cssText =
      'padding:18px 20px;border:1px solid #C3D0CD;border-radius:6px;background:#FFFFFF;color:#1B2D31;font-family:inherit;';
    const heading = document.createElement('h3');
    heading.textContent = 'Shadow root specimen plate #409';
    heading.style.cssText = 'margin:0 0 8px;font-family:Georgia,serif;font-size:19px;';
    const para = document.createElement('p');
    para.textContent =
      'This paragraph lives strictly inside an open shadow root. Dragline traverses shadow boundaries without touching host styles or mutating nodes.';
    para.style.cssText = 'margin:0 0 10px;line-height:1.55;';
    const link = document.createElement('a');
    link.href = 'https://specimen.example/shadow/plate-409';
    link.textContent = 'Inspect shadow plate archive';
    link.style.cssText = 'color:#76520A;text-decoration:underline;';
    wrapper.append(heading, para, link);
    root.appendChild(wrapper);
  }, []);

  return <div ref={hostRef} style={{ margin: '20px 0' }} />;
}

interface FixtureStageProps {
  fixtureId: FixtureId;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

export function FixtureStage({ fixtureId, scrollContainerRef }: FixtureStageProps) {
  const [infiniteCount, setInfiniteCount] = useState(14);
  const [virtualTop, setVirtualTop] = useState(0);
  const innerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setInfiniteCount(14);
    setVirtualTop(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [fixtureId, scrollContainerRef]);

  useEffect(() => {
    if (fixtureId !== 'infinite-scroll') return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const onScroll = () => {
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 260) {
        setInfiniteCount((c) => (c >= 48 ? c : c + 8));
      }
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, [fixtureId, scrollContainerRef]);

  useEffect(() => {
    if (fixtureId !== 'virtualized-list') return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const onScroll = () => {
      setVirtualTop(container.scrollTop);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, [fixtureId, scrollContainerRef]);

  const isDark = fixtureId === 'dark-editorial';

  return (
    <div
      ref={scrollContainerRef}
      className="dl-stage-viewport"
      data-dark-fixture={isDark ? 'true' : 'false'}
      data-testid="fixture-stage"
    >
      {fixtureId === 'light-article' && (
        <article
          className="fx-page"
          style={
            {
              '--specimen-bg': '#F6F8F6',
              '--specimen-ink': '#1B2D31',
              '--specimen-silk': '#76520A',
              '--specimen-band': '#E8B84B',
            } as React.CSSProperties
          }
        >
          <p className="fx-kicker">
            <time dateTime="2026-12-28">28 December 2026</time> · Natural history drawer · No. 14
          </p>
          <h1 className="fx-h1">The golden silk of Trichonephila clavipes</h1>
          <p className="fx-lead">
            Suspended head-down beneath coastal pines, the golden orb-weaver pays out a single
            dragline filament whose tensile strength exceeds drawn steel by weight.
          </p>

          <span className="fx-sr-only">
            Screen-reader-only note that Dragline must skip silently.
          </span>
          <div style={{ display: 'none' }}>
            Hidden markup that must never enter the belly.
          </div>

          <figure className="fx-figure">
            <img src={PLATE_LIGHT_WEB} alt="Radial dragline tension geometry diagram" />
            <figcaption>
              Figure 1. Anchor filament connected directly to the spinneret tip, distributing
              lateral gusts across a twenty-node catenary arc.
            </figcaption>
          </figure>

          <h2 className="fx-h2">Chromatic banding and visibility</h2>
          <p>
            Unlike drab tunnel dwellers, orb-weavers wear alternating bands of deep slate-green
            chitin and warm amber gold across every tibia and femur. Field illustrators record both
            spectral poles so the creature remains unmistakable against sunlit parchment and deep
            bark alike.
          </p>

          <div className="fx-swatches" aria-label="Specimen pigment chips">
            <div className="fx-swatch-card">
              <div className="fx-swatch-band" style={{ backgroundColor: '#1E3034' }} />
              <div className="fx-swatch-meta">#1E3034</div>
            </div>
            <div className="fx-swatch-card">
              <div className="fx-swatch-band" style={{ backgroundColor: '#E8B84B' }} />
              <div className="fx-swatch-meta">#E8B84B</div>
            </div>
            <div className="fx-swatch-card">
              <div className="fx-swatch-band" style={{ backgroundColor: '#465B5F' }} />
              <div className="fx-swatch-meta">#465B5F</div>
            </div>
            <div className="fx-swatch-card">
              <div className="fx-swatch-band" style={{ backgroundColor: '#9C2743' }} />
              <div className="fx-swatch-meta">#9C2743</div>
            </div>
          </div>

          <blockquote>
            Every silk thread carries memory: it absorbs the swing of the wind, stores a fraction of
            that kinetic impulse, and returns the spinner safely along the same plumb line.
          </blockquote>

          <h2 className="fx-h2">Alternating four-and-four locomotion</h2>
          <p>
            When climbing back along a vertical filament, orb-weavers move two opposing tetrapods
            out of phase. Legs L1, R2, L3, and R4 grip upward while their counterparts release,
            reach, and hook above the tarsal claw.
          </p>

          <ul className="fx-list">
            <li>Pair I reaches farthest downward to sense vibrations and test surfaces.</li>
            <li>Pair II brackets lateral balance while wrapping captured specimens.</li>
            <li>Pair III stabilizes the cephalothorax directly below the pedicel waist.</li>
            <li>Pair IV arches above the translucent abdomen to guide the dragline thread.</li>
          </ul>

          <figure className="fx-figure">
            <img src={PLATE_LIGHT_TARSUS} alt="Banded tibia and sensory setae botanical drawing" />
            <figcaption>
              Figure 2. Fine sensory hairs line the tibia and metatarsus, measuring silk tension
              during each grab cycle.
            </figcaption>
          </figure>

          <h2 className="fx-h2">Comparative silk measurements</h2>
          <table className="fx-table">
            <thead>
              <tr>
                <th>Silk gland</th>
                <th>Role in web</th>
                <th>Color appearance</th>
                <th>Elasticity</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Major ampullate</td>
                <td>Dragline safety thread</td>
                <td>Warm amber gold</td>
                <td>27%</td>
              </tr>
              <tr>
                <td>Flagelliform</td>
                <td>Capture spiral core</td>
                <td>Translucent ivory</td>
                <td>240%</td>
              </tr>
              <tr>
                <td>Aggregate</td>
                <td>Dew-like adhesive beads</td>
                <td>Clear pearl</td>
                <td>Viscous</td>
              </tr>
            </tbody>
          </table>

          <h3 className="fx-h3">Analytical two-bone note</h3>
          <pre>{`const cosAngle = clamp(
  (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
  -1,
  1
);`}</pre>

          <p>
            Further monograph entries are catalogued at{' '}
            <a href="https://specimen.example/archive/silk-strength">Silk tensile tables</a> and{' '}
            <a href="https://specimen.example/archive/eye-arrangement">Anterior eye geometry</a>.
          </p>

          <h2 className="fx-h2">Preservation and archival storage</h2>
          <p>
            Drawers compiled inside this instrument remain strictly on the reader’s desk. Pigment
            samples are merged in OKLab perceptual space so near-identical shading from lighting
            shifts folds cleanly into one honest chip with its share of painted area.
          </p>
          <p>
            When the bottom edge is reached, the weaver tucks its last wrapped bundle beneath its
            mouthparts, climbs hand over hand up the thread, and returns the page to the exact line
            where reading began.
          </p>
        </article>
      )}

      {fixtureId === 'dark-editorial' && (
        <article className="fx-page" data-dark="true">
          <p className="fx-kicker">
            <time dateTime="2026-12-21">21 December 2026</time> · Nocturnal study · Plate IV
          </p>
          <h1 className="fx-h1">Nocturnal silk tension and amber bands</h1>
          <p className="fx-lead">
            Against near-black canopy shadows, the rim highlight tracing the carapace and banded
            femora keeps every joint legible without harsh artificial glow.
          </p>

          <figure className="fx-figure">
            <img src={PLATE_DARK_WEB} alt="Nocturnal golden orb geometry against dark slate" />
            <figcaption>
              Figure 1. High-contrast golden dragline sampled across a low-light forest margin.
            </figcaption>
          </figure>

          <h2 className="fx-h2">Low-light visibility notes</h2>
          <p>
            Golden silk reflects residual moonlight along a narrow specular edge. In the specimen
            overlay, a crisp dark halo backs the gold strand on white pages while a pale rim wraps
            each chitin segment on dark pages.
          </p>
          <blockquote>
            Restraint beats brightness: a single warm gold thread on deep slate outlasts every neon
            gradient ever drawn.
          </blockquote>
          <p>
            Compare related field sketches in the{' '}
            <a href="https://specimen.example/nocturnal/plates">Nocturnal plate archive</a> and{' '}
            <a href="https://specimen.example/nocturnal/optics">Specular eye study</a>.
          </p>
          <h2 className="fx-h2">Evening temperature readings</h2>
          <table className="fx-table">
            <thead>
              <tr>
                <th>Hour</th>
                <th>Air temp</th>
                <th>Humidity</th>
                <th>Silk sag</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>20:00</td>
                <td>21 C</td>
                <td>72%</td>
                <td>1.4 mm</td>
              </tr>
              <tr>
                <td>22:00</td>
                <td>18 C</td>
                <td>81%</td>
                <td>2.1 mm</td>
              </tr>
              <tr>
                <td>01:00</td>
                <td>16 C</td>
                <td>88%</td>
                <td>2.8 mm</td>
              </tr>
            </tbody>
          </table>
          <p>
            As humidity climbs past midnight, tiny droplets accumulate along the capture spiral and
            weigh down the outer frame threads by nearly three millimeters before dawn.
          </p>
          <pre>{`body:   #1E3034
bands:  #E8B84B
ink:    #EEF1EA
label:  #A9BCBA`}</pre>
          <p>
            At first light, the weaver repairs the outer frame line first, re-tensioning the hub
            before descending into its daytime resting posture.
          </p>
        </article>
      )}

      {fixtureId === 'infinite-scroll' && (
        <article className="fx-page">
          <p className="fx-kicker">Dynamic feed · Appends as you scroll</p>
          <h1 className="fx-h1">Field log archive (infinite stream)</h1>
          <p className="fx-lead">
            New dated entries load dynamically near the bottom so the crawler must settle after each
            85% scroll step and keep capturing before stopping.
          </p>
          {Array.from({ length: infiniteCount }, (_, idx) => (
            <section
              key={idx}
              style={{
                padding: '16px 0',
                borderBottom: '1px solid #C3D0CD',
              }}
            >
              <h2 className="fx-h3" style={{ marginTop: 0 }}>
                Log entry #{idx + 1} — Coastal transect observation
              </h2>
              <p style={{ marginBottom: 6 }}>
                Measured orb diameter {Math.round(34 + (idx * 7) % 41)} cm along the northern ridge.
                Amber banding remained prominent across all visible specimens.
              </p>
              <a href={`https://specimen.example/logs/entry-${idx + 1}`}>
                Open field note {idx + 1}
              </a>
            </section>
          ))}
        </article>
      )}

      {fixtureId === 'virtualized-list' && (
        <div className="fx-page" style={{ paddingBottom: 40 }}>
          <p className="fx-kicker">Windowed DOM · 120 catalog items</p>
          <h1 className="fx-h1">Cabinet index — 120 numbered specimens</h1>
          <p className="fx-lead">
            Only a small window of rows exists in the DOM at any scroll position. Collecting on each
            screen preserves rows before they unmount.
          </p>
          <div style={{ position: 'relative', height: 120 * 78 }}>
            {(() => {
              const rowH = 78;
              const start = Math.max(0, Math.floor((virtualTop - 160) / rowH));
              const end = Math.min(120, start + 18);
              return Array.from({ length: end - start }, (_, offset) => {
                const idx = start + offset;
                return (
                  <div
                    key={idx}
                    style={{
                      position: 'absolute',
                      top: idx * rowH,
                      left: 0,
                      right: 0,
                      height: rowH,
                      padding: '10px 0',
                      borderBottom: '1px solid #C3D0CD',
                    }}
                  >
                    <h3 className="fx-h3" style={{ margin: '0 0 2px', fontSize: 16 }}>
                      Drawer row {idx + 1}: Specimen code DR-{String(idx + 1).padStart(3, '0')}
                    </h3>
                    <p style={{ margin: 0, fontSize: 14, color: '#465B5F' }}>
                      Archived silk sample mounted on neutral cotton rag paper.
                    </p>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {fixtureId === 'inner-scroll' && (
        <div className="fx-page">
          <p className="fx-kicker">Inner container scroll test</p>
          <h1 className="fx-h1">Bound herbarium notes</h1>
          <p className="fx-lead">
            The outer frame does not scroll; Dragline automatically finds and steps through the
            largest scrollable container below.
          </p>
          <div ref={innerRef} className="fx-inner-frame" aria-label="Scrollable herbarium box">
            {Array.from({ length: 16 }, (_, idx) => (
              <div key={idx} style={{ paddingBottom: 18, marginBottom: 18, borderBottom: '1px solid #C3D0CD' }}>
                <h2 className="fx-h3" style={{ marginTop: 0 }}>
                  Folio {idx + 1} — Pressed web mount
                </h2>
                <p style={{ marginBottom: 0 }}>
                  Mounted flat between glass plates with pencil index marks documenting wind angle,
                  anchor height, and filament diameter.
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {fixtureId === 'shadow-dom' && (
        <article className="fx-page">
          <p className="fx-kicker">Shadow boundary traversal</p>
          <h1 className="fx-h1">Encapsulated specimen card</h1>
          <p className="fx-lead">
            Light DOM prose sits beside a custom Shadow DOM component below. Check the belly after
            collecting to confirm the shadow root heading, paragraph, and link appear.
          </p>
          <ShadowSpecimenHost />
          <p>
            Host styling stays completely untouched, and Dragline never descends into its own closed
            shadow root overlay.
          </p>
        </article>
      )}

      {fixtureId === 'form-secrets' && (
        <article className="fx-page">
          <p className="fx-kicker">Security verification fixture</p>
          <h1 className="fx-h1">Account & payment form</h1>
          <p className="fx-lead">
            Crawling this page must first ask your permission because it simulates a banking URL and
            contains password and card inputs.
          </p>

          <form className="fx-form" onSubmit={(e) => e.preventDefault()}>
            <label>
              Typed note (must NEVER be read)
              <textarea
                rows={2}
                defaultValue="SUPER_SECRET_TYPED_NOTE_DO_NOT_COLLECT"
                readOnly
              />
            </label>
            <label>
              Password field (must NEVER be read)
              <input type="password" defaultValue="Hunter2-Password-Never-Read" readOnly />
            </label>
            <label>
              Card number field (must NEVER be read)
              <input
                type="text"
                name="cardnumber"
                autoComplete="cc-number"
                defaultValue="4111 1111 1111 1111"
                readOnly
              />
            </label>
            <label>
              One-time code (must NEVER be read)
              <input type="text" autoComplete="one-time-code" defaultValue="849201" readOnly />
            </label>
          </form>

          <h2 className="fx-h2">Secret-like page prose (must be masked)</h2>
          <p>
            Exposed demo card in prose: 4111 1111 1111 1111 should be masked before saving.
          </p>
          <p>
            Exposed JWT sample: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U
          </p>
          <p>
            Link with sensitive query token:{' '}
            <a href="https://bank.example/receipt?token=TOP_SECRET&session=ABC123&page=2">
              View receipt
            </a>
          </p>
        </article>
      )}

      {fixtureId === 'hostile-strings' && (
        <article className="fx-page">
          <p className="fx-kicker">Hostile data verification fixture</p>
          <h1 className="fx-h1">Hostile strings and XSS payloads</h1>
          <p className="fx-lead">
            Every extracted string is rendered strictly as inert text. None of the payloads below
            execute scripts, inject markup, or break CSV spreadsheets.
          </p>
          <p>{'<img src=x onerror="window.__draglineXss=true">'}</p>
          <p>{'<script>window.__draglineScript=true</script>'}</p>
          <p>{'=cmd|\' /C calc\'!A0'}</p>
          <p>{'+SUM(1,2) formula cell guard'}</p>
          <p>
            <a href="javascript:alert('blocked')">Blocked javascript link</a>
          </p>
        </article>
      )}

      {fixtureId === 'restricted-page' && (
        <article className="fx-page">
          <p className="fx-kicker">Restricted browser surface</p>
          <h1 className="fx-h1">chrome://extensions</h1>
          <p className="fx-lead">
            Internal browser pages (chrome://, edge://, Web Store, PDF viewer) cannot be scripted by
            extensions. Press Start spider to confirm Dragline shows the exact safe message in the
            belly drawer.
          </p>
        </article>
      )}
    </div>
  );
}
