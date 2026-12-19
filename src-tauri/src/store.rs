use crate::validation::{self as check, require, Result, MAX_BACKUP, MAX_MD};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

const PENDING: &str = ".pending.json";
const INDEX: &str = "reports/index.json";
const TABLES: [(&str, &str); 3] = [
    ("projects", "projects.json"),
    ("templates", "templates.json"),
    ("phraseRules", "phrase-rules.json"),
];

pub fn choose_dir(
    override_dir: Option<PathBuf>,
    bin: &Path,
    app_data: &Path,
    portable: bool,
) -> PathBuf {
    if let Some(p) = override_dir.filter(|p| !p.as_os_str().is_empty()) {
        return p;
    }
    if portable || bin.join("portable.flag").is_file() {
        bin.join("data")
    } else {
        app_data.join("data")
    }
}
fn err(e: impl std::fmt::Display) -> String {
    format!("本地文件读写失败：{e}")
}

#[cfg(windows)]
fn linked(file: &File) -> Result<bool> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info = std::mem::MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::uninit();
    // The borrowed handle remains live. Windows fills the structure on success.
    unsafe {
        if GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) == 0 {
            return Err(err(io::Error::last_os_error()));
        }
        Ok(info.assume_init().nNumberOfLinks > 1)
    }
}
#[cfg(unix)]
fn linked(file: &File) -> Result<bool> {
    use std::os::unix::fs::MetadataExt;
    Ok(file.metadata().map_err(err)?.nlink() > 1)
}
fn inspect(path: &Path, dir: bool) -> Result<bool> {
    let meta = match path.symlink_metadata() {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(err(e)),
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        require(meta.file_attributes() & 0x400 == 0, "拒绝重解析点")?;
    }
    require(
        !meta.is_symlink() && if dir { meta.is_dir() } else { meta.is_file() },
        "拒绝文件链接或无效路径",
    )?;
    if !dir {
        require(!linked(&File::open(path).map_err(err)?)?, "拒绝硬链接")?
    }
    Ok(true)
}
fn directories(path: &Path, create: bool) -> Result<()> {
    let ancestors: Vec<_> = path.ancestors().collect();
    for part in ancestors.into_iter().rev() {
        if !inspect(part, true)? {
            require(create, "数据目录缺失")?;
            fs::create_dir(part).map_err(err)?;
        }
    }
    Ok(())
}
pub fn metadata(record: &Value) -> Value {
    let mut row = record.clone();
    if let Some(fields) = row.as_object_mut() {
        fields.shift_remove("markdown");
    }
    row
}
pub struct Store {
    root: PathBuf,
}
impl Store {
    pub fn open(root: &Path) -> Result<Self> {
        let root = std::path::absolute(root).map_err(err)?;
        require(
            !root
                .components()
                .any(|p| matches!(p, std::path::Component::ParentDir)),
            "数据路径需规范化",
        )?;
        directories(&root, true)?;
        let fresh = fs::read_dir(&root).map_err(err)?.next().is_none();
        directories(&root.join("reports"), fresh)?;
        let store = Self { root };
        if fresh {
            let seed: Value = serde_json::from_str(include_str!("seed.json")).map_err(err)?;
            store.save(&seed, None)?;
        } else {
            store.load()?;
        }
        Ok(store)
    }
    pub fn directory(&self) -> Result<String> {
        directories(&self.root, false)?;
        Ok(self.root.to_string_lossy().into_owned())
    }
    fn file(&self, name: &str) -> Result<PathBuf> {
        if name != PENDING && name != INDEX && !TABLES.iter().any(|(_, file)| name == *file) {
            let key = name
                .strip_prefix("reports/")
                .and_then(|s| s.strip_suffix(".md"))
                .ok_or("非法文件路径")?;
            check::id(key)?;
            require(key != "compare", "非法报告 ID")?;
        }
        let path = self.root.join(name);
        directories(path.parent().ok_or("路径无效")?, false)?;
        inspect(&path, false)?;
        Ok(path)
    }
    fn read(&self, name: &str, limit: usize) -> Result<String> {
        let file = File::open(self.file(name)?).map_err(err)?;
        let mut out = String::new();
        file.take((limit + 1) as u64)
            .read_to_string(&mut out)
            .map_err(err)?;
        require(out.len() <= limit, "文件过大")?;
        Ok(out)
    }
    fn json(&self, name: &str) -> Result<Value> {
        crate::wire::decode(&self.read(name, MAX_BACKUP)?)
            .map_err(|e| format!("{name} 格式损坏：{e}"))
    }
    fn atomic(&self, name: &str, bytes: &[u8]) -> Result<()> {
        let path = self.file(name)?;
        let mut tmp = NamedTempFile::new_in(path.parent().ok_or("路径无效")?).map_err(err)?;
        tmp.write_all(bytes).map_err(err)?;
        tmp.as_file().sync_all().map_err(err)?;
        tmp.persist(path).map_err(err)?;
        Ok(())
    }
    fn write_json(&self, name: &str, data: &Value) -> Result<()> {
        self.atomic(name, crate::wire::encode(data, true)?.as_bytes())
    }
    pub fn load(&self) -> Result<Value> {
        if self.file(PENDING)?.exists() {
            let next = self.json(PENDING)?;
            check::bundle(&next)?;
            self.apply(&next, None)?;
        }
        let mut data = json!({"schemaVersion":1});
        for (key, file) in TABLES {
            data[key] = self.json(file)?;
        }
        let mut records = self.json(INDEX)?;
        check::index(&records)?;
        let mut budget = MAX_BACKUP;
        for r in records.as_array_mut().unwrap() {
            let md = self.read(check::report_path(r)?, budget.min(MAX_MD))?;
            budget -= md.len();
            r["markdown"] = Value::String(md);
        }
        data["reports"] = records;
        check::bundle(&data)?;
        Ok(data)
    }
    pub fn save(&self, next: &Value, previous: Option<&Value>) -> Result<()> {
        check::bundle(next)?;
        for (_, name) in TABLES {
            self.file(name)?;
        }
        self.file(INDEX)?;
        for r in next["reports"].as_array().unwrap() {
            self.file(check::report_path(r)?)?;
        }
        // Same redo journal as Node. It is removed only after the index is installed.
        self.write_json(PENDING, next)?;
        self.apply(next, previous)
    }
    fn apply(&self, next: &Value, previous: Option<&Value>) -> Result<()> {
        let before = if self.file(INDEX)?.exists() {
            self.json(INDEX)?
        } else {
            json!([])
        };
        let old = check::index(&before)?;
        let rows = next["reports"].as_array().unwrap();
        let existing: std::collections::HashMap<_, _> = previous
            .and_then(|p| p["reports"].as_array())
            .into_iter()
            .flatten()
            .map(|r| (r["id"].as_str().unwrap(), &r["markdown"]))
            .collect();
        let mut keep = std::collections::HashSet::new();
        for r in rows {
            let key = r["id"].as_str().unwrap();
            keep.insert(key);
            if existing.get(key).copied() != Some(&r["markdown"]) {
                self.atomic(
                    check::report_path(r)?,
                    r["markdown"].as_str().unwrap().as_bytes(),
                )?;
            }
        }
        for row in old {
            if !keep.contains(row["id"].as_str().unwrap()) {
                let file = self.file(check::report_path(row)?)?;
                if file.exists() {
                    fs::remove_file(file).map_err(err)?;
                }
            }
        }
        for (key, name) in TABLES {
            if previous.is_none_or(|p| p[key] != next[key]) {
                self.write_json(name, &next[key])?;
            }
        }
        self.write_json(INDEX, &Value::Array(rows.iter().map(metadata).collect()))?;
        fs::remove_file(self.file(PENDING)?).map_err(err)
    }
}
