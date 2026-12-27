# Dhwani v2 — Independent Cross-Check & Piano Learning App Improvement Report

> Generated after an independent, zero-context architectural, visual, and pedagogical audit of the **Dhwani** codebase (`index.html`, `css/styles.css`, `js/*.js`, `data/pieces.json`, `tests/webapp_regression.mjs`) and multi-viewport headless Chrome captures across **16:10 (1920×1200)**, **16:9 (1920×1080)**, **iPad Landscape (1180×820)**, and **Pixel 10 Pro (412×915)** in both Dark & Light modes.

---

## 1. Independent Cross-Check: Issues Caught & Fixed Pre-Ship

An independent no-context reviewer inspected the v2 implementation before commit and flagged several subtle real-world bugs that were immediately patched and locked down with automated regression tests (`tests/webapp_regression.mjs`):

| Severity | Finding from Independent Audit | Resolution Applied |
|---|---|---|
| **Critical** | **Auto-Hand Step-0 & mid-run pause wipe:** Starting a two-hand song whose first note is a single hand (*Für Elise*, *Prelude in C*, *Moonlight Sonata*) flipped `Both → LH/RH` and dropped the other hand; pausing >2.6s mid-song could also reset hand selection. | Updated [`js/hand-detector.js`](js/hand-detector.js) to honor `activeTargetMidis` on Step 0 when in `"both"` mode and disabled idle-gap resets mid-run. Locked with unit tests. |
| **Critical** | **Out-of-key pitch in *Clair de Lune*:** Lines 446, 450, 455 of `data/pieces.json` used MIDI `69` (A♮4) instead of `70` (B♭4) in D♭ Major. | Corrected all three events in [`data/pieces.json`](data/pieces.json) to `70` (B♭4) and added a regression assertion. |
| **Critical** | **Cascade hold-bar cancellation on *Ode to Joy* & CC64 sustain ghost pass:** Whole-note LH bass (`4b`) promoted the entire beat-0 chord to require holding even though RH `E4` re-strikes on beat 1 (`1b`); releasing CC64 pedal did not cancel unfinished holds. | Updated `buildSongSteps()` in [`js/tutor.js`](js/tutor.js) to compute effective beat-gap hold requirements (`min(maxDur, nextBeat - beat)`) while preserving tall visual hold bars for bass sustain, unified hold threshold (`>= 1.5`), and wired `notifyTutorSustainRelease()` across both USB/BLE MIDI and REAPER Bridge CC64 release. |
| **Critical** | **Light Mode CSS specificity clobbered `.in-scale` key colors:** `html[data-color-mode="light"] .key-white` (`0,2,1`) overrode `.key-white.in-scale` (`0,2,0`), washing out colored key faces in Light Mode. | Wrapped Light Mode base key fills in `:where(html[data-color-mode="light"])` in [`css/styles.css`](css/styles.css) so Fresnel Rainbow and Scale & Root key glows render vividly in Light Mode. |
| **Critical** | **Mobile touch scrolling blocked & keyboard below the fold:** `.piano-keys { touch-action: none }` blocked horizontal touch panning on iPad/Pixel; on Pixel 10 Pro the Circle pushed Cascade off-screen. | Switched `.piano-keys` to `touch-action: pan-x`, reordered Pixel 10 Pro mobile layout so Guided Practice Cascade sits immediately above the fold, bumped mobile inputs to `16px` (preventing iOS Safari auto-zoom), and added `env(safe-area-inset-*)`. |
| **Critical** | **Stored & hardware DOM XSS vectors:** Unescaped `state.fileName` in `storage.js`, MIDI/BLE port names in `midi-roli.js`, and numeric progress JSON fields in `main.js`. | Added `escapeHtml()` and strict `Number()` coercion across [`js/storage.js`](js/storage.js), [`js/midi-roli.js`](js/midi-roli.js), and [`js/main.js`](js/main.js). |
| **Moderate** | **Cascade LH/RH same-pitch-class text overlap (`G3 L1 4b` vs `G4 R5`)** and **16:10 Light Mode bottom keyboard clipping.** | Widened same-pc collision shift (`±4.8%`) and `stepSpacing` (`44px`) in [`js/tutor.js`](js/tutor.js); applied full-viewport `100vh` desktop fit across all desktop monitors `>= 1181px` (both 16:10 & 16:9 fit `1920×1200` and `1920×1080` with `0px` vertical/horizontal overflow). |
| **Moderate** | **Multi-tab LED leader ping-pong race, 30ms standby flash leak, and double LittleFoot sync on focus.** | Added `lastOwnLeaseTs` monotonic timestamp guard in `checkExternalLease()`, guarded 30ms fallback flash with `isHardwareLeader()`, deduplicated focus/visibility syncs, and guarded double `pagehide`/`beforeunload` cleanup in [`js/midi-roli.js`](js/midi-roli.js). |
| **Moderate** | **Transport overlap & computer-key blur stickiness:** Demo and Loop could overlap; switching windows while holding a computer key left it stuck. | Added `stopMelodyLoop()` mutual exclusion, tracked inner loop timers, fixed `strict` humanizer to `delayMs: 0`, and added `window.blur` key-release cleanup. |
| **Polish** | Duplicate `☀` icon on Luminosity vs Theme toggle, truncated swatch names (`(Dark)`/`(Light)`), 8-row JSON textarea, 14px gap in Browse card footer divider. | Swapped Luminosity icon to `◐`, stripped redundant `(Dark)`/`(Light)` suffixes from built-in swatch names, expanded `#txtThemeJson` to 15 rows, and made the Browse card divider seamless edge-to-edge. |

---

## 2. What Makes Dhwani Uniquely Strong Today

Compared against commercial piano apps (**ROLI Learn**, **Flowkey**, **Simply Piano**, **Synthesia**, **Piano Marvel**), Dhwani already has distinct architectural strengths none of them combine:

1. **Zero-Subscription Cross-Platform Web + Native REAPER MIDI-FX Bridge:** Runs natively inside REAPER (`CLAP` / `VST3`) above studio piano libraries (Pianoteq, Keyscape, Kontakt) *and* standalone on iPad/Android/desktop browsers.
2. **True Theory Visualization:** Interactive 12-Tone Concentric Octave Circle + 59 scales (including Maqam, Raga, Bebop, and Symmetrical modes) + 36 chords + 14 arpeggio studies + 22 real two-hand practice pieces.
3. **RAM-Only ROLI RGB565 Hardware Lighting + Multi-Tab Arbitration:** Full custom per-key RGB palettes, late-night hardware-only luminosity dimming, and clean multi-tab leader election without touching flash memory.
4. **Local-First Ownership:** Auto-saves practice history every 30s directly into a user-chosen JSON file (e.g. Obsidian vault) plus VS Code–style portable `.json` UI themes.

---

## 3. Prioritized Piano Learning App Roadmap (v3+ Recommendations)

To evolve Dhwani from a powerful theory + guided-practice studio into an end-to-end daily piano mastery platform, here are the highest-leverage improvements ranked by learner impact:

### P0 — Core Practice Loop (Highest Retention Impact)
1. **A–B Bar / Passage Looping & Count-In** *(Flowkey / Piano Marvel staple)*
   - Let learners click start/end bars (e.g., `Bar 5–8` of *Für Elise*) with a 1-bar metronome count-in and automatic slow-to-fast speed ramp (`65% → 80% → 95% → 100%`). Currently players must restart from Bar 1 after stumbling late in a piece.
2. **Play-Along Rhythm & Dynamics Grading Mode (alongside Wait Mode)**
   - Right now Wait Mode grades pitch accuracy only (a player can pause 8 seconds per note and still earn `100%` + `★★★`). Add an optional **Perform / Play-Along Mode** that scores onset timing (`Early / On-Time / Late ±ms`), hold duration, and velocity balance, tying Mastery Stars to both accuracy and tempo:
     - `★` Wait Mode completed ≥90%
     - `★★` Play-Along completed ≥90% at ≥80% target BPM
     - `★★★` Play-Along completed ≥95% at 100% target BPM
3. **True Beat-Proportional Falling-Note Highway + Grand Staff Notation Toggle**
   - Upgrade Cascade's vertical axis in Song mode from discrete step indices to a smooth beat-proportional timeline aligned directly over the 49-key columns (eliminates all vertical crowding mathematically and visually teaches syncopation, triplets, and dotted rhythms).
   - Add a **Grand Staff (Treble + Bass Clef)** view toggle (e.g., lightweight VexFlow SVG renderer) so students build real sight-reading fluency alongside Cascade.

### P1 — Repertoire Growth & Structured Curriculum
4. **Client-Side MIDI (`.mid`) & MusicXML (`.xml` / `.mxl`) Import**
   - Allow dragging any `.mid` or `.mxl` file into Dhwani to practice *any* song immediately — auto-splitting LH/RH tracks and reusing Dhwani's ergonomic DP fingering solver (`js/fingering.js`) when fingerings aren't embedded.
5. **Hand-Separation Practice with Backing Track** *(ROLI Learn / Simply Piano workflow)*
   - When practicing a two-hand piece in `LH` or `RH` mode, add a **"Play Other Hand Backing"** toggle so Dhwani plays the muted hand softly in time while you learn your part in full harmonic context.
6. **Spaced-Repetition "Today's 10-Minute Warm-Up" Queue**
   - Dhwani already tracks `lastPracticed`, `lastAcc`, `bestBpm`, and `streakDays` locally. Surface a one-click daily warm-up on the Progress/Learn header: 1 scale due for review in the next Circle-of-Fifths key, 1 weak chord inversion, and 1 active song passage.

### P2 — Musicianship, Improvisation & Polish
7. **Interactive Ear-Training & Call-and-Response Drills**
   - Hide Cascade targets and play an interval, triad/7th chord, or short scale motif via Web Audio / REAPER; let the player echo it back on their ROLI keyboard with instant circle feedback.
8. **Chord-Progression Backing Loops (Auto-Accompaniment)**
   - Turn the Guide's Diatonic Chords chips into selectable groove loops (`I–V–vi–IV`, `ii–V–I`, `12-Bar Blues`, `Andalusian Cadence`) so scales and modes can be practiced musically as improvisation rather than strictly up-and-down drills.
9. **Remaining Technical Backlog from Audit**
   - Consistent enharmonic flat/sharp spelling (`useFlats`) across Cascade, live chord detector, and chord headers (so D♭ Major shows `D♭5` instead of `C♯5`).
   - True slash-bass voicing for LH chord inversions in `Both` hands mode (`tutor.js:241`).
   - AudioContext lookahead scheduler (`AudioContext.currentTime`) for rock-solid zero-jitter metronome & loop timing even during heavy UI paints.
   - Multi-channel `sendDawPanic()` (sending Note-Off/CC123 across all 16 channels if the user changed MIDI channel mid-note) and a restore-previous-key memory when switching back from Songs to Scales/Chords.
   - Interactive **2-Octave Touch Zoom** toggle on phones so on-screen white keys hit ≥44px width for playable finger tapping without a hardware MIDI keyboard.

---

## 4. Verification Summary
- **Automated Regression Suite (`node tests/webapp_regression.mjs`):** Passed 100% (15 ES modules syntax-checked, balanced CSS, 100% static HTML ID integrity, REAPER Bridge mock suite, Humanize engine, Auto-Hand detector incl. Step 0 & pause safety, 22-piece catalog incl. *Clair de Lune* pitch purity, Dark/Light/Custom JSON Theme engine, and Multi-Tab Hardware LED Leader Arbitration).
- **Headless Chrome Visual & Runtime Audit:** Zero uncaught exceptions, zero console errors, zero horizontal overflow across `1920×1200` (16:10 Dark & Light), `1920×1080` (16:9 Dark, Browse, Settings), `1180×820` (iPad Landscape), and `412×915` (Pixel 10 Pro).
