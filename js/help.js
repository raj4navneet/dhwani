/**
 * Interactive Hover Help Inspector (?) for Dhwani.
 * Toggle via top-bar `?` button or keyboard `?` key; hover any UI element to highlight it
 * and view a concise floating card explaining what it is, what it does, and helpful tips.
 */

export const HELP_BY_ID = {
  // Top Bar
  selTopTimbre: {
    cat: "Top Bar",
    title: "Instrument Sound",
    body: "Switch Dhwani's built-in Web Audio synthesizer timbre (Grand Piano, Rhodes, Organ, Pluck, Oboe, etc.) or choose Mute when routing MIDI to an external DAW.",
    tip: "Automatically switches to Mute when REAPER Bridge or DAW MIDI Output is active (configurable in Settings)."
  },
  selTopPalette: {
    cat: "Top Bar",
    title: "Key Lights Color Theme",
    body: "Choose from 18 curated LED & keyboard color palettes (including Hydrangea, Hydrangea Blush, Dhwani Neon, Aurora Mint, and more).",
    tip: "Selecting a palette switches keyboard illumination to Scale & Root mode and syncs live to your physical ROLI LEDs."
  },
  btnShufflePalette: {
    cat: "Top Bar",
    title: "Shuffle Key Lights Theme",
    body: "Randomly cycles to a new curated Key Lights color palette with a single click.",
    tip: "Great for keeping long practice sessions visually fresh."
  },
  rngLuminosity: {
    cat: "Top Bar",
    title: "Hardware LED Luminosity",
    body: "Dims or brightens your physical ROLI Piano / LUMI Keys LEDs (10%–100%) for late-night practice without dimming the on-screen interface.",
    tip: "Adjusts hardware PWM brightness live over SysEx."
  },
  btnQuickThemeMode: {
    cat: "Top Bar",
    title: "Dark / Light Mode Toggle",
    body: "Instantly switches the studio workspace between Ebony Dark mode and Ivory Light mode.",
    tip: "Visit Settings → Appearance to pick custom themes or import/export theme JSON files."
  },
  btnHoverHelp: {
    cat: "Top Bar",
    title: "Hover Help Inspector",
    body: "Turns Interactive Hover Help ON or OFF. While active, hover over any button, dial, chart, or key to see exactly what it is and does.",
    tip: "Press '?' anytime to toggle Help Mode, or press Esc to exit."
  },
  bridgeStatus: {
    cat: "Top Bar",
    title: "REAPER MIDI-FX Bridge",
    body: "Shows the live connection status and synced project BPM from the local Dhwani REAPER Bridge plugin.",
    tip: "Click to jump straight to Settings → REAPER Bridge."
  },
  hwStatus: {
    cat: "Top Bar",
    title: "Hardware MIDI Status",
    body: "Displays your currently connected MIDI keyboard or BLE-MIDI device and indicates whether this browser tab is the active LED controller.",
    tip: "Click to open Hardware & Key-Light Settings, or reclaim LED control if another tab is open."
  },

  // Practice Control Bar
  selScaleA: {
    cat: "Practice Bar",
    title: "Scale Selector",
    body: "Pick from 59 categorized scales (Major/Minor, Church modes, Jazz & Melodic Minor modes, Pentatonic, Blues, Maqam, Raga, and Symmetrical scales).",
    tip: "You can also just play a scale melodically on your keyboard to auto-switch straight to it!"
  },
  selChordA: {
    cat: "Practice Bar",
    title: "Chord Selector",
    body: "Choose from 36 chord types (Triads, Suspended, 6th, 7th, 9th/11th/13th, Altered & Jazz voicings) with verified fingerings.",
    tip: "Play any 3+ note chord on your keyboard and Dhwani can auto-detect and switch to it."
  },
  selArpPattern: {
    cat: "Practice Bar",
    title: "Arpeggio Pattern",
    body: "Select from 14 classical and modern arpeggio drills (Triad Sweeps, Alberti Bass, Ballad Spread, Waltz, Hanon Wave, Broken 3rds, etc.)."
  },
  selPiece: {
    cat: "Practice Bar",
    title: "Practice Piece / Song",
    body: "Choose from 22 curated classical etudes, progressions, and melodies with full two-hand beat-timed Cascade playback."
  },
  selTheoryDrill: {
    cat: "Practice Bar",
    title: "Music Theory & Sight-Reading Drill",
    body: "Practice reading treble & bass clef staff notes, intervals, key signatures, and chord identification interactively on your keyboard."
  },
  selRoot: {
    cat: "Practice Bar",
    title: "Root / Tonic Pitch",
    body: "Transposes the active scale, chord, or arpeggio to any of the 12 chromatic keys (C through B).",
    tip: "Updates fingerings, Grand Staff notation, 12-Tone Circle, Tonnetz Cylinder, and hardware LEDs simultaneously."
  },
  selInversion: {
    cat: "Practice Bar",
    title: "Chord Inversion",
    body: "Switch between Root Position, 1st, 2nd, and 3rd inversions with updated bass note, staff voicing, and verified fingerings."
  },
  lblTheoryHints: {
    cat: "Practice Bar",
    title: "Theory Hints Toggle",
    body: "Shows or hides note name labels and mnemonic reading hints on the Grand Staff during Music Theory drills."
  },
  btnBarLessonLock: {
    cat: "Practice Bar",
    title: "Lesson Lock / Auto Lesson Switch",
    body: "When unlocked (cyan), playing any chord (e.g. Cmaj7) or melodic scale (e.g. D Major) automatically switches Dhwani to that lesson. Click to lock (amber) and stay on your current exercise.",
    tip: "Your lock preference is remembered across browser reloads."
  },
  btnDemo: {
    cat: "Practice Bar",
    title: "Demo Playback",
    body: "Plays a humanized audio + visual demonstration of the current scale, chord, arpeggio, or song with live Cascade scrolling and key lights.",
    tip: "Click again anytime to stop playback."
  },
  btnMelodyLoop: {
    cat: "Practice Bar",
    title: "Continuous Loop",
    body: "Loops Demo playback continuously so you can listen, shadow-play, or practice timing along with the Cascade waterfall."
  },
  btnMetro: {
    cat: "Practice Bar",
    title: "Metronome",
    body: "Starts or stops a crisp audio click track synced to the current BPM tempo with accented downbeats."
  },
  inpBpm: {
    cat: "Practice Bar",
    title: "Tempo (BPM)",
    body: "Sets the playback, metronome, and practice tempo in beats per minute (20–300 BPM).",
    tip: "Syncs automatically with your REAPER DAW tempo when REAPER Bridge is connected."
  },
  musicPlayBar: {
    cat: "Music Play Bar",
    title: "Playback Transport Bar",
    body: "Centered music player bar right beneath the timeline scrubber with Demo playback, continuous Loop, Metronome click, and live Tempo (BPM) control."
  },
  btnCollapseLeftSidebar: {
    cat: "Views Sidebar",
    title: "Collapse Left Views Sidebar",
    body: "Folds the entire left geometry column (Pitch Class Circle & Tonnetz Cylinder) into a slim vertical tab rail to widen the Cascade, Grand Staff, and Keyboard."
  },
  btnExpandLeftSidebar: {
    cat: "Views Sidebar",
    title: "Expand Left Views Sidebar",
    body: "Re-opens the left geometry column containing the 12-Tone Pitch Class Circle and 3D Tonnetz Cylinder."
  },
  btnCollapseRightSidebar: {
    cat: "Lesson Info Sidebar",
    title: "Collapse Right Lesson Info Sidebar",
    body: "Folds the entire right Lesson Info column into a slim vertical tab rail for maximum widescreen practice focus."
  },
  btnExpandRightSidebar: {
    cat: "Lesson Info Sidebar",
    title: "Expand Right Lesson Info Sidebar",
    body: "Re-opens the Lesson Info column (Guide, Wikipedia History, Verified Fingerings, Diatonic Chords, Songs & Citations)."
  },
  btnCollapseInfoOverview: {
    cat: "Lesson Info",
    title: "Minimize / Expand Lesson Guide",
    body: "Collapses or expands the lesson summary, fingering tier badge, and open-score license attribution."
  },
  btnCollapseInfoWiki: {
    cat: "Lesson Info",
    title: "Minimize / Expand Wikipedia History",
    body: "Collapses or expands the live Wikipedia history and composer biography panel."
  },
  btnCollapseInfoTechnique: {
    cat: "Lesson Info",
    title: "Minimize / Expand Fingerings & Technique",
    body: "Collapses or expands the Right Hand / Left Hand fingering sequences and practice tip."
  },
  btnCollapseInfoHarmony: {
    cat: "Lesson Info",
    title: "Minimize / Expand Intervals & Chords",
    body: "Collapses or expands the interval steps strip and interactive diatonic chords palette."
  },
  btnCollapseInfoRefs: {
    cat: "Lesson Info",
    title: "Minimize / Expand Songs & Citations",
    body: "Collapses or expands the Popular Songs & Pieces list and music theory citation links."
  },

  // Left Column: Pitch Class Circle
  vizPanelCircle: {
    cat: "Pitch Class Circle",
    title: "12-Tone Pitch Class Circle Panel",
    body: "Visualizes your scale or chord as a geometric polygon on a 12-tone chromatic clock with concentric octave rings (C-1 through C5+)."
  },
  btnCollapseCircleView: {
    cat: "Pitch Class Circle",
    title: "Minimize / Expand Pitch Class Circle",
    body: "Collapses the Pitch Class Circle into a compact tab bar or expands it back out. Saved automatically across reloads."
  },
  selLabelMode: {
    cat: "Pitch Class Circle",
    title: "Circle & Tonnetz Label Style",
    body: "Switch node labels across both the Pitch Class Circle and Tonnetz Cylinder between Note names (C, D♭), Solfège (Do, Re), Indian Sargam (Sa, Re, Ga), Scale Degrees (1, ♭3), or Semitones (0–11)."
  },
  btnRotL: {
    cat: "Pitch Class Circle",
    title: "Rotate Mode Left (Counter-Clockwise)",
    body: "Smoothly rotates the rigid scale polygon counter-clockwise to the next mode (e.g. Major → Dorian → Phrygian), showing visually that all modes share the exact same polygon shape."
  },
  btnRotR: {
    cat: "Pitch Class Circle",
    title: "Rotate Mode Right (Clockwise)",
    body: "Smoothly rotates the rigid scale polygon clockwise to the previous mode (e.g. Major → Locrian → Aeolian)."
  },
  btnCompare: {
    cat: "Pitch Class Circle",
    title: "Compare Scale B Overlay",
    body: "Overlays a second dashed amber scale polygon (Scale B) on the Pitch Class Circle so you can visually compare shared and differing notes between two scales."
  },
  btnSpider: {
    cat: "Pitch Class Circle",
    title: "Spider Web Mode",
    body: "Switches the Pitch Class Circle rings and polygon edges into inward-curved spider-web geometry for artistic visual contrast."
  },
  circleSvg: {
    cat: "Pitch Class Circle",
    title: "Interactive 12-Tone Pitch-Class Clock",
    body: "Displays the active scale/chord polygon and concentric octave rings. Click outer notes in Scales mode to toggle custom polygon vertices, or click inner octave dots to hear that exact pitch."
  },

  // Left Column: Tonnetz Cylinder
  vizPanelTonnetz: {
    cat: "Tonnetz Cylinder",
    title: "3D Vertical Tonnetz Cylinder",
    body: "A 90°-rotated neo-Riemannian harmonic lattice wrapped around a 3D cylinder: moving UP is a Perfect 5th (P5), and wrapping around is Major/Minor 3rds. Right-pointing isosceles triangles (▷) are Major triads; left-pointing (◁) are Minor triads."
  },
  btnCollapseTonnetzView: {
    cat: "Tonnetz Cylinder",
    title: "Minimize / Expand Tonnetz Cylinder",
    body: "Collapses the Tonnetz Cylinder into a compact tab bar or expands it back out. Saved automatically across reloads."
  },
  btnTonnetzSpinL: {
    cat: "Tonnetz Cylinder",
    title: "Spin Cylinder Left (30°)",
    body: "Rotates the 3D Tonnetz cylinder one exact 30° column to the left."
  },
  btnTonnetzSpinR: {
    cat: "Tonnetz Cylinder",
    title: "Spin Cylinder Right (30°)",
    body: "Rotates the 3D Tonnetz cylinder one exact 30° column to the right."
  },
  btnTonnetzClear: {
    cat: "Tonnetz Cylinder",
    title: "Clear Latched Notes & Chords",
    body: "Played notes and chords stay persistently highlighted on the Tonnetz cylinder so you can trace harmonic progressions. Click Clear to wipe the latched trail."
  },
  btnTonnetzAutoLock: {
    cat: "Tonnetz Cylinder",
    title: "Tonnetz Auto-Move Lock",
    body: "When unlocked (cyan), the cylinder smoothly rotates to follow the notes and chords you play. Click to lock (amber) and keep the cylinder fixed at your chosen viewing angle."
  },
  tonnetzSvg: {
    cat: "Tonnetz Cylinder",
    title: "Interactive 3D Tonnetz Surface",
    body: "Drag left or right to spin the 360° cylinder. Click any pitch node to hear and latch it, or click any Major (▷) / Minor (◁) isosceles triangle to play and latch that full triad."
  },
  tonnetzCompassWrap: {
    cat: "Tonnetz Cylinder",
    title: "Viewing Direction & Degree FOV Compass",
    body: "Top-down 360° radar of the Tonnetz cylinder. The arrow shows which direction you are facing, the cyan wedge shows the exact 160° slice currently visualized, and the red dot marks your 0° Home Tonic.",
    tip: "Click or drag directly on the compass dial to aim the cylinder; click the degree readout to snap back to 0° Front."
  },
  btnTonnetzCompassReset: {
    cat: "Tonnetz Cylinder",
    title: "Reset Cylinder View to 0° Front",
    body: "Displays your exact heading and visualized degree window (e.g. 160° · 280°–80°). Click to snap the cylinder back to 0° Front Tonic."
  },

  // Secret Pattern of Music — Six-Pointed Chromatic Star (Puerta Carreño)
  btnCollapseStarView: {
    cat: "Secret Pattern Star",
    title: "Collapse / Expand Secret Pattern Star",
    body: "Minimizes or restores Áureo Puerta Carreño's six-pointed chromatic hexagonal star panel in the Left Views sidebar."
  },
  btnStarExpandStage: {
    cat: "Secret Pattern Star",
    title: "Open Secret Pattern Star in Full Stage",
    body: "Expands the Secret Pattern Star into the main center stage directly above the illuminated piano with pan/zoom, up to 12 rings, and all 5 paper study layers."
  },
  starMiniSvg: {
    cat: "Secret Pattern Star",
    title: "Six-Pointed Chromatic Star (Live Sidebar)",
    body: "The chromatic scale wound clockwise around an empty center hexagon in rings of 12m cells (12, 24, 36…). Click any hexagon to audition its note, or play your keyboard to light up live notes & mirror reflections."
  },
  starSvg: {
    cat: "Secret Pattern Star",
    title: "The Star of the Secret Pattern of Music",
    body: "Interactive six-pointed hexagonal chromatic lattice (Puerta Carreño, DOI 10.5281/zenodo.24096984). Click any hex to play, scroll to zoom, and drag to pan. Switch layers above to inspect the 12 Mother Sequences, 4ths/5ths Triads, Harmony Zone Elbows, and Chained Major Scales."
  },
  selStarMode: {
    cat: "Secret Pattern Star",
    title: "Star Mathematical Study Layer",
    body: "Switch between Live Scale & Notes, 12 Mother Sequences (Fig. 2), 4ths & 5ths Major/Minor Triad Rays (Fig. 3), Harmony Zone Fixed Chord Shapes (Fig. 4), and 8-Cell Chained Major Scales with shared tetrachords (Fig. 5)."
  },
  selStarAxis: {
    cat: "Secret Pattern Star",
    title: "Starting Axis Note (s₀)",
    body: "Sets the single free parameter s₀ at cell 1 (12 o'clock), fixing the vertical mirror axis. Axis C/F♯ reflects C major ↔ F minor; Axis G♯/D reflects C major ↔ A minor and places C Major cleanly inside the Harmony Zone."
  },
  btnStarMirror: {
    cat: "Secret Pattern Star",
    title: "Vertical Mirror Symmetry Axis (2s₀ − p)",
    body: "Shows the central vertical reflection axis and highlights the musical inversion (2s₀ − p mod 12) of every note you play."
  },
  btnStarPlay: {
    cat: "Secret Pattern Star",
    title: "Audition Active Star Pattern",
    body: "Plays the currently visualized mathematical pattern through Dhwani's synth (selected Mother Sequence ray, 5ths/4ths triads, Harmony Zone chord shapes, or Chained Major Scales)."
  },

  // Guided Practice Center Stage
  learnBadgePill: {
    cat: "Guided Practice",
    title: "Per-Key Collectible Polygon Badge Progress",
    body: "Shows your practice reps in the active key toward earning Bronze (5×), Silver (10×), Gold (21×), and Prism Holo (50×) geometric mastery badges — each of the 12 keys earns its own independent badge.",
    tip: "Click to open your full Collectible Badge Case in the Progress tab."
  },
  practiceCountBadge: {
    cat: "Guided Practice",
    title: "Completed Practice Reps",
    body: "Counts how many times you have completed this exact exercise in the current key."
  },
  masteryStarsBadge: {
    cat: "Guided Practice",
    title: "Mastery Stars",
    body: "Earns up to 3 stars based on completed practice reps, accuracy, and tempo consistency."
  },
  btnRestartRun: {
    cat: "Guided Practice",
    title: "Restart Exercise",
    body: "Resets your progress bar and Cascade/Staff cursor back to Step 1 so you can start a clean run."
  },
  btnLogManualRep: {
    cat: "Guided Practice",
    title: "Log Manual Practice Rep (+1)",
    body: "Manually records one completed practice rep if you practiced acoustically or off-MIDI."
  },
  cascadeStage: {
    cat: "Guided Practice",
    title: "Optical Cascade Note Waterfall",
    body: "Upcoming 'to be played' notes descend directly into their exact matching piano keys. Straight vertical glow lines shine brightest white-hot for immediate next notes and smoothly dim for farther notes."
  },
  staffStage: {
    cat: "Guided Practice",
    title: "Interactive Grand Staff",
    body: "Displays live Treble & Bass clef sheet music notation synchronized with your upcoming target notes and live played MIDI notes."
  },
  tutorStage: {
    cat: "Guided Practice",
    title: "Step Cards View",
    body: "Compact root-to-root note & fingering cards showing ascending and descending steps with real-time completion ticks."
  },
  pianoKeys: {
    cat: "Illuminated Keyboard",
    title: "Illuminated Virtual Piano",
    body: "Click or play on your MIDI keyboard to perform. Shows color-coded scale/root highlights, verified finger numbers, and live played key glow aligned 1:1 with the Cascade above."
  },
  progressScrubber: {
    cat: "Illuminated Keyboard",
    title: "Rainbow Progress Scrubber",
    body: "Drag or click anywhere along this rainbow bar to scrub backward or forward to any step in the current scale, arpeggio, or song."
  },
  activeNotesReadout: {
    cat: "Illuminated Keyboard",
    title: "Live Pressed Keys",
    body: "Shows the exact pitch names and octaves of all notes currently held down."
  },
  liveChordPill: {
    cat: "Illuminated Keyboard",
    title: "Live Chord Recognizer",
    body: "Detects and names any chord or slash inversion you hold down in real time (e.g. Cmaj7, Dm7/F)."
  },
  chkShowFingers: {
    cat: "Illuminated Keyboard",
    title: "Show Finger Numbers",
    body: "Toggles 1–5 piano fingering badges on both the virtual keyboard keys and the Cascade note pills."
  },

  // Right Sidebar: Lesson Guide
  guideSidebar: {
    cat: "Lesson Guide",
    title: "Lesson Guide, History & Verified Technique",
    body: "Provides music theory context, live Wikipedia history, verified RH/LH fingerings, interval formulas, clickable diatonic chords, key-specific popular songs, and curated learning links."
  },
  wikiBox: {
    cat: "Lesson Guide",
    title: "Live Wikipedia Encyclopedia",
    body: "Fetches concise historical background directly from Wikipedia for the active scale, chord, piece, or drill with a direct article link."
  },
  diatonicChords: {
    cat: "Lesson Guide",
    title: "Diatonic Chords Palette",
    body: "Every triad built from the current scale. Hover any chord chip to preview its notes on the keyboard, Pitch Class Circle, and Tonnetz; click to hear it!"
  }
};

export const HELP_BY_SELECTOR = [
  {
    selector: '.nav-tab[data-view="practice"]',
    entry: { cat: "Navigation", title: "Learn Workspace", body: "Your main interactive piano practice studio with Cascade/Staff views, Pitch Class Circle, 3D Tonnetz Cylinder, Illuminated Keyboard, and Lesson Guide." }
  },
  {
    selector: '.nav-tab[data-view="library"]',
    entry: { cat: "Navigation", title: "Browse Library", body: "Explore, filter, audition, and import scores across 59 scales, 36 chords, 14 arpeggios, 150+ open-source & classical songs (Mutopia, OpenScore CC0, MuseScore PD, ROLI Classics), and 9 music theory drills." }
  },
  {
    selector: '.nav-tab[data-view="progress"]',
    entry: { cat: "Navigation", title: "Progress & Collectible Badges", body: "Review your practice streaks, accuracy, best BPM, session logs, and unlockable per-key Bronze/Silver/Gold/Prism Holo geometric polygon badges." }
  },
  {
    selector: '.nav-tab[data-view="settings"]',
    entry: { cat: "Navigation", title: "Studio Settings", body: "Configure ROLI Piano USB/BLE hardware, REAPER MIDI-FX Bridge, Auto Lesson Switch, custom UI themes, fluid background, and local JSON progress sync." }
  },
  {
    selector: '#modeSeg .seg-btn[data-mode="scale"]',
    entry: { cat: "Exercise Mode", title: "Scales Mode", body: "Practice 59 world & Western scales with always-on recording, verified 3-tier fingerings, and dynamic L1/L2 × R1/R2 octave switching." }
  },
  {
    selector: '#modeSeg .seg-btn[data-mode="chord"]',
    entry: { cat: "Exercise Mode", title: "Chords Mode", body: "Practice 36 chord types and inversions with live simultaneous chord detection and harmonic Tonnetz triad illumination." }
  },
  {
    selector: '#modeSeg .seg-btn[data-mode="arpeggio"]',
    entry: { cat: "Exercise Mode", title: "Arpeggios Mode", body: "Practice 14 classic left- and right-hand broken-chord technique patterns across any key." }
  },
  {
    selector: '#modeSeg .seg-btn[data-mode="song"]',
    entry: { cat: "Exercise Mode", title: "Songs & Pieces Mode", body: "Learn 150+ classical, method, ragtime, folk, and Lieder pieces (Mutopia, OpenScore CC0, MuseScore PD, ROLI Classics, plus your imported MIDI/MusicXML files) with beat-timed Cascade, non-sliding Grand Staff, and Rainbow scrubbing." }
  },
  {
    selector: "#libLevelSeg",
    entry: { cat: "Song Filters", title: "Difficulty Level Filter", body: "Filter the Song Library by difficulty: Beginner, Intermediate, Advanced, or Virtuoso." }
  },
  {
    selector: "#libSourceSeg",
    entry: { cat: "Song Filters", title: "Open Music Library Source Filter", body: "Filter songs by archive origin: ROLI Classics, Mutopia Project, OpenScore (CC0), MuseScore PD (ASAP), or your own imported MIDI/MusicXML files." }
  },
  {
    selector: "#btnLibFits49",
    entry: { cat: "Song Filters", title: "49-Key Ready Range Filter", body: "Shows only pieces whose entire note range sits comfortably inside C2–C6 (MIDI 36–84), matching a 49-key ROLI Piano." }
  },
  {
    selector: "#btnImportScore",
    entry: { cat: "Song Importer", title: "Import MIDI / MusicXML Score", body: "Load any .mid, .midi, .musicxml, .xml, or compressed .mxl piano score right in your browser (zero uploads, saved locally). Automatically separates RH/LH hands, quantizes rhythm, detects key/tempo, and assigns fingerings." }
  },
  {
    selector: "#inpFreeMidiUrl",
    entry: { cat: "FreeMidi.org Import", title: "Direct FreeMidi.org URL Importer", body: "Paste any freemidi.org song URL (download3-…) or artist page URL (artist-…) to import MIDI files straight from freemidi.org into Dhwani via the local studio router." }
  },
  {
    selector: "#btnImportFreeMidiUrl",
    entry: { cat: "FreeMidi.org Import", title: "Import Straight from FreeMidi.org", body: "Resolves the pasted freemidi.org URL, performs the session MIDI download via the local router, parses RH/LH piano notes & tempo, saves to disk, and opens the song for practice." }
  },
  {
    selector: "#btnFreeMidiBookmarklet",
    entry: { cat: "FreeMidi.org Import", title: "Send to Dhwani Bookmarklet", body: "Drag this button to your browser's Bookmarks Bar once. Whenever you browse a song or artist page on freemidi.org, click the bookmark to send it straight into Dhwani's library in one click." }
  },
  {
    selector: "#libDiscoveryLinks",
    entry: { cat: "Song Importer", title: "Open Score Library Links", body: "Direct links to browse free MIDIs & sheet music on FreeMidi.org, Mutopia Project, OpenScore, Musopen, and MuseScore Public Domain." }
  },
  {
    selector: "#songAttributionBox",
    entry: { cat: "Lesson Guide", title: "Score Source & License Attribution", body: "Displays the archive origin, open license, bar count, note range (49-Key vs 88-Key Concert), and link to the original public-domain score." }
  },
  {
    selector: ".lib-delete-btn",
    entry: { cat: "My Imports", title: "Delete Imported Song", body: "Removes this locally imported MIDI or MusicXML score from your browser's My Imports library." }
  },
  {
    selector: ".lib-source-chip",
    entry: { cat: "Song Metadata", title: "Library Source Badge", body: "Shows which open archive or import slot this score comes from (FreeMidi, Mutopia, OpenScore CC0, MuseScore PD, BitMidi, ROLI Classics, or My Imports)." }
  },
  {
    selector: ".lib-range-chip",
    entry: { cat: "Song Metadata", title: "Keyboard Range Indicator", body: "Indicates whether the entire piece fits on a 49-key keyboard (C2–C6) or uses the extended 88-key concert range." }
  },
  {
    selector: "#btnLibOnlineToggle",
    entry: { cat: "Online Search", title: "Live Open-Library Search Toggle", body: "When enabled, typing 2+ characters (or pasting a freemidi.org URL) in the Browse search bar searches FreeMidi.org, OpenScore CC0, ASAP / MuseScore PD, BitMidi, and Mutopia Live." }
  },
  {
    selector: "#onlineRouterStatus",
    entry: { cat: "Local Routing", title: "Dhwani Studio Router Status", body: "Shows whether you are running in Direct CORS Mode (GitHub Pages / static server) or connected to the local Dhwani Studio Server ('node scripts/dhwani_server.mjs'), which unlocks FreeMidi.org Live Search & Direct URL Import, Mutopia Live Search, Downloads Inbox routing, and disk storage." }
  },
  {
    selector: ".btn-add-library",
    entry: { cat: "Online Search", title: "One-Click Add to Library", body: "Automatically fetches, parses (.mid / .musicxml / .mxl), assigns RH/LH hands and ergonomic fingerings, and adds this score into My Imports. Once added, click again to launch straight into Guided Practice." }
  },
  {
    selector: ".online-src-pill",
    entry: { cat: "Online Search", title: "Online Archive Source Toggle", body: "Toggle individual online libraries (OpenScore CC0, ASAP / MuseScore PD, Mutopia Live, BitMidi) on or off during live search." }
  },
  {
    selector: "#downloadsInboxSection",
    entry: { cat: "Account Portal Routing", title: "Downloads Inbox (Login-Gated Handoff)", body: "Watched local Downloads folder served by scripts/dhwani_server.mjs. Sign into MuseScore, Musopen, or any sheet-music portal in your browser, download a .mid / .mxl / .musicxml score, and click '+ Add to Library' here — zero passwords stored." }
  },
  {
    selector: "#portalRouteBox",
    entry: { cat: "Account Portal Routing", title: "External & Account Portal Quick-Routes", body: "Pre-filled search links for MuseScore, Musopen, Mutopia, and OpenScore using your current query. Download any score from your logged-in account and import it via Downloads Inbox or '+ Import MIDI / MusicXML'." }
  },
  {
    selector: '#modeSeg .seg-btn[data-mode="theory"]',
    entry: { cat: "Exercise Mode", title: "Music Theory & Sight-Reading", body: "Learn treble & bass clef staff notes, intervals, and musical landmarks interactively by playing answers on your keyboard." }
  },
  {
    selector: '#handSeg .seg-btn[data-hand="auto"]',
    entry: { cat: "Hand Mode", title: "Auto-Detect Hand", body: "Automatically detects Left Hand (C2–B3), Right Hand (C4–C6), or Both Hands based on where you play on your keyboard." }
  },
  {
    selector: '#handSeg .seg-btn[data-hand="lh"]',
    entry: { cat: "Hand Mode", title: "Left Hand Only (LH)", body: "Locks practice targets and verified fingerings to the Left Hand (supports dynamic L1 C2 ↔ L2 C3 switching)." }
  },
  {
    selector: '#handSeg .seg-btn[data-hand="rh"]',
    entry: { cat: "Hand Mode", title: "Right Hand Only (RH)", body: "Locks practice targets and verified fingerings to the Right Hand (supports dynamic R1 C4 ↔ R2 C5 switching)." }
  },
  {
    selector: '#handSeg .seg-btn[data-hand="both"]',
    entry: { cat: "Hand Mode", title: "Both Hands (LH + RH)", body: "Practices both hands simultaneously with independent LH (L1/L2) and RH (R1/R2) octave tracking." }
  },
  {
    selector: '#viewModeSeg .seg-btn[data-nview="cascade"]',
    entry: { cat: "Playing View", title: "Cascade View", body: "60fps Keylight-inspired vertical waterfall where upcoming notes descend into their exact piano keys with sequence-graduated glow beams." }
  },
  {
    selector: '#viewModeSeg .seg-btn[data-nview="staff"]',
    entry: { cat: "Playing View", title: "Staff Notes View", body: "Switches the stage to a live Grand Staff (Treble + Bass clef) so you can learn standard sheet music notation as you play." }
  },
  {
    selector: '#viewModeSeg .seg-btn[data-nview="steps"]',
    entry: { cat: "Playing View", title: "Step Cards View", body: "Compact note-by-note cards showing ascending and descending fingerings and completion progress." }
  },
  {
    selector: '#keyThemeSeg .seg-btn[data-ktheme="rainbow"]',
    entry: { cat: "Key Illumination", title: "Rainbow Key Lights", body: "Illuminates each of the 12 pitch classes in its unique ROLI rainbow spectrum color across screen and hardware LEDs." }
  },
  {
    selector: '#keyThemeSeg .seg-btn[data-ktheme="scale"]',
    entry: { cat: "Key Illumination", title: "Scale & Root Key Lights", body: "Uses your selected Key Lights Theme palette (e.g. Emerald Ember, Hydrangea) to highlight Root vs Scale tones cleanly." }
  },
  {
    selector: '#keyThemeSeg .seg-btn[data-ktheme="ebony"]',
    entry: { cat: "Key Illumination", title: "Ebony & Ivory Mode", body: "Classic acoustic monochrome piano look — natural ivory white keys and matte ebony black keys." }
  },
  {
    selector: ".key-white, .key-black",
    entry: { cat: "Illuminated Keyboard", title: "Interactive Piano Key", body: "Click to audition this note (or press it on your MIDI keyboard). Shows live illumination, scale membership, and verified finger number." }
  },
  {
    selector: ".tonnetz-tri",
    entry: { cat: "Tonnetz Cylinder", title: "Triad Triangle (▷ Major / ◁ Minor)", body: "Right-pointing isosceles triangles represent Major triads; left-pointing represent Minor triads. Click to play and latch this chord on the cylinder." }
  },
  {
    selector: ".tonnetz-node",
    entry: { cat: "Tonnetz Cylinder", title: "Tonnetz Pitch Node", body: "Represents a pitch class in harmonic space (Perfect 5ths vertically, 3rds around the cylinder). Click to play and latch this note." }
  },
  {
    selector: ".chord-chip",
    entry: { cat: "Lesson Guide", title: "Diatonic Chord Chip", body: "Hover to preview this chord's notes on the keyboard, Pitch Class Circle, and Tonnetz; click to hear it played." }
  },
  {
    selector: ".kpi",
    entry: { cat: "Guided Practice", title: "Live Practice Metric", body: "Tracks your real-time step progress, accuracy percentage, current tempo, and personal best BPM for this lesson." }
  },
  {
    selector: ".badge-card",
    entry: { cat: "Collectible Badges", title: "Geometric Mastery Badge", body: "Per-key polygon/crest badge earned by completing practice reps in that specific key (5× Bronze, 10× Silver, 21× Gold, 50× Prism Holo)." }
  },
  {
    selector: ".settings-nav-btn",
    entry: { cat: "Settings", title: "Settings Category", body: "Switch between Hardware & LEDs, REAPER DAW Bridge, Audio & Humanize, Appearance & Themes, Practice Behavior, and Data Backup." }
  }
];

function readNativeTitle(node) {
  if (!node) return "";
  const direct = typeof node.getAttribute === "function" ? node.getAttribute("title") : "";
  const stashed = node.dataset?.helpNativeTitle || "";
  return String(direct || stashed || "").trim();
}

function isRedundantDetail(detail, entry) {
  if (!detail) return true;
  const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const nd = norm(detail);
  if (!nd) return true;
  if (norm(entry.body).includes(nd) || norm(entry.title) === nd) return true;
  return false;
}

/**
 * Pure resolver: given any DOM element (or mock element in tests), find the most specific
 * help card entry { cat, title, body, detail?, tip?, target } by walking up the DOM tree,
 * combining curated Hover Help knowledge with any item-specific native title detail into ONE card.
 */
export function resolveHelpEntry(el) {
  let cur = el;
  let fallback = null;
  let itemDetail = "";

  while (cur && cur.nodeType === 1) {
    const titleHere = readNativeTitle(cur);
    if (!itemDetail && titleHere) {
      itemDetail = titleHere;
    }

    // 1. Explicit data-help attributes
    if (cur.dataset && cur.dataset.helpBody) {
      const entry = {
        cat: cur.dataset.helpCat || "Studio Control",
        title: cur.dataset.helpTitle || cur.getAttribute("aria-label") || "UI Control",
        body: cur.dataset.helpBody,
        tip: cur.dataset.helpTip || "",
        target: cur
      };
      const detail = titleHere || itemDetail;
      if (detail && !isRedundantDetail(detail, entry)) entry.detail = detail;
      return entry;
    }

    // 2. Exact ID lookup
    if (cur.id && HELP_BY_ID[cur.id]) {
      const entry = { ...HELP_BY_ID[cur.id], target: cur };
      const detail = titleHere || itemDetail;
      if (detail && !isRedundantDetail(detail, entry)) entry.detail = detail;
      return entry;
    }

    // 3. Selector lookup
    if (typeof cur.matches === "function") {
      for (const item of HELP_BY_SELECTOR) {
        try {
          if (cur.matches(item.selector)) {
            const entry = { ...item.entry, target: cur };
            const detail = titleHere || itemDetail;
            if (detail && !isRedundantDetail(detail, entry)) entry.detail = detail;
            return entry;
          }
        } catch {}
      }
    }

    // 4. Collect nearest meaningful native title / aria-label fallback on interactive elements
    if (!fallback) {
      const ariaLabel = cur.getAttribute?.("aria-label")?.trim();
      const tag = (cur.tagName || "").toUpperCase();
      const isInteractive = tag === "BUTTON" || tag === "SELECT" || tag === "INPUT" || tag === "A" || cur.getAttribute?.("role") === "button";
      if (titleHere && (isInteractive || titleHere.length >= 12)) {
        const cleanText = (cur.textContent || "").replace(/\s+/g, " ").trim().slice(0, 42);
        fallback = {
          cat: "Studio Control",
          title: ariaLabel || cleanText || "Control",
          body: titleHere,
          tip: "",
          target: cur
        };
      }
    }

    cur = cur.parentElement;
  }

  return fallback;
}

let helpActive = false;
let initialized = false;
let lastTarget = null;
let lastDetailKey = "";
let popoverEl = null;
let spotlightEl = null;
let bannerEl = null;
let toggleBtnEl = null;

function stashElementTitle(node) {
  if (!node || node.nodeType !== 1 || typeof node.getAttribute !== "function") return;
  const t = node.getAttribute("title");
  if (t !== null && t !== "") {
    if (node.dataset) node.dataset.helpNativeTitle = t;
    node.removeAttribute("title");
  }
}

function stashNativeTitlesInSubtree(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll("[title]").forEach(stashElementTitle);
}

function stashAncestorTitles(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    stashElementTitle(cur);
    cur = cur.parentElement;
  }
}

function restoreNativeTitles() {
  if (typeof document === "undefined") return;
  document.querySelectorAll("[data-help-native-title]").forEach(node => {
    const saved = node.dataset?.helpNativeTitle;
    if (saved) node.setAttribute("title", saved);
    delete node.dataset.helpNativeTitle;
  });
}

function ensureHelpOverlayDom() {
  if (typeof document === "undefined") return false;
  if (!spotlightEl) {
    spotlightEl = document.createElement("div");
    spotlightEl.id = "helpSpotlight";
    spotlightEl.className = "help-spotlight";
    spotlightEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(spotlightEl);
  }
  if (!popoverEl) {
    popoverEl = document.createElement("div");
    popoverEl.id = "helpPopover";
    popoverEl.className = "help-popover";
    popoverEl.setAttribute("role", "tooltip");
    popoverEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(popoverEl);
  }
  if (!bannerEl) {
    bannerEl = document.createElement("div");
    bannerEl.id = "helpModeBanner";
    bannerEl.className = "help-mode-banner";
    bannerEl.setAttribute("role", "status");
    bannerEl.innerHTML = `<span class="help-banner-dot">?</span><span><strong>Hover Help ON</strong> — Move over any UI item to see what it does</span><button type="button" id="btnExitHoverHelp" class="help-banner-exit">Esc · Exit</button>`;
    document.body.appendChild(bannerEl);
    bannerEl.querySelector("#btnExitHoverHelp")?.addEventListener("click", () => setHoverHelpActive(false));
  }
  return true;
}

function hideHelpHighlight() {
  lastTarget = null;
  lastDetailKey = "";
  if (spotlightEl) spotlightEl.classList.remove("visible");
  if (popoverEl) {
    popoverEl.classList.remove("visible");
    popoverEl.setAttribute("aria-hidden", "true");
  }
}

function positionHelpCard(targetRect, clientX, clientY) {
  if (!popoverEl || typeof window === "undefined") return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pad = 12;

  const pw = Math.min(340, popoverEl.offsetWidth || 308);
  const ph = popoverEl.offsetHeight || 130;

  let left = (Number.isFinite(clientX) ? clientX : targetRect.right) + 16;
  let top = (Number.isFinite(clientY) ? clientY : targetRect.bottom) + 16;

  if (left + pw + pad > vw) {
    left = (Number.isFinite(clientX) ? clientX : targetRect.left) - pw - 16;
  }
  if (left < pad) left = Math.max(pad, Math.min(vw - pw - pad, targetRect.left));

  const bottomLimit = vh - 58;
  if (top + ph + pad > bottomLimit) {
    top = (Number.isFinite(clientY) ? clientY : targetRect.top) - ph - 16;
  }
  if (top < pad) top = pad;

  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.top = `${Math.round(top)}px`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderHelpForElement(rawEl, clientX, clientY) {
  if (!helpActive) return;
  if (!rawEl || rawEl.closest?.("#helpModeBanner") || rawEl.id === "helpPopover" || rawEl.id === "helpSpotlight") {
    hideHelpHighlight();
    return;
  }
  // Ensure newly rendered DOM nodes never trigger a duplicate native browser tooltip
  stashAncestorTitles(rawEl);

  const info = resolveHelpEntry(rawEl);
  if (!info || !info.target) {
    hideHelpHighlight();
    return;
  }

  const target = info.target;
  const rect = target.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    hideHelpHighlight();
    return;
  }

  if (spotlightEl) {
    spotlightEl.style.left = `${Math.round(rect.left - 3)}px`;
    spotlightEl.style.top = `${Math.round(rect.top - 3)}px`;
    spotlightEl.style.width = `${Math.round(rect.width + 6)}px`;
    spotlightEl.style.height = `${Math.round(rect.height + 6)}px`;
    spotlightEl.classList.add("visible");
  }

  const detailKey = `${info.title}|${info.detail || ""}`;
  if (popoverEl && (target !== lastTarget || detailKey !== lastDetailKey)) {
    lastTarget = target;
    lastDetailKey = detailKey;
    popoverEl.innerHTML = `
      <div class="help-pop-cat">${escapeHtml(info.cat)}</div>
      <div class="help-pop-title">${escapeHtml(info.title)}</div>
      ${info.detail ? `<div class="help-pop-detail">${escapeHtml(info.detail)}</div>` : ""}
      <div class="help-pop-body">${escapeHtml(info.body)}</div>
      ${info.tip ? `<div class="help-pop-tip"><strong>Tip:</strong> ${escapeHtml(info.tip)}</div>` : ""}
    `;
    popoverEl.classList.add("visible");
    popoverEl.setAttribute("aria-hidden", "false");
  }
  positionHelpCard(rect, clientX, clientY);
}

export function isHoverHelpActive() {
  return helpActive;
}

export function setHoverHelpActive(active) {
  if (!ensureHelpOverlayDom()) return;
  helpActive = Boolean(active);
  document.body.classList.toggle("help-mode-active", helpActive);
  if (helpActive) {
    stashNativeTitlesInSubtree(document);
  } else {
    restoreNativeTitles();
  }
  if (toggleBtnEl) {
    toggleBtnEl.classList.toggle("is-active", helpActive);
    toggleBtnEl.setAttribute("aria-pressed", helpActive ? "true" : "false");
  }
  if (bannerEl) bannerEl.classList.toggle("visible", helpActive);
  if (!helpActive) hideHelpHighlight();
}

export function initHoverHelp() {
  if (initialized || typeof document === "undefined") return;
  initialized = true;
  ensureHelpOverlayDom();

  toggleBtnEl = document.getElementById("btnHoverHelp");
  toggleBtnEl?.addEventListener("click", () => setHoverHelpActive(!helpActive));

  document.addEventListener("pointermove", ev => {
    if (!helpActive) return;
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    renderHelpForElement(el, ev.clientX, ev.clientY);
  }, { passive: true });

  document.addEventListener("focusin", ev => {
    if (!helpActive) return;
    const el = ev.target;
    if (!el || el.nodeType !== 1) return;
    const r = el.getBoundingClientRect();
    renderHelpForElement(el, r.right, r.bottom);
  });

  document.addEventListener("keydown", ev => {
    const tag = (ev.target?.tagName || "").toUpperCase();
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ev.target?.isContentEditable;
    if (ev.key === "Escape" && helpActive) {
      ev.preventDefault();
      setHoverHelpActive(false);
    } else if (!typing && ev.key === "?" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      setHoverHelpActive(!helpActive);
    }
  });

  window.addEventListener("scroll", () => {
    if (helpActive && lastTarget) {
      const r = lastTarget.getBoundingClientRect();
      if (spotlightEl) {
        spotlightEl.style.left = `${Math.round(r.left - 3)}px`;
        spotlightEl.style.top = `${Math.round(r.top - 3)}px`;
        spotlightEl.style.width = `${Math.round(r.width + 6)}px`;
        spotlightEl.style.height = `${Math.round(r.height + 6)}px`;
      }
    }
  }, true);
}
