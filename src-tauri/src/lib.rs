use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{
    menu::{MenuBuilder, SubmenuBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};
#[cfg(windows)]
use windows_sys::core::BOOL;
#[cfg(windows)]
use windows_sys::Win32::Foundation::{CloseHandle, LPARAM, POINT, HWND};
#[cfg(windows)]
use windows_sys::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC, ScreenToClient, CLR_INVALID};
#[cfg(windows)]
use windows_sys::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
#[cfg(windows)]
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE,
    KEY_READ, REG_SAM_FLAGS,
};
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetCursorPos, GetWindowThreadProcessId, IsWindowVisible,
};

const POWERPOINT_SLIDESHOW_STARTED_EVENT: &str = "powerpoint-slideshow-started";
const POWERPOINT_SLIDESHOW_STOPPED_EVENT: &str = "powerpoint-slideshow-stopped";

struct StartupMode(bool);

/// The Mini window only accepts mouse input inside the clock text; every other
/// point is click-through so the padded card never blocks the desktop below.
#[derive(Default)]
struct MiniHitArea {
    enabled: AtomicBool,
    /* x, y, width, height in physical client pixels */
    rect: Mutex<[i32; 4]>,
}

#[tauri::command]
fn set_mini_hit_rect(
    state: tauri::State<'_, Arc<MiniHitArea>>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) {
    if let Ok(mut rect) = state.rect.lock() {
        *rect = [
            x.round() as i32,
            y.round() as i32,
            width.round().max(0.0) as i32,
            height.round().max(0.0) as i32,
        ];
    }
}

#[tauri::command]
fn set_mini_hit_test(state: tauri::State<'_, Arc<MiniHitArea>>, enabled: bool) {
    state.enabled.store(enabled, Ordering::SeqCst);
}

fn hit_rect_contains([x, y, width, height]: [i32; 4], point: (i32, i32)) -> bool {
    if width <= 0 || height <= 0 {
        return false;
    }
    point.0 >= x && point.1 >= y && point.0 <= x + width && point.1 <= y + height
}

#[cfg(windows)]
fn spawn_mini_hit_test(app: tauri::AppHandle, state: Arc<MiniHitArea>) {
    std::thread::spawn(move || {
        let mut ignoring: Option<bool> = None;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(35));
            let Some(window) = app.get_webview_window("main") else {
                continue;
            };
            let enabled = state.enabled.load(Ordering::SeqCst);
            let inside = if enabled {
                let [x, y, width, height] = *state.rect.lock().unwrap_or_else(|value| value.into_inner());
                if let Ok(hwnd) = window.hwnd() {
                    let mut point = POINT { x: 0, y: 0 };
                    let got_cursor = unsafe { GetCursorPos(&mut point) } != 0;
                    if !got_cursor {
                        false
                    } else {
                        unsafe { ScreenToClient(hwnd.0 as isize as HWND, &mut point) };
                        hit_rect_contains([x, y, width, height], (point.x, point.y))
                    }
                } else {
                    false
                }
            } else {
                true
            };
            let should_ignore = enabled && !inside;
            if ignoring != Some(should_ignore) {
                let _ = window.set_ignore_cursor_events(should_ignore);
                ignoring = Some(should_ignore);
            }
        }
    });
}

/// Reads the screen block around the cursor in one round trip: the pointer
/// position plus a square of RGBA pixels (top to bottom, left to right).
///
/// The block is grabbed with a single BitBlt + GetDIBits. Calling GetPixel per
/// pixel is ~10 ms per pixel on a composited desktop, which made the magnifier
/// update once every few seconds.
#[tauri::command]
async fn sample_screen_at_cursor(size: u32) -> Result<(i32, i32, Vec<u8>), String> {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits,
            SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
        };

        let mut point = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut point) == 0 {
            return Err("无法读取鼠标位置".into());
        }
        let side = size.clamp(1, 64) as i32;
        let half = side / 2;
        let screen = GetDC(std::ptr::null_mut());
        if screen.is_null() {
            return Err("无法读取屏幕".into());
        }
        let memory = CreateCompatibleDC(screen);
        let bitmap = CreateCompatibleBitmap(screen, side, side);
        let previous = SelectObject(memory, bitmap as _);
        let copied = BitBlt(memory, 0, 0, side, side, screen, point.x - half, point.y - half, SRCCOPY);

        let mut pixels = vec![0u8; (side * side * 4) as usize];
        if copied != 0 {
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: side,
                biHeight: -side, // top-down rows
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                ..std::mem::zeroed()
            };
            GetDIBits(
                memory,
                bitmap,
                0,
                side as u32,
                pixels.as_mut_ptr().cast(),
                &mut info,
                DIB_RGB_COLORS,
            );
            for pixel in pixels.chunks_mut(4) {
                pixel.swap(0, 2); // BGRA -> RGBA
                pixel[3] = 255;
            }
        }

        SelectObject(memory, previous);
        DeleteObject(bitmap as _);
        DeleteDC(memory);
        ReleaseDC(std::ptr::null_mut(), screen);
        Ok((point.x, point.y, pixels))
    }
    #[cfg(not(windows))]
    {
        let _ = size;
        Err("仅支持 Windows".into())
    }
}

#[tauri::command]
fn cursor_position() -> (i32, i32) {
    #[cfg(windows)]
    unsafe {
        let mut point = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut point) != 0 {
            return (point.x, point.y);
        }
    }
    (0, 0)
}

/// Samples one physical screen pixel. Used by the custom text colour picker:
/// the WebView2 colour dialog's eyedropper cannot sample outside the page.
#[tauri::command]
fn pick_screen_color_at(x: i32, y: i32) -> Result<String, String> {
    #[cfg(windows)]
    unsafe {
        let screen = GetDC(std::ptr::null_mut());
        if screen.is_null() {
            return Err("无法读取屏幕".into());
        }
        let color = GetPixel(screen, x, y);
        ReleaseDC(std::ptr::null_mut(), screen);
        if color == CLR_INVALID {
            return Err("无法读取该位置的颜色".into());
        }
        Ok(format!(
            "#{:02X}{:02X}{:02X}",
            color & 0xFF,
            (color >> 8) & 0xFF,
            (color >> 16) & 0xFF
        ))
    }
    #[cfg(not(windows))]
    {
        Err("仅支持 Windows".into())
    }
}

#[tauri::command]
fn startup_mode(state: tauri::State<'_, StartupMode>) -> bool {
    state.0
}

#[tauri::command]
fn slideshow_active() -> bool {
    slideshow_visible()
}

#[cfg(windows)]
fn enumerate_font_key(root: HKEY, path: &str, fonts: &mut Vec<String>) {
    let path_wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut key = std::ptr::null_mut();
    let status = unsafe {
        RegOpenKeyExW(
            root,
            path_wide.as_ptr(),
            0,
            KEY_READ as REG_SAM_FLAGS,
            &mut key,
        )
    };
    if status != 0 || key.is_null() {
        return;
    }

    let mut index = 0u32;
    loop {
        let mut name = [0u16; 512];
        let mut name_length = (name.len() - 1) as u32;
        let status = unsafe {
            RegEnumValueW(
                key,
                index,
                name.as_mut_ptr(),
                &mut name_length,
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        if status != 0 {
            break;
        }
        let display_name = String::from_utf16_lossy(&name[..name_length as usize]);
        let font_name = ["(TrueType)", "(OpenType)", "(All res)"]
            .iter()
            .fold(display_name.as_str(), |value, suffix| {
                value.strip_suffix(suffix).unwrap_or(value)
            })
            .trim();
        if !font_name.is_empty() {
            fonts.push(font_name.to_string());
        }
        index += 1;
    }
    unsafe {
        RegCloseKey(key);
    }
}

#[tauri::command]
fn list_system_fonts() -> Vec<String> {
    #[cfg(windows)]
    {
        let mut fonts = Vec::new();
        const FONT_KEY: &str = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts";
        enumerate_font_key(HKEY_LOCAL_MACHINE, FONT_KEY, &mut fonts);
        enumerate_font_key(HKEY_CURRENT_USER, FONT_KEY, &mut fonts);
        fonts.sort_by_cached_key(|font| font.to_lowercase());
        fonts.dedup_by(|left, right| left.eq_ignore_ascii_case(right));
        fonts
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_skip_taskbar(false);
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn request_main_window(app: &tauri::AppHandle) {
    show_main_window(app);
    let _ = app.emit("tray-show-main", ());
}

#[cfg(windows)]
unsafe extern "system" fn find_slideshow_window(hwnd: HWND, parameter: LPARAM) -> BOOL {
    if IsWindowVisible(hwnd) == 0 {
        return 1;
    }

    let mut class_name = [0u16; 128];
    let class_length = GetClassNameW(hwnd, class_name.as_mut_ptr(), class_name.len() as i32);
    if class_length <= 0 || String::from_utf16_lossy(&class_name[..class_length as usize]) != "screenClass" {
        return 1;
    }

    let mut process_id = 0u32;
    GetWindowThreadProcessId(hwnd, &mut process_id);
    if process_id == 0 {
        return 1;
    }

    let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id);
    if process.is_null() {
        return 1;
    }

    let mut executable = [0u16; 1024];
    let mut executable_length = executable.len() as u32;
    let is_supported_slideshow = QueryFullProcessImageNameW(
        process,
        PROCESS_NAME_WIN32,
        executable.as_mut_ptr(),
        &mut executable_length,
    ) != 0
        && String::from_utf16_lossy(&executable[..executable_length as usize])
            .rsplit(['\\', '/'])
            .next()
            .is_some_and(|name| {
                name.eq_ignore_ascii_case("POWERPNT.EXE") || name.eq_ignore_ascii_case("WPP.EXE")
            });
    CloseHandle(process);

    if is_supported_slideshow {
        *(parameter as *mut bool) = true;
        return 0;
    }
    1
}

#[cfg(windows)]
fn slideshow_visible() -> bool {
    let mut found = false;
    unsafe {
        let _ = EnumWindows(Some(find_slideshow_window), &mut found as *mut bool as LPARAM);
    }
    found
}

#[cfg(not(windows))]
fn slideshow_visible() -> bool {
    false
}

fn start_powerpoint_monitor(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut was_visible = false;
        loop {
            let is_visible = slideshow_visible();
            if is_visible && !was_visible {
                let _ = app.emit(POWERPOINT_SLIDESHOW_STARTED_EVENT, ());
            } else if !is_visible && was_visible {
                let _ = app.emit(POWERPOINT_SLIDESHOW_STOPPED_EVENT, ());
            }
            was_visible = is_visible;
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let start_minimized = std::env::args().any(|arg| arg == "--mini" || arg == "--minimized");

    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::Builder::new().arg("--mini").build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(StartupMode(start_minimized))
        .manage(Arc::new(MiniHitArea::default()))
        .invoke_handler(tauri::generate_handler![
            startup_mode,
            slideshow_active,
            list_system_fonts,
            set_mini_hit_rect,
            set_mini_hit_test,
            cursor_position,
            pick_screen_color_at,
            sample_screen_at_cursor
        ])
        .setup(move |app| {
            start_powerpoint_monitor(app.handle());
            let opacity_menu = SubmenuBuilder::new(app, "Mini 透明度")
                .text("opacity-100", "100%")
                .text("opacity-75", "75%")
                .text("opacity-50", "50%")
                .text("opacity-25", "25%")
                .text("opacity-0", "0%（鼠标穿透）")
                .build()?;
            let menu = MenuBuilder::new(app)
                .text("show", "显示主界面")
                .item(&opacity_menu)
                .separator()
                .text("quit", "退出")
                .build()?;

            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Clock")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    let id = event.id().as_ref();
                    match id {
                        "show" => request_main_window(app),
                        "quit" => app.exit(0),
                        _ => {
                            if let Some(percent) = id.strip_prefix("opacity-").and_then(|value| value.parse::<f64>().ok()) {
                                let _ = app.emit("tray-set-mini-opacity", percent / 100.0);
                            }
                        }
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        request_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            #[cfg(windows)]
            {
                let hit_area = app.state::<Arc<MiniHitArea>>().inner().clone();
                spawn_mini_hit_test(app.handle().clone(), hit_area);
            }

            if !start_minimized {
                show_main_window(app.handle());
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod mini_hit_area_tests {
    use super::hit_rect_contains;

    #[test]
    fn accepts_points_inside_the_clock_text() {
        assert!(hit_rect_contains([10, 20, 200, 80], (10, 20)));
        assert!(hit_rect_contains([10, 20, 200, 80], (210, 100)));
        assert!(hit_rect_contains([10, 20, 200, 80], (110, 60)));
    }

    #[test]
    fn rejects_points_outside_the_clock_text() {
        assert!(!hit_rect_contains([10, 20, 200, 80], (9, 60)));
        assert!(!hit_rect_contains([10, 20, 200, 80], (110, 101)));
        assert!(!hit_rect_contains([10, 20, 200, 80], (-40, -40)));
    }

    #[test]
    fn rejects_empty_or_unset_rects() {
        assert!(!hit_rect_contains([0, 0, 0, 0], (0, 0)));
        assert!(!hit_rect_contains([0, 0, 120, 0], (10, 10)));
    }
}
