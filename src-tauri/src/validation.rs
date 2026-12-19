//! Strict wire-format validation. All mutations and recovery snapshots pass through here.
use crate::parser::{summary, trim_js};
use regex::Regex;
use serde_json::Value;
use std::{collections::HashSet, sync::LazyLock};

pub type Result<T> = std::result::Result<T, String>;
pub const MAX_BACKUP: usize = 16 * 1024 * 1024;
pub const MAX_REQUEST: usize = 4 * 1024 * 1024;
pub const MAX_MD: usize = 512 * 1024;

pub fn require(ok: bool, message: &str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(message.into())
    }
}
pub fn exact(v: &Value, keys: &str) -> Result<()> {
    let obj = v.as_object().ok_or("需要 JSON 对象")?;
    require(
        keys.split_whitespace().count() == obj.len()
            && keys.split_whitespace().all(|k| obj.contains_key(k)),
        "字段缺失或包含未知字段",
    )
}
pub fn id(s: &str) -> Result<&str> {
    static RESERVED: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^(con|prn|aux|nul|com[0-9]|lpt[0-9])$").unwrap());
    require(
        (1..=64).contains(&s.len())
            && s.bytes().enumerate().all(|(i, b)| {
                b.is_ascii_lowercase() || b.is_ascii_digit() || (i > 0 && matches!(b, b'_' | b'-'))
            })
            && !RESERVED.is_match(s),
        "无效 ID",
    )?;
    Ok(s)
}
fn field(v: &Value, key: &str, max: usize, required: bool) -> Result<()> {
    let s = v[key]
        .as_str()
        .ok_or_else(|| format!("{key} 必须为字符串"))?;
    require(
        s.encode_utf16().count() <= max
            && (!required || (!trim_js(s).is_empty() && !s.contains('\0'))),
        &format!("{key} 为空、超长或含无效字符"),
    )
}
fn role(v: &Value) -> Result<()> {
    require(
        matches!(
            v["role"].as_str(),
            Some("Gemini" | "GPT" | "Antigravity" | "Release")
        ),
        "无效角色",
    )
}
fn array(v: &Value, limit: usize) -> Result<&Vec<Value>> {
    let items = v.as_array().ok_or("需要列表")?;
    require(items.len() <= limit, "列表超出上限")?;
    Ok(items)
}
fn collection(v: &Value) -> Result<&Vec<Value>> {
    let rows = array(v, 5000)?;
    let mut ids = HashSet::new();
    for row in rows {
        let key = id(row["id"].as_str().unwrap_or_default())?;
        require(ids.insert(key), "ID 重复")?
    }
    Ok(rows)
}
fn project(v: &Value) -> Result<()> {
    exact(
        v,
        "name repoPath version techStack invariants verifyCmds excludedPaths notes id",
    )?;
    field(v, "name", 200, true)?;
    field(v, "repoPath", 2048, true)?;
    field(v, "version", 100, true)?;
    for k in ["techStack", "invariants", "notes"] {
        field(v, k, 16000, false)?
    }
    for k in ["verifyCmds", "excludedPaths"] {
        for val in array(&v[k], 100)? {
            let s = val.as_str().ok_or("列表元素应为字符串")?;
            require(
                s.encode_utf16().count() <= 1024 && !s.contains('\0') && !trim_js(s).is_empty(),
                "命令或路径无效",
            )?
        }
    }
    Ok(())
}
fn template(v: &Value) -> Result<()> {
    exact(v, "role title body description id")?;
    role(v)?;
    field(v, "title", 200, true)?;
    field(v, "body", 64000, true)?;
    field(v, "description", 16000, false)
}
fn rules(v: &Value) -> Result<()> {
    let items = collection(v)?;
    require(items.len() <= 200, "规则超出 200 条")?;
    let mut seen = HashSet::new();
    for item in items {
        exact(item, "id from to enabled")?;
        field(item, "from", 120, true)?;
        field(item, "to", 300, false)?;
        require(
            item["enabled"].is_boolean() && seen.insert(item["from"].as_str()),
            "原词重复或启用状态无效",
        )?
    }
    Ok(())
}
pub fn report_input(v: &Value) -> Result<()> {
    exact(v, "projectId version round role type title markdown")?;
    field(v, "markdown", MAX_MD, true)?;
    require(
        v["markdown"].as_str().unwrap().len() <= MAX_MD,
        "Markdown 超出 512 KiB",
    )
}
pub fn report_path(row: &Value) -> Result<&str> {
    let key = id(row["id"].as_str().unwrap_or_default())?;
    let path = row["filePath"].as_str().ok_or("缺少报告路径")?;
    require(
        key != "compare" && path == format!("reports/{key}.md"),
        "非法报告路径",
    )?;
    Ok(path)
}
pub fn index(v: &Value) -> Result<&Vec<Value>> {
    let rows = collection(v)?;
    for row in rows {
        exact(
            row,
            "projectId version round role type title id summary createdAt filePath",
        )?;
        report_path(row)?;
    }
    Ok(rows)
}
pub fn bundle(v: &Value) -> Result<()> {
    exact(v, "schemaVersion projects templates phraseRules reports")?;
    require(v["schemaVersion"] == 1, "只支持 schemaVersion 1")?;
    let mut projects = HashSet::new();
    for p in collection(&v["projects"])? {
        project(p)?;
        projects.insert(p["id"].as_str().unwrap());
    }
    for t in collection(&v["templates"])? {
        template(t)?
    }
    rules(&v["phraseRules"])?;
    for r in collection(&v["reports"])? {
        exact(
            r,
            "projectId version round role type title id summary createdAt filePath markdown",
        )?;
        report_path(r)?;
        require(
            projects.contains(r["projectId"].as_str().unwrap_or_default()),
            "报告引用了不存在的项目",
        )?;
        role(r)?;
        field(r, "title", 200, true)?;
        field(r, "version", 100, true)?;
        require(
            matches!(r["round"].as_u64(), Some(1..=9999)),
            "轮次范围为 1 到 9999",
        )?;
        require(
            matches!(
                r["type"].as_str(),
                Some("只读审查" | "问题分诊" | "修复记录" | "终检" | "发版" | "其他")
            ),
            "无效报告类型",
        )?;
        let time = r["createdAt"].as_str().unwrap_or_default();
        static ISO: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?Z$")
                .unwrap()
        });
        require(
            ISO.is_match(time)
                && chrono::NaiveDate::parse_from_str(&time[..10], "%Y-%m-%d").is_ok(),
            "创建时间无效",
        )?;
        field(r, "markdown", MAX_MD, true)?;
        let md = r["markdown"].as_str().unwrap();
        require(md.len() <= MAX_MD, "Markdown 超出 512 KiB")?;
        require(summary(md) == r["summary"], "报告摘要与正文不一致")?;
    }
    require(
        crate::wire::encode(v, true)?.len() <= MAX_BACKUP,
        "完整数据超过 16 MiB，请先精简数据",
    )
}
