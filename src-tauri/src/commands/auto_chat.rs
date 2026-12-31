use super::{is_usage_limit_error, session_id};
use serde_json::Value;
use std::{fs, io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}};

#[derive(serde::Serialize, Debug)]
pub struct AutoState {
    state: &'static str,
    stamp: i64,
}

fn rollout(root: &Path, id: &str) -> Option<PathBuf> {
    let mut pending = vec![root.to_owned()];
    let suffix = format!("-{id}.jsonl");
    let mut found = None;
    while let Some(dir) = pending.pop() {
        for entry in fs::read_dir(dir).ok()?.flatten() {
            let kind = entry.file_type().ok()?;
            if kind.is_dir() { pending.push(entry.path()); }
            if kind.is_file() && entry.file_name().to_string_lossy().ends_with(&suffix) {
                if found.is_some() || session_id(&entry.path()).as_deref()!=Some(id) { return None; }
                found = Some(entry.path());
            }
        }
    }
    found
}

// Only structured lifecycle events are evidence. Never match text from a conversation.
fn classify(bytes: &[u8], now: i64) -> AutoState {
    let busy = AutoState {state:"busy",stamp:0};
    for line in bytes.rsplit(|c| *c==b'\n').filter(|l| !l.is_empty()) {
        let Ok(v)=serde_json::from_slice::<Value>(line) else {return busy};
        let p=&v["payload"];
        if v["type"]=="response_item" && p["role"]=="user" {return busy;}
        if v["type"]!="event_msg" {continue;}
        let error=match p["type"].as_str() {
            Some("turn_started"|"task_started"|"user_message"|"agent_message"|"exec_command_begin")=>return busy,
            Some("turn_aborted")=>return AutoState{state:"idle",stamp:0},
            Some("task_complete"|"turn_failed"|"turn_completed")=> &p["error"],
            Some("error")=>p,
            _=>continue,
        };
        let stamp=v["timestamp"].as_str().and_then(|s|chrono::DateTime::parse_from_rfc3339(s).ok())
            .map(|t|t.timestamp_millis()).unwrap_or_default();
        if is_usage_limit_error(error) && (0..=180_000).contains(&(now-stamp)) {
            return AutoState{state:"quota",stamp};
        }
        return AutoState{state:"idle",stamp:0};
    }
    busy
}

fn inspect(id:&str) -> Option<AutoState> {
    let canonical=uuid::Uuid::parse_str(id).ok()?.to_string();
    if canonical!=id {return None;}
    let path=rollout(&crate::auth::get_codex_home().ok()?.join("sessions"),id)?;
    let mut file=fs::File::open(path).ok()?;
    let len=file.metadata().ok()?.len();
    let start=len.saturating_sub(2*1024*1024);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes=Vec::new();
    file.take(len-start).read_to_end(&mut bytes).ok()?;
    Some(classify(&bytes,chrono::Utc::now().timestamp_millis()))
}

#[tauri::command]
pub async fn auto_chat_state(session_id:String) -> AutoState {
    tokio::task::spawn_blocking(move||inspect(&session_id)).await.ok().flatten()
        .unwrap_or(AutoState{state:"unknown",stamp:0})
}

#[tauri::command]
pub async fn queue_auto_continue(session_id:String, expected_account_id:String, stamp:i64, message:String) -> bool {
    if message.trim().is_empty() || message.chars().count()>60 || message.chars().any(char::is_control) || stamp<=0 {return false;}
    let _guard=crate::auth::AUTH_OPERATION_LOCK.lock().await;
    let Ok(Some(active))=crate::commands::get_live_active_account_info().await else {return false};
    if active.id!=expected_account_id {return false;}
    let Ok(home)=crate::auth::get_codex_home() else {return false};
    let Ok(store)=crate::auth::get_accounts_file() else {return false};
    let dir=store.with_file_name("auto-receipts");
    if fs::create_dir_all(&dir).is_err(){return false;}
    let binary=super::codex_binary();
    if !binary.is_absolute() || !binary.is_file() {return false;}
    let latest=auto_chat_state(session_id.clone()).await;
    if latest.state!="quota" || latest.stamp!=stamp {return false;}
    // Atomic, persistent reservation. An uncertain CLI timeout must never cause a duplicate.
    let receipt=dir.join(format!("{session_id}-{stamp}"));
    if fs::File::create_new(receipt).is_err(){return false;}
    let mut cmd=tokio::process::Command::new(binary);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.env("CODEX_HOME",home).kill_on_drop(true)
        .args(["queue","--thread",&session_id,"--message",&message]);
    let ok=matches!(tokio::time::timeout(std::time::Duration::from_secs(10),cmd.output()).await,
        Ok(Ok(out)) if out.status.success());
    if ok {let _=super::open_desktop_thread(session_id).await;}
    ok
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn auto_chat_guards() {
        let now=chrono::Utc::now();
        let event=|payload: Value|serde_json::json!({"timestamp":now.to_rfc3339(),"type":"event_msg","payload":payload}).to_string();
        let quota=event(serde_json::json!({"type":"error","codex_error_info":"usage_limit_exceeded"}));
        assert_eq!(classify(quota.as_bytes(),now.timestamp_millis()).state,"quota");
        assert_eq!(classify(quota.as_bytes(),now.timestamp_millis()+200000).state,"idle");
        for (kind,want) in [("task_started","busy"),("user_message","busy"),("turn_aborted","idle"),("task_complete","idle")] {
            let tail=event(serde_json::json!({"type":kind,"message":"usage_limit_exceeded"}));
            assert_eq!(classify(format!("{quota}\n{tail}").as_bytes(),now.timestamp_millis()).state,want);
        }
        assert_eq!(classify(format!("{quota}\n{{").as_bytes(),now.timestamp_millis()).state,"busy");
    }
}
