use std::fs;
use std::process::ExitCode;

use scry2_collection_reader::platform::{list_maps, read_bytes};
use scry2_collection_reader::walker::mastery::MasteryInfo;
use scry2_collection_reader::walker::{build_hint, run};
use serde_json::{json, Value};

fn main() -> ExitCode {
    match read_running_arena() {
        Ok(snapshot) => {
            println!("{snapshot}");
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn read_running_arena() -> Result<Value, String> {
    let pid = find_mtga_pid().ok_or("MTGA.exe is not running")?;
    let maps = list_maps(pid).map_err(|error| format!("could not read the MTGA memory map: {error:?}"))?;
    let read_mem = |addr: u64, len: usize| read_bytes(pid, addr, len).ok();
    let read_build_guid = || build_hint::find_mtga_root(&maps).and_then(|root| build_hint::read_build_guid(&root));
    let snapshot = run::walk_collection(&maps, read_mem, read_build_guid, None)
        .map_err(|error| format!("collection walk failed: {error:?}"))?;
    let mastery = run::walk_mastery_cached(pid as u32, &maps, read_mem)
        .map_err(|error| format!("mastery walk failed: {error:?}"))?;
    Ok(snapshot_json(&snapshot, mastery.as_ref()))
}

fn snapshot_json(snapshot: &run::Snapshot, mastery: Option<&MasteryInfo>) -> Value {
    let owned = snapshot.entries.iter().filter(|entry| entry.value > 0);
    let cards: Vec<Value> = owned.map(|entry| json!([entry.key, entry.value])).collect();
    let boosters = snapshot.boosters.iter();
    let packs: Vec<Value> = boosters.map(|booster| json!([booster.collation_id, booster.count])).collect();
    let inventory = &snapshot.inventory;
    json!({
        "cards": cards,
        "packs": packs,
        "gold": inventory.gold,
        "gems": inventory.gems,
        "vault_progress": inventory.vault_progress,
        "wildcards": {
            "common": inventory.wc_common,
            "uncommon": inventory.wc_uncommon,
            "rare": inventory.wc_rare,
            "mythic": inventory.wc_mythic,
        },
        "mastery": mastery.map(|mastery| json!({ "level": mastery.tier, "track": mastery.season_name })),
        "build": snapshot.mtga_build_hint,
    })
}

fn find_mtga_pid() -> Option<i32> {
    let entries = fs::read_dir("/proc").ok()?;
    for entry in entries.flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(|name| name.parse::<i32>().ok()) else {
            continue;
        };
        let comm = fs::read_to_string(format!("/proc/{pid}/comm")).unwrap_or_default();
        if comm.trim() != "MTGA.exe" {
            continue;
        }
        let maps = fs::read_to_string(format!("/proc/{pid}/maps")).unwrap_or_default();
        if maps.contains("mono-2.0-bdwgc.dll") {
            return Some(pid);
        }
    }
    None
}
