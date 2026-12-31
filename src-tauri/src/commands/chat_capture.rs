use std::{thread::sleep, time::Duration};
use windows_sys::Win32::{
    Foundation::{GlobalFree, HWND, LPARAM},
    System::{DataExchange::*, Memory::*},
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};

const TEXT: u32 = 13;
struct Clipboard;
impl Drop for Clipboard {
    fn drop(&mut self) { unsafe { CloseClipboard(); } }
}
unsafe fn lock(owner: HWND) -> Option<Clipboard> {
    if OpenClipboard(owner) == 0 { return None; }
    Some(Clipboard)
}

// Do not replace rich text, images, files or password-manager exclusion formats.
unsafe fn snapshot() -> Option<Vec<u16>> {
    let count = CountClipboardFormats();
    if count == 0 { return Some(vec![]); }
    let mut format = 0;
    for _ in 0..count {
        format = EnumClipboardFormats(format);
        if !matches!(format, 1 | 7 | TEXT | 16) { return None; }
    }
    read_unicode()
}

unsafe fn read_unicode() -> Option<Vec<u16>> {
    let data = GetClipboardData(TEXT);
    if data.is_null() { return None; }
    let size = GlobalSize(data) / 2;
    if !(1..=524288).contains(&size) { return None; }
    let ptr = GlobalLock(data).cast::<u16>();
    if ptr.is_null() { return None; }
    let words = std::slice::from_raw_parts(ptr, size);
    let result = words.iter().position(|v| *v == 0).map(|i| words[..=i].to_vec());
    GlobalUnlock(data);
    result
}

unsafe fn restore(words: &[u16]) {
    if words.is_empty() { EmptyClipboard(); return; }
    let data = GlobalAlloc(GMEM_MOVEABLE, std::mem::size_of_val(words));
    if data.is_null() { return; }
    let dst = GlobalLock(data).cast::<u16>();
    if !dst.is_null() {
        std::ptr::copy_nonoverlapping(words.as_ptr(), dst, words.len());
        GlobalUnlock(data);
        if EmptyClipboard() != 0 && !SetClipboardData(TEXT, data).is_null() { return; }
    }
    GlobalFree(data);
}

unsafe fn pid(hwnd: HWND) -> u32 {
    let mut id = 0;
    GetWindowThreadProcessId(hwnd, &mut id);
    id
}
struct Windows { root: u32, matches: Vec<HWND> }
unsafe extern "system" fn collect(hwnd: HWND, param: LPARAM) -> i32 {
    let list = &mut *(param as *mut Windows);
    if pid(hwnd) == list.root && IsWindowVisible(hwnd) != 0 && GetWindow(hwnd, GW_OWNER).is_null() {
        let mut class = [0u16;64];
        let n = GetClassNameW(hwnd, class.as_mut_ptr(), 64);
        if String::from_utf16_lossy(&class[..n as usize]) == "Chrome_WidgetWin_1" {
            list.matches.push(hwnd);
        }
    }
    1
}

fn key(vk: u16, flags: u32) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 {
        ki: KEYBDINPUT { wVk: vk, dwFlags: flags, ..Default::default() }
    }}
}

// Send the fixed Copy deeplink shortcut only to the verified foreground window.
unsafe fn copy_link(target: HWND, owner: HWND, root: u32) -> Result<String, &'static str> {
    let (before, previous) = {
        let _lock = (0..15).find_map(|_| {
            let guard = lock(owner);
            if guard.is_none() { sleep(Duration::from_millis(20)); }
            guard
        }).ok_or("busy")?;
        let words = snapshot().ok_or("format")?;
        (GetClipboardSequenceNumber(), words)
    };
    let keys = [key(VK_CONTROL,0),key(VK_MENU,0),key(VK_L,0),
        key(VK_L,KEYEVENTF_KEYUP),key(VK_MENU,KEYEVENTF_KEYUP),key(VK_CONTROL,KEYEVENTF_KEYUP)];
    for attempt in 0..2 {
        if [VK_CONTROL,VK_MENU,VK_SHIFT,VK_LWIN,VK_RWIN,VK_L].iter().any(|k| GetAsyncKeyState(*k as i32)<0) {
            return Err("keys");
        }
        if pid(target)!=root || GetForegroundWindow()!=target { return Err("focus"); }
        if GetClipboardSequenceNumber()!=before { return Err("changed"); }
        let sent = SendInput(6, keys.as_ptr(), std::mem::size_of::<INPUT>() as i32);
        if sent != 6 {
            if sent > 0 { SendInput(3, keys[3..].as_ptr(), std::mem::size_of::<INPUT>() as i32); }
            return Err("shortcut");
        }
        let polls = if attempt==0 { 44 } else { 72 };
        for _ in 0..polls {
            sleep(Duration::from_millis(25));
            if GetClipboardSequenceNumber()==before { continue; }
            let Some(_lock)=lock(owner) else { continue };
            if pid(GetClipboardOwner())!=root { return Err("changed"); }
            // The new clipboard belongs to the verified desktop. Its link can
            // have HTML alongside plain text, unlike the user's saved data.
            let link = read_unicode().ok_or("link")?;
            let text = String::from_utf16(link.strip_suffix(&[0]).ok_or("link")?).map_err(|_|"link")?;
            let text = text.trim();
            let lower = text.to_ascii_lowercase();
            let cloud = lower.starts_with("https://chatgpt.com/") || lower.starts_with("chatgpt://");
            if !cloud && !lower.starts_with("codex://") { return Err("link"); }
            restore(&previous);
            if GetForegroundWindow()!=target || pid(target)!=root { return Err("focus"); }
            if cloud { return Err("cloud"); }
            if text.len()>128 || !lower.starts_with("codex://threads/") { return Err("link"); }
            return Ok(text.to_owned());
        }
    }
    Err("timeout")
}

pub(super) unsafe fn capture(root:u32) -> Result<String,&'static str> {
    let mut list=Windows{root,matches:vec![]};
    EnumWindows(Some(collect), &mut list as *mut Windows as LPARAM);
    if list.matches.is_empty() { return Err("window"); }
    let foreground=GetForegroundWindow();
    let target=match list.matches.as_slice() {
        [one] => *one,
        _ if list.matches.contains(&foreground) => foreground,
        _ => return Err("multiple"),
    };
    // Monitoring often runs with Codex in front and RITWICH in the tray.
    // Use our own message-only window for clipboard ownership, never a foreign HWND.
    if foreground==target && IsIconic(target)==0 {
        // Wait for the foreground window to settle, as in manual Live Switch.
        sleep(Duration::from_millis(275));
        if GetForegroundWindow()!=target { return Err("focus"); }
        let owner=CreateWindowExW(0,windows_sys::w!("STATIC"),std::ptr::null(),0,0,0,0,0,
            HWND_MESSAGE,std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null());
        if owner.is_null() {return Err("owner");}
        let result=copy_link(target,owner,root);
        DestroyWindow(owner);
        return result;
    }
    // Tray actions can arrive before Windows has activated the main window.
    let owner=(0..24).find_map(|_| {
        let w=GetForegroundWindow();
        if !w.is_null() && pid(w)==std::process::id() { return Some(w); }
        sleep(Duration::from_millis(25));
        None
    }).ok_or("owner")?;
    let minimized=IsIconic(target)!=0;
    if minimized { ShowWindowAsync(target,SW_RESTORE); }
    let result=(|| {
        let mut stable=0;
        for i in 0..48 {
            let current=GetForegroundWindow();
            if current==target && IsIconic(target)==0 {
                stable+=1;
                if stable>=11 { return copy_link(target,owner,root); }
            } else {
                stable=0;
                if current==owner && i%8==0 { SetForegroundWindow(target); }
                else if !current.is_null() && current!=owner && current!=target { return Err("focus"); }
            }
            sleep(Duration::from_millis(25));
        }
        Err("focus")
    })();
    if GetForegroundWindow()==target && pid(owner)==std::process::id() {
        SetForegroundWindow(owner);
        if minimized { ShowWindowAsync(target,SW_SHOWMINNOACTIVE); }
    }
    result
}
