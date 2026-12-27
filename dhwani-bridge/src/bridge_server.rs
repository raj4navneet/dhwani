use std::io::ErrorKind;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU32, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use crossbeam_channel::{Receiver, Sender};
use socket2::{Domain, Protocol, Socket, Type};
use tungstenite::handshake::HandshakeError;
use tungstenite::{accept, Error as WsError, Message, WebSocket};

use crate::protocol::{
    parse_client_message, serialize_midi_event, BridgeMidiEvent, ClientAction, InjectedMidiEvent,
    ServerMessage, DEFAULT_BRIDGE_PORTS,
};

pub struct BridgeSharedState {
    pub host_bpm_x100: AtomicU32,
    pub bpm_sync_enabled: AtomicBool,
    pub midi_passthrough_enabled: AtomicBool,
    pub connected_clients: AtomicUsize,
    pub bound_port: AtomicU16,
    /// Packed last MIDI note info: high bit = valid, bits 0..7 = note, bits 8..15 = velocity, bits 16..19 = channel
    pub last_note_packed: AtomicU32,
    pub malformed_msg_count: AtomicU32,
    pub rx_from_reaper_count: AtomicU32,
    pub ws_rx_count: AtomicU32,
    pub tx_to_reaper_count: AtomicU32,
    pub pending_all_notes_off: AtomicBool,
    pub pending_test_note: AtomicBool,
}

impl BridgeSharedState {
    pub fn new() -> Self {
        Self {
            host_bpm_x100: AtomicU32::new(12000),
            bpm_sync_enabled: AtomicBool::new(true),
            midi_passthrough_enabled: AtomicBool::new(true),
            connected_clients: AtomicUsize::new(0),
            bound_port: AtomicU16::new(0),
            last_note_packed: AtomicU32::new(0),
            malformed_msg_count: AtomicU32::new(0),
            rx_from_reaper_count: AtomicU32::new(0),
            ws_rx_count: AtomicU32::new(0),
            tx_to_reaper_count: AtomicU32::new(0),
            pending_all_notes_off: AtomicBool::new(false),
            pending_test_note: AtomicBool::new(false),
        }
    }

    pub fn set_bpm(&self, bpm: f32) {
        if bpm.is_finite() && bpm > 0.0 {
            let clamped = bpm.clamp(20.0, 400.0);
            self.host_bpm_x100
                .store((clamped * 100.0).round() as u32, Ordering::Relaxed);
        }
    }

    pub fn bpm(&self) -> f32 {
        self.host_bpm_x100.load(Ordering::Relaxed) as f32 / 100.0
    }

    pub fn record_last_note(&self, channel: u8, note: u8, velocity: u8) {
        let packed = (1u32 << 31)
            | ((u32::from(channel & 0x0F)) << 16)
            | ((u32::from(velocity & 0x7F)) << 8)
            | u32::from(note & 0x7F);
        self.last_note_packed.store(packed, Ordering::Relaxed);
    }

    pub fn last_note(&self) -> Option<(u8, u8, u8)> {
        let packed = self.last_note_packed.load(Ordering::Relaxed);
        if (packed & (1u32 << 31)) == 0 {
            None
        } else {
            let note = (packed & 0x7F) as u8;
            let vel = ((packed >> 8) & 0x7F) as u8;
            let ch = ((packed >> 16) & 0x0F) as u8;
            Some((ch, note, vel))
        }
    }
}

impl Default for BridgeSharedState {
    fn default() -> Self {
        Self::new()
    }
}

pub struct BridgeServer {
    shutdown: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
    shared: Arc<BridgeSharedState>,
}

impl BridgeServer {
    pub fn start_default(
        shared: Arc<BridgeSharedState>,
        to_ws_rx: Receiver<BridgeMidiEvent>,
        from_ws_tx: Sender<InjectedMidiEvent>,
    ) -> Result<Self, std::io::Error> {
        Self::start_with_ports(DEFAULT_BRIDGE_PORTS, shared, to_ws_rx, from_ws_tx)
    }

    pub fn start_with_ports(
        ports: &[u16],
        shared: Arc<BridgeSharedState>,
        to_ws_rx: Receiver<BridgeMidiEvent>,
        from_ws_tx: Sender<InjectedMidiEvent>,
    ) -> Result<Self, std::io::Error> {
        let (listener, actual_port) = bind_first_available(ports)?;
        listener.set_nonblocking(true)?;
        shared.bound_port.store(actual_port, Ordering::Relaxed);
        debug_log(&format!("bound port {actual_port}"));

        let shutdown = Arc::new(AtomicBool::new(false));
        let shutdown_flag = Arc::clone(&shutdown);
        let shared_clone = Arc::clone(&shared);

        let handle = thread::Builder::new()
            .name(format!("dhwani-ws-{}", actual_port))
            .spawn(move || {
                run_server_loop(
                    listener,
                    actual_port,
                    shutdown_flag,
                    shared_clone,
                    to_ws_rx,
                    from_ws_tx,
                );
            })?;

        Ok(Self {
            shutdown,
            handle: Some(handle),
            shared,
        })
    }

    pub fn bound_port(&self) -> u16 {
        self.shared.bound_port.load(Ordering::Relaxed)
    }
}

impl Drop for BridgeServer {
    fn drop(&mut self) {
        debug_log(&format!("dropping server on port {}", self.shared.bound_port.load(Ordering::Relaxed)));
        self.shutdown.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
        self.shared.bound_port.store(0, Ordering::Relaxed);
        self.shared.connected_clients.store(0, Ordering::Relaxed);
    }
}

fn bind_first_available(ports: &[u16]) -> Result<(TcpListener, u16), std::io::Error> {
    let mut last_err = std::io::Error::new(ErrorKind::AddrNotAvailable, "No ports provided");
    for &port in ports {
        let socket = Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP))?;
        let _ = socket.set_reuse_address(true);
        let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
        match socket.bind(&addr.into()) {
            Ok(()) => {
                socket.listen(16)?;
                let std_listener: TcpListener = socket.into();
                let local_port = std_listener.local_addr()?.port();
                return Ok((std_listener, local_port));
            }
            Err(e) => {
                last_err = e;
            }
        }
    }
    Err(last_err)
}

fn debug_log(msg: &str) {
    if std::env::var_os("DHWANI_BRIDGE_DEBUG").is_some() {
        eprintln!("[dhwani-bridge] {msg}");
    }
}

fn accept_ws_client(stream: TcpStream) -> Option<WebSocket<TcpStream>> {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));

    let mut res = accept(stream);
    for attempt in 0..8 {
        match res {
            Ok(ws) => {
                let _ = ws.get_ref().set_nonblocking(true);
                let _ = ws.get_ref().set_read_timeout(None);
                let _ = ws.get_ref().set_write_timeout(None);
                return Some(ws);
            }
            Err(HandshakeError::Interrupted(mid)) => {
                debug_log(&format!("handshake interrupted (attempt {attempt})"));
                thread::sleep(Duration::from_millis(2));
                res = mid.handshake();
            }
            Err(e) => {
                debug_log(&format!("accept_ws_client failed: {e:?}"));
                return None;
            }
        }
    }
    debug_log("accept_ws_client exhausted Interrupted retries");
    None
}

fn run_server_loop(
    listener: TcpListener,
    port: u16,
    shutdown: Arc<AtomicBool>,
    shared: Arc<BridgeSharedState>,
    to_ws_rx: Receiver<BridgeMidiEvent>,
    from_ws_tx: Sender<InjectedMidiEvent>,
) {
    const MAX_WS_CLIENTS: usize = 16;
    let mut clients: Vec<WebSocket<TcpStream>> = Vec::new();
    let mut last_bpm_x100 = shared.host_bpm_x100.load(Ordering::Relaxed);
    let mut last_bpm_sync = shared.bpm_sync_enabled.load(Ordering::Relaxed);
    let mut last_passthrough = shared.midi_passthrough_enabled.load(Ordering::Relaxed);

    while !shutdown.load(Ordering::Relaxed) {
        // 1. Accept any incoming TCP connections (non-blocking)
        loop {
            match listener.accept() {
                Ok((stream, _)) => {
                    debug_log(&format!("listener accepted client on port {port}"));
                    if clients.len() >= MAX_WS_CLIENTS {
                        drop(stream);
                        continue;
                    }
                    if let Some(mut ws) = accept_ws_client(stream) {
                        let hello = ServerMessage::Hello {
                            name: "Dhwani Bridge",
                            version: env!("CARGO_PKG_VERSION"),
                            port,
                            bpm: shared.bpm(),
                            bpm_sync: shared.bpm_sync_enabled.load(Ordering::Relaxed),
                            midi_passthrough: shared
                                .midi_passthrough_enabled
                                .load(Ordering::Relaxed),
                        };
                        if let Ok(json) = serde_json::to_string(&hello) {
                            let _ = ws.send(Message::Text(json));
                        }
                        clients.push(ws);
                        shared.connected_clients.store(clients.len(), Ordering::Relaxed);
                    }
                }
                Err(ref e) if e.kind() == ErrorKind::WouldBlock => break,
                Err(_) => break,
            }
        }

        // 2. Drain MIDI events from REAPER audio thread -> broadcast to WS clients
        let mut had_disconnect = false;
        while let Ok(ev) = to_ws_rx.try_recv() {
            if clients.is_empty() {
                continue;
            }
            if let Ok(json) = serialize_midi_event(ev) {
                if broadcast_text(&mut clients, &json) {
                    had_disconnect = true;
                }
            }
        }

        // 3. Broadcast BPM / Status updates when host tempo or toggles change
        let cur_bpm_x100 = shared.host_bpm_x100.load(Ordering::Relaxed);
        let cur_bpm_sync = shared.bpm_sync_enabled.load(Ordering::Relaxed);
        let cur_passthrough = shared.midi_passthrough_enabled.load(Ordering::Relaxed);

        if cur_bpm_x100 != last_bpm_x100 || cur_bpm_sync != last_bpm_sync {
            last_bpm_x100 = cur_bpm_x100;
            last_bpm_sync = cur_bpm_sync;
            if !clients.is_empty() {
                let msg = ServerMessage::Bpm {
                    bpm: cur_bpm_x100 as f32 / 100.0,
                    sync: cur_bpm_sync,
                };
                if let Ok(json) = serde_json::to_string(&msg) {
                    if broadcast_text(&mut clients, &json) {
                        had_disconnect = true;
                    }
                }
            }
        }

        if cur_passthrough != last_passthrough {
            last_passthrough = cur_passthrough;
            if !clients.is_empty() {
                let msg = ServerMessage::Status {
                    bpm: cur_bpm_x100 as f32 / 100.0,
                    bpm_sync: cur_bpm_sync,
                    midi_passthrough: cur_passthrough,
                };
                if let Ok(json) = serde_json::to_string(&msg) {
                    if broadcast_text(&mut clients, &json) {
                        had_disconnect = true;
                    }
                }
            }
        }

        // 4. Read incoming WebSocket frames from connected clients -> inject into REAPER
        let mut idx = 0;
        while idx < clients.len() {
            let mut drop_client = false;
            loop {
                match clients[idx].read() {
                    Ok(Message::Text(txt)) => {
                        match parse_client_message(&txt) {
                            Ok(ClientAction::Inject(ev)) => {
                                if from_ws_tx.try_send(ev).is_ok() {
                                    shared.ws_rx_count.fetch_add(1, Ordering::Relaxed);
                                }
                            }
                            Ok(ClientAction::Ping) => {
                                if let Ok(json) = serde_json::to_string(&ServerMessage::Pong) {
                                    let _ = clients[idx].send(Message::Text(json));
                                }
                            }
                            Err(()) => {
                                shared.malformed_msg_count.fetch_add(1, Ordering::Relaxed);
                            }
                        }
                    }
                    Ok(Message::Ping(payload)) => {
                        let _ = clients[idx].send(Message::Pong(payload));
                    }
                    Ok(Message::Close(_)) => {
                        drop_client = true;
                        break;
                    }
                    Ok(_) => {}
                    Err(WsError::Io(ref e))
                        if e.kind() == ErrorKind::WouldBlock || e.kind() == ErrorKind::TimedOut =>
                    {
                        break;
                    }
                    Err(_) => {
                        drop_client = true;
                        break;
                    }
                }
            }

            if drop_client {
                clients.swap_remove(idx);
                had_disconnect = true;
            } else {
                idx += 1;
            }
        }

        if had_disconnect {
            shared.connected_clients.store(clients.len(), Ordering::Relaxed);
            // Release any held notes from disconnected client so no notes ever hang in REAPER
            if from_ws_tx.try_send(InjectedMidiEvent::AllNotesOff).is_err() {
                shared.pending_all_notes_off.store(true, Ordering::Release);
            }
        } else {
            shared.connected_clients.store(clients.len(), Ordering::Relaxed);
        }

        thread::sleep(Duration::from_millis(1));
    }

    // Graceful shutdown: panic cleanup + close WS clients
    if from_ws_tx.try_send(InjectedMidiEvent::AllNotesOff).is_err() {
        shared.pending_all_notes_off.store(true, Ordering::Release);
    }
    for mut ws in clients.drain(..) {
        let _ = ws.close(None);
    }
    shared.connected_clients.store(0, Ordering::Relaxed);
}

fn broadcast_text(clients: &mut Vec<WebSocket<TcpStream>>, json: &str) -> bool {
    let mut had_disconnect = false;
    let mut idx = 0;
    while idx < clients.len() {
        match clients[idx].send(Message::Text(json.to_owned())) {
            Ok(()) => idx += 1,
            Err(WsError::Io(ref e)) if e.kind() == ErrorKind::WouldBlock => {
                // Socket buffer full momentarily; keep client
                idx += 1;
            }
            Err(_) => {
                clients.swap_remove(idx);
                had_disconnect = true;
            }
        }
    }
    had_disconnect
}
