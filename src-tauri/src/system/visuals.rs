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

pub fn get_visual_effects_state() -> VisualEffectsState {
    let mut transparency = true;
    let mut window_animations = true;
    let mut shadows = true;
    let mut font_smoothing = true;
    let mut thumbnails = true;
    let mut peek_and_fade = true;
    let mut fx_setting: u32 = 0;

    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        if let Ok(k) = hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects") {
            fx_setting = k.get_value::<u32, _>("VisualFXSetting").unwrap_or(0);
        }
        if let Ok(k) = hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") {
            transparency = k.get_value::<u32, _>("EnableTransparency").unwrap_or(1) != 0;
        }
        if let Ok(k) = hkcu.open_subkey(r"Control Panel\Desktop\WindowMetrics") {
            let v: String = k.get_value("MinAnimate").unwrap_or_else(|_| "1".into());
            window_animations = v != "0";
        }
        if let Ok(k) = hkcu.open_subkey(r"Control Panel\Desktop") {
            let fs: String = k.get_value("FontSmoothing").unwrap_or_else(|_| "2".into());
            font_smoothing = fs != "0";
            if let Ok(raw) = k.get_raw_value("UserPreferencesMask")
                && raw.bytes.len() >= 3
            {
                shadows = (raw.bytes[2] & 0x20) != 0;
                peek_and_fade = (raw.bytes[0] & 0x02) != 0;
            }
        }
        if let Ok(k) = hkcu.open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced") {
            thumbnails = k.get_value::<u32, _>("IconsOnly").unwrap_or(0) == 0;
        }
    }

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

#[cfg(windows)]
fn broadcast_settings_change() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
    };
    let wide: Vec<u16> = "Environment\0".encode_utf16().collect();
    let mut result = 0usize;
    unsafe {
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
            font_smoothing: true, // Keep readable fonts by default; user can disable in Custom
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
        "HKCU VisualFXSetting={} EnableTransparency={} MinAnimate={} FontSmoothing={} IconsOnly={}",
        match profile {
            "quality" => 1,
            "performance" => 2,
            _ => 3,
        },
        u32::from(effective.transparency),
        if effective.window_animations { "1" } else { "0" },
        if effective.font_smoothing { "2" } else { "0" },
        u32::from(!effective.thumbnails)
    );

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, REG_BINARY};
        use winreg::{RegKey, RegValue};

        // Backup before first modification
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
        if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects") {
            let _ = k.set_value("VisualFXSetting", &fx_code);
        }
        if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") {
            let v: u32 = u32::from(effective.transparency);
            let _ = k.set_value("EnableTransparency", &v);
        }
        if let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop\WindowMetrics") {
            let v = if effective.window_animations { "1" } else { "0" };
            let _ = k.set_value("MinAnimate", &v);
        }
        if let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop") {
            let fs = if effective.font_smoothing { "2" } else { "0" };
            let _ = k.set_value("FontSmoothing", &fs);

            // Update shadows & fade bits in UserPreferencesMask
            let mut mask = k
                .get_raw_value("UserPreferencesMask")
                .map(|r| r.bytes)
                .unwrap_or_else(|_| vec![0x9E, 0x3E, 0x07, 0x80, 0x12, 0x00, 0x00, 0x00]);
            if mask.len() >= 3 {
                if effective.peek_and_fade {
                    mask[0] |= 0x02;
                } else {
                    mask[0] &= !0x02;
                }
                if effective.shadows {
                    mask[2] |= 0x20;
                } else {
                    mask[2] &= !0x20;
                }
                let _ = k.set_raw_value(
                    "UserPreferencesMask",
                    &RegValue {
                        bytes: mask,
                        vtype: REG_BINARY,
                    },
                );
            }
        }
        if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced") {
            let icons_only: u32 = u32::from(!effective.thumbnails);
            let _ = k.set_value("IconsOnly", &icons_only);
        }

        broadcast_settings_change();
    }

    let msg = "Perfil de aparência aplicado e backup salvo. Algumas animações de janela só têm efeito completo após reiniciar o Windows Explorer ou encerrar a sessão.";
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
        use winreg::enums::{HKEY_CURRENT_USER, REG_BINARY};
        use winreg::{RegKey, RegValue};

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Some(b) = &backups.visuals {
            if let Some(v) = b.visual_fx_setting
                && let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects")
            {
                let _ = k.set_value("VisualFXSetting", &v);
            }
            if let Some(v) = b.enable_transparency
                && let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
            {
                let _ = k.set_value("EnableTransparency", &v);
            }
            if let Some(v) = &b.min_animate
                && let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop\WindowMetrics")
            {
                let _ = k.set_value("MinAnimate", v);
            }
            if let Some(v) = &b.font_smoothing
                && let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop")
            {
                let _ = k.set_value("FontSmoothing", v);
            }
            if let Some(v) = b.icons_only
                && let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced")
            {
                let _ = k.set_value("IconsOnly", &v);
            }
            if let Some(bytes) = &b.user_preferences_mask
                && let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop")
            {
                let _ = k.set_raw_value(
                    "UserPreferencesMask",
                    &RegValue {
                        bytes: bytes.clone(),
                        vtype: REG_BINARY,
                    },
                );
            }
        } else {
            // Reset to Windows default ("Let Windows choose" = 0)
            if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects") {
                let _ = k.set_value("VisualFXSetting", &0u32);
            }
            if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") {
                let _ = k.set_value("EnableTransparency", &1u32);
            }
            if let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop\WindowMetrics") {
                let _ = k.set_value("MinAnimate", &"1");
            }
            if let Ok((k, _)) = hkcu.create_subkey(r"Control Panel\Desktop") {
                let _ = k.set_value("FontSmoothing", &"2");
            }
            if let Ok((k, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced") {
                let _ = k.set_value("IconsOnly", &0u32);
            }
        }
        broadcast_settings_change();
    }

    let msg = "Efeitos visuais restaurados para o estado original salvo.";
    record_audit(
        "appearance",
        "restore_visuals_default",
        "RestoreVisualEffectsBackup",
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
