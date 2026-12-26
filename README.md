<img width="2666" height="1416" alt="Dhwani Studio" src="https://github.com/user-attachments/assets/b969a61d-354e-42ff-9c7b-807a102988c8" />

# Dhwani

**Dhwani** (*ध्वनि* — sound, tone, resonance) is an interactive **piano practice studio**, **12-tone pitch-class circle**, and **RAM-only per-key RGB MIDI hardware controller** built with zero-build native ES Modules and JSON datasets for instant static hosting and GitHub Pages deployment.

Dhwani connects music theory geometry directly to your physical keyboard—letting you explore scales, chords, and arpeggios visually, hear them with built-in Web Audio synths, and practice with always-on recording, verified fingerings, live Wikipedia history, key-specific popular song references, and real-time per-key LED feedback.

---

## Features

### 1. Focused Obsidian Studio Interface
* **Ebony & Ivory Theme:** Deep matte obsidian surfaces with warm ivory controls so color is reserved strictly for notes and keys (with an optional **Midnight Blue** theme in **Settings**).
* **Cascade & Compact Step Cards Views:** Switch between vertical approaching note pills (**Cascade**) and scrollbar-free root-to-root **Step Cards** that traverse up to the octave and bounce back down across the same cards with ascending and descending fingerings.
* **Illuminated Virtual Piano:** 49-key (`C2–C6`) or 24-key (`C3–B4`) illuminated keyboard supporting **Rainbow**, **Scale & Root**, and **Ebony & Ivory** illumination modes, plus 16 curated color palettes with one-click **Shuffle** and a **hardware-only Luminosity slider** for late-night playing.
* **Live Chord Detector:** Identifies chords and slash inversions in real time as you play on your MIDI keyboard or computer keys.

### 2. 12-Tone Concentric Octave Circle
* Plots **C-1 through C5** as concentric inner rings around the 12-tone chromatic clock, dynamically revealing dashed outer rings (**C6, C7+**) whenever higher notes are played.
* Toggle custom notes directly on the perimeter, rotate through modes (`⟲ / ⟳`), switch to curved **Spider Mode** (`🕸 Spider`), overlay **Scale B** for polygon comparison, and preview diatonic triad triangles.

### 3. Always-Listening Practice Recorder, Dynamic Octaves & Verified Fingerings
* **Always-On Recording:** Just play—noodling while idle never penalizes accuracy, and hitting the starting note/chord begins tracking automatically, highlights each upcoming target key in crisp white on screen and hardware, and logs completed reps with optional **Auto-BPM Step-Up** on $\ge 90\%$ accuracy.
* **LH / RH / Both with Dynamic Edge ↔ Middle Octave Switching:** Select Left Hand, Right Hand, or Both Hands; on 49-key keyboards, pressing an edge-octave root (`C2` for LH, `C5` for RH) dynamically shifts finger numbers and targets to the edge octave, and pressing a middle-octave root (`C3` / `C4`) shifts right back.
* **3-Tier Fingering Engine:**
  1. **Tier 1 (`✓ ABRSM / Alfred Standard`):** Verified 12-key RH/LH tables for Major, Natural Minor, Harmonic Minor, Melodic Minor, Chromatic, and RCM/Alfred chord inversions & black-key arpeggios.
  2. **Tier 2 (`↻ Parent-Scale Rotation`):** Church modes, Melodic Minor modes, and Harmonic Minor modes (including *Maqam Hijaz*) rotated from their verified parent scale to keep thumbs off black keys.
  3. **Tier 3 (`⚙ Ergonomic Solver`):** Dynamic-programming solver for pentatonics, world scales, symmetrical scales, and custom-clicked circles.

### 4. Categorized Library, Wikipedia History, Popular Songs & Citations
* **59 Scales** (*Diatonic & Church Modes*, *Minor & Jazz Modes*, *Pentatonic & Blues*, *World, Maqam & Raga*, *Symmetrical & Bebop*).
* **36 Chords** (*Triads & Suspended*, *Sixth & Seventh*, *Extended 9/11/13*, *Altered & Jazz Voicings*) with Root, 1st, 2nd, and 3rd inversions.
* **14 Arpeggio & Technique Drills** (*Triad Sweeps*, *Alberti Bass*, *Ballad Spread*, *Waltz*, *Seventh & 9th Sweeps*, *Broken 3rds*, *Quartal 4ths*, *Hanon Wave*, etc.).
* **Live Wikipedia History:** Fetches concise multi-sentence introductory paragraphs directly from Wikipedia with local fallback and an external article link.
* **Key-Specific Popular Songs & Pieces:** Curated bulleted song & classical piece examples that update per key across all 12 Major and 12 Minor keys (plus modes, blues, chords, and arpeggios)—clicking any entry opens a Google Search for quick listening and study.
* **Verified Citations:** Direct learning backlinks (**Pianote**, **Walk That Bass**, **Open Music Theory**, **Ian Ring's *A Study of Scales***, and **MaqamWorld**).

### 5. RAM-Only Per-Key RGB MIDI Controller (ROLI Piano / LUMI Keys)
* **Bi-directional USB MIDI & Web Bluetooth MIDI** with **MPE multi-channel pitch bend** and sustain pedal (`CC64`) support.
* **RAM-Only LittleFoot Per-Key RGB565 (Zero Firmware Flashing):** Uploads a compact 130-byte RAM-only LittleFoot LED renderer over standard Web MIDI `0x77` SysEx (preserving native MPE/MIDI key sensing), enabling arbitrary per-key RGB colors across all 49 keys (or 24 keys on LUMI Keys) for every built-in scale, custom scale, chord, hover preview, and white active/target flash. Cleanly restores stock firmware on tab close via `END_API_MODE` and controls hardware PWM brightness live (`ID 36`) via the Luminosity slider.
* **Graceful Fallbacks & Additional Protocols:** Automatically falls back to stock `0x77` `setConfig` + Note-On if a device does not echo the LittleFoot VM challenge, and also supports **`blocksd` Local WebSocket** (`ws://127.0.0.1:8765`) and **MIDI Note-On Mirror**.

### 6. Progress Tracking & Local File Storage
* Tracks practice counts per scale/chord/arpeggio and key, per-hand reps (`LH / RH / Both`), best BPM, accuracy, mastery stars, daily streaks, and session history.
* **User-Chosen Save Location:** On Chromium desktop browsers, link any local `.json` file (`dhwani-progress.json`) via the **File System Access API** for automatic disk saving; includes `localStorage` and **Export / Load JSON** fallback for all other browsers.

---

## Project Structure

```text
dhwani/
├── index.html               # Application shell (loads ./js/main.js)
├── README.md                # Project documentation
├── .github/workflows/
│   └── pages.yml            # GitHub Pages deployment workflow (Node 24-native actions)
├── css/
│   └── styles.css           # Dhwani Ebony & Ivory UI, keyboard, sidebar & settings drawer
├── data/
│   ├── scales.json          # 59 scales + 19 native ROLI firmware scale mappings
│   ├── chords.json          # 36 chords & voicings
│   ├── arpeggios.json       # 14 arpeggio & technique patterns
│   ├── history.json         # 109-entry History & Origin fallback encyclopedia
│   ├── wikipedia.json       # Verified Wikipedia article slugs for every item
│   ├── songs.json           # Key-specific & mode-specific Popular Songs & Pieces
│   ├── palettes.json        # 16 curated LED & keyboard color palettes
│   └── citations.json       # Verified YouTube, theory & math backlinks
└── js/
    ├── main.js              # Boot, JSON loader, inspector, library & progress views
    ├── state.js             # Central state, dynamic octaves & pitch helpers
    ├── fingering.js         # 3-tier ABRSM/Alfred + parent-mode + DP ergonomic solver
    ├── audio.js             # Web Audio synths (Piano, Oboe, Rhodes, Pluck, Organ, Mute)
    ├── roli-littlefoot.js   # RAM-only 49/24-key LittleFoot RGB565 assembler & 0x77 codec
    ├── midi-roli.js         # Web MIDI, BLE-MIDI, Per-Key RGB session & fallback controller
    ├── circle.js            # Concentric octave circle (C-1–C5+) & Spider Mode SVG renderer
    ├── tutor.js             # Always-on recorder, dynamic octaves, Cascade & Step Cards
    ├── wikipedia.js         # Live MediaWiki extracts fetcher with caching & fallback
    └── storage.js           # localStorage + File System Access API persistence
```

---

## Running Locally

Because Dhwani uses native ES Modules (`<script type="module">`), `fetch()`, Web MIDI, and Web Bluetooth, serve it over `http://localhost` or `https://` rather than opening `index.html` directly via `file://`.

```bash
git clone https://github.com/raj4navneet/semitone_circle.git dhwani
cd dhwani
python3 -m http.server 8080
```

Open **`http://localhost:8080`** in **Chrome, Chromium, Brave, or Edge**.

---

## Connecting a ROLI Piano / LUMI Keys

1. Open **⚙ Settings** (top right) or click the hardware status pill.
2. **USB-C:** Plug in your ROLI Piano and click **🔌 Connect MIDI** (allow SysEx when prompted). Ensure both **MIDI Input** and **MIDI Output** are selected for RAM-only Per-Key RGB.
   * *Windows note:* If the port won't open, close ROLI Connect or stop the **ROLI Hardware Driver** service so the browser can access the MIDI port.
3. **Bluetooth MIDI (Desktop):** Put the keyboard into pairing mode and click **ᛒ Web BLE MIDI**.
4. **iPadOS:** Standard iPad browsers block Web MIDI/BLE. Open your hosted URL in **[MIDIWeb Browser](https://apps.apple.com/au/app/midiweb-browser/id6757226617)**, pair via `••• → Bluetooth MIDI`, then tap **🔌 Connect MIDI**.

> **RAM-Only Safety:** Dhwani's Per-Key RGB mode runs strictly in volatile RAM and never calls `saveProgramAsDefault` or writes firmware flash. Closing or reloading the tab sends `END_API_MODE` to restore stock keyboard lighting immediately.

---

## Deploying to GitHub Pages

Dhwani includes a zero-build GitHub Actions Pages workflow at `.github/workflows/pages.yml`:

1. Push to the `main` branch.
2. In your repository **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Once the workflow completes, open your GitHub Pages URL.

<img width="2666" height="1416" alt="Dhwani Interface" src="https://github.com/user-attachments/assets/eb6a63b1-34f9-4e49-a14e-3fb47ef9baf6" />

---

## License

MIT License — feel free to fork, customize, and expand the scale, chord, song, and pattern JSON libraries.
