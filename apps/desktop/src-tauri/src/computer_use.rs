use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontmostWindow {
    pub app_name: String,
    pub bundle_id: String,
    pub window_title: String,
}

/// Returns the macOS application and main window currently frontmost.
///
/// The HUD polls this while a Computer Use tool call is active so the person
/// watching can see which app/window the engine is operating. Window titles
/// require Screen Recording permission; without it `window_title` is empty and
/// the HUD falls back to the application name.
#[tauri::command]
pub fn computer_use_frontmost() -> Result<FrontmostWindow, String> {
    #[cfg(target_os = "macos")]
    {
        frontmost_macos()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("Frontmost application lookup is only available on macOS.".into())
    }
}

#[cfg(target_os = "macos")]
fn frontmost_macos() -> Result<FrontmostWindow, String> {
    use objc2_app_kit::NSWorkspace;

    let workspace = NSWorkspace::sharedWorkspace();
    let Some(application) = workspace.frontmostApplication() else {
        return Err("No frontmost application.".into());
    };
    let app_name = application
        .localizedName()
        .map(|name| name.to_string())
        .unwrap_or_default();
    let bundle_id = application
        .bundleIdentifier()
        .map(|id| id.to_string())
        .unwrap_or_default();
    let window_title = window_title_for_pid(application.processIdentifier()).unwrap_or_default();
    Ok(FrontmostWindow {
        app_name,
        bundle_id,
        window_title,
    })
}

#[cfg(target_os = "macos")]
fn window_title_for_pid(owner_pid: i32) -> Option<String> {
    use core_foundation::base::TCFType;
    use core_foundation_sys::array::{CFArrayGetCount, CFArrayGetValueAtIndex};
    use core_foundation_sys::dictionary::{CFDictionaryGetValue, CFDictionaryRef};
    use core_graphics::window::{
        copy_window_info, kCGWindowLayer, kCGWindowListExcludeDesktopElements,
        kCGWindowListOptionOnScreenOnly, kCGWindowName, kCGWindowOwnerPID,
    };

    unsafe {
        let array = copy_window_info(
            kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements,
            0,
        )?;
        let array_ref = array.as_concrete_TypeRef();
        let count = CFArrayGetCount(array_ref);
        let mut fallback = None;

        for index in 0..count {
            let dictionary = CFArrayGetValueAtIndex(array_ref, index) as CFDictionaryRef;
            if dictionary.is_null() {
                continue;
            }
            let owner = dictionary_i32(dictionary, kCGWindowOwnerPID, |dict, key| {
                CFDictionaryGetValue(dict, key as *const _ as *const std::ffi::c_void)
            });
            if owner != Some(owner_pid) {
                continue;
            }
            let layer = dictionary_i32(dictionary, kCGWindowLayer, |dict, key| {
                CFDictionaryGetValue(dict, key as *const _ as *const std::ffi::c_void)
            });
            if layer != Some(0) {
                continue;
            }
            let title = dictionary_string(dictionary, kCGWindowName, |dict, key| {
                CFDictionaryGetValue(dict, key as *const _ as *const std::ffi::c_void)
            });
            if let Some(title) = title {
                if !title.trim().is_empty() && fallback.is_none() {
                    // Window list is front-to-back; the first titled layer-0
                    // window of the owner is its visible main window.
                    fallback = Some(title);
                }
            }
        }
        fallback
    }
}

#[cfg(target_os = "macos")]
unsafe fn dictionary_i32(
    dictionary: core_foundation_sys::dictionary::CFDictionaryRef,
    key: core_foundation::string::CFStringRef,
    lookup: impl Fn(
        core_foundation_sys::dictionary::CFDictionaryRef,
        core_foundation::string::CFStringRef,
    ) -> *const std::ffi::c_void,
) -> Option<i32> {
    use core_foundation::base::TCFType;
    use core_foundation::number::CFNumber;
    use core_foundation_sys::base::{CFGetTypeID, CFTypeRef};
    use core_foundation_sys::number::{CFNumberGetTypeID, CFNumberRef};

    let value = lookup(dictionary, key);
    if value.is_null() || CFGetTypeID(value as CFTypeRef) != CFNumberGetTypeID() {
        return None;
    }
    let number = CFNumber::wrap_under_get_rule(value as CFNumberRef);
    number.to_i32()
}

#[cfg(target_os = "macos")]
unsafe fn dictionary_string(
    dictionary: core_foundation_sys::dictionary::CFDictionaryRef,
    key: core_foundation::string::CFStringRef,
    lookup: impl Fn(
        core_foundation_sys::dictionary::CFDictionaryRef,
        core_foundation::string::CFStringRef,
    ) -> *const std::ffi::c_void,
) -> Option<String> {
    use core_foundation::base::TCFType;
    use core_foundation::string::CFString;
    use core_foundation_sys::base::{CFGetTypeID, CFTypeRef};
    use core_foundation_sys::string::{CFStringGetTypeID, CFStringRef};

    let value = lookup(dictionary, key);
    if value.is_null() || CFGetTypeID(value as CFTypeRef) != CFStringGetTypeID() {
        return None;
    }
    let string = CFString::wrap_under_get_rule(value as CFStringRef);
    Some(string.to_string())
}
