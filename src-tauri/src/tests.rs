use crate::{
    api::dispatch,
    parser::summary,
    store::{choose_dir, Store},
    validation::{self, MAX_MD},
};
use serde_json::{json, Value};
use std::fs;
use tempfile::tempdir;

fn report() -> Value {
    json!({"title":"终检","projectId":"diskdesk","role":"GPT","round":2,"version":"v1.0","type":"终检",
        "markdown":"# 检查\r\n\r\n**结论**：待核实。\r\n\r\n- BUG-01 P1\r\nNEW-02 P0\n"})
}
fn call(store: &Store, path: &str, method: &str, value: Value) -> Value {
    dispatch(store, path, method, value).unwrap()
}
fn get(store: &Store, path: &str) -> Value {
    call(store, path, "GET", Value::Null)
}

#[test]
fn paths_obey_override_portable_and_installed_priority() {
    let dir = tempdir().unwrap();
    let bin = dir.path();
    let app = bin.join("app");
    assert_eq!(choose_dir(None, bin, &app, false), app.join("data"));
    assert_eq!(choose_dir(None, bin, &app, true), bin.join("data"));
    fs::write(bin.join("portable.flag"), "").unwrap();
    assert_eq!(choose_dir(None, bin, &app, false), bin.join("data"));
    assert_eq!(choose_dir(Some(app.clone()), bin, &app, true), app);
}
#[test]
fn seed_and_empty_collections_survive_restart() {
    let dir = tempdir().unwrap();
    let store = Store::open(dir.path()).unwrap();
    let initial = get(&store, "backup/export");
    assert_eq!(
        initial,
        serde_json::from_str::<Value>(include_str!("seed.json")).unwrap()
    );
    assert_eq!(initial["templates"].as_array().unwrap().len(), 4);
    call(&store, "projects/diskdesk", "DELETE", Value::Null);
    call(&store, "phrase-rules", "PUT", json!([]));
    let reopened = Store::open(dir.path()).unwrap();
    assert_eq!(get(&reopened, "projects"), json!([]));
    assert_eq!(get(&reopened, "phrase-rules"), json!([]));
}
#[test]
fn project_and_template_crud() {
    let dir = tempdir().unwrap();
    let store = Store::open(dir.path()).unwrap();
    for (resource, field) in [("projects", "name"), ("templates", "title")] {
        let mut input = get(&store, resource)[0].clone();
        assert!(dispatch(&store, resource, "POST", input.clone()).is_err());
        input.as_object_mut().unwrap().shift_remove("id");
        let created = call(&store, resource, "POST", input.clone());
        let path = format!("{resource}/{}", created["id"].as_str().unwrap());
        assert_eq!(get(&store, &path), created);
        input[field] = json!("变更");
        call(&store, &path, "PUT", input);
        assert_eq!(get(&store, &path)[field], "变更");
        call(&store, &path, "DELETE", Value::Null);
        assert!(dispatch(&store, &path, "GET", Value::Null).is_err());
    }
}
#[test]
fn rule_replacement_is_strict_and_atomic() {
    let dir = tempdir().unwrap();
    let store = Store::open(dir.path()).unwrap();
    let rules = json!([{"id":"r","from":"a","to":"b","enabled":true}]);
    call(&store, "phrase-rules", "PUT", rules.clone());
    assert!(dispatch(&store, "phrase-rules", "PUT", json!([rules[0], rules[0]])).is_err());
    assert_eq!(get(&store, "phrase-rules"), rules);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 4);
}
#[test]
fn report_lifecycle_search_and_diff_inputs() {
    let dir = tempdir().unwrap();
    let s = Store::open(dir.path()).unwrap();
    let a = call(&s, "reports", "POST", report());
    let mut input = report();
    input["markdown"] = json!(format!("{}Needle", "文".repeat(900)));
    let b = call(&s, "reports", "POST", input);
    let left = a["id"].as_str().unwrap();
    let right = b["id"].as_str().unwrap();
    let file = dir.path().join(a["filePath"].as_str().unwrap());
    assert_eq!(fs::read_to_string(&file).unwrap(), a["markdown"]);
    let matches = get(&s, "reports?projectId=diskdesk&q=needle");
    assert_eq!(matches.as_array().unwrap().len(), 1);
    assert!(matches[0].get("markdown").is_none());
    assert_eq!(get(&s, &format!("reports/{left}")), a);
    assert!(dispatch(&s, "projects/diskdesk", "DELETE", Value::Null).is_err());
    assert_eq!(
        get(&s, &format!("reports/compare?left={left}&right={right}")),
        json!([a["markdown"], b["markdown"]])
    );
    call(&s, &format!("reports/{left}"), "DELETE", Value::Null);
    assert!(!file.exists());
}
#[test]
fn restore_removes_obsolete_files_and_round_trips() {
    let dir = tempdir().unwrap();
    let s = Store::open(dir.path()).unwrap();
    let empty = get(&s, "backup/export");
    let r = call(&s, "reports", "POST", report());
    let file = dir.path().join(r["filePath"].as_str().unwrap());
    let bundle = get(&s, "backup/export");
    call(&s, "backup/import", "POST", empty);
    assert!(!file.exists());
    call(&s, "backup/import", "POST", bundle.clone());
    assert_eq!(Store::open(dir.path()).unwrap().load().unwrap(), bundle);
    assert!(file.exists());
}
#[test]
fn malformed_backups_leave_snapshot_intact() {
    let dir = tempdir().unwrap();
    let s = Store::open(dir.path()).unwrap();
    call(&s, "reports", "POST", report());
    let snapshot = get(&s, "backup/export");
    for (field, value) in [
        ("projectId", json!("unknown")),
        ("filePath", json!("../target.md")),
        ("id", json!("aux")),
        ("markdown", json!("bad")),
        ("role", json!("other")),
        ("createdAt", json!("not a date")),
        ("round", json!(0)),
        ("extra", json!(true)),
    ] {
        let mut bad = snapshot.clone();
        bad["reports"][0][field] = value;
        assert!(
            dispatch(&s, "backup/import", "POST", bad).is_err(),
            "{field}"
        );
    }
    assert_eq!(get(&s, "backup/export"), snapshot);
    assert!(!dir.path().join(".pending.json").exists());
}
#[test]
fn accepts_web_minute_precision_and_rejects_invalid_dates() {
    let dir = tempdir().unwrap();
    let s = Store::open(dir.path()).unwrap();
    call(&s, "reports", "POST", report());
    let mut data = s.load().unwrap();
    data["reports"][0]["createdAt"] = json!("2024-02-29T10:00Z");
    validation::bundle(&data).unwrap();
    data["reports"][0]["createdAt"] = json!("2025-02-29T10:00Z");
    assert!(validation::bundle(&data).is_err());
}
#[test]
fn split_surrogates_preserve_web_json_and_literal_escapes() {
    use crate::wire::{decode, encode};
    let dir = tempdir().unwrap();
    let db = Store::open(dir.path()).unwrap();
    let mut input = report();
    input["markdown"] = json!(format!("{}😀{}😀", "中".repeat(299), "a".repeat(298)));
    call(&db, "reports", "POST", input);
    let bundle = db.load().unwrap();
    let raw = encode(&bundle, true).unwrap();
    assert_eq!(raw.matches(r"\ud83d").count(), 2);
    assert_eq!(decode(&raw).unwrap(), bundle);
    let literal = json!({"conclusion":r"abc\ud83d","snippet":r"abc\u0000d83d","notes":"\0d83d"});
    assert_eq!(decode(&encode(&literal, false).unwrap()).unwrap(), literal);
    assert!(decode(r#"{"markdown":"\ud83d"}"#).is_err());
}
#[test]
fn javascript_whitespace_and_bom_compatibility() {
    let parsed = summary("\u{feff}# 标题\n\nP2\r中文\rBUG-02");
    assert_eq!(parsed["conclusion"], "标题");
    assert_eq!(parsed["snippet"], "# 标题 P2 中文 BUG-02");
    assert_eq!(
        summary("\u{0085}正文\u{feff}")["conclusion"],
        "\u{0085}正文"
    );
}
#[test]
fn parses_js_style_bug_ids_severity_and_fences() {
    let text="# 复核\n\n**暂缓**\n有疑点。\n\n[P1] bug-ui-02.1\nBUG-UI-02.1 P0\n~~~\nBUG-03 P1\n~~~\nNEW-02 P2\n[P1]";
    let s = summary(text);
    assert_eq!(s["bugIds"], json!(["BUG-UI-02.1", "NEW-02"]));
    assert_eq!(s["severity"], json!({"P0":1,"P1":1,"P2":1}));
    assert_eq!(s["conclusion"], "暂缓 有疑点。");
}
#[test]
fn validates_utf16_fields_and_utf8_payloads() {
    let mut input = report();
    input["markdown"] = json!("字".repeat(MAX_MD / 3 + 1));
    assert!(validation::report_input(&input).is_err());
    let mut bundle: Value = serde_json::from_str(include_str!("seed.json")).unwrap();
    bundle["projects"][0]["name"] = json!("😀".repeat(101));
    assert!(validation::bundle(&bundle).is_err());
}
#[test]
fn journal_replay_and_corrupt_disk_guard() {
    let dir = tempdir().unwrap();
    let s = Store::open(dir.path()).unwrap();
    let mut next = s.load().unwrap();
    next["templates"] = json!([]);
    fs::write(dir.path().join(".pending.json"), next.to_string()).unwrap();
    assert_eq!(s.load().unwrap(), next);
    assert!(!dir.path().join(".pending.json").exists());
    fs::write(dir.path().join("projects.json"), "{").unwrap();
    assert!(Store::open(dir.path()).is_err());
    assert_eq!(
        fs::read_to_string(dir.path().join("projects.json")).unwrap(),
        "{"
    );
}
#[test]
fn hard_links_and_traversal_are_refused() {
    let dir = tempdir().unwrap();
    let s = Store::open(&dir.path().join("data")).unwrap();
    assert!(dispatch(&s, "reports/../../project", "GET", Value::Null).is_err());
    fs::hard_link(
        dir.path().join("data/projects.json"),
        dir.path().join("copy"),
    )
    .unwrap();
    assert!(s.load().is_err());
    for id in [
        "../file",
        "C:\\file",
        "con",
        "nul",
        "COM1",
        "test.json",
        "foo/bar",
        "",
    ] {
        assert!(validation::id(id).is_err())
    }
}
#[test]
fn internal_navigation_is_limited_to_app_origin() {
    for url in [
        "https://example.com/",
        "file:///C:/test",
        "http://tauri.localhost.example/",
    ] {
        assert!(!crate::internal(&url.parse().unwrap()))
    }
    assert!(crate::internal(&"http://tauri.localhost/".parse().unwrap()));
}
