use serde::{Deserialize, Serialize};

pub const DEFAULT_BRIDGE_PORTS: &[u16] = &[21549, 21550, 21551, 21552];
pub const DHWANI_APP_URL: &str = "https://raj4navneet.github.io/dhwani/";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BridgeMidiEvent {
    NoteOn { channel: u8, note: u8, velocity: u8 },
    NoteOff { channel: u8, note: u8, velocity: u8 },
    Cc { channel: u8, cc: u8, value: u8 },
    PitchBend { channel: u8, value: u16 },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InjectedMidiEvent {
    NoteOn { channel: u8, note: u8, velocity: u8 },
    NoteOff { channel: u8, note: u8, velocity: u8 },
    Cc { channel: u8, cc: u8, value: u8 },
    PitchBend { channel: u8, value: u16 },
    AllNotesOff,
}

#[derive(Serialize, Debug, Clone)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage<'a> {
    Hello {
        name: &'a str,
        version: &'a str,
        port: u16,
        bpm: f32,
        #[serde(rename = "bpmSync")]
        bpm_sync: bool,
        #[serde(rename = "midiPassthrough")]
        midi_passthrough: bool,
    },
    Midi {
        event: &'a str,
        channel: u8,
        #[serde(skip_serializing_if = "Option::is_none")]
        note: Option<u8>,
        #[serde(skip_serializing_if = "Option::is_none")]
        vel: Option<u8>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cc: Option<u8>,
        #[serde(skip_serializing_if = "Option::is_none")]
        value: Option<u16>,
    },
    Bpm {
        bpm: f32,
        sync: bool,
    },
    Status {
        bpm: f32,
        #[serde(rename = "bpmSync")]
        bpm_sync: bool,
        #[serde(rename = "midiPassthrough")]
        midi_passthrough: bool,
    },
    Pong,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClientAction {
    Inject(InjectedMidiEvent),
    Ping,
}

#[derive(Deserialize, Debug)]
struct RawClientMsg {
    #[serde(rename = "type")]
    msg_type: String,
    #[serde(default)]
    channel: Option<i64>,
    #[serde(default)]
    note: Option<i64>,
    #[serde(default)]
    vel: Option<i64>,
    #[serde(default)]
    velocity: Option<f64>,
    #[serde(default)]
    cc: Option<i64>,
    #[serde(default)]
    value: Option<i64>,
}

pub fn serialize_midi_event(ev: BridgeMidiEvent) -> Result<String, serde_json::Error> {
    let msg = match ev {
        BridgeMidiEvent::NoteOn { channel, note, velocity } => ServerMessage::Midi {
            event: "note_on",
            channel: channel & 0x0F,
            note: Some(note & 0x7F),
            vel: Some(velocity & 0x7F),
            cc: None,
            value: None,
        },
        BridgeMidiEvent::NoteOff { channel, note, velocity } => ServerMessage::Midi {
            event: "note_off",
            channel: channel & 0x0F,
            note: Some(note & 0x7F),
            vel: Some(velocity & 0x7F),
            cc: None,
            value: None,
        },
        BridgeMidiEvent::Cc { channel, cc, value } => ServerMessage::Midi {
            event: "cc",
            channel: channel & 0x0F,
            note: None,
            vel: None,
            cc: Some(cc & 0x7F),
            value: Some(u16::from(value & 0x7F)),
        },
        BridgeMidiEvent::PitchBend { channel, value } => ServerMessage::Midi {
            event: "pitch_bend",
            channel: channel & 0x0F,
            note: None,
            vel: None,
            cc: None,
            value: Some(value.min(16383)),
        },
    };
    serde_json::to_string(&msg)
}

pub fn parse_client_message(text: &str) -> Result<ClientAction, ()> {
    let raw: RawClientMsg = serde_json::from_str(text).map_err(|_| ())?;
    let channel = raw.channel.unwrap_or(0).clamp(0, 15) as u8;

    match raw.msg_type.as_str() {
        "note_on" => {
            let note_val = raw.note.ok_or(())?;
            if !(0..=127).contains(&note_val) {
                return Err(());
            }
            let note = note_val as u8;
            let vel = if let Some(v) = raw.vel {
                v.clamp(0, 127) as u8
            } else if let Some(vf) = raw.velocity {
                if !vf.is_finite() {
                    return Err(());
                }
                (vf.clamp(0.0, 1.0) * 127.0).round() as u8
            } else {
                100
            };

            if vel == 0 {
                Ok(ClientAction::Inject(InjectedMidiEvent::NoteOff {
                    channel,
                    note,
                    velocity: 0,
                }))
            } else {
                Ok(ClientAction::Inject(InjectedMidiEvent::NoteOn {
                    channel,
                    note,
                    velocity: vel,
                }))
            }
        }
        "note_off" => {
            let note_val = raw.note.ok_or(())?;
            if !(0..=127).contains(&note_val) {
                return Err(());
            }
            let vel = raw.vel.unwrap_or(0).clamp(0, 127) as u8;
            Ok(ClientAction::Inject(InjectedMidiEvent::NoteOff {
                channel,
                note: note_val as u8,
                velocity: vel,
            }))
        }
        "cc" => {
            let cc_val = raw.cc.ok_or(())?;
            let val = raw.value.ok_or(())?;
            if !(0..=127).contains(&cc_val) || !(0..=127).contains(&val) {
                return Err(());
            }
            Ok(ClientAction::Inject(InjectedMidiEvent::Cc {
                channel,
                cc: cc_val as u8,
                value: val as u8,
            }))
        }
        "pitch_bend" => {
            let val = raw.value.unwrap_or(8192);
            if !(0..=16383).contains(&val) {
                return Err(());
            }
            Ok(ClientAction::Inject(InjectedMidiEvent::PitchBend {
                channel,
                value: val as u16,
            }))
        }
        "panic" | "all_notes_off" => Ok(ClientAction::Inject(InjectedMidiEvent::AllNotesOff)),
        "ping" => Ok(ClientAction::Ping),
        _ => Err(()),
    }
}

pub fn build_dhwani_launch_url(port: u16) -> String {
    if port == 0 || port == DEFAULT_BRIDGE_PORTS[0] {
        DHWANI_APP_URL.to_string()
    } else {
        format!("{DHWANI_APP_URL}?bridgePort={port}")
    }
}

pub fn format_midi_note_name(note: u8) -> String {
    const NAMES: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    let pc = (note % 12) as usize;
    let oct = (note as i32 / 12) - 1;
    format!("{}{}", NAMES[pc], oct)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_note_on_off_cc_pitch_bend_and_panic() {
        assert_eq!(
            parse_client_message(r#"{"type":"note_on","channel":2,"note":60,"vel":110}"#),
            Ok(ClientAction::Inject(InjectedMidiEvent::NoteOn {
                channel: 2,
                note: 60,
                velocity: 110
            }))
        );
        assert_eq!(
            parse_client_message(r#"{"type":"note_on","note":64,"vel":0}"#),
            Ok(ClientAction::Inject(InjectedMidiEvent::NoteOff {
                channel: 0,
                note: 64,
                velocity: 0
            }))
        );
        assert_eq!(
            parse_client_message(r#"{"type":"note_on","note":67,"velocity":0.5}"#),
            Ok(ClientAction::Inject(InjectedMidiEvent::NoteOn {
                channel: 0,
                note: 67,
                velocity: 64
            }))
        );
        assert_eq!(
            parse_client_message(r#"{"type":"cc","channel":1,"cc":64,"value":127}"#),
            Ok(ClientAction::Inject(InjectedMidiEvent::Cc {
                channel: 1,
                cc: 64,
                value: 127
            }))
        );
        assert_eq!(
            parse_client_message(r#"{"type":"pitch_bend","channel":0,"value":12000}"#),
            Ok(ClientAction::Inject(InjectedMidiEvent::PitchBend {
                channel: 0,
                value: 12000
            }))
        );
        assert_eq!(
            parse_client_message(r#"{"type":"panic"}"#),
            Ok(ClientAction::Inject(InjectedMidiEvent::AllNotesOff))
        );
    }

    #[test]
    fn rejects_malformed_or_out_of_range_messages_without_panicking() {
        assert!(parse_client_message("not json").is_err());
        assert!(parse_client_message("{}").is_err());
        assert!(parse_client_message(r#"{"type":"note_on","note":128}"#).is_err());
        assert!(parse_client_message(r#"{"type":"note_on","note":-1}"#).is_err());
        assert!(parse_client_message(r#"{"type":"cc","cc":64,"value":200}"#).is_err());
        assert!(parse_client_message(r#"{"type":"pitch_bend","value":99999}"#).is_err());
        assert!(parse_client_message(r#"{"type":"unknown"}"#).is_err());
    }

    #[test]
    fn serializes_midi_events_cleanly() {
        let s = serialize_midi_event(BridgeMidiEvent::NoteOn {
            channel: 0,
            note: 60,
            velocity: 100,
        })
        .unwrap();
        assert!(s.contains(r#""type":"midi""#));
        assert!(s.contains(r#""event":"note_on""#));
        assert!(s.contains(r#""note":60"#));
    }

    #[test]
    fn builds_launch_url_with_optional_multi_instance_port() {
        assert_eq!(build_dhwani_launch_url(0), DHWANI_APP_URL);
        assert_eq!(build_dhwani_launch_url(21549), DHWANI_APP_URL);
        assert_eq!(
            build_dhwani_launch_url(21550),
            "https://raj4navneet.github.io/dhwani/?bridgePort=21550"
        );
    }
}
