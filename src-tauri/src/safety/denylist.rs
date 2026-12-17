use std::path::Path;

/// Normalizes a Windows path for case-insensitive segment matching.
fn normalize_for_match(path: &Path) -> String {
    let raw = path.to_string_lossy().to_ascii_lowercase().replace('/', "\\");
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string()
}

/// Returns `Some(reason)` if `path` is inviolably protected by Clearframe's denylist.
/// Protected categories:
/// - Drive roots and user profile roots
/// - Windows core OS directories (`System32`, `SysWOW64`, `WinSxS`, `Boot`, `EFI`, `Windows Defender`, etc.)
/// - Anti-cheat drivers & folders (Vanguard, EasyAntiCheat, BattlEye, FACEIT, GameGuard, etc.)
/// - Game saves and profile configs (`Saved Games`, `SaveGames`, `Steam\userdata`, `My Games\*\Saves`, `.sav`, etc.)
pub fn is_protected_path(path: &Path) -> Option<&'static str> {
    let norm = normalize_for_match(path);
    let trimmed = norm.trim_end_matches('\\');

    // 1. Drive roots like "c:" or "d:" or empty
    if trimmed.is_empty() || (trimmed.len() == 2 && trimmed.ends_with(':')) {
        return Some("Raiz de unidade de disco");
    }

    // 2. Top-level protected roots
    let exact_roots = [
        "c:\\windows",
        "c:\\users",
        "c:\\program files",
        "c:\\program files (x86)",
        "c:\\programdata",
        "c:\\recovery",
        "c:\\system volume information",
        "c:\\$recycle.bin",
    ];
    if exact_roots.contains(&trimmed) {
        return Some("Diretório raiz essencial do Windows");
    }

    // User profile root (e.g., C:\Users\guilh) and standard user folders root
    if let Some(rest) = trimmed.strip_prefix("c:\\users\\") {
        let parts: Vec<&str> = rest.split('\\').filter(|s| !s.is_empty()).collect();
        if parts.len() == 1 {
            return Some("Raiz do perfil de usuário");
        }
        if parts.len() == 2
            && matches!(
                parts[1],
                "desktop"
                    | "documents"
                    | "documentos"
                    | "downloads"
                    | "pictures"
                    | "imagens"
                    | "videos"
                    | "music"
                    | "appdata"
                    | "onedrive"
                    | "saved games"
            )
        {
            return Some("Pasta raiz pessoal do usuário");
        }
    }

    // 3. Critical Windows OS directories (never touched directly; WinSxS only via official DISM)
    let windows_critical = [
        "\\windows\\system32",
        "\\windows\\syswow64",
        "\\windows\\winsxs",
        "\\windows\\boot",
        "\\windows\\servicing",
        "\\windows\\inf",
        "\\windows\\drivers",
        "\\windows\\assembly",
        "\\windows\\microsoft.net",
        "\\windows\\security",
        "\\windows\\systemapps",
        "\\windows\\immersivecontrolpanel",
        "\\program files\\windowsapps",
        "\\program files\\windows defender",
        "\\programdata\\microsoft\\windows defender",
        "\\efi\\microsoft",
        "\\system volume information",
        "\\hiberfil.sys",
        "\\pagefile.sys",
        "\\swapfile.sys",
        "\\bootmgr",
        "\\ntuser.dat",
    ];
    if windows_critical.iter().any(|p| trimmed.contains(p)) {
        return Some("Diretório ou arquivo crítico do Windows");
    }

    // 4. Anti-cheat protection (Vanguard, EAC, BattlEye, FACEIT, etc.)
    let anticheat_markers = [
        "riot vanguard",
        "\\vgk.sys",
        "\\vgc.exe",
        "\\vgtray.exe",
        "easyanticheat",
        "easyanticheat_eos",
        "battleye",
        "bedaisy.sys",
        "beservice",
        "faceit",
        "gameguard",
        "nprotect",
        "punkbuster",
        "xigncode",
        "mhyprot",
        "hoyokprotect",
        "ricochet",
        "equ8",
        "wellbia",
    ];
    if anticheat_markers.iter().any(|m| trimmed.contains(m)) {
        return Some("Componente de Anti-Cheat protegido");
    }

    // 5. Game saves and cloud/local user progress
    let save_markers = [
        "\\saved games\\",
        "\\saved games",
        "\\savegames\\",
        "\\savegames",
        "\\savedata\\",
        "\\savedata",
        "\\saves\\",
        "\\save games\\",
        "\\steam\\userdata\\",
        "\\ubisoft game launcher\\savegames",
        "\\rockstar games\\",
        "\\paradox interactive\\",
        "\\electronic arts\\",
        "\\my games\\",
    ];
    if save_markers.iter().any(|m| {
        if *m == "\\my games\\" {
            // Allow only explicit log/crash subfolders inside My Games; protect saves/configs
            trimmed.contains("\\my games\\")
                && !trimmed.contains("\\logs\\")
                && !trimmed.contains("\\crash")
        } else {
            trimmed.contains(m)
        }
    }) {
        return Some("Pasta de saves ou configurações de jogos");
    }

    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let ext_l = ext.to_ascii_lowercase();
        if matches!(ext_l.as_str(), "sav" | "save" | "srm" | "sl2" | "ess" | "fos") {
            return Some("Arquivo de save de jogo");
        }
    }

    None
}

/// Returns true if a process or service name belongs to an anti-cheat or critical OS core.
pub fn is_protected_process_or_service(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let protected = [
        "vgk",
        "vgc",
        "vgtray",
        "vanguard",
        "easyanticheat",
        "eac",
        "beservice",
        "bedaisy",
        "battleye",
        "faceit",
        "system",
        "smss",
        "csrss",
        "wininit",
        "services",
        "lsass",
        "winlogon",
        "svchost",
        "dwm",
        "explorer",
        "msmpeng",
        "nissrv",
        "securityhealthservice",
        "windefend",
        "wuauserv",
        "audiodg",
        "clearframe",
    ];
    protected.iter().any(|p| lower.contains(p))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn protects_windows_core_and_winsxs() {
        assert!(is_protected_path(&PathBuf::from(r"C:\Windows\System32\cmd.exe")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Windows\WinSxS\amd64_pkg")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Windows\SysWOW64\ntdll.dll")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh\Documents")).is_some());
    }

    #[test]
    fn protects_all_major_anticheats() {
        assert!(is_protected_path(&PathBuf::from(r"C:\Program Files\Riot Vanguard\vgc.exe")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Program Files (x86)\EasyAntiCheat_EOS\EasyAntiCheat_EOS.exe")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Program Files (x86)\Common Files\BattlEye\BEService.exe")).is_some());
        assert!(is_protected_process_or_service("vgc.exe"));
        assert!(is_protected_process_or_service("EasyAntiCheat_EOS.exe"));
        assert!(is_protected_process_or_service("BEService.exe"));
        assert!(is_protected_process_or_service("MsMpEng.exe"));
    }

    #[test]
    fn protects_game_saves_and_allows_temp_caches() {
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh\Saved Games\Cyberpunk 2077\sav.dat")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Program Files (x86)\Steam\userdata\12345\save.sav")).is_some());
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh\Documents\My Games\Skyrim\Saves\slot1.ess")).is_some());

        // Safe cache paths must NOT be blocked
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh\AppData\Local\Temp\foo.tmp")).is_none());
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh\AppData\Local\NVIDIA\DXCache\a.bin")).is_none());
        assert!(is_protected_path(&PathBuf::from(r"C:\Users\guilh\AppData\Local\Riot Games\Riot Client\Logs\client.log")).is_none());
    }
}
