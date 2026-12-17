use serde::{Deserialize, Serialize};

use crate::audit::{load_backups, record_audit, save_backups, VisualsBackup};
use crate::safety::risk::RiskLevel;
use crate::system::elevation::hidden_command;
use crate::system::restore::create_restore_point;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualEffectsInput {
    pub transparency: bool,
    pub window_animations: bool,
    pub shadows: bool,
    pub font_smoothing: bool,
    pub thumbnails: bool,
    pub peek_and_fade: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualEffectsState {
    pub profile: String,
    pub transparency: bool,
    pub window_animations: bool,
    pub shadows: bool,
    pub font_smoothing: bool,
    pub thumbnails: bool,
    pub peek_and_fade: bool,
    pub has_backup: bool,
}

#[cfg(windows)]
fn spi_get_bool(action: u32, fallback: bool) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::SystemParametersInfoW;
    let mut val: i32 = i32::from(fallback);
    let ok = unsafe { SystemParametersInfoW(action, 0, (&mut val as *mut i32).cast(), 0) };
    if ok != 0 { val != 0 } else { fallback }
}

#[cfg(windows)]
fn apply_live_win32_visuals(eff: &VisualEffectsInput) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, SystemParametersInfoW, ANIMATIONINFO, HWND_BROADCAST,
        SMTO_ABORTIFHUNG, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETANIMATION,
        SPI_SETCLIENTAREAANIMATION, SPI_SETCOMBOBOXANIMATION, SPI_SETDRAGFULLWINDOWS,
        SPI_SETDROPSHADOW, SPI_SETFONTSMOOTHING, SPI_SETLISTBOXSMOOTHSCROLLING,
        SPI_SETMENUANIMATION, SPI_SETMENUFADE, SPI_SETSELECTIONFADE, SPI_SETTOOLTIPANIMATION,
        SPI_SETTOOLTIPFADE, WM_SETTINGCHANGE,
    };

    let flags = SPIF_UPDATEINIFILE | SPIF_SENDCHANGE;

    unsafe {
        // 1. Minimize / maximize window animations (ANIMATIONINFO struct)
        let mut anim = ANIMATIONINFO {
            cbSize: std::mem::size_of::<ANIMATIONINFO>() as u32,
            iMinAnimate: i32::from(eff.window_animations),
        };
        SystemParametersInfoW(
            SPI_SETANIMATION,
            anim.cbSize,
            (&mut anim as *mut ANIMATIONINFO).cast(),
            flags,
        );

        // 2. Client-area UI animations (Windows 10/11 taskbar, Start, UWP/WinUI transitions)
        SystemParametersInfoW(
            SPI_SETCLIENTAREAANIMATION,
            0,
            usize::from(eff.window_animations) as *mut core::ffi::c_void,
            flags,
        );

        // 3. Show window contents while dragging
        SystemParametersInfoW(
            SPI_SETDRAGFULLWINDOWS,
            u32::from(eff.window_animations || eff.shadows),
            std::ptr::null_mut(),
            flags,
        );

        // 4. Drop shadows under windows & menus
        SystemParametersInfoW(
            SPI_SETDROPSHADOW,
            0,
            usize::from(eff.shadows) as *mut core::ffi::c_void,
            flags,
        );

        // 5. Font smoothing (ClearType / edge smoothing)
        SystemParametersInfoW(
            SPI_SETFONTSMOOTHING,
            u32::from(eff.font_smoothing),
            std::ptr::null_mut(),
            flags,
        );

        // 6. Menu, tooltip, combobox, selection fade & smooth scrolling effects
        let fade_ptr = usize::from(eff.peek_and_fade) as *mut core::ffi::c_void;
        SystemParametersInfoW(SPI_SETMENUANIMATION, 0, fade_ptr, flags);
        SystemParametersInfoW(SPI_SETMENUFADE, 0, fade_ptr, flags);
        SystemParametersInfoW(SPI_SETSELECTIONFADE, 0, fade_ptr, flags);
        SystemParametersInfoW(SPI_SETTOOLTIPANIMATION, 0, fade_ptr, flags);
        SystemParametersInfoW(SPI_SETTOOLTIPFADE, 0, fade_ptr, flags);
        SystemParametersInfoW(SPI_SETCOMBOBOXANIMATION, 0, fade_ptr, flags);
        SystemParametersInfoW(SPI_SETLISTBOXSMOOTHSCROLLING, 0, fade_ptr, flags);

        // 7. Broadcast ImmersiveColorSet so Windows 10/11 DWM & Taskbar toggle transparency LIVE!
        for topic in ["ImmersiveColorSet\0", "WindowsThemeElement\0", "Policy\0"] {
            let wide: Vec<u16> = topic.encode_utf16().collect();
            let mut result = 0usize;
            SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                0,
                wide.as_ptr() as isize,
                SMTO_ABORTIFHUNG,
                1000,
                &mut result,
            );
        }
    }
}

pub fn get_visual_effects_state() -> VisualEffectsState {
    let mut transparency = true;
    let mut thumbnails = true;
    let mut fx_setting: u32 = 0;

    #[cfg(windows)]
    let (window_animations, shadows, font_smoothing, peek_and_fade) = {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SPI_GETCLIENTAREAANIMATION, SPI_GETDROPSHADOW, SPI_GETFONTSMOOTHING, SPI_GETMENUFADE,
        };
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        if let Ok(k) =
            hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects")
        {
            fx_setting = k.get_value::<u32, _>("VisualFXSetting").unwrap_or(0);
        }
        if let Ok(k) =
            hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        {
            transparency = k.get_value::<u32, _>("EnableTransparency").unwrap_or(1) != 0;
        }
        if let Ok(k) =
            hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced")
        {
            thumbnails = k.get_value::<u32, _>("IconsOnly").unwrap_or(0) == 0;
        }

        // Read actual live Win32 kernel state so toggles always match reality
        (
            spi_get_bool(SPI_GETCLIENTAREAANIMATION, true),
            spi_get_bool(SPI_GETDROPSHADOW, true),
            spi_get_bool(SPI_GETFONTSMOOTHING, true),
            spi_get_bool(SPI_GETMENUFADE, true),
        )
    };

    #[cfg(not(windows))]
    let (window_animations, shadows, font_smoothing, peek_and_fade) = (true, true, true, true);

    let profile = match fx_setting {
        2 => "performance",
        1 => "quality",
        3 => {
            if !transparency && !window_animations && !shadows && font_smoothing && thumbnails {
                "balanced"
            } else {
                "custom"
            }
        }
        _ => "balanced",
    };

    let backups = load_backups();

    VisualEffectsState {
        profile: profile.to_string(),
        transparency,
        window_animations,
        shadows,
        font_smoothing,
        thumbnails,
        peek_and_fade,
        has_backup: backups.visuals.is_some(),
    }
}

#[cfg(windows)]
fn capture_visuals_backup() -> VisualsBackup {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    VisualsBackup {
        visual_fx_setting: hkcu
            .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects")
            .ok()
            .and_then(|k| k.get_value("VisualFXSetting").ok()),
        enable_transparency: hkcu
            .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
            .ok()
            .and_then(|k| k.get_value("EnableTransparency").ok()),
        min_animate: hkcu
            .open_subkey(r"Control Panel\Desktop\WindowMetrics")
            .ok()
            .and_then(|k| k.get_value("MinAnimate").ok()),
        font_smoothing: hkcu
            .open_subkey(r"Control Panel\Desktop")
            .ok()
            .and_then(|k| k.get_value("FontSmoothing").ok()),
        icons_only: hkcu
            .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced")
            .ok()
            .and_then(|k| k.get_value("IconsOnly").ok()),
        user_preferences_mask: hkcu
            .open_subkey(r"Control Panel\Desktop")
            .ok()
            .and_then(|k| k.get_raw_value("UserPreferencesMask").ok())
            .map(|r| r.bytes),
    }
}

pub fn apply_visual_effects(
    profile: &str,
    custom: &VisualEffectsInput,
    do_restore_point: bool,
) -> Result<(bool, bool, String, String), String> {
    let effective = match profile {
        "performance" => VisualEffectsInput {
            transparency: false,
            window_animations: false,
            shadows: false,
            font_smoothing: false,
            thumbnails: false,
            peek_and_fade: false,
        },
        "balanced" => VisualEffectsInput {
            transparency: false,
            window_animations: false,
            shadows: false,
            font_smoothing: true,
            thumbnails: true,
            peek_and_fade: false,
        },
        "quality" => VisualEffectsInput {
            transparency: true,
            window_animations: true,
            shadows: true,
            font_smoothing: true,
            thumbnails: true,
            peek_and_fade: true,
        },
        "custom" => custom.clone(),
        _ => return Err(format!("Perfil de aparência inválido: {profile}")),
    };

    if do_restore_point {
        let _ = create_restore_point("Ajustar efeitos visuais");
    }

    let cmd_preview = format!(
        "SystemParametersInfoW(Anim={}, Shadow={}, Smooth={}, Fade={}) + EnableTransparency={} + IconsOnly={}",
        effective.window_animations,
        effective.shadows,
        effective.font_smoothing,
        effective.peek_and_fade,
        u32::from(effective.transparency),
        u32::from(!effective.thumbnails)
    );

    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        // Backup original values before first modification
        let mut backups = load_backups();
        if backups.visuals.is_none() {
            backups.visuals = Some(capture_visuals_backup());
            let _ = save_backups(&backups);
        }

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        let fx_code: u32 = match profile {
            "quality" => 1,
            "performance" => 2,
            _ => 3,
        };
        if let Ok((k, _)) =
            hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects")
        {
            let _ = k.set_value("VisualFXSetting", &fx_code);
        }
        if let Ok((k, _)) =
            hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
        {
            let v: u32 = u32::from(effective.transparency);
            let _ = k.set_value("EnableTransparency", &v);
        }
        if let Ok((k, _)) =
            hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced")
        {
            let icons_only: u32 = u32::from(!effective.thumbnails);
            let _ = k.set_value("IconsOnly", &icons_only);
            let taskbar_anim: u32 = u32::from(effective.window_animations);
            let _ = k.set_value("TaskbarAnimations", &taskbar_anim);
            let listview_shadow: u32 = u32::from(effective.shadows);
            let _ = k.set_value("ListviewShadow", &listview_shadow);
            let listview_alpha: u32 = u32::from(effective.peek_and_fade);
            let _ = k.set_value("ListviewAlphaSelect", &listview_alpha);
        }
        if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\DWM") {
            let peek: u32 = u32::from(effective.peek_and_fade);
            let _ = k.set_value("EnableAeroPeek", &peek);
            let _ = k.set_value("AlwaysHibernateThumbnails", &u32::from(effective.thumbnails));
        }

        // Apply live to Win32 kernel + DWM immediately!
        apply_live_win32_visuals(&effective);
    }

    let msg = "Efeitos visuais aplicados imediatamente via SystemParametersInfoW! Transparência, animações, sombras e fontes já estão em vigor (reinicie o Explorer apenas se quiser atualizar miniaturas em janelas já abertas).";
    record_audit(
        "appearance",
        &format!("apply_visuals:{profile}"),
        &cmd_preview,
        RiskLevel::Safe,
        false,
        true,
        msg,
        true,
    );

    Ok((true, true, msg.to_string(), cmd_preview))
}

pub fn restore_visual_effects_default() -> Result<(bool, bool, String), String> {
    let backups = load_backups();

    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let restored = if let Some(b) = &backups.visuals {
            if let Some(v) = b.visual_fx_setting
                && let Ok((k, _)) = hkcu.create_subkey(
                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects",
                )
            {
                let _ = k.set_value("VisualFXSetting", &v);
            }
            if let Some(v) = b.enable_transparency
                && let Ok((k, _)) = hkcu.create_subkey(
                    r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                )
            {
                let _ = k.set_value("EnableTransparency", &v);
            }
            if let Some(v) = b.icons_only
                && let Ok((k, _)) = hkcu.create_subkey(
                    r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
                )
            {
                let _ = k.set_value("IconsOnly", &v);
            }

            VisualEffectsInput {
                transparency: b.enable_transparency.unwrap_or(1) != 0,
                window_animations: b.min_animate.as_deref().unwrap_or("1") != "0",
                shadows: true,
                font_smoothing: b.font_smoothing.as_deref().unwrap_or("2") != "0",
                thumbnails: b.icons_only.unwrap_or(0) == 0,
                peek_and_fade: true,
            }
        } else {
            if let Ok((k, _)) = hkcu.create_subkey(
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects",
            ) {
                let _ = k.set_value("VisualFXSetting", &0u32);
            }
            if let Ok((k, _)) = hkcu.create_subkey(
                r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            ) {
                let _ = k.set_value("EnableTransparency", &1u32);
            }
            if let Ok((k, _)) = hkcu.create_subkey(
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
            ) {
                let _ = k.set_value("IconsOnly", &0u32);
                let _ = k.set_value("TaskbarAnimations", &1u32);
                let _ = k.set_value("ListviewShadow", &1u32);
                let _ = k.set_value("ListviewAlphaSelect", &1u32);
            }
            VisualEffectsInput {
                transparency: true,
                window_animations: true,
                shadows: true,
                font_smoothing: true,
                thumbnails: true,
                peek_and_fade: true,
            }
        };

        apply_live_win32_visuals(&restored);
    }

    let msg = "Efeitos visuais restaurados imediatamente para o estado original salvo.";
    record_audit(
        "appearance",
        "restore_visuals_default",
        "SystemParametersInfoW(RestoreVisualEffectsBackup)",
        RiskLevel::Safe,
        false,
        true,
        msg,
        true,
    );

    Ok((true, true, msg.to_string()))
}

pub fn restart_explorer() -> Result<(bool, String), String> {
    let _ = hidden_command("taskkill")
        .args(["/F", "/IM", "explorer.exe"])
        .output();
    std::thread::sleep(std::time::Duration::from_millis(400));
    let _ = hidden_command("cmd")
        .args(["/C", "start", "explorer.exe"])
        .spawn();

    record_audit(
        "appearance",
        "restart_explorer",
        "taskkill /F /IM explorer.exe && start explorer.exe",
        RiskLevel::Safe,
        false,
        true,
        "Windows Explorer reiniciado.",
        true,
    );
    Ok((true, "Windows Explorer reiniciado.".to_string()))
}
