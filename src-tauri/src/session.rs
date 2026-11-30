//! Starting WolfcamQL, switching its demo, and closing it.
//!
//! * **Start-up**: the command line stays minimal (the engine caps it at 1023
//!   characters and 32 commands). Cvars go into `wolfcam-wrapper/pre.cfg`,
//!   executed before the demo loads, and everything else into
//!   `wolfcam-wrapper/start.cfg`, which `wolfcam-wrapper/session.cfg` runs once the
//!   demo has loaded.
//! * **Another demo**: while the WolfcamQL that Wolfcam Wrapper opened is still
//!   running, the next demo is loaded into it instead of starting another one.
//!   The commands are written to a `wolfcam-wrapper/b<slot>.cfg` file listed in
//!   `wolfcam-wrapper/cmd.cfg`, guarded by a sequence cvar so a batch runs exactly
//!   once, and the engine is told to execute `cmd.cfg`: on Linux through its
//!   command pipe (`com_pipefile`), on Windows by posting a key press to its
//!   window for a key bound to `execq wolfcam-wrapper/cmd.cfg`. The batch echoes a
//!   token first; if it does not show up in the console log (`logfile 2`) in a
//!   few seconds (for example because WolfcamQL's console or a menu is open, when
//!   key binds do not run), WolfcamQL is closed and started again.
//! * **Closing**: `quit` through the same channel, then the window's close
//!   message (Windows) or SIGTERM (Linux), so the engine exits normally, saves its
//!   config and removes its PID file. Killing it is the last resort; the PID file
//!   it leaves behind is removed, or the next start would offer "safe" video
//!   settings.

use crate::paths::{resolve_home, WRAPPER_DIR, GAME_DIR};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const PIPE_NAME: &str = "wolfcam-wrapper.pipe";
/// Key bound to `execq wolfcam-wrapper/cmd.cfg` on Windows, where the engine has no command pipe.
pub const CONTROL_KEY: &str = "F13";
/// How many recent batches stay listed in cmd.cfg. Batch files and the cvars
/// that reference them are reused in a ring of this size.
const BATCH_WINDOW: u64 = 64;
/// The PID file WolfcamQL keeps in its game folder while it runs.
const PID_FILE: &str = "wolfcamql.pid";
/// How long a running WolfcamQL has to confirm it received the next demo.
const ACK_TIMEOUT: Duration = Duration::from_secs(4);

/// Receives events destined for the UI.
pub trait Sink: Send + Sync + 'static {
    fn emit(&self, event: &str, payload: Value);
}

#[derive(Deserialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct LaunchSpec {
    pub exe: String,
    /// `fs_homepath`; empty selects the platform default.
    pub home: String,
    /// Cvars applied before the demo loads: resolution, renderer and capture
    /// settings, and the config profile (the game module reads some of it,
    /// such as the HUD file, only while it starts). The video system is
    /// restarted first when a latched value differs from the saved config.
    pub cvars: Vec<(String, String)>,
    pub demo: Option<String>,
    /// Config text executed after the demo has loaded.
    pub config: String,
    pub extra_args: Vec<String>,
    /// Folders put in front of PATH for the engine, e.g. where ffmpeg lives
    /// when WolfcamQL pipes video into it.
    pub path_prepend: Vec<String>,
}

pub fn game_home(home: &str) -> PathBuf {
    resolve_home(home).join(GAME_DIR)
}

pub fn wrapper_dir(home: &str) -> PathBuf {
    game_home(home).join(WRAPPER_DIR)
}

/// The engine splits its command line on '+', so an argument containing one
/// must be quoted. Arguments with spaces are quoted by the engine itself.
fn engine_arg(s: &str) -> String {
    if s.contains('+') && !s.contains(' ') && !s.starts_with('"') {
        format!("\"{s}\"")
    } else {
        s.to_string()
    }
}

/// Cvar values and names end up inside an engine command line; refuse
/// characters that would start another command.
fn clean_token(s: &str) -> String {
    s.chars().filter(|c| !matches!(c, '"' | ';' | '\n' | '\r')).collect()
}

/// Value of an archived cvar in the engine's saved config, if present.
fn saved_cvar<'a>(q3config: &'a str, name: &str) -> Option<&'a str> {
    q3config.lines().find_map(|line| {
        let mut it = line.trim().splitn(3, char::is_whitespace);
        let (cmd, key, value) = (it.next()?, it.next()?, it.next()?);
        (cmd.eq_ignore_ascii_case("seta") && key.eq_ignore_ascii_case(name)).then(|| value.trim().trim_matches('"'))
    })
}

/// Cvars the engine latches: a new value only takes effect after
/// `vid_restart` (checked against the WolfcamQL source). The UI marks the
/// same set; keep `src/lib/cvars.ts` in step.
pub const LATCHED: &[&str] = &[
    "cl_renderer", "r_mode", "r_customwidth", "r_customheight", "r_noborder", "r_picmip", "r_overbrightbits",
    "r_mapoverbrightbits", "r_intensity", "r_fullbright", "r_vertexlight", "r_greyscale", "r_mapgreyscale",
    "r_ext_multisample", "r_ext_max_anisotropy", "r_usefbo", "r_fboantialias", "r_enablepostprocess",
    "r_enablecolorcorrect", "r_swapinterval", "s_useopenal",
];

/// Renderer cvars known to apply immediately.
const LIVE_RENDERER: &[&str] = &[
    "r_fullscreen", "r_gamma", "r_fastsky", "r_dynamiclight", "r_flares", "r_contrast", "r_enablebloom", "r_bloomintensity",
];

pub fn is_latched(name: &str) -> bool {
    let k = name.to_ascii_lowercase();
    // Renderer cvars this list does not know are treated as latched, which at worst costs one restart.
    LATCHED.contains(&k.as_str()) || (k.starts_with("r_") && !LIVE_RENDERER.contains(&k.as_str()))
}

/// Returns true when the saved engine config would start the engine with a
/// different value for a latched cvar than the one requested.
pub fn needs_video_restart(spec: &LaunchSpec) -> bool {
    let q3config = std::fs::read_to_string(game_home(&spec.home).join("q3config.cfg")).unwrap_or_default();
    spec.cvars.iter().any(|(k, v)| is_latched(k) && saved_cvar(&q3config, k).map(|saved| saved != v.as_str()).unwrap_or(true))
}

pub fn build_args(spec: &LaunchSpec) -> Result<Vec<String>, String> {
    let home = resolve_home(&spec.home);
    let mut a: Vec<String> = vec!["+set".into(), "fs_homepath".into(), engine_arg(&home.to_string_lossy())];
    for (k, v) in [("logfile", "2"), ("wcw_seq", "0")] {
        a.extend(["+set".into(), k.into(), v.into()]);
    }
    if cfg!(unix) {
        a.extend(["+set".into(), "com_pipefile".into(), PIPE_NAME.into()]);
    }
    a.extend(spec.extra_args.iter().filter(|s| !s.trim().is_empty()).cloned());
    if spec.cvars.iter().any(|(k, _)| !clean_token(k).is_empty()) {
        a.extend(["+exec".into(), format!("{WRAPPER_DIR}/pre.cfg")]);
        if needs_video_restart(spec) {
            a.push("+vid_restart".into());
        }
    }
    if let Some(demo) = spec.demo.as_ref().filter(|d| !d.is_empty()) {
        a.extend(["+demo".into(), engine_arg(demo)]);
    }
    a.extend(["+exec".into(), format!("{WRAPPER_DIR}/session.cfg")]);
    // Engine limits: 1023 characters in total (it aborts beyond that) and 32 '+' commands.
    let length: usize = a.iter().map(|s| s.len() + 3).sum();
    let commands = a.iter().filter(|s| s.starts_with('+')).count();
    if length > 1000 || commands > 30 {
        return Err("The WolfcamQL command line would be too long. Shorten the extra arguments or move the demo to a shorter path.".into());
    }
    Ok(a)
}

fn key_bind_line() -> String {
    format!("bind {CONTROL_KEY} \"execq {WRAPPER_DIR}/cmd.cfg\"\n")
}

/// On Windows the command channel is a key bind; a batch that removes binds gets
/// it added back at its end.
fn keep_control_bind(mut body: String, key_channel: bool) -> String {
    if key_channel && body.lines().any(|l| l.trim_start().to_ascii_lowercase().starts_with("unbind")) {
        body.push_str(&key_bind_line());
    }
    body
}

/// Builds cmd.cfg: one guarded entry per recent batch, oldest first.
pub fn command_index(latest: u64) -> String {
    let first = latest.saturating_sub(BATCH_WINDOW - 1).max(1);
    let mut s = String::new();
    for n in first..=latest {
        let slot = n % BATCH_WINDOW;
        s.push_str(&format!("set wcw_b{slot} \"set wcw_seq {n}; execq {WRAPPER_DIR}/b{slot}.cfg\"\niflt wcw_seq {n} wcw_b{slot}\n"));
    }
    s
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    // The engine may have the target open for a moment; retry briefly.
    for _ in 0..20 {
        if std::fs::rename(&tmp, path).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    std::fs::write(path, text).map_err(|e| e.to_string())
}

/// Removes the PID file a WolfcamQL that did not exit normally leaves behind;
/// otherwise its next start asks whether to use "safe" video settings.
pub fn remove_pid_file(home: &str) {
    let _ = std::fs::remove_file(game_home(home).join(PID_FILE));
}

fn start_script() -> String {
    format!("// Generated by Wolfcam Wrapper.\nexec {WRAPPER_DIR}/start.cfg\n")
}

/// `session.cfg` runs straight after `+demo`, but the demo is not always loaded by then: for
/// protocol 91 demos (Steam-era Quake Live) WolfcamQL first checks, and may download, the demo's
/// Steam Workshop items over the following frames. Commands run during that wait are lost or
/// misapplied (a seek is undone, `follow` and `at` do not exist yet). So wait, a few frames at a
/// time, until WolfcamQL clears `r_uiFullScreen`, which it does right before loading the game code
/// for playback; then run the session's commands.
fn wait_for_demo_script() -> String {
    format!(
        "// Generated by Wolfcam Wrapper: waits for the demo to load, then runs start.cfg.\n\
         set wcw_start \"exec {WRAPPER_DIR}/start.cfg\"\n\
         set wcw_wait \"wait 5; vstr wcw_poll\"\n\
         set wcw_poll \"ifeq r_uiFullScreen 0 wcw_start wcw_wait\"\n\
         vstr wcw_poll\n"
    )
}

/// Writes the generated config files and removes leftovers of older sessions.
pub fn prepare_files(spec: &LaunchSpec) -> Result<PathBuf, String> {
    let dir = wrapper_dir(&spec.home);
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let mut start = String::from("// Generated by Wolfcam Wrapper: the session's commands, run once the demo has loaded.\n");
    start.push_str(&spec.config);
    start.push('\n');
    // After the session's own commands, so an `unbindall` in them cannot remove it.
    if cfg!(windows) {
        start.push_str(&key_bind_line());
    }
    start.push_str("echo WCW_READY\n");
    let session = if spec.demo.as_deref().is_some_and(|d| !d.is_empty()) { wait_for_demo_script() } else { start_script() };
    let mut pre = String::from("// Generated by Wolfcam Wrapper: settings applied before the demo loads.\n");
    for (k, v) in &spec.cvars {
        let (k, v) = (clean_token(k), clean_token(v));
        if !k.is_empty() {
            pre.push_str(&format!("set {k} \"{v}\"\n"));
        }
    }
    std::fs::write(dir.join("pre.cfg"), pre).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("start.cfg"), start).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("session.cfg"), session).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn spawn(spec: &LaunchSpec) -> Result<Child, String> {
    let exe = Path::new(&spec.exe);
    if !exe.is_file() {
        return Err(format!("WolfcamQL executable not found: {}", spec.exe));
    }
    let args = build_args(spec)?;
    let dir = prepare_files(spec)?;
    // Batches of an earlier engine must not run in this one.
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.starts_with('b') && n.ends_with(".cfg") && n[1..n.len() - 4].chars().all(|c| c.is_ascii_digit()) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    std::fs::write(dir.join("cmd.cfg"), "// no commands yet\n").map_err(|e| e.to_string())?;
    // A PID file left by an engine that was ended abnormally would make this one offer safe mode.
    remove_pid_file(&spec.home);
    // Start with a fresh log so the tail only ever sees this session.
    let _ = std::fs::remove_file(game_home(&spec.home).join("qconsole.log"));
    let mut cmd = Command::new(exe);
    if !spec.path_prepend.is_empty() {
        let mut dirs: Vec<PathBuf> = spec.path_prepend.iter().map(PathBuf::from).collect();
        if let Some(p) = std::env::var_os("PATH") {
            dirs.extend(std::env::split_paths(&p));
        }
        if let Ok(joined) = std::env::join_paths(dirs) {
            cmd.env("PATH", joined);
        }
    }
    cmd.args(args)
        .current_dir(exe.parent().unwrap_or(Path::new(".")))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd.spawn().map_err(|e| format!("failed to start WolfcamQL: {e}"))
}

pub fn strip_codes(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut it = line.chars().peekable();
    while let Some(c) = it.next() {
        if c == '^' && it.peek().map(|n| n.is_ascii_alphanumeric()).unwrap_or(false) {
            it.next();
            continue;
        }
        if c != '\r' {
            out.push(c);
        }
    }
    out
}

/// Incremental reader for the engine's console log.
pub struct LogTail {
    path: PathBuf,
    offset: u64,
    partial: String,
}

impl LogTail {
    pub fn new(home: &str) -> Self {
        LogTail { path: game_home(home).join("qconsole.log"), offset: 0, partial: String::new() }
    }

    /// A reader that only returns what is written from now on.
    pub fn at_end(home: &str) -> Self {
        let mut t = Self::new(home);
        t.offset = std::fs::metadata(&t.path).map(|m| m.len()).unwrap_or(0);
        t
    }

    /// Returns the complete lines appended since the last call.
    pub fn poll(&mut self) -> Vec<String> {
        let Ok(mut f) = std::fs::File::open(&self.path) else { return Vec::new() };
        let len = f.metadata().map(|m| m.len()).unwrap_or(0);
        if len < self.offset {
            self.offset = 0; // log was recreated
            self.partial.clear();
        }
        if len == self.offset || f.seek(SeekFrom::Start(self.offset)).is_err() {
            return Vec::new();
        }
        let mut buf = Vec::new();
        if f.take(4 * 1024 * 1024).read_to_end(&mut buf).is_err() {
            return Vec::new();
        }
        self.offset += buf.len() as u64;
        self.partial.push_str(&String::from_utf8_lossy(&buf));
        let mut lines: Vec<String> = Vec::new();
        while let Some(i) = self.partial.find('\n') {
            let line = strip_codes(&self.partial[..i]);
            self.partial.drain(..=i);
            if !line.trim().is_empty() {
                lines.push(line);
            }
        }
        lines
    }
}

struct Running {
    child: Child,
    started: Instant,
    exe: String,
    home: String,
    /// Latched renderer cvars the engine runs with; changing them needs a video restart.
    latched: Vec<(String, String)>,
    seq: u64,
}

impl Running {
    fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Queues console commands for the engine and tells it to run them.
    fn send(&mut self, commands: &[String]) -> Result<(), String> {
        let body: String = commands.iter().map(|c| c.replace(['\n', '\r'], " ")).filter(|c| !c.trim().is_empty()).map(|c| c + "\n").collect();
        let body = keep_control_bind(body, cfg!(windows));
        let dir = wrapper_dir(&self.home);
        self.seq += 1;
        write_atomic(&dir.join(format!("b{}.cfg", self.seq % BATCH_WINDOW)), &body)?;
        write_atomic(&dir.join("cmd.cfg"), &command_index(self.seq))?;
        trigger(self.child.id(), &self.home)
    }

    fn wait_exit(&mut self, limit: Duration) -> bool {
        let t = Instant::now();
        while t.elapsed() < limit {
            if !self.alive() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        !self.alive()
    }
}

fn latched_of(spec: &LaunchSpec) -> Vec<(String, String)> {
    let mut v: Vec<(String, String)> = spec.cvars.iter().filter(|(k, _)| is_latched(k)).map(|(k, v)| (k.to_ascii_lowercase(), v.clone())).collect();
    v.sort();
    v
}

/// What `launch` did.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Launched {
    pub pid: u32,
    /// The demo was loaded into the WolfcamQL that was already open.
    pub reused: bool,
}

/// The WolfcamQL Wolfcam Wrapper opened for watching demos. Opening another
/// demo loads it into this one while it runs; it is started again only when
/// that does not work.
#[derive(Default)]
pub struct Session {
    inner: Mutex<Option<Running>>,
}

/// A process that ends this soon after starting most likely failed to load the demo.
const EARLY_EXIT: Duration = Duration::from_secs(20);

impl Session {
    pub fn is_running(&self) -> bool {
        self.inner.lock().unwrap().as_mut().map(|r| r.alive()).unwrap_or(false)
    }

    pub fn launch(self: &Arc<Self>, spec: LaunchSpec, sink: Arc<dyn Sink>) -> Result<Launched, String> {
        if let Some(pid) = self.load_into_running(&spec) {
            sink.emit("wolfcam-state", json!({ "running": true, "pid": pid, "demo": spec.demo }));
            return Ok(Launched { pid, reused: true });
        }
        self.stop();
        let child = spawn(&spec)?;
        let pid = child.id();
        *self.inner.lock().unwrap() = Some(Running {
            child,
            started: Instant::now(),
            exe: spec.exe.clone(),
            home: spec.home.clone(),
            latched: latched_of(&spec),
            seq: 0,
        });
        sink.emit("wolfcam-state", json!({ "running": true, "pid": pid, "demo": spec.demo }));
        let this = self.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(500));
            let mut g = this.inner.lock().unwrap();
            let Some(r) = g.as_mut().filter(|r| r.child.id() == pid) else { return }; // stopped or replaced
            let code = match r.child.try_wait() {
                Ok(None) => continue,
                Ok(Some(st)) => st.code(),
                Err(_) => None,
            };
            let early = r.started.elapsed() < EARLY_EXIT && code != Some(0);
            let home = r.home.clone();
            *g = None;
            // Closed by the user normally, it removed its PID file; after a crash it did not.
            if code != Some(0) {
                remove_pid_file(&home);
            }
            sink.emit("wolfcam-state", json!({ "running": false, "exitCode": code, "early": early }));
            return;
        });
        Ok(Launched { pid, reused: false })
    }

    /// Loads the demo into the WolfcamQL that is already open, if there is one
    /// it can reach. Returns its process id once it has confirmed the commands.
    fn load_into_running(&self, spec: &LaunchSpec) -> Option<u32> {
        let demo = spec.demo.as_deref().filter(|d| !d.trim().is_empty())?;
        let (pid, token, mut tail) = {
            let mut g = self.inner.lock().unwrap();
            let r = g.as_mut()?;
            if !r.alive() || r.exe != spec.exe || r.home != spec.home {
                return None;
            }
            prepare_files(spec).ok()?;
            let token = format!("WCW_ACK_{}", r.seq + 1);
            let mut cmds = vec![format!("echo {token}"), format!("exec {WRAPPER_DIR}/pre.cfg")];
            let latched = latched_of(spec);
            if latched != r.latched {
                cmds.push("vid_restart".into());
            }
            cmds.push(format!("demo \"{}\"", demo.replace('"', "")));
            cmds.push(format!("exec {WRAPPER_DIR}/session.cfg"));
            let tail = LogTail::at_end(&r.home);
            r.send(&cmds).ok()?;
            r.latched = latched;
            (r.child.id(), token, tail)
        };
        let t = Instant::now();
        while t.elapsed() < ACK_TIMEOUT {
            std::thread::sleep(Duration::from_millis(100));
            if tail.poll().iter().any(|l| l.trim() == token) {
                return Some(pid);
            }
        }
        None
    }

    /// Closes the WolfcamQL Wolfcam Wrapper opened: asks it to quit, then
    /// closes its window, and kills it only if it still does not exit.
    pub fn stop(&self) {
        let Some(mut r) = self.inner.lock().unwrap().take() else { return };
        if r.alive() && r.send(&["quit".to_string()]).is_ok() && r.wait_exit(Duration::from_secs(3)) {
            return;
        }
        if r.alive() {
            request_close(r.child.id());
            if r.wait_exit(Duration::from_secs(4)) {
                return;
            }
        }
        let _ = r.child.kill();
        let _ = r.child.wait();
        remove_pid_file(&r.home);
    }
}

/// Tells the engine to execute cmd.cfg now.
#[cfg(unix)]
fn trigger(_pid: u32, home: &str) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::{FileTypeExt, OpenOptionsExt};
    let pipe = game_home(home).join(PIPE_NAME);
    let is_fifo = std::fs::metadata(&pipe).map(|m| m.file_type().is_fifo()).unwrap_or(false);
    if !is_fifo {
        return Err("WolfcamQL's command pipe is not there".into());
    }
    // O_NONBLOCK: never hang if the engine is not reading (0o4000 on Linux, 0x4 on macOS/BSD).
    let nonblock = if cfg!(target_os = "linux") { 0o4000 } else { 0x4 };
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .custom_flags(nonblock)
        .open(&pipe)
        .map_err(|_| "WolfcamQL is not reading its command pipe".to_string())?;
    f.write_all(format!("execq {WRAPPER_DIR}/cmd.cfg\n").as_bytes()).map_err(|e| e.to_string())
}

/// Asks the engine to exit: SIGTERM, which it handles like `quit`.
#[cfg(unix)]
fn request_close(pid: u32) {
    let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

#[cfg(windows)]
fn find_window(pid: u32) -> Option<windows_sys::Win32::Foundation::HWND> {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};
    struct Find {
        pid: u32,
        hwnd: HWND,
    }
    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let find = &mut *(lparam as *mut Find);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == find.pid && IsWindowVisible(hwnd) != 0 {
            find.hwnd = hwnd;
            return 0;
        }
        1
    }
    let mut find = Find { pid, hwnd: std::ptr::null_mut() };
    unsafe { EnumWindows(Some(each), &mut find as *mut Find as LPARAM) };
    (!find.hwnd.is_null()).then_some(find.hwnd)
}

/// Tells the engine to execute cmd.cfg now: a press of the control key, posted to its window.
#[cfg(windows)]
fn trigger(pid: u32, _home: &str) -> Result<(), String> {
    use windows_sys::Win32::Foundation::LPARAM;
    use windows_sys::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_KEYDOWN, WM_KEYUP};
    let hwnd = find_window(pid).ok_or("WolfcamQL window not found")?;
    // F13: virtual key 0x7C, scan code 0x64.
    let (vk, scan): (u32, u32) = (0x7C, 0x64);
    let down = (1 | (scan << 16)) as LPARAM;
    let up = (1u32 | (scan << 16) | (1 << 30) | (1 << 31)) as i32 as LPARAM;
    unsafe {
        PostMessageW(hwnd, WM_KEYDOWN, vk as usize, down);
        PostMessageW(hwnd, WM_KEYUP, vk as usize, up);
    }
    Ok(())
}

/// Asks the engine to exit by closing its window, which it handles like `quit`.
#[cfg(windows)]
fn request_close(pid: u32) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};
    if let Some(hwnd) = find_window(pid) {
        unsafe { PostMessageW(hwnd, WM_CLOSE, 0, 0) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_line_is_built_in_engine_order() {
        let home = std::env::temp_dir().join(format!("wolfcam-wrapper-args-{}", std::process::id()));
        std::fs::create_dir_all(home.join(GAME_DIR)).unwrap();
        let mut spec = LaunchSpec {
            exe: "/opt/wc/wolfcamql".into(),
            home: home.to_string_lossy().into_owned(),
            cvars: vec![("r_mode".into(), "-1".into()), ("cg_fov".into(), "100".into())],
            demo: Some("/demos/a+b.dm_91".into()),
            ..Default::default()
        };
        let a = build_args(&spec).unwrap();
        assert_eq!(&a[..3], ["+set", "fs_homepath", spec.home.as_str()]);
        let at = |x: &str| a.iter().position(|y| y == x).unwrap_or_else(|| panic!("missing {x} in {a:?}"));
        assert!(at("wolfcam-wrapper/pre.cfg") < at("+vid_restart") && at("+vid_restart") < at("+demo"));
        assert_eq!(a[at("+demo") + 1], "\"/demos/a+b.dm_91\"", "'+' must be quoted for the engine");
        assert_eq!(a[a.len() - 2..], ["+exec", "wolfcam-wrapper/session.cfg"]);
        assert!(!a.iter().any(|x| x == "r_mode"), "cvars travel in pre.cfg, not on the command line");

        // No restart once the saved engine config already has the latched values.
        std::fs::write(home.join(GAME_DIR).join("q3config.cfg"), "seta r_mode \"-1\"\nseta cg_fov \"90\"\n").unwrap();
        assert!(!build_args(&spec).unwrap().contains(&"+vid_restart".to_string()));
        spec.cvars.push(("r_picmip".into(), "0".into()));
        assert!(build_args(&spec).unwrap().contains(&"+vid_restart".to_string()));
        assert!(is_latched("R_PicMip") && is_latched("s_useOpenAL") && is_latched("r_someNewThing"));
        assert!(!is_latched("r_gamma") && !is_latched("r_fullscreen") && !is_latched("s_volume") && !is_latched("cg_fov"));

        prepare_files(&spec).unwrap();
        let pre = std::fs::read_to_string(home.join(GAME_DIR).join("wolfcam-wrapper/pre.cfg")).unwrap();
        assert!(pre.contains("set r_mode \"-1\"\nset cg_fov \"100\"\nset r_picmip \"0\"\n"));
        // With a demo, session.cfg waits for it to load before running start.cfg (the session's commands).
        let read = |f: &str| std::fs::read_to_string(home.join(GAME_DIR).join("wolfcam-wrapper").join(f)).unwrap();
        spec.config = "seekservertime 5000\n".into();
        prepare_files(&spec).unwrap();
        assert!(read("session.cfg").contains("ifeq r_uiFullScreen 0 wcw_start wcw_wait") && read("session.cfg").contains("exec wolfcam-wrapper/start.cfg"));
        assert!(read("start.cfg").contains("seekservertime 5000\n") && read("start.cfg").trim_end().ends_with("echo WCW_READY"));
        assert_eq!(a.iter().any(|x| x == "com_pipefile"), cfg!(unix), "the next demo is sent through the pipe on Linux");
        spec.demo = None;
        prepare_files(&spec).unwrap();
        assert!(!read("session.cfg").contains("ifeq"), "nothing to wait for without a demo");
        spec.demo = Some("/demos/a+b.dm_91".into());

        spec.demo = Some(format!("/{}.dm_91", "x".repeat(1100)));
        assert!(build_args(&spec).is_err(), "over-long command lines are refused instead of crashing the engine");
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn control_bind_survives_bind_changes() {
        let binds = "unbindall\nbind SPACE \"pause\"\n".to_string();
        let kept = keep_control_bind(binds.clone(), true);
        assert!(kept.ends_with("bind F13 \"execq wolfcam-wrapper/cmd.cfg\"\n"), "{kept}");
        assert_eq!(keep_control_bind(binds.clone(), false), binds, "not needed where a pipe is used");
        assert_eq!(keep_control_bind("demo x\n".into(), true), "demo x\n");
    }

    #[test]
    fn command_index_keeps_a_sliding_window() {
        let one = command_index(1);
        assert_eq!(one, "set wcw_b1 \"set wcw_seq 1; execq wolfcam-wrapper/b1.cfg\"\niflt wcw_seq 1 wcw_b1\n");
        let many = command_index(200);
        assert!(many.starts_with("set wcw_b9 \"set wcw_seq 137; execq wolfcam-wrapper/b9.cfg\""), "oldest listed batch is 137, slot 137 % 64");
        assert_eq!(many.matches("iflt").count(), 64);
        assert!(many.trim_end().ends_with("iflt wcw_seq 200 wcw_b8"));
    }

    #[test]
    fn cvar_tokens_cannot_inject_commands() {
        assert_eq!(clean_token("1\"; quit"), "1 quit");
        assert_eq!(clean_token("bad;name\n"), "badname");
    }

    #[test]
    fn log_tail_returns_only_new_complete_lines() {
        let home = std::env::temp_dir().join(format!("wolfcam-wrapper-tail-{}", std::process::id()));
        let game = home.join(GAME_DIR);
        std::fs::create_dir_all(&game).unwrap();
        let log = game.join("qconsole.log");
        std::fs::write(&log, "^1first^7 line\nsecond").unwrap();
        let mut t = LogTail::new(&home.to_string_lossy());
        assert_eq!(t.poll(), vec!["first line"]);
        assert!(t.poll().is_empty());
        std::fs::write(&log, "^1first^7 line\nsecond half\nserverTime: 1234\n").unwrap();
        assert_eq!(t.poll(), vec!["second half", "serverTime: 1234"]);
        std::fs::write(&log, "new\n").unwrap();
        assert_eq!(t.poll(), vec!["new"], "a recreated log is read from the start");
        let _ = std::fs::remove_dir_all(&home);
    }
}
