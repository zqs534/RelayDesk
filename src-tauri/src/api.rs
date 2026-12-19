use crate::{
    parser,
    store::{metadata, Store},
    validation::{self as check, require, Result, MAX_BACKUP, MAX_REQUEST},
};
use serde_json::{json, Value};
use uuid::Uuid;

fn find(rows: &[Value], key: &str) -> Result<usize> {
    check::id(key)?;
    rows.iter()
        .position(|r| r["id"] == key)
        .ok_or_else(|| "记录不存在".into())
}

fn edit(
    data: &mut Value,
    resource: &str,
    key: Option<&str>,
    method: &str,
    mut body: Value,
) -> Result<Value> {
    let table = if resource == "phrase-rules" {
        "phraseRules"
    } else {
        resource
    };
    let ok = json!({"ok":true});
    match (method, resource, key) {
        ("POST", "backup", Some("import")) => *data = body,
        ("PUT", "phrase-rules", None) => {
            data[table] = body.clone();
            return Ok(body);
        }
        ("DELETE", "projects" | "templates" | "reports", Some(id)) => {
            if resource == "projects" {
                require(
                    !data["reports"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|r| r["projectId"] == id),
                    "该项目仍有关联报告，请先备份并删除报告",
                )?;
            }
            let rows = data[table].as_array_mut().unwrap();
            let index = find(rows, id)?;
            rows.remove(index);
        }
        ("POST", "projects" | "templates", None) | ("PUT", "projects" | "templates", Some(_)) => {
            require(body.is_object() && body.get("id").is_none(), "不能指定 id")?;
            let rows = data[table].as_array_mut().unwrap();
            if let Some(id) = key {
                let idx = find(rows, id)?;
                body["id"] = json!(id);
                rows[idx] = body.clone();
            } else {
                body["id"] = json!(Uuid::new_v4().to_string());
                rows.push(body.clone());
            }
            return Ok(body);
        }
        ("POST", "reports", None) => {
            check::report_input(&body)?;
            let id = Uuid::new_v4().to_string();
            body["id"] = json!(id);
            body["filePath"] = json!(format!("reports/{id}.md"));
            body["createdAt"] =
                json!(chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
            body["summary"] = parser::summary(body["markdown"].as_str().unwrap());
            data["reports"]
                .as_array_mut()
                .unwrap()
                .insert(0, body.clone());
            return Ok(body);
        }
        _ => return Err("不支持的写入操作".into()),
    }
    Ok(ok)
}

pub fn dispatch(store: &Store, path: &str, method: &str, body: Value) -> Result<Value> {
    if method == "GET" && path == "health" {
        return Ok(json!({"ok":true,"version":env!("CARGO_PKG_VERSION")}));
    }
    let (route, query) = path.split_once('?').unwrap_or((path, ""));
    let (resource, key) = route
        .split_once('/')
        .map_or((route, None), |(a, b)| (a, Some(b)));
    let param = |name: &str| {
        url::form_urlencoded::parse(query.as_bytes())
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.into_owned())
    };
    let data = store.load()?;
    if method != "GET" {
        let limit = if route == "backup/import" {
            MAX_BACKUP
        } else {
            MAX_REQUEST
        };
        require(
            crate::wire::encode(&body, false)?.len() <= limit,
            "请求体过大",
        )?;
        let mut next = data.clone();
        let result = edit(&mut next, resource, key, method, body)?;
        store.save(&next, Some(&data))?;
        return Ok(result);
    }
    match (resource, key) {
        ("backup", Some("export")) => Ok(data),
        ("phrase-rules", None) => Ok(data["phraseRules"].clone()),
        ("projects" | "templates", None) => Ok(data[resource].clone()),
        ("reports", Some("compare")) => {
            let rows = data["reports"].as_array().unwrap();
            let left = find(rows, &param("left").unwrap_or_default())?;
            let right = find(rows, &param("right").unwrap_or_default())?;
            require(left != right, "请选择两份不同的报告")?;
            // One snapshot; the UI uses the very same diffLines as the HTTP backend.
            Ok(json!([rows[left]["markdown"], rows[right]["markdown"]]))
        }
        ("projects" | "templates" | "reports", Some(id)) => {
            let rows = data[resource].as_array().unwrap();
            Ok(rows[find(rows, id)?].clone())
        }
        ("reports", None) => {
            let project = param("projectId");
            if let Some(p) = &project {
                check::id(p)?;
            }
            let term = parser::trim_js(&param("q").unwrap_or_default()).to_lowercase();
            let mut rows: Vec<_> = data["reports"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|r| project.as_ref().is_none_or(|id| r["projectId"] == *id))
                .filter(|r| {
                    term.is_empty()
                        || ["title", "markdown", "role", "version", "type"]
                            .iter()
                            .any(|k| r[*k].as_str().unwrap().to_lowercase().contains(&term))
                })
                .map(metadata)
                .collect();
            rows.sort_by(|a, b| b["createdAt"].as_str().cmp(&a["createdAt"].as_str()));
            Ok(Value::Array(rows))
        }
        _ => Err("接口不存在".into()),
    }
}
