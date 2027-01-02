# Dhwani — Illustrated User Guide & Studio Handbook

Welcome to **Dhwani** (*ध्वनि*), an interactive piano practice studio, harmonic geometry lab, and RAM-only per-key RGB MIDI hardware controller.

This guide walks through every workspace, visual tool, shortcut, and hardware option in Dhwani—with screenshots and practical practice tips.

---

## Table of Contents

1. [Studio Layout Overview](#1-studio-layout-overview)
2. [Interactive Hover Help Inspector (`?`)](#2-interactive-hover-help-inspector-)
3. [Practice Control Bar, Auto Lesson Switch & Lesson Lock](#3-practice-control-bar-auto-lesson-switch--lesson-lock)
4. [Playing Views: Cascade, Grand Staff & Step Cards](#4-playing-views-cascade-grand-staff--step-cards)
5. [Harmonic Geometry: 12-Tone Pitch Class Circle & 3D Tonnetz Cylinder](#5-harmonic-geometry-12-tone-pitch-class-circle--3d-tonnetz-cylinder)
6. [Key Lights Themes, Warm Parchment & Light/Dark Studio Modes](#6-key-lights-themes-warm-parchment--lightdark-studio-modes)
7. [Lesson Guide, Wikipedia History & Browse Library](#7-lesson-guide-wikipedia-history--browse-library)
8. [Progress Tracking, Collectible Mastery Badges & Disk Auto-Save](#8-progress-tracking-collectible-mastery-badges--disk-auto-save)
9. [ROLI Piano / LUMI Hardware & REAPER MIDI-FX Bridge](#9-roli-piano--lumi-hardware--reaper-midi-fx-bridge)
10. [Shortcuts, Session Memory & Troubleshooting](#10-shortcuts-session-memory--troubleshooting)

---

## 1. Studio Layout Overview

![Dhwani Main Studio Workspace in Ebony Dark Mode](./images/dhwani_hero_dark.png)

Dhwani's **Learn** workspace is organized into four focused zones:

1. **Top Bar:** Navigate between **Learn**, **Browse**, **Progress**, and **Settings**; choose your built-in **Instrument Sound**; pick or shuffle your **Key Lights Theme**; dim hardware LEDs with the **Luminosity slider**; toggle **Dark / Light mode**; toggle **Hover Help (`?`)**; and monitor **REAPER Bridge** and **Hardware MIDI** status.
2. **Practice Control Bar:** Select your exercise mode (**Scales**, **Chords**, **Arpeggios**, **Songs**, **Theory**), lesson item, **Root key**, **🔒 Lesson Lock**, **Hand Mode** (`Auto`, `LH`, `RH`, `Both`), **Demo / Loop / Metronome / BPM**, and sidebar toggle.
3. **Left Geometry Sidebar:** Houses two independently collapsible cards—the **12-Tone Pitch Class Circle** and the **3D Vertical Tonnetz Cylinder**—linked live to everything you hover or play.
4. **Center Stage & Right Lesson Guide:** Your active **Cascade / Staff / Step Cards** visualizer stacked directly over the **Illuminated Virtual Piano**, paired with a right-hand **Lesson Guide** containing verified ABRSM/Alfred fingerings, live Wikipedia background, interval formulas, clickable diatonic chords, and popular song references.

---

## 2. Interactive Hover Help Inspector (`?`)

![Unified Interactive Hover Help Inspector Active](./images/dhwani_hover_help.png)

Whenever you wonder what a specific control, indicator, dial, or diagram element does:

1. Click the **`?`** button in the top-right bar (or press **`?`** on your keyboard).
2. The top-bar button glows cyan and a subtle status pill appears at the bottom (`Hover Help ON — Move over any UI item to see what it does · Esc · Exit`).
3. Move your cursor over **any** UI element—buttons, sliders, piano keys, Tonnetz triangles, compass dial, badge cards, KPI counters, or settings controls.
4. A **cyan spotlight ring** outlines the target control and **one unified frosted Help Card** appears beside it, combining live item-specific status (such as a badge's exact reps/accuracy or a button's live state), its general explanation, and pro tips. Native browser tooltips are automatically suppressed while Help Mode is active so nothing ever overlaps.
5. Press **`Esc`** (or click **`?`** / **`Esc · Exit`**) to resume normal interaction.

---

## 3. Practice Control Bar, Auto Lesson Switch & Lesson Lock

### Exercise Modes
* **Scales (59):** Diatonic & Church modes, Minor & Jazz modes, Pentatonic & Blues, World/Maqam/Raga, and Symmetrical/Bebop scales.
* **Chords (36):** Triads, Suspended, 6th, 7th, Extended (9/11/13), and Altered Jazz voicings with **Root, 1st, 2nd, and 3rd inversions**.
* **Arpeggios (14):** Triad Sweeps, Alberti Bass, Ballad Spread, Waltz, Hanon Wave, Broken 3rds, Quartal 4ths, and 7th/9th sweeps.
* **Songs (153 + Imports):** Curated two-hand classical etudes, method studies (Burgmüller Op. 100), Baroque & Classical masterworks, Romantic/Impressionist repertoire, **OpenScore CC0 Lieder** piano parts, and Ragtime/Folk pieces sourced from **Mutopia Project**, **OpenScore**, **ASAP / MuseScore PD**, and **ROLI Classics**—plus a built-in zero-dependency **`.mid` / `.musicxml` / `.mxl` importer**.
* **Theory (9):** Interactive Treble/Bass clef sight-reading landmarks, full staff reading, and interval drills.

### Auto Lesson Switch vs. 🔒 Lesson Lock
Right next to the Root selector sits the **Lesson Lock** toggle button:

* **Unlocked (Cyan Open Padlock):** Dhwani listens intelligently as you jam or explore on your keyboard:
  * Hold any **3+ note chord** (e.g., `C–E–G–B`) and Dhwani automatically recognizes `C Major 7th` and switches straight to that chord lesson.
  * Play a **melodic scale** (4+ unique pitch classes in sequence) and Dhwani automatically detects the matching scale and tonic (e.g., `D Major`, `A Dorian`, `F Harmonic Minor`) and switches straight to it.
* **Locked (Amber Closed Padlock):** Anchors Dhwani strictly to your current exercise so exploratory playing or accidental chords between reps never switch away from what you are practicing.

> **Note:** Your Lesson Lock state is persisted automatically across browser reloads.

### Hand Mode & Dynamic Octave Switching
* **`Auto`** automatically recognizes whether you are playing **Left Hand** (`C2–B3`), **Right Hand** (`C4–C6`), or **Both Hands**.
* On 49-key layouts, pressing an edge-octave root (`C2` for LH, `C5` for RH) dynamically shifts target fingerings to the outer octave (`L1` / `R2`), and pressing a middle-octave root (`C3` / `C4`) smoothly shifts back (`L2` / `R1`).

---

## 4. Playing Views: Cascade, Grand Staff & Step Cards

Switch playing views anytime using the segmented toggle at the top of the **Guided Practice** panel:

### Optical Cascade View (Default)
![Warm Parchment Light Mode with Emerald Ember Cascade](./images/dhwani_warm_parchment_light.png)

* **Sequence-Graduated Glow Beams:** Straight vertical guide lines extend from the center of each illuminated piano key directly into its upcoming **"to be played"** note pills—glowing brightest **white-hot** for immediate next notes, progressively dimmer for farther notes, and dimmed for inactive lanes.
* **Distinct Target vs. Pressed Key Colors:** The next **"about to be played"** key glows **crisp pure white**, while any **"currently pressed"** key illuminates in a **lighter, vividly saturated tint of that key's current color** (both on-screen and on physical ROLI Piano LEDs), making it effortless to tell held notes apart from the next target.
* **1:1 Key Alignment & Rainbow Scrubber:** Every descending pill aligns precisely with the virtual piano key below and displays its verified finger number (`1–5`). Drag or click anywhere along the horizontal rainbow bar beneath the keyboard to jump forward or backward to any step or measure.
* **Live Sight-Reading Micro-HUD:** Right beneath the scrubber bar, Dhwani displays the active note's staff position, scale degree, interval, **Solfège** (`Do, Re, Mi, Fa, Sol, La, Ti`), **Indian Sargam** (`Sa, re, Re, ga, Ga, Ma, Ma♯, Pa, dha, Dha, ni, Ni` relative to the active tonic), and traditional sight-reading mnemonics (e.g., *All Cows Eat Grass* for Bass Clef spaces `A–C–E–G`, *Good Boys Do Fine Always* for Bass lines, *F–A–C–E* for Treble spaces, and *Every Good Boy Does Fine* for Treble lines).

### Non-Sliding Sheet-Paper Grand Staff & Music Theory Drills
![Grand Staff Treble Landmark Theory Drill](./images/dhwani_staff_theory.png)

* **Never Slides Horizontally:** Just like real printed sheet music, notes stay anchored in place on the staff:
  * **Palindromic Scales** print once on a single static staff and bounce the active highlight left → right (`↑ Ascending`) and back right → left (`↓ Descending`) across the same notes with updated descending fingerings.
  * **Songs, Arpeggios, Chords & Theory Drills** stack into fixed multi-line vertical Grand Staff systems (`8` notes per line) that scroll cleanly down the page like real sheet paper.
* **Live Pitch-Colored Noteheads:** Played notes appear as subtle pitch-colored sheet-music notehead ovals aligned to the active column.
* In **Theory Mode**, toggle **Hints** in the practice bar to hide note-name labels and reading mnemonics once you are ready to test true sight-reading.

### Step Cards View
* A clean, scrollbar-free horizontal strip of root-to-root note cards showing both ascending and descending fingerings with live checkmarks—and illuminating brightly in real time during **Demo**, **Loop**, and live keyboard playing.

---

## 5. Harmonic Geometry: 12-Tone Pitch Class Circle & 3D Tonnetz Cylinder

<p align="center">
  <img src="./images/dhwani_tonnetz_closeup.png" alt="Unified Pitch Class Circle and 3D Vertical Tonnetz Cylinder in Rainbow Mode" width="380" />
</p>

Both left-sidebar views share a unified header layout and can be **independently minimized or expanded** into compact tabs by clicking their header chevron (`⌄` / `›`). Collapse states are remembered automatically across sessions.

### 12-Tone Pitch Class Circle
* **Concentric Octave Rings (`C-1`–`C5+`):** Every note you play lights up both on the outer 12-tone chromatic clock (with large, high-legibility pitch-class badges) and on its exact octave ring (dynamically expanding dashed outer rings for `C6+`).
* **Animated Rigid-Body Mode Rotation (`⟲` / `⟳`):** Clicking **Rotate Left (CCW)** or **Rotate Right (CW)** smoothly animates the entire scale polygon—complete with a fading ghost of the origin polygon, vertex pips, and a directional sweep arc—demonstrating visually that church modes (`Ionian → Dorian → Phrygian → …`) are literally rotations of the exact same geometric shape.
* **Compare Overlay (`⇄ Compare`):** Overlays a second dashed amber polygon (`Scale B`) so you can compare shared vs. altered tones between two scales at a glance.
* **Spider Mode (`🕸 Spider`):** Curves the concentric rings and polygon edges into an inward spider-web projection.
* **Label Mode Selector (`Notes` / `Solfège` / `Sargam` / `Degrees` / `Semitones`):** Updates node labels simultaneously across both the **Pitch Class Circle** and the **Tonnetz Cylinder**—including movable **Solfège** (`Do–Ti`) and **Indian Sargam** (`Sa, re, Re, ga, Ga, Ma, Ma♯, Pa, dha, Dha, ni, Ni`).
* **Interactive Pitch Editing:** In Scales mode, click any outer pitch node to toggle custom polygon notes, or click inner octave rings to hear that exact pitch.

### 3D Vertical Tonnetz Cylinder
The **Tonnetz** (*tone network*) maps harmonic proximity rather than linear pitch order—rotated **90°** and wrapped around a seamless **3D vertical cylinder**:

* **Reading the Axes:**
  * Moving **straight UP** = **Perfect 5th (`P5`)** (e.g., `C → G → D → A`).
  * Moving **diagonally around the cylinder** = **Major 3rd (`M3`)** and **Minor 3rd (`m3`)**.
* **True Isosceles Triad Triangles:**
  * **Right-pointing triangles (`▷`)** = **Major triads** (click any triangle to hear and latch that Major chord).
  * **Left-pointing triangles (`◁`)** = **Minor triads** (click any triangle to hear and latch that Minor chord).
  * Shared edges between adjacent triangles reveal neo-Riemannian voice-leading moves (**Parallel `P`**, **Relative `R`**, and **Leading-Tone Exchange `L`**)—where changing just **one note** transforms a triad!
* **Persistent Latched Trail (`✕ Clear`):** Notes and chords you play stay highlighted on the cylinder so you can see the full geometric path of a chord progression (for example, `I – vi – IV – V`). Click **`✕ Clear (N)`** to wipe the trail whenever you want a fresh canvas.
* **Auto-Move Follow & Lock (🔓 / 🔒):**
  * When **unlocked (cyan)**, the cylinder smoothly glides to keep the chords and notes you play centered in front of you.
  * When **locked (amber)**, the cylinder stays anchored at your chosen viewing angle.
* **Bottom-Center 360° Viewing Compass:**
  * Shows a top-down radar of the cylinder with your exact heading (e.g., `30° NE`), the **red Home Tonic (`0°`)** marker, and the highlighted **160° FOV wedge** showing the exact degree window currently visible (e.g., `310°–110°`).
  * **Drag or click directly on the compass dial** to aim the cylinder anywhere around 360°, or **click the degree readout** to snap back to **`0° Front`**.

---

## 6. Key Lights Themes, Warm Parchment & Light/Dark Studio Modes

* **Dark / Light Mode Toggle (`☀` / `☾`):** Switch instantly between dark and light workspaces from the top bar, or visit **Settings → Themes & Background** to select **Ebony & Ivory** (default dark), **Warm Parchment** (warm sunlit paper light mode), **Ivory Studio**, **Graphite Studio**, **Midnight Blue**, **Nordic Daylight**, or import/export custom theme JSON files.
* **Key Lights Theme Dropdown & Shuffle (`🔀`):** Pick directly from **18 curated palettes** in the top bar (or click **Shuffle** to cycle randomly):
  * **Default Studio Palette:** **Emerald Ember** (ember-orange root `#ff6b2b` + lush emerald scale tones `#2ed573` / `#22c488`).
  * **Botanical Themes:** **Hydrangea** (leaf-green root + soft sky-to-periwinkle petals) and **Hydrangea Blush** (blossom-pink root + soft sky-to-periwinkle petals, no green).
  * **Studio & Neon Themes:** Dhwani Neon, Cyberpunk, Sunset Coral, Aurora Mint, Oceanic Gold, Tokyo Night, Sakura Dusk, Solar Flare, Nordic Frost, Amethyst Pulse, Miami Vice, Electric Lime, Midnight Tangerine, Velvet Rose, and Cobalt Amber.
* **Key Illumination Modes** (below the piano):
  * **Scale & Root (Default):** Uses your active Key Lights palette to separate the Root tone cleanly from Scale tones.
  * **Rainbow:** Each of the 12 pitch classes uses its signature ROLI spectrum color.
  * **Ebony & Ivory:** Clean acoustic monochrome keyboard appearance.

---

## 7. Lesson Guide, Wikipedia History & Browse Library

### Right-Hand Lesson Guide
For every scale, chord, arpeggio, piece, or theory drill, the Lesson Guide automatically populates:
* **Fingering Authority Badge:** Shows whether fingerings come from `✓ ABRSM / Alfred Standard`, `↻ Parent-Scale Rotation`, or `⚙ Ergonomic Solver`.
* **Live Wikipedia Encyclopedia:** Fetches a concise introductory summary directly from Wikipedia with a one-click external article link (and local offline fallback).
* **RH & LH Verified Fingerings + Technique Tips:** Specific thumb-under (`1`) and finger-over (`3`/`4`) crossing guidance for the active key.
* **Interval Steps & Diatonic Chords Palette:** Hover any diatonic chord chip to preview its notes on the keyboard, Pitch Class Circle, and Tonnetz; click to hear it played.
* **Popular Songs & Verified Citations:** Key-specific repertoire references and trusted music theory links.

### Browse Library
![Dhwani Browse Library](./images/dhwani_browse_library.png)

Open the **Browse** tab to search across all **271 built-in exercises** by name, mood, composer, source library, difficulty level, or `49-Key Ready` range. When browsing **Songs & Pieces**, use **Level**, **Source** (`ROLI Classics`, `Mutopia`, `OpenScore`, `MuseScore PD`, `My Imports`), and **`49-Key Ready`** filters—or click **`+ Import MIDI / MusicXML`** to load any `.mid`, `.midi`, `.musicxml`, `.xml`, or `.mxl` score directly in your browser. Click the **`▶`** play icon on any card to audition it instantly, or click the card to jump straight into **Learn** mode.

#### Live Online Open-Library Search & One-Click `+ Add to Library`
With **Online Search** enabled in **Browse → Songs**, typing 2+ characters into the search bar queries open music libraries live right below your local matches:
* **Direct Browser Mode (works on GitHub Pages & localhost):** Searches **OpenScore Lieder** (1,356 CC0-1.0 `.mxl` scores), **ASAP / MuseScore Public Domain** (~222 solo classical piano scores), and **BitMidi** (113,000+ community `.mid` files). Click **`+ Add to Library`** on any result to fetch, parse, assign fingerings, and save it straight into **My Imports**—then click **`✓ In Library — Practice ▸`** to start playing immediately.
* **Local Studio Routing (`node scripts/dhwani_server.mjs`):** Starting Dhwani with the included zero-dependency local server switches the status pill to **`Router: Connected`**, unlocking:
  1. **Mutopia Project Live Search** (CORS-free live piano search & `.mid` fetch).
  2. **Downloads Inbox (Account-Gated Portal Handoff):** For login-required portals like **MuseScore** or **Musopen**, click the pre-filled **`Search "<query>" on MuseScore ↗`** quick-route link, sign in with your own account, and download the `.mid` / `.mxl` / `.musicxml` file—Dhwani automatically spots it in your `~/Downloads` inbox for 1-click **`+ Add to Library`** (zero passwords stored).
  3. **Hybrid Local Disk Storage:** Persists imported scores into `data/scores/user/` so you aren't constrained by browser `localStorage` quotas.

---

## 8. Progress Tracking, Collectible Mastery Badges & Disk Auto-Save

![Practice Progress and Collectible Mastery Badges](./images/dhwani_badges_progress.png)

Open the **Progress** tab to inspect your practice stats and **Collectible Mastery Badge Case**:

### Conservatory Mastery Tiers (Per-Key Badges Across All 12 Keys)
Every **Scale, Chord, and Arpeggio** earns its own **per-key geometric badge** for each of the 12 tonic keys (e.g., **D Harmonic Minor** and **A Harmonic Minor** are tracked and displayed as separate named badges with explicit `Key of D` / `Key of A` chips), alongside individual badges for every **Song** and **Theory Drill** (**1,470** collectible badges in total). Use the **Key Filter strip (`All Keys` | `C` … `B`)** at the top of the Badge Case to view all keys you've practiced or focus on a single key, and click any badge card to jump straight into practicing that exact exercise in that exact key:

| Reps | Tier | Conservatory Pedagogy Benchmark |
| :--- | :--- | :--- |
| **5 reps** | **Bronze** | *Rule of 5 / 5 Pennies* — initial muscle-memory lock-in |
| **10 reps** | **Silver** | *Rule of 10* — reliable fluency across tempos |
| **21 reps** | **Gold** | *3-7-21 Myelin Rule* — deeply myelinated recall |
| **50 reps** | **Prism Holo** | *Recital Benchmark* — effortless performance mastery |

### Automatic Local JSON Save (Obsidian / Git Friendly)
* On Chromium browsers (Chrome, Brave, Edge), click **Choose Save Location…** to link a local `.json` file (for example, inside your Obsidian vault or backup folder). Dhwani automatically writes updates every 30 seconds and on every rep.
* On all browsers, progress is also stored in `localStorage` and can be exported/imported manually via **Export JSON** and **Load Progress File…**.

---

## 9. ROLI Piano / LUMI Hardware & REAPER MIDI-FX Bridge

![Hardware and Key Lights Settings](./images/dhwani_settings_hardware.png)

### Connecting a ROLI Piano (49-Key) or LUMI Keys (24-Key)
1. Open **Settings → Hardware & Key Lights** (or click the **No Hardware** pill in the top bar).
2. Click **Connect USB MIDI** (allow SysEx permissions when prompted) or **Connect Web BLE MIDI**.
3. **Smart Port Memory & Priority:** Dhwani saves your selected MIDI Input and Output ports (`dhwani_hw_midi_v1`) and automatically prefers **ROLI Piano / LUMI Keys** over **ROLI Seaboard** whenever both devices are connected simultaneously.
4. **RAM-Only Per-Key RGB565:** Dhwani uploads a lightweight 130-byte LittleFoot LED renderer strictly into volatile RAM—never touching firmware flash—enabling custom per-key colors across all 49 or 24 keys while keeping native MPE/MIDI note input active. Closing or refreshing the browser tab cleanly sends `END_API_MODE` to restore stock lighting.
5. **Hardware Luminosity Slider (`10%–100%`):** Adjusts physical key LED brightness live over SysEx (`ID 36`) without darkening the screen.
6. **Multi-Tab Leadership:** If multiple Dhwani tabs are open, they automatically coordinate so only one tab owns the hardware LEDs at a time.

### Native REAPER DAW Bridge (`dhwani-bridge/`)
* Dhwani includes a native Rust CLAP/VST3 MIDI-FX plugin (`dhwani-bridge/`) that bridges live MIDI and project tempo between REAPER and Dhwani over local WebSocket.
* When connected, the top-bar **REAPER Bridge** pill shows live synced BPM, and Dhwani can automatically switch its built-in synth to **Mute** so you hear your REAPER virtual piano/VST cleanly without double-triggering.

---

## 10. Shortcuts, Session Memory & Troubleshooting

### Quick Reference Shortcuts
| Input | Result |
| :--- | :--- |
| **`?`** | Toggle **Interactive Hover Help Inspector** ON / OFF |
| **`Esc`** | Exit Hover Help, or stop Demo / Loop / Audition playback |
| **`A W S E D F T G Y H U J K`** | Play **C4 – C5** (`MIDI 60–72`) on computer keyboard |
| **Click `⟲` / `⟳`** | Animate rigid-body mode rotation on the Pitch Class Circle |
| **Drag Tonnetz or Compass** | Smoothly rotate the 3D Tonnetz cylinder (`360°`) |
| **Click Compass Degree Readout** | Reset Tonnetz cylinder view to `0° Front` |
| **Click Panel Chevron (`⌄` / `›`)** | Collapse or expand Pitch Class Circle / Tonnetz tabs |

### What Dhwani Remembers Automatically
All studio preferences are saved automatically in your browser:
* Active mode, lesson item, root key, chord inversion, hand mode, Cascade/Staff/Step Cards view, and BPM (`dhwani_session_v1`).
* **Lesson Lock** state, **Tonnetz Auto-Move Lock** state (`dhwani_tonnetz_lock_v1`), and **Pitch Class Circle / Tonnetz collapse** states (`dhwani_viz_collapse_v1`).
* Active **Key Lights Theme**, **Dark/Light studio theme**, and custom theme overrides.
* Preferred **MIDI Input & Output ports** (`dhwani_hw_midi_v1`).

### Troubleshooting Tips
* **MIDI port won't open on Windows:** Close ROLI Connect or stop the **ROLI Hardware Driver** background service so Chromium can claim exclusive MIDI/SysEx access.
* **Web MIDI / ES Modules won't load from `file://`:** Always serve Dhwani via a local server (`python3 -m http.server 8080`) or HTTPS (such as GitHub Pages).
* **Double audio when using a DAW:** Select **Mute (DAW / External)** in the top-bar Instrument Sound dropdown, or enable auto-mute in **Settings → REAPER Bridge & DAW**.
* **Run Self-Diagnostics:** Execute `node tests/webapp_regression.mjs` from the repository root to verify all 20 ES modules, DOM ID bindings, CSS balance, geometry math, and Hover Help resolution.
