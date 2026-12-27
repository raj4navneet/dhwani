pub mod bridge_server;
pub mod protocol;

use std::process::{Command, Stdio};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use crossbeam_channel::{bounded, Receiver, Sender};
use nih_plug::prelude::*;
use nih_plug_egui::egui::{self, Color32, CornerRadius, RichText, Stroke, Vec2};
use nih_plug_egui::{create_egui_editor, EguiState};

use crate::bridge_server::{BridgeServer, BridgeSharedState};
use crate::protocol::{
    build_dhwani_launch_url, format_midi_note_name, BridgeMidiEvent, InjectedMidiEvent,
    DHWANI_APP_URL,
};

const CHANNEL_CAPACITY: usize = 1024;
const MAX_INJECTED_PER_BLOCK: usize = 256;

#[derive(Params)]
pub struct DhwaniBridgeParams {
    #[id = "midi_passthrough"]
    pub midi_passthrough: BoolParam,

    #[id = "bpm_sync"]
    pub bpm_sync: BoolParam,
}

impl Default for DhwaniBridgeParams {
    fn default() -> Self {
        Self {
            midi_passthrough: BoolParam::new("MIDI Pass-Through", true),
            bpm_sync: BoolParam::new("BPM Sync", true),
        }
    }
}

pub struct DhwaniBridge {
    params: Arc<DhwaniBridgeParams>,
    editor_state: Arc<EguiState>,
    shared: Arc<BridgeSharedState>,
    to_ws_tx: Sender<BridgeMidiEvent>,
    to_ws_rx: Receiver<BridgeMidiEvent>,
    from_ws_tx: Sender<InjectedMidiEvent>,
    from_ws_rx: Receiver<InjectedMidiEvent>,
    server: Option<BridgeServer>,
    active_injected_notes: [u128; 16],
    active_injected_channels: u16,
    sample_rate: f32,
    test_note_samples_remaining: u32,
}

impl Default for DhwaniBridge {
    fn default() -> Self {
        let (to_ws_tx, to_ws_rx) = bounded(CHANNEL_CAPACITY);
        let (from_ws_tx, from_ws_rx) = bounded(CHANNEL_CAPACITY);
        Self {
            params: Arc::new(DhwaniBridgeParams::default()),
            editor_state: EguiState::from_size(370, 292),
            shared: Arc::new(BridgeSharedState::new()),
            to_ws_tx,
            to_ws_rx,
            from_ws_tx,
            from_ws_rx,
            server: None,
            active_injected_notes: [0u128; 16],
            active_injected_channels: 0,
            sample_rate: 48000.0,
            test_note_samples_remaining: 0,
        }
    }
}

impl DhwaniBridge {
    fn ensure_server_started(&mut self) {
        if self.server.is_some() {
            return;
        }
        if let Ok(srv) = BridgeServer::start_default(
            Arc::clone(&self.shared),
            self.to_ws_rx.clone(),
            self.from_ws_tx.clone(),
        ) {
            self.server = Some(srv);
        }
    }

    #[inline]
    fn release_all_injected(&mut self, context: &mut impl ProcessContext<Self>) {
        for ch in 0..16u8 {
            let mask = self.active_injected_notes[ch as usize];
            if mask != 0 {
                for note in 0..128u8 {
                    if (mask & (1u128 << note)) != 0 {
                        context.send_event(NoteEvent::NoteOff {
                            timing: 0,
                            voice_id: Some(((ch as i32) << 8) | (note as i32)),
                            channel: ch,
                            note,
                            velocity: 0.0,
                        });
                    }
                }
                self.active_injected_notes[ch as usize] = 0;
            }
            if (self.active_injected_channels & (1u16 << ch)) != 0 {
                context.send_event(NoteEvent::MidiCC {
                    timing: 0,
                    channel: ch,
                    cc: 64,
                    value: 0.0,
                });
                context.send_event(NoteEvent::MidiCC {
                    timing: 0,
                    channel: ch,
                    cc: 123,
                    value: 0.0,
                });
            }
        }
        self.active_injected_channels = 0;
        self.test_note_samples_remaining = 0;
    }
}

impl Plugin for DhwaniBridge {
    const NAME: &'static str = "Dhwani Bridge";
    const VENDOR: &'static str = "Dhwani";
    const URL: &'static str = DHWANI_APP_URL;
    const EMAIL: &'static str = "";
    const VERSION: &'static str = env!("CARGO_PKG_VERSION");

    // Zero-latency stereo pass-through audio layout so Slot 1 above a VSTi works transparently
    const AUDIO_IO_LAYOUTS: &'static [AudioIOLayout] = &[AudioIOLayout {
        main_input_channels: NonZeroU32::new(2),
        main_output_channels: NonZeroU32::new(2),
        ..AudioIOLayout::const_default()
    }];

    const MIDI_INPUT: MidiConfig = MidiConfig::MidiCCs;
    const MIDI_OUTPUT: MidiConfig = MidiConfig::MidiCCs;
    const SAMPLE_ACCURATE_AUTOMATION: bool = false;

    type SysExMessage = ();
    type BackgroundTask = ();

    fn params(&self) -> Arc<dyn Params> {
        self.params.clone()
    }

    fn editor(&mut self, _async_executor: AsyncExecutor<Self>) -> Option<Box<dyn Editor>> {
        let params = Arc::clone(&self.params);
        let shared = Arc::clone(&self.shared);
        let from_ws_tx = self.from_ws_tx.clone();

        create_egui_editor(
            self.editor_state.clone(),
            (),
            |egui_ctx, _| {
                let mut visuals = egui::Visuals::dark();
                visuals.panel_fill = Color32::from_rgb(9, 9, 11);
                visuals.window_fill = Color32::from_rgb(20, 20, 24);
                visuals.widgets.inactive.bg_fill = Color32::from_rgb(28, 28, 34);
                visuals.widgets.hovered.bg_fill = Color32::from_rgb(38, 38, 46);
                visuals.widgets.active.bg_fill = Color32::from_rgb(250, 248, 244);
                egui_ctx.set_visuals(visuals);
            },
            move |egui_ctx, setter, _| {
                // Sync parameter values to lock-free atomics for the WS server
                let passthrough = params.midi_passthrough.value();
                let bpm_sync = params.bpm_sync.value();
                shared
                    .midi_passthrough_enabled
                    .store(passthrough, Ordering::Relaxed);
                shared.bpm_sync_enabled.store(bpm_sync, Ordering::Relaxed);

                let clients = shared.connected_clients.load(Ordering::Relaxed);
                let port = shared.bound_port.load(Ordering::Relaxed);
                let bpm = shared.bpm();
                let last_note = shared.last_note();
                let rx_count = shared.rx_from_reaper_count.load(Ordering::Relaxed);
                let ws_rx_count = shared.ws_rx_count.load(Ordering::Relaxed);
                let tx_count = shared.tx_to_reaper_count.load(Ordering::Relaxed);

                egui::CentralPanel::default()
                    .frame(
                        egui::Frame::NONE
                            .fill(Color32::from_rgb(9, 9, 11))
                            .inner_margin(egui::Margin::same(14)),
                    )
                    .show(egui_ctx, |ui| {
                        // Header + Connection Status Pill
                        ui.horizontal(|ui| {
                            ui.vertical(|ui| {
                                ui.label(
                                    RichText::new("Dhwani Bridge")
                                        .size(17.0)
                                        .strong()
                                        .color(Color32::from_rgb(250, 248, 244)),
                                );
                                ui.label(
                                    RichText::new("REAPER <-> Chrome MIDI-FX")
                                        .size(11.0)
                                        .color(Color32::from_rgb(152, 150, 160)),
                                );
                            });

                            ui.with_layout(
                                egui::Layout::right_to_left(egui::Align::Center),
                                |ui| {
                                    let (dot_col, text, border_col) = if port == 0 {
                                        (
                                            Color32::from_rgb(255, 59, 92),
                                            "Port Unavailable".to_string(),
                                            Color32::from_rgba_unmultiplied(255, 59, 92, 110),
                                        )
                                    } else if clients > 0 {
                                        (
                                            Color32::from_rgb(46, 213, 115),
                                            format!("Connected ({clients})"),
                                            Color32::from_rgba_unmultiplied(46, 213, 115, 110),
                                        )
                                    } else {
                                        (
                                            Color32::from_rgb(255, 176, 32),
                                            format!("Listening :{port}"),
                                            Color32::from_rgba_unmultiplied(255, 176, 32, 110),
                                        )
                                    };

                                    egui::Frame::NONE
                                        .fill(Color32::from_rgb(20, 20, 24))
                                        .stroke(Stroke::new(1.0_f32, border_col))
                                        .corner_radius(CornerRadius::same(99))
                                        .inner_margin(egui::Margin::symmetric(10, 5))
                                        .show(ui, |ui| {
                                            ui.horizontal(|ui| {
                                                let (rect, _) = ui.allocate_exact_size(
                                                    Vec2::splat(8.0),
                                                    egui::Sense::hover(),
                                                );
                                                ui.painter().circle_filled(
                                                    rect.center(),
                                                    4.0,
                                                    dot_col,
                                                );
                                                ui.label(
                                                    RichText::new(text)
                                                        .size(11.5)
                                                        .strong()
                                                        .color(dot_col),
                                                );
                                            });
                                        });
                                },
                            );
                        });

                        ui.add_space(10.0);

                        // Readout Card
                        egui::Frame::NONE
                            .fill(Color32::from_rgb(20, 20, 24))
                            .stroke(Stroke::new(
                                1.0_f32,
                                Color32::from_rgba_unmultiplied(255, 255, 255, 24),
                            ))
                            .corner_radius(CornerRadius::same(10))
                            .inner_margin(egui::Margin::same(10))
                            .show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                ui.columns(2, |cols| {
                                    cols[0].label(
                                        RichText::new("HOST TEMPO")
                                            .size(10.0)
                                            .color(Color32::from_rgb(152, 150, 160)),
                                    );
                                    cols[0].label(
                                        RichText::new(format!("{bpm:.1} BPM"))
                                            .size(15.0)
                                            .strong()
                                            .color(Color32::from_rgb(0, 194, 255)),
                                    );

                                    cols[1].label(
                                        RichText::new("LAST MIDI NOTE")
                                            .size(10.0)
                                            .color(Color32::from_rgb(152, 150, 160)),
                                    );
                                    let note_str = match last_note {
                                        Some((ch, note, vel)) => format!(
                                            "{} (v{} Ch{})",
                                            format_midi_note_name(note),
                                            vel,
                                            ch + 1
                                        ),
                                        None => "—".to_string(),
                                    };
                                    cols[1].label(
                                        RichText::new(note_str)
                                            .size(14.0)
                                            .strong()
                                            .color(Color32::from_rgb(250, 248, 244)),
                                    );
                                });
                                ui.add_space(4.0);
                                let queued = ws_rx_count.saturating_sub(tx_count);
                                let stats_line = if queued > 4 {
                                    format!(
                                        "ws://127.0.0.1:{port} • REAPER→App: {rx_count} • App→REAPER: {tx_count} ({queued} queued)"
                                    )
                                } else {
                                    format!(
                                        "ws://127.0.0.1:{port}   •   REAPER→App: {rx_count}   •   App→REAPER: {tx_count}"
                                    )
                                };
                                let stats_color = if queued > 4 {
                                    Color32::from_rgb(255, 176, 32)
                                } else {
                                    Color32::from_rgb(120, 118, 130)
                                };
                                ui.label(RichText::new(stats_line).size(10.5).color(stats_color));
                            });

                        ui.add_space(10.0);

                        // Toggles Row
                        ui.horizontal(|ui| {
                            let mut pt = passthrough;
                            if ui
                                .checkbox(
                                    &mut pt,
                                    RichText::new("MIDI Pass-Through")
                                        .color(Color32::from_rgb(233, 230, 223)),
                                )
                                .changed()
                            {
                                setter.begin_set_parameter(&params.midi_passthrough);
                                setter.set_parameter(&params.midi_passthrough, pt);
                                setter.end_set_parameter(&params.midi_passthrough);
                                shared.midi_passthrough_enabled.store(pt, Ordering::Relaxed);
                            }

                            ui.add_space(10.0);

                            let mut bs = bpm_sync;
                            if ui
                                .checkbox(
                                    &mut bs,
                                    RichText::new("BPM Sync")
                                        .color(Color32::from_rgb(233, 230, 223)),
                                )
                                .changed()
                            {
                                setter.begin_set_parameter(&params.bpm_sync);
                                setter.set_parameter(&params.bpm_sync, bs);
                                setter.end_set_parameter(&params.bpm_sync);
                                shared.bpm_sync_enabled.store(bs, Ordering::Relaxed);
                            }
                        });

                        ui.add_space(10.0);

                        // Action Buttons Row
                        ui.horizontal(|ui| {
                            let open_btn = egui::Button::new(
                                RichText::new("Open Dhwani")
                                    .size(12.5)
                                    .strong()
                                    .color(Color32::from_rgb(10, 10, 12)),
                            )
                            .fill(Color32::from_rgb(250, 248, 244))
                            .corner_radius(CornerRadius::same(99))
                            .min_size(Vec2::new(124.0, 32.0));

                            if ui.add(open_btn).clicked() {
                                launch_dhwani_in_chrome(port);
                            }

                            ui.add_space(6.0);

                            let test_btn = egui::Button::new(
                                RichText::new("Test C4")
                                    .size(12.0)
                                    .color(Color32::from_rgb(233, 230, 223)),
                            )
                            .fill(Color32::from_rgb(28, 28, 34))
                            .stroke(Stroke::new(
                                1.0_f32,
                                Color32::from_rgba_unmultiplied(255, 255, 255, 36),
                            ))
                            .corner_radius(CornerRadius::same(99))
                            .min_size(Vec2::new(76.0, 32.0));

                            if ui.add(test_btn).clicked() {
                                shared.pending_test_note.store(true, Ordering::Release);
                            }

                            ui.add_space(6.0);

                            let panic_btn = egui::Button::new(
                                RichText::new("All Notes Off")
                                    .size(12.0)
                                    .color(Color32::from_rgb(233, 230, 223)),
                            )
                            .fill(Color32::from_rgb(28, 28, 34))
                            .stroke(Stroke::new(
                                1.0_f32,
                                Color32::from_rgba_unmultiplied(255, 255, 255, 36),
                            ))
                            .corner_radius(CornerRadius::same(99))
                            .min_size(Vec2::new(102.0, 32.0));

                            if ui.add(panic_btn).clicked()
                                && from_ws_tx.try_send(InjectedMidiEvent::AllNotesOff).is_err()
                            {
                                shared.pending_all_notes_off.store(true, Ordering::Release);
                            }
                        });

                        ui.add_space(8.0);
                        ui.label(
                            RichText::new("Slot 1 (ABOVE synth) • Track Rec-Arm + Monitor ON")
                                .size(10.0)
                                .color(Color32::from_rgb(120, 118, 130)),
                        );
                    });

                // Refresh live readout smoothly when editor is open
                egui_ctx.request_repaint_after(std::time::Duration::from_millis(80));
            },
        )
    }

    fn initialize(
        &mut self,
        _audio_io_layout: &AudioIOLayout,
        buffer_config: &BufferConfig,
        _context: &mut impl InitContext<Self>,
    ) -> bool {
        self.sample_rate = buffer_config.sample_rate.max(1.0);
        self.test_note_samples_remaining = 0;
        self.shared
            .midi_passthrough_enabled
            .store(self.params.midi_passthrough.value(), Ordering::Relaxed);
        self.shared
            .bpm_sync_enabled
            .store(self.params.bpm_sync.value(), Ordering::Relaxed);
        self.ensure_server_started();
        true
    }

    fn deactivate(&mut self) {
        self.server = None;
        while self.to_ws_rx.try_recv().is_ok() {}
        while self.from_ws_rx.try_recv().is_ok() {}
        self.shared
            .pending_all_notes_off
            .store(false, Ordering::Release);
        self.shared
            .pending_test_note
            .store(false, Ordering::Release);
        self.active_injected_notes = [0u128; 16];
        self.active_injected_channels = 0;
        self.test_note_samples_remaining = 0;
    }

    fn reset(&mut self) {
        while self.from_ws_rx.try_recv().is_ok() {}
        self.shared
            .pending_test_note
            .store(false, Ordering::Release);
        self.test_note_samples_remaining = 0;
    }

    fn process(
        &mut self,
        buffer: &mut Buffer,
        _aux: &mut AuxiliaryBuffers,
        context: &mut impl ProcessContext<Self>,
    ) -> ProcessStatus {
        // 1. Update lock-free host tempo & parameter flags (zero allocations)
        if let Some(tempo) = context.transport().tempo {
            self.shared.set_bpm(tempo as f32);
        }
        let passthrough = self.params.midi_passthrough.value();
        let bpm_sync = self.params.bpm_sync.value();
        self.shared
            .midi_passthrough_enabled
            .store(passthrough, Ordering::Relaxed);
        self.shared
            .bpm_sync_enabled
            .store(bpm_sync, Ordering::Relaxed);

        // 2. Emit all timing:0 injected events FIRST (before incoming events with timing >= 0)
        // so CLAP/VST3 output_events remain strictly sorted by sample timestamp.
        if self.test_note_samples_remaining > 0 {
            let block_samples = buffer.samples() as u32;
            if block_samples >= self.test_note_samples_remaining {
                self.test_note_samples_remaining = 0;
                self.active_injected_notes[0] &= !(1u128 << 60);
                context.send_event(NoteEvent::NoteOff {
                    timing: 0,
                    voice_id: Some(60),
                    channel: 0,
                    note: 60,
                    velocity: 0.0,
                });
                self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
            } else {
                self.test_note_samples_remaining -= block_samples;
            }
        }

        if self.shared.pending_test_note.swap(false, Ordering::AcqRel) {
            if self.test_note_samples_remaining > 0 {
                context.send_event(NoteEvent::NoteOff {
                    timing: 0,
                    voice_id: Some(60),
                    channel: 0,
                    note: 60,
                    velocity: 0.0,
                });
            }
            self.active_injected_notes[0] |= 1u128 << 60;
            self.active_injected_channels |= 1u16;
            self.test_note_samples_remaining = (self.sample_rate * 0.25).round().max(1.0) as u32;
            self.shared.record_last_note(0, 60, 100);
            context.send_event(NoteEvent::NoteOn {
                timing: 0,
                voice_id: Some(60),
                channel: 0,
                note: 60,
                velocity: 100.0 / 127.0,
            });
            self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
        }

        for _ in 0..MAX_INJECTED_PER_BLOCK {
            match self.from_ws_rx.try_recv() {
                Ok(InjectedMidiEvent::NoteOn {
                    channel,
                    note,
                    velocity,
                }) => {
                    let ch = channel & 0x0F;
                    let n = note & 0x7F;
                    let vid = ((ch as i32) << 8) | (n as i32);
                    self.active_injected_notes[ch as usize] |= 1u128 << n;
                    self.active_injected_channels |= 1u16 << ch;
                    self.shared.record_last_note(ch, n, velocity);
                    context.send_event(NoteEvent::NoteOn {
                        timing: 0,
                        voice_id: Some(vid),
                        channel: ch,
                        note: n,
                        velocity: f32::from(velocity) / 127.0,
                    });
                    self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
                }
                Ok(InjectedMidiEvent::NoteOff {
                    channel,
                    note,
                    velocity,
                }) => {
                    let ch = channel & 0x0F;
                    let n = note & 0x7F;
                    let vid = ((ch as i32) << 8) | (n as i32);
                    self.active_injected_notes[ch as usize] &= !(1u128 << n);
                    context.send_event(NoteEvent::NoteOff {
                        timing: 0,
                        voice_id: Some(vid),
                        channel: ch,
                        note: n,
                        velocity: f32::from(velocity) / 127.0,
                    });
                    self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
                }
                Ok(InjectedMidiEvent::Cc { channel, cc, value }) => {
                    let ch = channel & 0x0F;
                    self.active_injected_channels |= 1u16 << ch;
                    context.send_event(NoteEvent::MidiCC {
                        timing: 0,
                        channel: ch,
                        cc: cc & 0x7F,
                        value: f32::from(value & 0x7F) / 127.0,
                    });
                    self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
                }
                Ok(InjectedMidiEvent::PitchBend { channel, value }) => {
                    let ch = channel & 0x0F;
                    self.active_injected_channels |= 1u16 << ch;
                    context.send_event(NoteEvent::MidiPitchBend {
                        timing: 0,
                        channel: ch,
                        value: f32::from(value.min(16383)) / 16383.0,
                    });
                    self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
                }
                Ok(InjectedMidiEvent::AllNotesOff) => {
                    self.release_all_injected(context);
                    self.shared.tx_to_reaper_count.fetch_add(1, Ordering::Relaxed);
                }
                Err(_) => break,
            }
        }

        if self.shared.pending_all_notes_off.swap(false, Ordering::AcqRel) {
            while self.from_ws_rx.try_recv().is_ok() {}
            self.release_all_injected(context);
        }

        // 3. Drain incoming REAPER track MIDI -> pass downstream (if enabled) + stream to WebSocket
        while let Some(event) = context.next_event() {
            if passthrough {
                context.send_event(event);
            }

            let bridge_ev = match event {
                NoteEvent::NoteOn {
                    channel,
                    note,
                    velocity,
                    ..
                } => {
                    let vel_u8 = (velocity.clamp(0.0, 1.0) * 127.0).round() as u8;
                    if vel_u8 == 0 {
                        Some(BridgeMidiEvent::NoteOff {
                            channel,
                            note,
                            velocity: 0,
                        })
                    } else {
                        self.shared.record_last_note(channel, note, vel_u8);
                        Some(BridgeMidiEvent::NoteOn {
                            channel,
                            note,
                            velocity: vel_u8,
                        })
                    }
                }
                NoteEvent::NoteOff {
                    channel,
                    note,
                    velocity,
                    ..
                } => {
                    let vel_u8 = (velocity.clamp(0.0, 1.0) * 127.0).round() as u8;
                    Some(BridgeMidiEvent::NoteOff {
                        channel,
                        note,
                        velocity: vel_u8,
                    })
                }
                NoteEvent::MidiCC {
                    channel, cc, value, ..
                } => {
                    let val_u8 = (value.clamp(0.0, 1.0) * 127.0).round() as u8;
                    Some(BridgeMidiEvent::Cc {
                        channel,
                        cc,
                        value: val_u8,
                    })
                }
                NoteEvent::MidiPitchBend { channel, value, .. } => {
                    let bend14 = ((value.clamp(0.0, 1.0) * 16383.0).round() as u16).min(16383);
                    Some(BridgeMidiEvent::PitchBend {
                        channel,
                        value: bend14,
                    })
                }
                _ => None,
            };

            if let Some(ev) = bridge_ev {
                let _ = self.to_ws_tx.try_send(ev);
                self.shared
                    .rx_from_reaper_count
                    .fetch_add(1, Ordering::Relaxed);
            }
        }

        // KeepAlive ensures CLAP returns CLAP_PROCESS_CONTINUE and VST3 reports kInfiniteTail,
        // preventing REAPER from sleeping/auto-bypassing Slot 1 on silent audio buffers when
        // Dhwani injects Demo/Loop/Chord MIDI asynchronously over WebSocket.
        ProcessStatus::KeepAlive
    }
}

impl ClapPlugin for DhwaniBridge {
    const CLAP_ID: &'static str = "io.github.raj4navneet.dhwani-bridge";
    const CLAP_DESCRIPTION: Option<&'static str> =
        Some("Bidirectional MIDI-FX & tempo bridge between REAPER and the Dhwani web app");
    const CLAP_MANUAL_URL: Option<&'static str> = Some(DHWANI_APP_URL);
    const CLAP_SUPPORT_URL: Option<&'static str> = Some(DHWANI_APP_URL);
    const CLAP_FEATURES: &'static [ClapFeature] =
        &[ClapFeature::NoteEffect, ClapFeature::Utility];
}

impl Vst3Plugin for DhwaniBridge {
    const VST3_CLASS_ID: [u8; 16] = *b"DhwaniBridge0001";
    const VST3_SUBCATEGORIES: &'static [Vst3SubCategory] =
        &[Vst3SubCategory::Fx, Vst3SubCategory::Tools];
}

nih_export_clap!(DhwaniBridge);
nih_export_vst3!(DhwaniBridge);

fn binary_exists_in_path(bin: &str) -> bool {
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            if dir.join(bin).is_file() {
                return true;
            }
        }
    }
    false
}

fn launch_dhwani_in_chrome(port: u16) {
    let url = build_dhwani_launch_url(port);
    let app_arg = format!("--app={url}");
    let candidates = [
        ("google-chrome", app_arg.as_str()),
        ("google-chrome-stable", app_arg.as_str()),
        ("chromium", app_arg.as_str()),
        ("chromium-browser", app_arg.as_str()),
        ("xdg-open", url.as_str()),
    ];
    for (bin, arg) in candidates {
        if !binary_exists_in_path(bin) {
            continue;
        }
        if let Ok(status) = Command::new("sh")
            .args(["-c", r#""$1" "$2" </dev/null >/dev/null 2>&1 &"#, "_", bin, arg])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
        {
            if status.success() {
                return;
            }
        }
    }
}
