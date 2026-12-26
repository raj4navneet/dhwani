<img width="2666" height="1416" alt="image" src="https://github.com/user-attachments/assets/b969a61d-354e-42ff-9c7b-807a102988c8" />

# Semitone Circle Studio

An interactive **12-tone pitch-class circle**, **ROLI Piano / LUMI key-light controller**, and **guided piano technique studio** built with zero-build native ES Modules and JSON data files for instant GitHub Pages deployment.

Inspired by the **ROLI Learn** Ebony & Ivory interface, Semitone Circle Studio connects music theory geometry directly to your physical keyboard—letting you explore scales, chords, and arpeggios visually, hear them with built-in Web Audio synths, and practice with verified fingerings and live MIDI feedback.

---

## Features

### 1. ROLI Learn-Inspired Studio Interface
* **Ebony & Ivory Theme:** Deep matte ebony surfaces with warm ivory controls so color is reserved strictly for notes and keys (with an optional **ROLI Classic Blue** theme in **Settings**).
* **Cascade & Rainbow Playing Views:** Switch between vertical approaching note pills (**Cascade**) and horizontal pitch-height blocks (**Rainbow**), with finger numbers displayed inside each note.
* **Brightkey™ Virtual Piano:** 49-key (`C2–C6`) or 24-key (`C3–B4`) illuminated keyboard supporting **Rainbow**, **Scale & Root**, and **Ebony & Ivory** lighting modes.
* **Live Chord Detector:** Identifies chords and slash inversions in real time as you play on your ROLI Piano or computer keyboard.

### 2. 12-Tone Concentric Octave Circle
* Plots **C-1 through C5** as concentric inner rings around the 12-tone chromatic clock, dynamically revealing dashed outer rings (**C6, C7+**) whenever higher notes are played.
* Toggle custom notes directly on the perimeter, rotate through modes (`⟲ / ⟳`), overlay **Scale B** for polygon comparison, and preview diatonic triad triangles.

### 3. Guided Practice Tutor & Verified Fingerings
* **Hands & Modes:** Practice **Right Hand (RH)**, **Left Hand (LH)**, or **Both Hands** across **Wait Mode** (waits for the glowing target key), **Auto-BPM** (metronome + automatic tempo step-up on $\ge 90\%$ accuracy), and **Free Play**.
* **3-Tier Fingering Engine:**
  1. **Tier 1 (`✓ ABRSM / Alfred Standard`):** Verified 12-key RH/LH tables for Major, Natural Minor, Harmonic Minor, Melodic Minor, Chromatic, and RCM/Alfred chord inversions & black-key arpeggios.
  2. **Tier 2 (`↻ Parent-Scale Rotation`):** Church modes, Melodic Minor modes, and Harmonic Minor modes (including *Maqam Hijaz*) rotated from their verified parent scale to keep thumbs off black keys.
  3. **Tier 3 (`⚙ Ergonomic Solver`):** Dynamic-programming solver for pentatonics, world scales, symmetrical scales, and custom-clicked circles.

### 4. Full Categorized Library & Citations
* **59 Scales** (*Diatonic & Church Modes*, *Minor & Jazz Modes*, *Pentatonic & Blues*, *World, Maqam & Raga*, *Symmetrical & Bebop*).
* **36 Chords** (*Triads & Suspended*, *Sixth & Seventh*, *Extended 9/11/13*, *Altered & Jazz Voicings*) with Root, 1st, 2nd, and 3rd inversions.
* **14 Arpeggio & Technique Drills** (*Triad Sweeps*, *Alberti Bass*, *Ballad Spread*, *Waltz*, *Seventh & 9th Sweeps*, *Broken 3rds*, *Quartal 4ths*, *Hanon Wave*, etc.).
* **History & Verified Backlinks:** Every entry is prefaced with its historical origin and linked to consistent learning resources (**Pianote**, **Walk That Bass / The Jazz Piano Site**, **Open Music Theory**, **Ian Ring's *A Study of Scales***, and **MaqamWorld**).

### 5. ROLI Piano / LUMI Key-Light Controller (Settings Drawer)
* **Bi-directional USB MIDI & Web Bluetooth MIDI** with **MPE multi-channel pitch bend** and sustain pedal (`CC64`) support.
* **ROLI BLOCKS `0x77` SysEx Sync:** Writes Scale (`ID 22`), Root/Key (`ID 27`), Scale LED Color (`ID 34`), and Root LED Color (`ID 35`) directly to ROLI Piano firmware, with automatic badges for **`[ROLI 1:1]`**, **`[ROLI Keys]`** (rotated matches), and **`[Custom]`** note sets.
* **Additional Lighting Protocols:** Includes **`blocksd` Local WebSocket** (`ws://127.0.0.1:8765`) for arbitrary per-key RGB frames and **MIDI Note-On Mirror** for custom LittleFoot scripts or LED strips.

### 6. Progress Tracking & Local File Storage
* Tracks practice counts per scale/chord/arpeggio and key, per-hand reps (`RH / LH / Both`), best BPM, accuracy, mastery stars, daily streaks, and session history.
* **User-Chosen Save Location:** On Chromium desktop browsers, link any local `.json` file via the **File System Access API** for automatic disk saving; includes `localStorage` and **Export / Load JSON** fallback for all other browsers.

---

## Project Structure

```text
semitone_circle/
├── index.html              # Application shell (loads ./js/main.js)
├── README.md               # Project documentation
├── css/
│   └── styles.css          # ROLI Learn Ebony & Ivory UI, Brightkey piano & drawer
├── data/
│   ├── scales.json         # 59 scales + 19 native ROLI firmware scale mappings
│   ├── chords.json         # 36 chords & voicings
│   ├── arpeggios.json      # 14 arpeggio & technique patterns
│   ├── history.json        # 109-entry History & Origin encyclopedia
│   └── citations.json      # Verified YouTube & article backlinks
└── js/
    ├── main.js             # Boot, JSON loader, inspector, library/progress views
    ├── state.js            # Central state & pitch helpers
    ├── fingering.js        # 3-tier ABRSM/Alfred + parent-mode + DP ergonomic solver
    ├── audio.js            # Web Audio synths (Piano, Oboe, Rhodes, Pluck, Organ, Mute)
    ├── midi-roli.js        # Web MIDI, BLE-MIDI & ROLI 0x77 SysEx controller
    ├── circle.js           # Concentric octave circle (C-1–C5+) SVG renderer
    ├── tutor.js            # Wait Mode, Auto-BPM, Cascade/Rainbow views & chord detector
    └── storage.js          # localStorage + File System Access API persistence
```

---

## Running Locally

Because the app uses native ES Modules (`<script type="module">`), `fetch()`, Web MIDI, and Web Bluetooth, it must be served over `http://localhost` or `https://` rather than opened directly as a `file://` URL.

```bash
git clone https://github.com/raj4navneet/semitone_circle.git
cd semitone_circle
python3 -m http.server 8080
```

Open **`http://localhost:8080`** in **Chrome, Chromium, Brave, or Edge**.

---

## Connecting a ROLI Piano

1. Open **⚙ Settings** (top right) or click the hardware status pill.
2. **USB-C:** Plug in your ROLI Piano and click **🔌 Connect MIDI** (allow SysEx when prompted).
   * *Windows note:* If the port won't open, close ROLI Connect or stop the **ROLI Hardware Driver** service so the browser can access the MIDI port.
3. **Bluetooth MIDI (Desktop):** Put the ROLI Piano into pairing mode and click **ᛒ Web BLE MIDI**.
4. **iPadOS:** Standard iPad browsers block Web MIDI/BLE. Open your GitHub Pages URL in **[MIDIWeb Browser](https://apps.apple.com/au/app/midiweb-browser/id6757226617)**, pair the ROLI Piano via `••• → Bluetooth MIDI`, then tap **🔌 Connect MIDI** inside the app.

> **Note on Flash Persistence:** Syncing via ROLI `0x77` SysEx writes Scale (`ID 22`), Key (`ID 27`), and Colors (`IDs 34/35`) to the keyboard's onboard flash memory, overwriting previous scale settings saved in ROLI Dashboard or GRAB.

---

## Deploying to GitHub Pages

1. Push the repository contents (`index.html`, `css/`, `data/`, `js/`, `README.md`) to the `main` branch.
2. Go to **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Once the **Actions** workflow completes, open `https://<your-username>.github.io/semitone_circle/`.


<img width="2666" height="1416" alt="image" src="https://github.com/user-attachments/assets/eb6a63b1-34f9-4e49-a14e-3fb47ef9baf6" />

---

## License

MIT License — feel free to fork, customize, and expand the scale, chord, and pattern JSON libraries.
