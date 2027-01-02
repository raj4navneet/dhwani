# Dhwani

![Dhwani Interactive Piano & Practice Studio](docs/images/dhwani_hero_dark.png)

**Dhwani** (*ध्वनि* — sound, tone, resonance) is an interactive **piano practice studio**, **harmonic geometry lab** (**12-Tone Pitch Class Circle** + **3D Vertical Tonnetz Cylinder**), and **RAM-only per-key RGB MIDI hardware controller** built with zero-build native ES Modules and JSON datasets for instant local use or static GitHub Pages deployment.

Dhwani bridges music theory geometry, sight-reading, and muscle memory directly to your physical keyboard—letting you explore scales, chords, arpeggios, classical pieces, and theory drills visually, hear them with humanized Web Audio synthesis or native REAPER DAW routing, and practice with real-time LED key lighting, live chord/scale auto-detection, and collectible conservatory mastery badges.

> **New to Dhwani?** Open the full illustrated **[User Guide & Studio Handbook (`docs/USER_GUIDE.md`)](docs/USER_GUIDE.md)** for visual walkthroughs, shortcuts, geometry tips, and hardware setup—or click the **`?`** button in the top bar (or press **`?`**) to inspect any control live inside the app.

---

## Visual Tour

### Warm Parchment Light Mode & Curated Key-Light Palettes
Dhwani opens by default in **Ebony & Ivory (Dark)** with **Scale & Root** illumination in **Emerald Ember** (ember-orange root + lush emerald scale tones). Switch effortlessly to **Warm Parchment** light mode (or any of 6 built-in themes + custom JSON themes) and choose from **18 curated Key Lights palettes**—including **Emerald Ember**, **Hydrangea**, **Hydrangea Blush**, **Dhwani Neon**, and **Aurora Mint**.

![Dhwani Warm Parchment Light Mode with Emerald Ember Cascade](docs/images/dhwani_warm_parchment_light.png)

### Unified Interactive Hover Help Inspector (`?`)
Unsure what any button, dial, triangle, badge, or metric does? Click **`?`** in the top bar (or press **`?`** on your keyboard) and hover over any element to highlight it with a cyan spotlight ring and view a **single unified frosted Help Card** combining live item-specific status, general explanation, and pro tips—with native browser tooltips automatically suppressed so cards never overlap. Press **`Esc`** to exit anytime.

![Unified Interactive Hover Help Inspector on the Lesson Lock control](docs/images/dhwani_hover_help.png)

### Harmonic Geometry: 12-Tone Pitch Class Circle & 3D Tonnetz Cylinder (Rainbow Mode)
Both geometry views live in unified, independently **collapsible** left-hand cards (`⌄` / `›`):
* **12-Tone Pitch Class Circle:** Concentric rings (`C-1`–`C5+`) with high-legibility node letters, synchronized **`Notes` / `Solfège` / `Sargam` (`Sa, Re, Ga`) / `Degrees` / `Semitones`** labels, smooth **rigid-body polygon rotation animations** (`⟲` / `⟳`) showing visually that modes are rotations of the exact same shape, **Scale B Compare**, and **Spider Mode**.
* **3D Vertical Tonnetz Cylinder:** A 90°-rotated neo-Riemannian harmonic cylinder with **true isosceles Major (`▷`) and Minor (`◁`) triangles**, **persistent latched notes & chords** (`✕ Clear`), smooth **Auto-Move Follow + Lock**, and an interactive **bottom-center 360° Viewing Direction & 160° FOV Compass**.

<p align="center">
  <img src="docs/images/dhwani_tonnetz_closeup.png" alt="Pitch Class Circle and 3D Cylindrical Tonnetz Close-Up in Rainbow Mode" width="380" />
</p>

### Non-Sliding Sheet-Paper Grand Staff & Sight-Reading Theory Drills
Switch instantly between **Cascade**, **Staff Notes**, and **Step Cards** views. Like real printed sheet music, the **Grand Staff never slides horizontally**: palindromic scales print once and bounce the highlight left-to-right and back right-to-left, while longer songs, arpeggios, and theory drills stack into crisp multi-line vertical systems. Beneath the piano, the live **Theory Micro-HUD** shows exact staff position, degree, interval, **Solfège**, **Indian Sargam (`Sa–Ni`)**, and sight-reading mnemonics. **Theory Mode** offers 9 guided treble/bass clef landmark, note-reading, and interval drills with optional hint toggles.

![Grand Staff Treble Landmark Theory Drill in Dark Ebony Mode](docs/images/dhwani_staff_theory.png)

### Categorized Library (271 Built-In Exercises + Live Score Importer)
Search, filter, and audition **59 Scales**, **36 Chords**, **14 Arpeggios**, **153 Songs & Pieces** (spanning **ROLI Classics**, **Mutopia Project**, **OpenScore CC0**, and **ASAP / MuseScore Public Domain**), and **9 Music Theory Drills**—with Difficulty, Source Library, and **`49-Key Ready`** filters, on-demand score loading, and a built-in zero-dependency **`.mid` / `.musicxml` / `.mxl` browser importer** (plus discovery links to Mutopia, OpenScore, Musopen, and MuseScore).

![Dhwani Browse Library in Dark Ebony Mode](docs/images/dhwani_browse_library.png)

### Conservatory Progress & Per-Key Collectible Mastery Badges
Track daily streaks, per-hand reps (`LH` / `RH` / `Both`), accuracy, and personal best BPM across every tonic key and song—earning **distinct per-key geometric badges** (1,470 total across all 12 keys, e.g., **D Harmonic Minor** vs. **A Harmonic Minor**) at conservatory milestones (**5× Bronze**, **10× Silver**, **21× Gold**, **50× Prism Holo**), complete with a **Key Filter strip (`All Keys` | `C` … `B`)** and automatic disk sync to a user-chosen `.json` file (such as inside an Obsidian vault).

![Practice Progress and Collectible Mastery Badge Case in Dark Ebony Mode](docs/images/dhwani_badges_progress.png)

### Hardware Key-Light Controller & REAPER DAW Bridge
Connect a **ROLI Piano (49-key)** or **LUMI Keys (24-key)** over USB-C or Web BLE MIDI for **RAM-only per-key RGB565 lighting**, remembered MIDI port selection (prioritizing ROLI Piano over Seaboard when both are plugged in), multi-tab LED leadership arbitration, and live SysEx telemetry.

![Hardware and Key Lights Settings in Dark Ebony Mode](docs/images/dhwani_settings_hardware.png)

---

## Key Capabilities

### Guided Practice & Smart Auto-Detection
* **Optical Cascade with Sequence-Graduated Beams:** Straight vertical glow lines originate from the center of each key to its upcoming note pills—shining brightest white-hot for immediate next notes, progressively dimmer for farther notes, and dimmed for inactive lanes.
* **Distinct Target vs. Pressed Key Illumination:** Upcoming **"about to be played"** target keys illuminate **crisp pure white**, while **"currently pressed"** keys glow in a **lighter, vividly saturated version of that key's resting color** (both on-screen and on physical ROLI Piano LEDs), eliminating visual confusion during fast passages.
* **Auto Lesson Switch & 🔒 Lesson Lock:** When unlocked, playing any 3+ note chord (e.g., `Cmaj7`, `Dm9`) or playing a melodic scale automatically detects and switches Dhwani straight to that lesson. Click the **🔒 Lock** button beside the lesson selector to stay anchored on your current drill.
* **Always-Listening Practice Recorder:** Noodling never penalizes accuracy; hitting the starting note/chord starts tracking automatically, supports **Auto-Detect Hand** (`LH` / `RH` / `Both`) with dynamic edge-octave switching (`C2 ↔ C3`, `C4 ↔ C5`), and includes optional **Auto-BPM Step-Up** at $\ge 90\%$ accuracy.
* **3-Tier Verified Fingering Engine:**
  1. **Tier 1 (`✓ ABRSM / Alfred Standard`):** Verified 12-key RH/LH tables for Major, Minor variants, Chromatic, and RCM/Alfred inversions & black-key arpeggios.
  2. **Tier 2 (`↻ Parent-Scale Rotation`):** Church, Melodic Minor, and Harmonic Minor modes rotated from verified parent scales.
  3. **Tier 3 (`⚙ Ergonomic Solver`):** Dynamic-programming fingering solver for pentatonics, world scales, symmetrical scales, and custom polygons.
* **Full Session Persistence:** Automatically remembers your last mode, scale/chord/song/drill, root key, hand mode, Cascade/Staff view, Key Lights theme, Light/Dark theme, Lesson Lock, Tonnetz Auto-Move Lock, collapsed panel tabs, and preferred MIDI Input/Output ports across reloads.

### Hardware & DAW Integration
* **RAM-Only LittleFoot Per-Key RGB565 (Zero Firmware Flashing):** Uploads a compact 130-byte RAM-only LED renderer over Web MIDI `0x77` SysEx (preserving native MPE/MIDI key sensing) to illuminate arbitrary per-key colors on all 49 or 24 keys. Cleanly restores stock firmware via `END_API_MODE` when the tab closes.
* **Live Hardware Luminosity Slider:** Scales physical ROLI LED PWM brightness (`10%–100%`) without dimming the browser UI.
* **Native REAPER MIDI-FX Bridge (`dhwani-bridge/`):** Rust CLAP/VST3 plugin + local WebSocket bridge syncing live REAPER project BPM and forwarding MIDI between Dhwani and your DAW tracks (automatically muting browser audio when DAW routing is active).

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| **`?`** | Toggle **Interactive Hover Help Inspector** ON / OFF |
| **`Esc`** | Exit Hover Help, or stop active Demo / Loop / Library audition playback |
| **`A W S E D F T G Y H U J K`** | Play **C4 – C5** (`MIDI 60–72`) directly from your computer keyboard |
| **Drag Tonnetz Cylinder / Compass** | Smoothly spin the 3D Tonnetz cylinder across all 360° |
| **Click / Drag Rainbow Scrubber** | Jump to any step or measure in the active scale, arpeggio, or song |

---

## Project Structure

```text
dhwani/
├── index.html                  # Application shell (loads ./js/main.js)
├── README.md                   # Project overview & visual tour
├── docs/
│   ├── USER_GUIDE.md           # Full illustrated studio handbook & reference
│   └── images/                 # Curated high-DPI documentation screenshots
├── css/
│   └── styles.css              # Ebony/Ivory UI, Cascade, Tonnetz, Hover Help & Themes
├── data/
│   ├── scales.json             # 59 scales + 19 native ROLI firmware scale mappings
│   ├── chords.json             # 36 chords & jazz voicings
│   ├── arpeggios.json          # 14 arpeggio & technique patterns
│   ├── pieces.json             # 153 songs metadata (22 inline + 131 lazy open-library scores)
│   ├── scores/                 # Lazy-loaded Mutopia, OpenScore CC0 & MuseScore PD JSON scores
│   ├── theory.json             # 9 interactive Grand Staff & sight-reading drills
│   ├── history.json            # Fallback history & origin encyclopedia
│   ├── wikipedia.json          # Verified Wikipedia article slugs
│   ├── songs.json              # Key- & mode-specific Popular Songs & Pieces
│   ├── palettes.json           # 18 curated LED & keyboard palettes (incl. Hydrangea)
│   └── citations.json          # Verified theory, pedagogy & math backlinks
├── js/
│   ├── main.js                 # Boot, session state, Auto Lesson Switch, views & wiring
│   ├── state.js                # Central state, dynamic octaves, lazy score cache & helpers
│   ├── score-importer.js       # Zero-dep MIDI / MusicXML / .mxl parser & local persistence
│   ├── online-search.js        # Live multi-library search (OpenScore, ASAP, BitMidi, Mutopia) & 1-click Add
│   ├── help.js                 # Interactive Hover Help Inspector (?) registry & overlay
│   ├── cascade.js              # 60fps Optical Cascade waterfall & graduated glow beams
│   ├── notation.js             # Live Grand Staff (Treble + Bass clef) SVG renderer
│   ├── circle.js               # 12-Tone Pitch Class Circle, polygon rotation & Spider Mode
│   ├── tonnetz.js              # 3D Vertical Tonnetz Cylinder, latch trail & 360° Compass
│   ├── tutor.js                # Always-on recorder, chord/scale detectors & Step Cards
│   ├── hand-detector.js        # Auto LH / RH / Both hand zone classification
│   ├── fingering.js            # 3-tier ABRSM/Alfred + parent-mode + DP ergonomic solver
│   ├── badges.js               # Per-key collectible geometric SVG badges (1,470 across 12 keys)
│   ├── audio.js                # Web Audio synths (Piano, Rhodes, Organ, Oboe, Pluck, Mute)
│   ├── humanize.js             # Expressive velocity & micro-timing humanization
│   ├── roli-littlefoot.js      # RAM-only 49/24-key LittleFoot RGB565 assembler & codec
│   ├── midi-roli.js            # Web MIDI, BLE-MIDI, port priority & Per-Key RGB controller
│   ├── bridge.js               # Local REAPER MIDI-FX Bridge WebSocket & BPM sync
│   ├── themes.js               # Dark/Light themes, custom CSS tokens & JSON import/export
│   ├── fluid-bg.js             # GPU-friendly ambient fluid prism background canvas
│   ├── wikipedia.js            # Live MediaWiki extracts fetcher with caching & fallback
│   └── storage.js              # localStorage + File System Access API disk sync
├── scripts/
│   ├── dhwani_server.mjs       # Optional local Studio Routing Server (Mutopia Live, Downloads Inbox, Disk Store)
│   └── import_open_scores.mjs  # Open-library score curator (Mutopia, OpenScore, ASAP)
├── dhwani-bridge/              # Native Rust CLAP/VST3 MIDI-FX plugin for REAPER DAW
├── tests/
│   └── webapp_regression.mjs   # Zero-dependency static integrity & logic regression suite
└── .github/workflows/
    └── pages.yml               # GitHub Pages static deployment workflow
```

---

## Running Locally & Testing

Because Dhwani uses native ES Modules (`<script type="module">`), `fetch()`, Web MIDI, and Web Bluetooth, serve it over `http://localhost` or `https://` rather than opening `index.html` directly via `file://`.

```bash
git clone https://github.com/raj4navneet/dhwani.git
cd dhwani

# Recommended: Dhwani Studio Server (unlocks Mutopia Live Search, Downloads Inbox routing
# for login-gated sites like MuseScore/Musopen, and unlimited local disk song persistence)
node scripts/dhwani_server.mjs

# Or simple static server (Direct CORS Mode: OpenScore CC0, ASAP & BitMidi work in browser)
python3 -m http.server 8080
```

Open **`http://localhost:8080`** in **Chrome, Chromium, Brave, or Edge**.

### Running the Regression Suite
Verify syntax across all 22 ES modules, HTML/JS DOM ID integrity, CSS brace balance, local routing security guards, live open-library parsers, Tonnetz/Compass geometry, Pitch Class Circle rotation math, Sargam & per-key badges, Scale/Chord auto-detection, MIDI port priority, and Hover Help resolution:

```bash
node tests/webapp_regression.mjs
```

---

## Connecting a ROLI Piano / LUMI Keys

1. Open **Settings → Hardware & Key Lights** (or click the **No Hardware** pill in the top right).
2. **USB-C:** Plug in your ROLI Piano and click **Connect USB MIDI** (allow SysEx when prompted). Dhwani remembers your chosen Input/Output ports and automatically prioritizes **ROLI Piano / LUMI Keys** over **Seaboard** when both are connected.
   * *Windows note:* If the port won't open, close ROLI Connect or stop the **ROLI Hardware Driver** service so the browser can access the MIDI port exclusively.
3. **Bluetooth MIDI (Desktop):** Put the keyboard into pairing mode and click **Connect Web BLE MIDI**.
4. **iPadOS:** Open your hosted URL in **[MIDIWeb Browser](https://apps.apple.com/au/app/midiweb-browser/id6757226617)**, pair via `••• → Bluetooth MIDI`, then tap **Connect USB/BLE MIDI**.

> **RAM-Only Safety:** Dhwani's Per-Key RGB mode runs strictly in volatile RAM and never calls `saveProgramAsDefault` or writes to firmware flash. Closing or reloading the tab sends `END_API_MODE` to restore stock keyboard lighting immediately.

---

## Deploying to GitHub Pages

Dhwani includes a zero-build GitHub Actions Pages workflow at [`.github/workflows/pages.yml`](.github/workflows/pages.yml):

1. Push to the `main` branch.
2. In your repository **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Once the workflow finishes, open your GitHub Pages URL.

---

## License

MIT License for Dhwani application code — feel free to fork, customize, and expand the scale, chord, piece, theory, and palette JSON libraries. Individual curated score files under `data/scores/` retain their respective open archive licenses (`Public Domain`, `CC0-1.0`, `CC BY-SA`, or `CC BY-NC-SA 4.0` for ASAP / MuseScore PD excerpts), as recorded per entry in `data/pieces.json`.
