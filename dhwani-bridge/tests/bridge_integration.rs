use std::cell::RefCell;
use std::ffi::{c_char, c_ulong, c_void, CStr};
use std::net::TcpListener;
use std::path::PathBuf;
use std::ptr;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use clap_sys::audio_buffer::clap_audio_buffer;
use clap_sys::entry::clap_plugin_entry;
use clap_sys::events::{
    clap_event_header, clap_event_midi, clap_event_note, clap_event_transport, clap_input_events,
    clap_output_events, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_MIDI, CLAP_EVENT_NOTE_OFF,
    CLAP_EVENT_NOTE_ON, CLAP_TRANSPORT_HAS_TEMPO,
};
use clap_sys::ext::gui::{clap_plugin_gui, clap_window, clap_window_handle, CLAP_EXT_GUI, CLAP_WINDOW_API_X11};
use clap_sys::factory::plugin_factory::{clap_plugin_factory, CLAP_PLUGIN_FACTORY_ID};
use clap_sys::host::clap_host;
use clap_sys::process::{clap_process, CLAP_PROCESS_CONTINUE, CLAP_PROCESS_CONTINUE_IF_NOT_QUIET};
use clap_sys::version::CLAP_VERSION;
use crossbeam_channel::bounded;
use dhwani_bridge::bridge_server::{BridgeServer, BridgeSharedState};
use dhwani_bridge::protocol::{BridgeMidiEvent, InjectedMidiEvent};
use libloading::{Library, Symbol};
use serde_json::Value;
use tungstenite::{connect, Message};
use vst3_sys as vst3_com;
use vst3_sys::base::{kResultOk, tresult, IPluginBase, IPluginFactory, TBool};
use vst3_sys::gui::{IPlugView, ViewRect};
use vst3_sys::interfaces::iunknown::IUnknown;
use vst3_sys::utils::StaticVstPtr;
use vst3_sys::vst::{
    AudioBusBuffers, BusDirections, Event, EventData, EventTypes, IAudioProcessor, IComponent,
    IEditController, IEventList, IHostApplication, MediaTypes, NoteOffEvent, NoteOnEvent,
    ProcessContext, ProcessData, ProcessModes, ProcessSetup, SymbolicSampleSizes,
};
use vst3_sys::{ComInterface, VstPtr, IID, VST3};

static PLUGIN_PORT_LOCK: Mutex<()> = Mutex::new(());

fn free_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
    listener.local_addr().unwrap().port()
}

fn first_free_default_port() -> u16 {
    for &port in dhwani_bridge::protocol::DEFAULT_BRIDGE_PORTS {
        if TcpListener::bind(("127.0.0.1", port)).is_ok() {
            return port;
        }
    }
    panic!("No free default bridge ports available in {:?}", dhwani_bridge::protocol::DEFAULT_BRIDGE_PORTS);
}

fn read_ws_json_until<F>(
    ws: &mut tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<std::net::TcpStream>>,
    timeout: Duration,
    mut pred: F,
) -> Value
where
    F: FnMut(&Value) -> bool,
{
    let deadline = Instant::now() + timeout;
    loop {
        if Instant::now() > deadline {
            panic!("Timed out waiting for matching WebSocket JSON message");
        }
        match ws.read() {
            Ok(Message::Text(txt)) => {
                if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                    if pred(&v) {
                        return v;
                    }
                }
            }
            Ok(_) => {}
            Err(tungstenite::Error::Io(ref e))
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(e) => panic!("Unexpected WebSocket read error: {e}"),
        }
    }
}

#[test]
fn ws_server_bidirectional_midi_malformed_and_disconnect_cleanup() {
    let port = free_port();
    let shared = Arc::new(BridgeSharedState::new());
    shared.set_bpm(118.5);
    let (to_ws_tx, to_ws_rx) = bounded::<BridgeMidiEvent>(128);
    let (from_ws_tx, from_ws_rx) = bounded::<InjectedMidiEvent>(128);

    let srv = BridgeServer::start_with_ports(&[port], Arc::clone(&shared), to_ws_rx, from_ws_tx)
        .expect("start bridge server");
    assert_eq!(srv.bound_port(), port);

    let url = format!("ws://127.0.0.1:{port}");
    let (mut ws, _) = connect(&url).expect("connect WS client");
    match ws.get_mut() {
        tungstenite::stream::MaybeTlsStream::Plain(s) => {
            let _ = s.set_read_timeout(Some(Duration::from_millis(50)));
        }
        _ => {}
    }

    // 1. Hello handshake
    let hello = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "hello");
    assert_eq!(hello["name"], "Dhwani Bridge");
    assert!((hello["bpm"].as_f64().unwrap() - 118.5).abs() < 0.2);

    // 2. REAPER -> Client streaming: NoteOn, NoteOff, PitchBend, Sustain CC64, BPM update
    to_ws_tx
        .send(BridgeMidiEvent::NoteOn {
            channel: 0,
            note: 60,
            velocity: 104,
        })
        .unwrap();
    to_ws_tx
        .send(BridgeMidiEvent::NoteOff {
            channel: 0,
            note: 60,
            velocity: 0,
        })
        .unwrap();
    to_ws_tx
        .send(BridgeMidiEvent::PitchBend {
            channel: 0,
            value: 12000,
        })
        .unwrap();
    to_ws_tx
        .send(BridgeMidiEvent::Cc {
            channel: 0,
            cc: 64,
            value: 127,
        })
        .unwrap();
    shared.set_bpm(136.0);

    let m1 = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
        v["type"] == "midi" && v["event"] == "note_on"
    });
    assert_eq!(m1["note"], 60);
    assert_eq!(m1["vel"], 104);

    let m2 = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
        v["type"] == "midi" && v["event"] == "note_off"
    });
    assert_eq!(m2["note"], 60);

    let m3 = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
        v["type"] == "midi" && v["event"] == "pitch_bend"
    });
    assert_eq!(m3["value"], 12000);

    let m4 = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
        v["type"] == "midi" && v["event"] == "cc"
    });
    assert_eq!(m4["cc"], 64);
    assert_eq!(m4["value"], 127);

    let bpm_msg = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "bpm");
    assert!((bpm_msg["bpm"].as_f64().unwrap() - 136.0).abs() < 0.2);

    // 3. Malformed frames handled gracefully without crashing or disconnecting
    ws.send(Message::Text("not valid json {{{".into())).unwrap();
    ws.send(Message::Text(r#"{"type":"note_on","note":999}"#.into()))
        .unwrap();
    ws.send(Message::Text(r#"{"type":"unknown_cmd"}"#.into()))
        .unwrap();
    ws.send(Message::Text(r#"{"type":"ping"}"#.into())).unwrap();

    let pong = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "pong");
    assert_eq!(pong["type"], "pong");
    assert!(shared.malformed_msg_count.load(Ordering::Relaxed) >= 3);

    // 4. Client -> REAPER MIDI injection
    ws.send(Message::Text(
        r#"{"type":"note_on","channel":0,"note":64,"vel":112}"#.into(),
    ))
    .unwrap();
    ws.send(Message::Text(
        r#"{"type":"cc","channel":0,"cc":64,"value":127}"#.into(),
    ))
    .unwrap();

    let ev1 = from_ws_rx
        .recv_timeout(Duration::from_secs(2))
        .expect("receive injected note_on");
    assert_eq!(
        ev1,
        InjectedMidiEvent::NoteOn {
            channel: 0,
            note: 64,
            velocity: 112
        }
    );
    let ev2 = from_ws_rx
        .recv_timeout(Duration::from_secs(2))
        .expect("receive injected cc64");
    assert_eq!(
        ev2,
        InjectedMidiEvent::Cc {
            channel: 0,
            cc: 64,
            value: 127
        }
    );

    // 5. Disconnect triggers AllNotesOff cleanup
    drop(ws);
    let cleanup = from_ws_rx
        .recv_timeout(Duration::from_secs(2))
        .expect("receive AllNotesOff on client disconnect");
    assert_eq!(cleanup, InjectedMidiEvent::AllNotesOff);
}

#[test]
fn multi_instance_and_close_reopen_port_lifecycle() {
    let p1 = free_port();
    let p2 = free_port();
    let ports = [p1, p2];

    let s1 = Arc::new(BridgeSharedState::new());
    let (_tx1a, rx1a) = bounded(16);
    let (tx1b, _rx1b) = bounded(16);
    let srv1 = BridgeServer::start_with_ports(&ports, Arc::clone(&s1), rx1a, tx1b)
        .expect("bind instance 1");
    assert_eq!(srv1.bound_port(), p1);

    // Second concurrent instance automatically binds p2 without conflict
    let s2 = Arc::new(BridgeSharedState::new());
    let (_tx2a, rx2a) = bounded(16);
    let (tx2b, _rx2b) = bounded(16);
    let srv2 = BridgeServer::start_with_ports(&ports, Arc::clone(&s2), rx2a, tx2b)
        .expect("bind instance 2");
    assert_eq!(srv2.bound_port(), p2);

    // Drop instance 1 -> p1 is cleanly freed and immediately reusable
    drop(srv1);
    let s3 = Arc::new(BridgeSharedState::new());
    let (_tx3a, rx3a) = bounded(16);
    let (tx3b, _rx3b) = bounded(16);
    let srv3 = BridgeServer::start_with_ports(&ports, Arc::clone(&s3), rx3a, tx3b)
        .expect("rebind freed p1 immediately");
    assert_eq!(srv3.bound_port(), p1);
}

// --- Real compiled CLAP & VST3 binary ABI verification ---

#[repr(C)]
union ClapInEventStorage {
    header: clap_event_header,
    note: clap_event_note,
    midi: clap_event_midi,
}

#[derive(Clone, Debug)]
enum CapturedOutEvent {
    NoteOn { ch: i16, key: i16, vel: f64 },
    NoteOff { ch: i16, key: i16, vel: f64 },
    Midi([u8; 3]),
}

struct InEventsCtx {
    events: Vec<ClapInEventStorage>,
}

struct OutEventsCtx {
    captured: Vec<CapturedOutEvent>,
    times: Vec<u32>,
}

unsafe extern "C" fn in_events_size(list: *const clap_input_events) -> u32 {
    let ctx = &*((*list).ctx as *const InEventsCtx);
    ctx.events.len() as u32
}

unsafe extern "C" fn in_events_get(
    list: *const clap_input_events,
    index: u32,
) -> *const clap_event_header {
    let ctx = &*((*list).ctx as *const InEventsCtx);
    &ctx.events[index as usize].header as *const clap_event_header
}

unsafe extern "C" fn out_events_try_push(
    list: *const clap_output_events,
    event: *const clap_event_header,
) -> bool {
    let ctx = &mut *((*list).ctx as *mut OutEventsCtx);
    let hdr = &*event;
    if hdr.space_id == CLAP_CORE_EVENT_SPACE_ID {
        match hdr.type_ {
            CLAP_EVENT_NOTE_ON => {
                let n = &*(event as *const clap_event_note);
                ctx.times.push(hdr.time);
                ctx.captured.push(CapturedOutEvent::NoteOn {
                    ch: n.channel,
                    key: n.key,
                    vel: n.velocity,
                });
            }
            CLAP_EVENT_NOTE_OFF => {
                let n = &*(event as *const clap_event_note);
                ctx.times.push(hdr.time);
                ctx.captured.push(CapturedOutEvent::NoteOff {
                    ch: n.channel,
                    key: n.key,
                    vel: n.velocity,
                });
            }
            CLAP_EVENT_MIDI => {
                let m = &*(event as *const clap_event_midi);
                ctx.times.push(hdr.time);
                ctx.captured.push(CapturedOutEvent::Midi(m.data));
            }
            _ => {}
        }
    }
    true
}

unsafe extern "C" fn host_get_extension(
    _host: *const clap_host,
    _ext_id: *const c_char,
) -> *const c_void {
    ptr::null()
}
unsafe extern "C" fn host_noop(_host: *const clap_host) {}

#[test]
fn compiled_clap_and_vst3_binaries_load_process_and_stream_e2e() {
    let _guard = PLUGIN_PORT_LOCK.lock().unwrap();
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let clap_path = manifest_dir.join("target/bundled/DhwaniBridge.clap");
    let vst3_path = manifest_dir.join("target/bundled/DhwaniBridge.vst3/Contents/x86_64-linux/DhwaniBridge.so");

    assert!(clap_path.exists(), "Missing built CLAP bundle at {}", clap_path.display());
    assert!(vst3_path.exists(), "Missing built VST3 binary at {}", vst3_path.display());

    // 1. Verify VST3 GetPluginFactory entry point, class count, and class name
    unsafe {
        let vst3_lib = Library::new(&vst3_path).expect("dlopen DhwaniBridge.so");
        let get_factory: Symbol<unsafe extern "C" fn() -> *mut c_void> = vst3_lib
            .get(b"GetPluginFactory\0")
            .expect("GetPluginFactory symbol");
        let factory_ptr = get_factory();
        assert!(!factory_ptr.is_null(), "GetPluginFactory returned null");

        let vtable = *(factory_ptr as *const *const *const usize);
        let count_classes: unsafe extern "C" fn(*mut c_void) -> i32 =
            std::mem::transmute(*vtable.add(4));
        let class_count = count_classes(factory_ptr);
        assert!(class_count >= 1, "Expected >=1 VST3 class, got {class_count}");

        let get_class_info: unsafe extern "C" fn(
            *mut c_void,
            i32,
            *mut vst3_sys::base::PClassInfo,
        ) -> vst3_sys::base::tresult = std::mem::transmute(*vtable.add(5));
        let mut info: vst3_sys::base::PClassInfo = std::mem::zeroed();
        let rc = get_class_info(factory_ptr, 0, &mut info);
        assert_eq!(rc, vst3_sys::base::kResultOk);
        let cname = CStr::from_ptr(info.name.as_ptr()).to_str().unwrap();
        assert_eq!(cname, "Dhwani Bridge");

        let release_fn: unsafe extern "C" fn(*mut c_void) -> u32 =
            std::mem::transmute(*vtable.add(2));
        release_fn(factory_ptr);
    }

    // 2. Load CLAP binary, create plugin instance, run real process() + live WebSocket E2E
    unsafe {
        let clap_lib = Library::new(&clap_path).expect("dlopen DhwaniBridge.clap");
        let entry_sym: Symbol<*const clap_plugin_entry> =
            clap_lib.get(b"clap_entry\0").expect("clap_entry symbol");
        let entry = &**entry_sym;

        let path_c = std::ffi::CString::new(clap_path.to_string_lossy().as_bytes()).unwrap();
        assert!((entry.init.unwrap())(path_c.as_ptr()), "clap_entry.init failed");

        let factory_ptr = (entry.get_factory.unwrap())(CLAP_PLUGIN_FACTORY_ID.as_ptr())
            as *const clap_plugin_factory;
        assert!(!factory_ptr.is_null(), "CLAP factory null");
        let factory = &*factory_ptr;

        assert!((factory.get_plugin_count.unwrap())(factory_ptr) >= 1);
        let desc = &*(factory.get_plugin_descriptor.unwrap())(factory_ptr, 0);
        let id_str = CStr::from_ptr(desc.id).to_str().unwrap();
        assert_eq!(id_str, "io.github.raj4navneet.dhwani-bridge");

        let host_name = std::ffi::CString::new("DhwaniTestHost").unwrap();
        let host_vendor = std::ffi::CString::new("Dhwani").unwrap();
        let host_url = std::ffi::CString::new("https://raj4navneet.github.io/dhwani/").unwrap();
        let host_ver = std::ffi::CString::new("0.1.0").unwrap();
        let host = clap_host {
            clap_version: CLAP_VERSION,
            host_data: ptr::null_mut(),
            name: host_name.as_ptr(),
            vendor: host_vendor.as_ptr(),
            url: host_url.as_ptr(),
            version: host_ver.as_ptr(),
            get_extension: Some(host_get_extension),
            request_restart: Some(host_noop),
            request_process: Some(host_noop),
            request_callback: Some(host_noop),
        };

        let plugin_ptr = (factory.create_plugin.unwrap())(factory_ptr, &host, desc.id);
        assert!(!plugin_ptr.is_null(), "create_plugin returned null");
        let plugin = &*plugin_ptr;

        let expected_port = first_free_default_port();
        assert!((plugin.init.unwrap())(plugin_ptr), "plugin.init failed");
        assert!(
            (plugin.activate.unwrap())(plugin_ptr, 48000.0, 64, 512),
            "plugin.activate failed"
        );
        assert!(
            (plugin.start_processing.unwrap())(plugin_ptr),
            "plugin.start_processing failed"
        );

        // Connect real WS client to the live plugin's server port
        let ws_url = format!("ws://127.0.0.1:{expected_port}");
        let (mut ws, _) = connect(&ws_url).expect("connect to live CLAP WS server");
        if let tungstenite::stream::MaybeTlsStream::Plain(s) = ws.get_mut() {
            let _ = s.set_read_timeout(Some(Duration::from_millis(50)));
        }
        let hello = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "hello");
        assert_eq!(hello["name"], "Dhwani Bridge");

        // Prepare separate stereo audio input/output buffers to verify zero audio alteration
        let mut in_ch_l = vec![0.25_f32; 64];
        let mut in_ch_r = vec![-0.5_f32; 64];
        let mut ch_l = vec![0.0_f32; 64];
        let mut ch_r = vec![0.0_f32; 64];
        let mut in_ptrs = [in_ch_l.as_mut_ptr(), in_ch_r.as_mut_ptr()];
        let mut out_ptrs = [ch_l.as_mut_ptr(), ch_r.as_mut_ptr()];
        let audio_in = clap_audio_buffer {
            data32: in_ptrs.as_mut_ptr(),
            data64: ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let mut audio_out = clap_audio_buffer {
            data32: out_ptrs.as_mut_ptr(),
            data64: ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };

        let transport = clap_event_transport {
            header: clap_event_header {
                size: std::mem::size_of::<clap_event_transport>() as u32,
                time: 0,
                space_id: CLAP_CORE_EVENT_SPACE_ID,
                type_: clap_sys::events::CLAP_EVENT_TRANSPORT,
                flags: 0,
            },
            flags: CLAP_TRANSPORT_HAS_TEMPO,
            song_pos_beats: 0,
            song_pos_seconds: 0,
            tempo: 132.5,
            tempo_inc: 0.0,
            loop_start_beats: 0,
            loop_end_beats: 0,
            loop_start_seconds: 0,
            loop_end_seconds: 0,
            bar_start: 0,
            bar_number: 0,
            tsig_num: 4,
            tsig_denom: 4,
        };

        let mut in_ctx = InEventsCtx {
            events: vec![
                ClapInEventStorage {
                    note: clap_event_note {
                        header: clap_event_header {
                            size: std::mem::size_of::<clap_event_note>() as u32,
                            time: 0,
                            space_id: CLAP_CORE_EVENT_SPACE_ID,
                            type_: CLAP_EVENT_NOTE_ON,
                            flags: 0,
                        },
                        note_id: -1,
                        port_index: 0,
                        channel: 0,
                        key: 60,
                        velocity: 0.8,
                    },
                },
                ClapInEventStorage {
                    midi: clap_event_midi {
                        header: clap_event_header {
                            size: std::mem::size_of::<clap_event_midi>() as u32,
                            time: 10,
                            space_id: CLAP_CORE_EVENT_SPACE_ID,
                            type_: CLAP_EVENT_MIDI,
                            flags: 0,
                        },
                        port_index: 0,
                        data: [0xB0, 64, 127],
                    },
                },
                ClapInEventStorage {
                    midi: clap_event_midi {
                        header: clap_event_header {
                            size: std::mem::size_of::<clap_event_midi>() as u32,
                            time: 20,
                            space_id: CLAP_CORE_EVENT_SPACE_ID,
                            type_: CLAP_EVENT_MIDI,
                            flags: 0,
                        },
                        port_index: 0,
                        data: [0xE0, 0x00, 0x60], // Pitch bend up
                    },
                },
                ClapInEventStorage {
                    note: clap_event_note {
                        header: clap_event_header {
                            size: std::mem::size_of::<clap_event_note>() as u32,
                            time: 30,
                            space_id: CLAP_CORE_EVENT_SPACE_ID,
                            type_: CLAP_EVENT_NOTE_OFF,
                            flags: 0,
                        },
                        note_id: -1,
                        port_index: 0,
                        channel: 0,
                        key: 60,
                        velocity: 0.0,
                    },
                },
            ],
        };
        let mut out_ctx = OutEventsCtx {
            captured: Vec::new(),
            times: Vec::new(),
        };

        let in_list = clap_input_events {
            ctx: &mut in_ctx as *mut InEventsCtx as *mut c_void,
            size: Some(in_events_size),
            get: Some(in_events_get),
        };
        let out_list = clap_output_events {
            ctx: &mut out_ctx as *mut OutEventsCtx as *mut c_void,
            try_push: Some(out_events_try_push),
        };

        let proc_data = clap_process {
            steady_time: 0,
            frames_count: 64,
            transport: &transport,
            audio_inputs: &audio_in,
            audio_outputs: &mut audio_out,
            audio_inputs_count: 1,
            audio_outputs_count: 1,
            in_events: &in_list,
            out_events: &out_list,
        };

        let status = (plugin.process.unwrap())(plugin_ptr, &proc_data);
        assert_eq!(
            status, CLAP_PROCESS_CONTINUE,
            "DhwaniBridge CLAP must return CLAP_PROCESS_CONTINUE (KeepAlive) so REAPER never sleeps it on silence"
        );

        // Verify audio buffers completely untouched
        assert!(ch_l.iter().all(|&s| (s - 0.25).abs() < f32::EPSILON));
        assert!(ch_r.iter().all(|&s| (s + 0.5).abs() < f32::EPSILON));

        // Verify all incoming MIDI events passed through downstream unchanged
        assert_eq!(out_ctx.captured.len(), 4);
        assert!(matches!(
            out_ctx.captured[0],
            CapturedOutEvent::NoteOn { ch: 0, key: 60, vel } if (vel - 0.8).abs() < 1e-4
        ));
        assert!(matches!(
            out_ctx.captured[1],
            CapturedOutEvent::Midi([0xB0, 64, 127])
        ));
        assert!(matches!(
            out_ctx.captured[2],
            CapturedOutEvent::Midi([0xE0, 0x00, 0x60])
        ));
        assert!(matches!(
            out_ctx.captured[3],
            CapturedOutEvent::NoteOff { ch: 0, key: 60, vel } if vel.abs() < 1e-4
        ));

        // Verify WS client received NoteOn, CC64, PitchBend, NoteOff, and Tempo 132.5
        let ws_note_on = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
            v["type"] == "midi" && v["event"] == "note_on"
        });
        assert_eq!(ws_note_on["note"], 60);
        let ws_cc = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
            v["type"] == "midi" && v["event"] == "cc" && v["cc"] == 64
        });
        assert_eq!(ws_cc["value"], 127);
        let ws_pb = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
            v["type"] == "midi" && v["event"] == "pitch_bend"
        });
        assert!(ws_pb["value"].as_u64().unwrap() > 8192);
        let ws_bpm = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "bpm");
        assert!((ws_bpm["bpm"].as_f64().unwrap() - 132.5).abs() < 0.2);

        // Now inject NoteOn 67 from WS client AND pass a delayed incoming NoteOn 64 at sample 24
        // on completely silent audio buffers -> verify CLAP_PROCESS_CONTINUE AND monotonic timestamps!
        in_ch_l.fill(0.0);
        in_ch_r.fill(0.0);
        ch_l.fill(0.0);
        ch_r.fill(0.0);
        ws.send(Message::Text(
            r#"{"type":"note_on","channel":0,"note":67,"vel":115}"#.into(),
        ))
        .unwrap();
        std::thread::sleep(Duration::from_millis(25));

        in_ctx.events.clear();
        in_ctx.events.push(ClapInEventStorage {
            note: clap_event_note {
                header: clap_event_header {
                    size: std::mem::size_of::<clap_event_note>() as u32,
                    time: 24,
                    space_id: CLAP_CORE_EVENT_SPACE_ID,
                    type_: CLAP_EVENT_NOTE_ON,
                    flags: 0,
                },
                note_id: -1,
                port_index: 0,
                channel: 0,
                key: 64,
                velocity: 0.7,
            },
        });
        out_ctx.captured.clear();
        out_ctx.times.clear();
        let silent_status = (plugin.process.unwrap())(plugin_ptr, &proc_data);
        assert_eq!(silent_status, CLAP_PROCESS_CONTINUE);
        assert!(
            out_ctx
                .captured
                .iter()
                .any(|e| matches!(e, CapturedOutEvent::NoteOn { ch: 0, key: 67, .. })),
            "Expected injected NoteOn 67 in CLAP output events, got {:?}",
            out_ctx.captured
        );
        assert_eq!(
            out_ctx.times,
            vec![0, 24],
            "CLAP output events must be strictly sorted by sample timestamp (injected timing:0 before incoming timing:24)"
        );

        // Disconnect WS client while holding note 67 -> next process() must emit NoteOff 67 cleanup
        drop(ws);
        std::thread::sleep(Duration::from_millis(30));
        in_ctx.events.clear();
        out_ctx.captured.clear();
        out_ctx.times.clear();
        let cleanup_status = (plugin.process.unwrap())(plugin_ptr, &proc_data);
        assert_eq!(cleanup_status, CLAP_PROCESS_CONTINUE);
        assert!(
            out_ctx
                .captured
                .iter()
                .any(|e| matches!(e, CapturedOutEvent::NoteOff { ch: 0, key: 67, .. })),
            "Expected disconnect NoteOff 67 cleanup in CLAP output events, got {:?}",
            out_ctx.captured
        );

        // Verify 0-frame process() flush safety
        let zero_proc_data = clap_process {
            steady_time: 64,
            frames_count: 0,
            transport: &transport,
            audio_inputs: &audio_in,
            audio_outputs: &mut audio_out,
            audio_inputs_count: 1,
            audio_outputs_count: 1,
            in_events: &in_list,
            out_events: &out_list,
        };
        let zero_status = (plugin.process.unwrap())(plugin_ptr, &zero_proc_data);
        assert!(
            zero_status == CLAP_PROCESS_CONTINUE || zero_status == CLAP_PROCESS_CONTINUE_IF_NOT_QUIET
        );

        // Verify deactivate() synchronously releases expected_port and activate() rebinds cleanly
        (plugin.stop_processing.unwrap())(plugin_ptr);
        (plugin.deactivate.unwrap())(plugin_ptr);
        let rebound_mid = TcpListener::bind(("127.0.0.1", expected_port))
            .expect("expected_port must be released immediately on CLAP deactivate()");
        drop(rebound_mid);
        assert!(
            (plugin.activate.unwrap())(plugin_ptr, 48000.0, 64, 512),
            "plugin.activate after deactivate failed"
        );
        let (ws_rebind, _) = connect(&ws_url)
            .expect("CLAP reactivate must rebind expected_port cleanly");
        drop(ws_rebind);

        (plugin.deactivate.unwrap())(plugin_ptr);
        (plugin.destroy.unwrap())(plugin_ptr);
        (entry.deinit.unwrap())();

        // Verify expected_port was cleanly released after plugin destroy
        let rebound = TcpListener::bind(("127.0.0.1", expected_port))
            .expect("expected_port should be free after plugin destroy");
        drop(rebound);
    }
}

#[test]
fn saturated_channel_disconnect_still_sets_all_notes_off_fallback() {
    let port = free_port();
    let shared = Arc::new(BridgeSharedState::new());
    let (_to_ws_tx, to_ws_rx) = bounded::<BridgeMidiEvent>(16);
    // Tiny capacity=1 channel filled ahead of disconnect to simulate audio-thread backlog
    let (from_ws_tx, from_ws_rx) = bounded::<InjectedMidiEvent>(1);
    from_ws_tx
        .send(InjectedMidiEvent::NoteOn {
            channel: 0,
            note: 60,
            velocity: 100,
        })
        .unwrap();

    let _srv = BridgeServer::start_with_ports(&[port], Arc::clone(&shared), to_ws_rx, from_ws_tx)
        .expect("start bridge server");
    let (mut ws, _) = connect(&format!("ws://127.0.0.1:{port}")).expect("connect WS");
    let _ = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "hello");

    assert!(!shared.pending_all_notes_off.load(Ordering::Acquire));
    drop(ws);

    let deadline = Instant::now() + Duration::from_secs(2);
    while Instant::now() < deadline {
        if shared.pending_all_notes_off.load(Ordering::Acquire) {
            break;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    assert!(
        shared.pending_all_notes_off.load(Ordering::Acquire),
        "Expected pending_all_notes_off fallback flag when from_ws_tx is saturated"
    );
    drop(from_ws_rx);
}

#[VST3(implements(IEventList))]
struct TestVst3EventList {
    events: RefCell<Vec<Event>>,
}

impl TestVst3EventList {
    fn new(events: Vec<Event>) -> Box<Self> {
        Self::allocate(RefCell::new(events))
    }
}

impl IEventList for TestVst3EventList {
    unsafe fn get_event_count(&self) -> i32 {
        self.events.borrow().len() as i32
    }

    unsafe fn get_event(&self, index: i32, e: *mut Event) -> tresult {
        let borrow = self.events.borrow();
        if index < 0 || (index as usize) >= borrow.len() || e.is_null() {
            return vst3_sys::base::kInvalidArgument;
        }
        *e = borrow[index as usize];
        kResultOk
    }

    unsafe fn add_event(&self, e: *mut Event) -> tresult {
        if e.is_null() {
            return vst3_sys::base::kInvalidArgument;
        }
        self.events.borrow_mut().push(*e);
        kResultOk
    }
}

#[VST3(implements(IHostApplication))]
struct TestVst3HostApp {}

impl TestVst3HostApp {
    fn new() -> Box<Self> {
        Self::allocate()
    }
}

impl IHostApplication for TestVst3HostApp {
    unsafe fn get_name(&self, name: *mut u16) -> tresult {
        if !name.is_null() {
            let s = "DhwaniVst3Host";
            for (i, ch) in s.encode_utf16().enumerate() {
                *name.add(i) = ch;
            }
            *name.add(s.len()) = 0;
        }
        kResultOk
    }

    unsafe fn create_instance(
        &self,
        _cid: *const IID,
        _iid: *const IID,
        obj: *mut *mut c_void,
    ) -> tresult {
        if !obj.is_null() {
            *obj = ptr::null_mut();
        }
        vst3_sys::base::kNotImplemented
    }
}

#[test]
fn compiled_vst3_binary_loads_processes_and_streams_e2e() {
    let _guard = PLUGIN_PORT_LOCK.lock().unwrap();
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let vst3_path =
        manifest_dir.join("target/bundled/DhwaniBridge.vst3/Contents/x86_64-linux/DhwaniBridge.so");
    assert!(vst3_path.exists(), "Missing VST3 binary at {}", vst3_path.display());

    unsafe {
        let vst3_lib = Library::new(&vst3_path).expect("dlopen DhwaniBridge.so");
        let get_factory: Symbol<unsafe extern "C" fn() -> *mut c_void> = vst3_lib
            .get(b"GetPluginFactory\0")
            .expect("GetPluginFactory symbol");
        let factory_raw = get_factory();
        assert!(!factory_raw.is_null());
        let factory = VstPtr::<dyn IPluginFactory>::owned(factory_raw as *mut _)
            .expect("valid IPluginFactory");

        let mut info: vst3_sys::base::PClassInfo = std::mem::zeroed();
        assert_eq!(factory.get_class_info(0, &mut info), kResultOk);

        let mut comp_raw: *mut c_void = ptr::null_mut();
        assert_eq!(
            factory.create_instance(&info.cid, &<dyn IComponent>::IID, &mut comp_raw),
            kResultOk
        );
        let comp = VstPtr::<dyn IComponent>::owned(comp_raw as *mut _).expect("IComponent");

        let host_box = TestVst3HostApp::new();
        let host_unknown =
            VstPtr::<dyn IUnknown>::owned(Box::into_raw(host_box) as *mut _)
                .unwrap();
        let host_app = host_unknown.cast::<dyn IHostApplication>().unwrap();
        assert_eq!(comp.initialize(host_app.as_ptr() as *mut c_void), kResultOk);

        // Verify audio + event buses
        assert_eq!(
            comp.get_bus_count(MediaTypes::kAudio as i32, BusDirections::kInput as i32),
            1
        );
        assert_eq!(
            comp.get_bus_count(MediaTypes::kAudio as i32, BusDirections::kOutput as i32),
            1
        );
        assert_eq!(
            comp.get_bus_count(MediaTypes::kEvent as i32, BusDirections::kInput as i32),
            1
        );
        assert_eq!(
            comp.get_bus_count(MediaTypes::kEvent as i32, BusDirections::kOutput as i32),
            1
        );
        assert_eq!(
            comp.activate_bus(MediaTypes::kAudio as i32, BusDirections::kInput as i32, 0, 1 as TBool),
            kResultOk
        );
        assert_eq!(
            comp.activate_bus(MediaTypes::kAudio as i32, BusDirections::kOutput as i32, 0, 1 as TBool),
            kResultOk
        );
        assert_eq!(
            comp.activate_bus(MediaTypes::kEvent as i32, BusDirections::kInput as i32, 0, 1 as TBool),
            kResultOk
        );
        assert_eq!(
            comp.activate_bus(MediaTypes::kEvent as i32, BusDirections::kOutput as i32, 0, 1 as TBool),
            kResultOk
        );

        let processor = comp.cast::<dyn IAudioProcessor>().expect("IAudioProcessor");
        let setup = ProcessSetup {
            process_mode: ProcessModes::kRealtime as i32,
            symbolic_sample_size: SymbolicSampleSizes::kSample32 as i32,
            max_samples_per_block: 64,
            sample_rate: 48000.0,
        };
        let expected_port = first_free_default_port();
        assert_eq!(processor.setup_processing(&setup), kResultOk);
        assert_eq!(comp.set_active(1 as TBool), kResultOk);
        assert_eq!(processor.set_processing(1 as TBool), kResultOk);

        // Verify IEditController & IPlugView ("editor") creation + dimensions
        if let Some(ctrl) = comp.cast::<dyn IEditController>() {
            let editor_name = std::ffi::CString::new("editor").unwrap();
            let view_raw = ctrl.create_view(editor_name.as_ptr());
            if !view_raw.is_null() {
                let view = VstPtr::<dyn IPlugView>::owned(view_raw as *mut _).unwrap();
                let mut rect = ViewRect::default();
                assert_eq!(view.get_size(&mut rect), kResultOk);
                assert_eq!(rect.right - rect.left, 370);
                assert_eq!(rect.bottom - rect.top, 292);
            }
        }

        // Connect WebSocket client to VST3's server port
        let ws_url = format!("ws://127.0.0.1:{expected_port}");
        let (mut ws, _) = connect(&ws_url).expect("connect to VST3 WS server");
        if let tungstenite::stream::MaybeTlsStream::Plain(s) = ws.get_mut() {
            let _ = s.set_read_timeout(Some(Duration::from_millis(50)));
        }
        let hello = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "hello");
        assert_eq!(hello["name"], "Dhwani Bridge");

        // Prepare separate stereo audio input/output buffers + NoteOn/NoteOff input events + tempo 144.0
        let mut in_ch_l = vec![0.125_f32; 64];
        let mut in_ch_r = vec![-0.375_f32; 64];
        let mut ch_l = vec![0.0_f32; 64];
        let mut ch_r = vec![0.0_f32; 64];
        let mut in_ptrs = [in_ch_l.as_mut_ptr() as *mut c_void, in_ch_r.as_mut_ptr() as *mut c_void];
        let mut out_ptrs = [ch_l.as_mut_ptr() as *mut c_void, ch_r.as_mut_ptr() as *mut c_void];
        let mut in_bus = AudioBusBuffers {
            num_channels: 2,
            silence_flags: 0,
            buffers: in_ptrs.as_mut_ptr(),
        };
        let mut out_bus = AudioBusBuffers {
            num_channels: 2,
            silence_flags: 0,
            buffers: out_ptrs.as_mut_ptr(),
        };

        let in_events_box = TestVst3EventList::new(vec![
            Event {
                bus_index: 0,
                sample_offset: 0,
                ppq_position: 0.0,
                flags: 0,
                type_: EventTypes::kNoteOnEvent as u16,
                event: EventData {
                    note_on: NoteOnEvent {
                        channel: 0,
                        pitch: 62,
                        tuning: 0.0,
                        velocity: 0.75,
                        length: 0,
                        note_id: -1,
                    },
                },
            },
            Event {
                bus_index: 0,
                sample_offset: 16,
                ppq_position: 0.0,
                flags: 0,
                type_: EventTypes::kNoteOffEvent as u16,
                event: EventData {
                    note_off: NoteOffEvent {
                        channel: 0,
                        pitch: 62,
                        velocity: 0.0,
                        note_id: -1,
                        tuning: 0.0,
                    },
                },
            },
        ]);
        let in_events_raw = Box::into_raw(in_events_box);
        let in_events_ptr = VstPtr::<dyn IUnknown>::owned(in_events_raw as *mut _)
            .unwrap()
            .cast::<dyn IEventList>()
            .unwrap();

        let out_events_box = TestVst3EventList::new(Vec::new());
        let out_events_raw = Box::into_raw(out_events_box);
        let out_events_ptr =
            VstPtr::<dyn IUnknown>::owned(out_events_raw as *mut _)
                .unwrap()
                .cast::<dyn IEventList>()
                .unwrap();

        let mut pctx = ProcessContext {
            state: 1 << 10, // kTempoValid
            sample_rate: 48000.0,
            tempo: 144.0,
            ..Default::default()
        };

        let mut pdata = ProcessData {
            process_mode: ProcessModes::kRealtime as i32,
            symbolic_sample_size: SymbolicSampleSizes::kSample32 as i32,
            num_samples: 64,
            num_inputs: 1,
            num_outputs: 1,
            inputs: &mut in_bus,
            outputs: &mut out_bus,
            input_param_changes: std::mem::zeroed(),
            output_param_changes: std::mem::zeroed(),
            input_events: std::mem::transmute::<*mut *mut _, StaticVstPtr<dyn IEventList>>(
                in_events_ptr.as_ptr(),
            ),
            output_events: std::mem::transmute::<*mut *mut _, StaticVstPtr<dyn IEventList>>(
                out_events_ptr.as_ptr(),
            ),
            context: &mut pctx,
        };

        assert_eq!(processor.process(&mut pdata), kResultOk);
        assert_eq!(
            processor.get_tail_samples(),
            u32::MAX,
            "DhwaniBridge VST3 must report kInfiniteTail (KeepAlive) so REAPER never auto-bypasses it on silence"
        );
        assert!(ch_l.iter().all(|&s| (s - 0.125).abs() < f32::EPSILON));
        assert!(ch_r.iter().all(|&s| (s + 0.375).abs() < f32::EPSILON));
        assert_eq!(out_events_ptr.get_event_count(), 2);

        let ws_on = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
            v["type"] == "midi" && v["event"] == "note_on" && v["note"] == 62
        });
        assert!(ws_on["vel"].as_u64().unwrap() > 0);
        let ws_off = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| {
            v["type"] == "midi" && v["event"] == "note_off" && v["note"] == 62
        });
        assert_eq!(ws_off["note"], 62);
        let ws_bpm = read_ws_json_until(&mut ws, Duration::from_secs(2), |v| v["type"] == "bpm");
        assert!((ws_bpm["bpm"].as_f64().unwrap() - 144.0).abs() < 0.2);

        // Client -> VST3 MIDI note injection on completely silent buffers
        in_ch_l.fill(0.0);
        in_ch_r.fill(0.0);
        ch_l.fill(0.0);
        ch_r.fill(0.0);
        ws.send(Message::Text(
            r#"{"type":"note_on","channel":0,"note":69,"vel":110}"#.into(),
        ))
        .unwrap();
        std::thread::sleep(Duration::from_millis(25));

        (*in_events_raw).events.borrow_mut().clear();
        (*out_events_raw).events.borrow_mut().clear();
        assert_eq!(processor.process(&mut pdata), kResultOk);
        assert_eq!(processor.get_tail_samples(), u32::MAX);
        let out_borrowed = (*out_events_raw).events.borrow();
        assert!(
            out_borrowed.iter().any(|ev| {
                ev.type_ == EventTypes::kNoteOnEvent as u16 && ev.event.note_on.pitch == 69
            }),
            "Expected injected NoteOn 69 in VST3 output_events"
        );
        drop(out_borrowed);

        // Disconnect WS while note 69 is held -> VST3 must emit NoteOff 69 + CC64=0 + CC123=0 cleanup
        drop(ws);
        std::thread::sleep(Duration::from_millis(30));
        (*out_events_raw).events.borrow_mut().clear();
        assert_eq!(processor.process(&mut pdata), kResultOk);
        let cleanup_borrowed = (*out_events_raw).events.borrow();
        assert!(
            cleanup_borrowed.iter().any(|ev| {
                ev.type_ == EventTypes::kNoteOffEvent as u16 && ev.event.note_off.pitch == 69
            }),
            "Expected disconnect NoteOff 69 cleanup in VST3 output_events"
        );
        assert!(
            cleanup_borrowed.iter().any(|ev| {
                ev.type_ == EventTypes::kLegacyMIDICCOutEvent as u16
                    && ev.event.legacy_midi_cc_out.control_number == 123
            }),
            "Expected CC123 All Notes Off cleanup in VST3 output_events"
        );
        drop(cleanup_borrowed);

        drop(in_events_ptr);
        drop(out_events_ptr);
        assert_eq!(processor.set_processing(0 as TBool), kResultOk);
        assert_eq!(comp.set_active(0 as TBool), kResultOk);
        let rebound_mid = TcpListener::bind(("127.0.0.1", expected_port))
            .expect("expected_port must be released immediately on VST3 set_active(0)");
        drop(rebound_mid);
        assert_eq!(comp.set_active(1 as TBool), kResultOk);
        let (ws_rebind, _) = connect(&ws_url)
            .expect("VST3 set_active(1) must rebind expected_port cleanly");
        drop(ws_rebind);
        assert_eq!(comp.set_active(0 as TBool), kResultOk);
        assert_eq!(comp.terminate(), kResultOk);
        drop(processor);
        drop(comp);
        drop(factory);

        let rebound = TcpListener::bind(("127.0.0.1", expected_port))
            .expect("expected_port should be free after VST3 terminate");
        drop(rebound);
    }
}

#[test]
fn clap_gui_creates_and_destroys_x11_editor_on_display() {
    let _guard = PLUGIN_PORT_LOCK.lock().unwrap();
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let clap_path = manifest_dir.join("target/bundled/DhwaniBridge.clap");
    assert!(clap_path.exists());

    unsafe {
        let clap_lib = Library::new(&clap_path).expect("dlopen DhwaniBridge.clap");
        let entry_sym: Symbol<*const clap_plugin_entry> =
            clap_lib.get(b"clap_entry\0").expect("clap_entry");
        let entry = &**entry_sym;
        let path_c = std::ffi::CString::new(clap_path.to_string_lossy().as_bytes()).unwrap();
        assert!((entry.init.unwrap())(path_c.as_ptr()));
        let factory_ptr = (entry.get_factory.unwrap())(CLAP_PLUGIN_FACTORY_ID.as_ptr())
            as *const clap_plugin_factory;
        let factory = &*factory_ptr;
        let desc = &*(factory.get_plugin_descriptor.unwrap())(factory_ptr, 0);

        let host_name = std::ffi::CString::new("DhwaniGuiTest").unwrap();
        let host_vendor = std::ffi::CString::new("Dhwani").unwrap();
        let host_url = std::ffi::CString::new("https://raj4navneet.github.io/dhwani/").unwrap();
        let host_ver = std::ffi::CString::new("0.1.0").unwrap();
        let host = clap_host {
            clap_version: CLAP_VERSION,
            host_data: ptr::null_mut(),
            name: host_name.as_ptr(),
            vendor: host_vendor.as_ptr(),
            url: host_url.as_ptr(),
            version: host_ver.as_ptr(),
            get_extension: Some(host_get_extension),
            request_restart: Some(host_noop),
            request_process: Some(host_noop),
            request_callback: Some(host_noop),
        };

        let plugin_ptr = (factory.create_plugin.unwrap())(factory_ptr, &host, desc.id);
        let plugin = &*plugin_ptr;
        assert!((plugin.init.unwrap())(plugin_ptr));
        assert!((plugin.activate.unwrap())(plugin_ptr, 48000.0, 64, 512));

        let gui_ptr = (plugin.get_extension.unwrap())(plugin_ptr, CLAP_EXT_GUI.as_ptr())
            as *const clap_plugin_gui;
        assert!(!gui_ptr.is_null(), "CLAP_EXT_GUI must be exposed");
        let gui = &*gui_ptr;

        assert!((gui.is_api_supported.unwrap())(
            plugin_ptr,
            CLAP_WINDOW_API_X11.as_ptr(),
            false
        ));
        assert!((gui.create.unwrap())(
            plugin_ptr,
            CLAP_WINDOW_API_X11.as_ptr(),
            false
        ));
        let mut w = 0u32;
        let mut h = 0u32;
        assert!((gui.get_size.unwrap())(plugin_ptr, &mut w, &mut h));
        assert_eq!((w, h), (370, 292));
        let _ = (gui.set_scale.unwrap())(plugin_ptr, 1.0);

        // If DISPLAY is available, attach to an unmapped X11 parent window to exercise baseview/egui/GLX
        if std::env::var_os("DISPLAY").is_some() {
            if let Ok(x11_lib) = Library::new("libX11.so.6") {
                let x_open: Symbol<unsafe extern "C" fn(*const c_char) -> *mut c_void> =
                    x11_lib.get(b"XOpenDisplay\0").unwrap();
                let x_default_root: Symbol<unsafe extern "C" fn(*mut c_void) -> c_ulong> =
                    x11_lib.get(b"XDefaultRootWindow\0").unwrap();
                let x_create_simple: Symbol<
                    unsafe extern "C" fn(
                        *mut c_void,
                        c_ulong,
                        i32,
                        i32,
                        u32,
                        u32,
                        u32,
                        c_ulong,
                        c_ulong,
                    ) -> c_ulong,
                > = x11_lib.get(b"XCreateSimpleWindow\0").unwrap();
                let x_flush: Symbol<unsafe extern "C" fn(*mut c_void) -> i32> =
                    x11_lib.get(b"XFlush\0").unwrap();
                let x_destroy_win: Symbol<unsafe extern "C" fn(*mut c_void, c_ulong) -> i32> =
                    x11_lib.get(b"XDestroyWindow\0").unwrap();
                let x_close: Symbol<unsafe extern "C" fn(*mut c_void) -> i32> =
                    x11_lib.get(b"XCloseDisplay\0").unwrap();

                let dpy = x_open(ptr::null());
                if !dpy.is_null() {
                    let root = x_default_root(dpy);
                    let win = x_create_simple(dpy, root, 0, 0, w, h, 0, 0, 0);
                    x_flush(dpy);
                    let cw = clap_window {
                        api: CLAP_WINDOW_API_X11.as_ptr(),
                        specific: clap_window_handle { x11: win },
                    };
                    assert!(
                        (gui.set_parent.unwrap())(plugin_ptr, &cw),
                        "clap_gui.set_parent failed on X11"
                    );
                    let _ = (gui.show.unwrap())(plugin_ptr);
                    std::thread::sleep(Duration::from_millis(80));
                    let _ = (gui.hide.unwrap())(plugin_ptr);
                    (gui.destroy.unwrap())(plugin_ptr);
                    x_destroy_win(dpy, win);
                    x_close(dpy);
                } else {
                    (gui.destroy.unwrap())(plugin_ptr);
                }
            } else {
                (gui.destroy.unwrap())(plugin_ptr);
            }
        } else {
            (gui.destroy.unwrap())(plugin_ptr);
        }

        (plugin.deactivate.unwrap())(plugin_ptr);
        (plugin.destroy.unwrap())(plugin_ptr);
        (entry.deinit.unwrap())();
    }
}

fn find_in_path(bin: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&paths) {
        let p = dir.join(bin);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

#[test]
fn compiled_clap_live_chrome_browser_e2e() {
    let Some(_node) = find_in_path("node") else {
        eprintln!("Skipping Chrome E2E test: node not found in PATH");
        return;
    };
    let Some(chrome_bin) = find_in_path("google-chrome").or_else(|| find_in_path("google-chrome-stable")) else {
        eprintln!("Skipping Chrome E2E test: google-chrome not found in PATH");
        return;
    };

    let _guard = PLUGIN_PORT_LOCK.lock().unwrap();
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let clap_path = manifest_dir.join("target/bundled/DhwaniBridge.clap");
    let script_path = manifest_dir.join("../tests/chrome_e2e.mjs");
    assert!(clap_path.exists());
    assert!(script_path.exists());

    unsafe {
        let clap_lib = Library::new(&clap_lib_path(&clap_path)).expect("dlopen DhwaniBridge.clap");
        let entry_sym: Symbol<*const clap_plugin_entry> =
            clap_lib.get(b"clap_entry\0").expect("clap_entry");
        let entry = &**entry_sym;
        let path_c = std::ffi::CString::new(clap_path.to_string_lossy().as_bytes()).unwrap();
        assert!((entry.init.unwrap())(path_c.as_ptr()));
        let factory_ptr = (entry.get_factory.unwrap())(CLAP_PLUGIN_FACTORY_ID.as_ptr())
            as *const clap_plugin_factory;
        let factory = &*factory_ptr;
        let desc = &*(factory.get_plugin_descriptor.unwrap())(factory_ptr, 0);

        let host_name = std::ffi::CString::new("DhwaniChromeE2E").unwrap();
        let host_vendor = std::ffi::CString::new("Dhwani").unwrap();
        let host_url = std::ffi::CString::new("https://raj4navneet.github.io/dhwani/").unwrap();
        let host_ver = std::ffi::CString::new("0.1.0").unwrap();
        let host = clap_host {
            clap_version: CLAP_VERSION,
            host_data: ptr::null_mut(),
            name: host_name.as_ptr(),
            vendor: host_vendor.as_ptr(),
            url: host_url.as_ptr(),
            version: host_ver.as_ptr(),
            get_extension: Some(host_get_extension),
            request_restart: Some(host_noop),
            request_process: Some(host_noop),
            request_callback: Some(host_noop),
        };

        let expected_port = first_free_default_port();
        let plugin_ptr = (factory.create_plugin.unwrap())(factory_ptr, &host, desc.id);
        let plugin = &*plugin_ptr;
        assert!((plugin.init.unwrap())(plugin_ptr));
        assert!((plugin.activate.unwrap())(plugin_ptr, 48000.0, 64, 512));
        assert!((plugin.start_processing.unwrap())(plugin_ptr));

        let mut child = std::process::Command::new("node")
            .arg(&script_path)
            .env("CHROME_BIN", chrome_bin)
            .env("BRIDGE_PORT", expected_port.to_string())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::inherit())
            .spawn()
            .expect("spawn chrome_e2e.mjs");

        use std::io::{BufRead, BufReader, Write};
        let mut stdout_reader = BufReader::new(child.stdout.take().unwrap());
        let mut stdin_writer = child.stdin.take().unwrap();

        let mut line = String::new();
        stdout_reader.read_line(&mut line).expect("read KEY_PRESSED");
        assert_eq!(line.trim(), "KEY_PRESSED");

        let mut ch_l = vec![0.0_f32; 64];
        let mut ch_r = vec![0.0_f32; 64];
        let mut in_ptrs = [ch_l.as_mut_ptr(), ch_r.as_mut_ptr()];
        let mut out_ptrs = [ch_l.as_mut_ptr(), ch_r.as_mut_ptr()];
        let audio_in = clap_audio_buffer {
            data32: in_ptrs.as_mut_ptr(),
            data64: ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let mut audio_out = clap_audio_buffer {
            data32: out_ptrs.as_mut_ptr(),
            data64: ptr::null_mut(),
            channel_count: 2,
            latency: 0,
            constant_mask: 0,
        };
        let transport = clap_event_transport {
            header: clap_event_header {
                size: std::mem::size_of::<clap_event_transport>() as u32,
                time: 0,
                space_id: CLAP_CORE_EVENT_SPACE_ID,
                type_: clap_sys::events::CLAP_EVENT_TRANSPORT,
                flags: 0,
            },
            flags: CLAP_TRANSPORT_HAS_TEMPO,
            song_pos_beats: 0,
            song_pos_seconds: 0,
            tempo: 136.0,
            tempo_inc: 0.0,
            loop_start_beats: 0,
            loop_end_beats: 0,
            loop_start_seconds: 0,
            loop_end_seconds: 0,
            bar_start: 0,
            bar_number: 0,
            tsig_num: 4,
            tsig_denom: 4,
        };

        let mut in_ctx = InEventsCtx { events: Vec::new() };
        let mut out_ctx = OutEventsCtx {
            captured: Vec::new(),
            times: Vec::new(),
        };
        let in_list = clap_input_events {
            ctx: &mut in_ctx as *mut InEventsCtx as *mut c_void,
            size: Some(in_events_size),
            get: Some(in_events_get),
        };
        let out_list = clap_output_events {
            ctx: &mut out_ctx as *mut OutEventsCtx as *mut c_void,
            try_push: Some(out_events_try_push),
        };
        let proc_data = clap_process {
            steady_time: 0,
            frames_count: 64,
            transport: &transport,
            audio_inputs: &audio_in,
            audio_outputs: &mut audio_out,
            audio_inputs_count: 1,
            audio_outputs_count: 1,
            in_events: &in_list,
            out_events: &out_list,
        };

        // Give bridge server 15ms to queue Chrome's injected NoteOn 60, then process()
        std::thread::sleep(Duration::from_millis(20));
        (plugin.process.unwrap())(plugin_ptr, &proc_data);
        assert!(
            out_ctx
                .captured
                .iter()
                .any(|e| matches!(e, CapturedOutEvent::NoteOn { ch: 0, key: 60, .. })),
            "Expected NoteOn 60 from live Chrome virtual key in CLAP out_events, got {:?}",
            out_ctx.captured
        );

        // Now send REAPER NoteOn 64 + BPM 136 to live Chrome
        out_ctx.captured.clear();
        in_ctx.events.push(ClapInEventStorage {
            note: clap_event_note {
                header: clap_event_header {
                    size: std::mem::size_of::<clap_event_note>() as u32,
                    time: 0,
                    space_id: CLAP_CORE_EVENT_SPACE_ID,
                    type_: CLAP_EVENT_NOTE_ON,
                    flags: 0,
                },
                note_id: -1,
                port_index: 0,
                channel: 0,
                key: 64,
                velocity: 0.8,
            },
        });
        (plugin.process.unwrap())(plugin_ptr, &proc_data);
        in_ctx.events.clear();
        stdin_writer.write_all(b"MIDI_SENT\n").unwrap();
        stdin_writer.flush().unwrap();

        line.clear();
        stdout_reader.read_line(&mut line).expect("read CHROME_E2E_OK");
        assert_eq!(line.trim(), "CHROME_E2E_OK");
        let status = child.wait().expect("wait chrome_e2e.mjs");
        assert!(status.success(), "chrome_e2e.mjs exited with {status}");

        // Verify Chrome disconnect released held NoteOn 60 cleanly in REAPER
        std::thread::sleep(Duration::from_millis(40));
        out_ctx.captured.clear();
        (plugin.process.unwrap())(plugin_ptr, &proc_data);
        assert!(
            out_ctx
                .captured
                .iter()
                .any(|e| matches!(e, CapturedOutEvent::NoteOff { ch: 0, key: 60, .. })),
            "Expected NoteOff 60 cleanup after Chrome disconnected, got {:?}",
            out_ctx.captured
        );

        (plugin.stop_processing.unwrap())(plugin_ptr);
        (plugin.deactivate.unwrap())(plugin_ptr);
        (plugin.destroy.unwrap())(plugin_ptr);
        (entry.deinit.unwrap())();
    }

    let rebound = TcpListener::bind("127.0.0.1:21549")
        .expect("port 21549 should be free after Chrome E2E test");
    drop(rebound);
}

fn clap_lib_path(p: &PathBuf) -> &PathBuf {
    p
}


