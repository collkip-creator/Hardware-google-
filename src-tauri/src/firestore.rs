use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const FIREBASE_CONFIG_JSON: &str = include_str!("../../firebase-applet-config.json");

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FirebaseConfig {
    pub project_id: String,
    pub api_key: String,
    pub firestore_database_id: String,
}

#[derive(Clone, Debug)]
pub struct CloudAuthSession {
    pub uid: String,
    pub email: String,
    pub name: String,
    pub id_token: String,
    pub refresh_token: String,
}

#[derive(Clone, Debug)]
pub struct FirestoreDocument {
    pub name: String,
    pub fields: Value,
    pub create_time: Option<String>,
    pub update_time: Option<String>,
}

pub fn firebase_config() -> Result<FirebaseConfig, String> {
    serde_json::from_str::<FirebaseConfig>(FIREBASE_CONFIG_JSON)
        .map_err(|e| format!("Invalid Firebase desktop configuration: {e}"))
}

pub fn tenant_id_for(uid: &str) -> String {
    uid.trim().to_lowercase()
}

pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let digest = hasher.finalize();
    hex_encode(&digest)
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

pub fn hex_decode(input: &str) -> Result<Vec<u8>, String> {
    let clean = input.trim();
    if clean.len() % 2 != 0 {
        return Err("Invalid cloud connection code format.".into());
    }
    let bytes = clean.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 2);
    let val = |c: u8| -> Option<u8> {
        match c {
            b'0'..=b'9' => Some(c - b'0'),
            b'a'..=b'f' => Some(c - b'a' + 10),
            b'A'..=b'F' => Some(c - b'A' + 10),
            _ => None,
        }
    };
    for pair in bytes.chunks_exact(2) {
        let hi = val(pair[0]).ok_or_else(|| "Invalid cloud connection code characters.".to_string())?;
        let lo = val(pair[1]).ok_or_else(|| "Invalid cloud connection code characters.".to_string())?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}

pub fn base64url_decode(input: &str) -> Result<Vec<u8>, String> {
    let clean = input.trim().trim_end_matches('=');
    let mut out = Vec::with_capacity((clean.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in clean.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'-' | b'+' => 62,
            b'_' | b'/' => 63,
            _ => return Err("Invalid base64url character in token.".into()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

pub fn uid_from_id_token(id_token: &str) -> Option<String> {
    let payload_b64 = id_token.split('.').nth(1)?;
    let raw = base64url_decode(payload_b64).ok()?;
    let claims: Value = serde_json::from_slice(&raw).ok()?;
    claims
        .get("user_id")
        .or_else(|| claims.get("sub"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub fn unix_now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub fn format_iso_utc(epoch_secs: u64) -> String {
    let days = (epoch_secs / 86400) as i64;
    let rem = epoch_secs % 86400;
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    let z = days + 719468;
    let era = (if z >= 0 { z } else { z - 146096 }) / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    if m <= 2 {
        y += 1;
    }
    format!("{y:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}Z")
}

pub fn now_iso_utc() -> String {
    format_iso_utc(unix_now_secs())
}

pub fn plus_secs_iso_utc(delta_secs: u64) -> String {
    format_iso_utc(unix_now_secs().saturating_add(delta_secs))
}

pub fn parse_iso_epoch_secs(iso: &str) -> Option<i64> {
    let trimmed = iso.trim();
    if trimmed.len() < 10 {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if bytes.get(4) != Some(&b'-') || bytes.get(7) != Some(&b'-') {
        return None;
    }
    let year: i64 = trimmed[0..4].parse().ok()?;
    let month: i64 = trimmed[5..7].parse().ok()?;
    let day: i64 = trimmed[8..10].parse().ok()?;
    let (hour, min, sec) = if trimmed.len() >= 19
        && (bytes.get(10) == Some(&b'T') || bytes.get(10) == Some(&b' '))
        && bytes.get(13) == Some(&b':')
        && bytes.get(16) == Some(&b':')
    {
        (
            trimmed[11..13].parse::<i64>().ok()?,
            trimmed[14..16].parse::<i64>().ok()?,
            trimmed[17..19].parse::<i64>().ok()?,
        )
    } else {
        (0, 0, 0)
    };
    let y = year - if month <= 2 { 1 } else { 0 };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let m_adj = month + if month > 2 { -3 } else { 9 };
    let doy = (153 * m_adj + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + hour * 3600 + min * 60 + sec)
}

pub fn is_timestamp_in_past(iso: &str) -> bool {
    parse_iso_epoch_secs(iso)
        .map(|ts| ts <= unix_now_secs() as i64)
        .unwrap_or(false)
}

pub fn is_timestamp_in_future(iso: &str) -> bool {
    parse_iso_epoch_secs(iso)
        .map(|ts| ts > unix_now_secs() as i64)
        .unwrap_or(false)
}

pub fn build_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Could not initialise the cloud network connection: {e}"))
}

pub fn documents_base_path(cfg: &FirebaseConfig) -> String {
    format!(
        "projects/{}/databases/{}/documents",
        cfg.project_id, cfg.firestore_database_id
    )
}

pub fn documents_base_url(cfg: &FirebaseConfig) -> String {
    format!(
        "https://firestore.googleapis.com/v1/{}",
        documents_base_path(cfg)
    )
}

pub fn doc_full_name(cfg: &FirebaseConfig, relative_doc_path: &str) -> String {
    format!(
        "{}/{}",
        documents_base_path(cfg),
        relative_doc_path.trim_start_matches('/')
    )
}

pub fn json_to_firestore_value(value: &Value) -> Value {
    match value {
        Value::Null => json!({ "nullValue": null }),
        Value::Bool(b) => json!({ "booleanValue": b }),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                json!({ "integerValue": i.to_string() })
            } else if let Some(u) = n.as_u64() {
                if u <= i64::MAX as u64 {
                    json!({ "integerValue": u.to_string() })
                } else {
                    json!({ "doubleValue": u as f64 })
                }
            } else if let Some(f) = n.as_f64() {
                if f.is_finite() {
                    json!({ "doubleValue": f })
                } else {
                    json!({ "nullValue": null })
                }
            } else {
                json!({ "nullValue": null })
            }
        }
        Value::String(s) => json!({ "stringValue": s }),
        Value::Array(arr) => {
            let values: Vec<Value> = arr.iter().map(json_to_firestore_value).collect();
            json!({ "arrayValue": { "values": values } })
        }
        Value::Object(obj) => {
            let mut fields = Map::new();
            for (k, v) in obj {
                fields.insert(k.clone(), json_to_firestore_value(v));
            }
            json!({ "mapValue": { "fields": fields } })
        }
    }
}

pub fn json_map_to_firestore_fields(obj: &Map<String, Value>) -> Map<String, Value> {
    let mut fields = Map::new();
    for (k, v) in obj {
        fields.insert(k.clone(), json_to_firestore_value(v));
    }
    fields
}

pub fn firestore_value_to_json(val: &Value) -> Value {
    let Some(obj) = val.as_object() else {
        return Value::Null;
    };
    if obj.contains_key("nullValue") {
        return Value::Null;
    }
    if let Some(b) = obj.get("booleanValue").and_then(|v| v.as_bool()) {
        return Value::Bool(b);
    }
    if let Some(s) = obj.get("stringValue").and_then(|v| v.as_str()) {
        return Value::String(s.to_string());
    }
    if let Some(s) = obj.get("timestampValue").and_then(|v| v.as_str()) {
        return Value::String(s.to_string());
    }
    if let Some(i_val) = obj.get("integerValue") {
        if let Some(s) = i_val.as_str() {
            if let Ok(parsed) = s.parse::<i64>() {
                return json!(parsed);
            }
        } else if let Some(parsed) = i_val.as_i64() {
            return json!(parsed);
        }
    }
    if let Some(d_val) = obj.get("doubleValue") {
        if let Some(f) = d_val.as_f64() {
            if let Some(num) = serde_json::Number::from_f64(f) {
                return Value::Number(num);
            }
        } else if let Some(s) = d_val.as_str() {
            if let Ok(f) = s.parse::<f64>() {
                if let Some(num) = serde_json::Number::from_f64(f) {
                    return Value::Number(num);
                }
            }
        }
    }
    if let Some(arr) = obj.get("arrayValue").and_then(|v| v.as_object()) {
        let items = arr
            .get("values")
            .and_then(|v| v.as_array())
            .map(|list| list.iter().map(firestore_value_to_json).collect())
            .unwrap_or_default();
        return Value::Array(items);
    }
    if let Some(map) = obj.get("mapValue").and_then(|v| v.as_object()) {
        let mut out = Map::new();
        if let Some(fields) = map.get("fields").and_then(|v| v.as_object()) {
            for (k, v) in fields {
                out.insert(k.clone(), firestore_value_to_json(v));
            }
        }
        return Value::Object(out);
    }
    if let Some(s) = obj.get("referenceValue").and_then(|v| v.as_str()) {
        return Value::String(s.to_string());
    }
    Value::Null
}

pub fn parse_firestore_document(raw: &Value) -> Result<FirestoreDocument, String> {
    let name = raw
        .get("name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Cloud document response is missing a name.".to_string())?
        .to_string();
    let mut map = Map::new();
    if let Some(fields) = raw.get("fields").and_then(|v| v.as_object()) {
        for (k, v) in fields {
            map.insert(k.clone(), firestore_value_to_json(v));
        }
    }
    Ok(FirestoreDocument {
        name,
        fields: Value::Object(map),
        create_time: raw
            .get("createTime")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        update_time: raw
            .get("updateTime")
            .and_then(|v| v.as_str())
            .map(str::to_string),
    })
}

pub async fn exchange_refresh_token(
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
    refresh_token: &str,
) -> Result<(String, String, u64, String), String> {
    let url = format!(
        "https://securetoken.googleapis.com/v1/token?key={}",
        cfg.api_key
    );
    let response = client
        .post(url)
        .json(&json!({
            "grant_type": "refresh_token",
            "refresh_token": refresh_token
        }))
        .send()
        .await
        .map_err(|e| format!("Could not contact Google authentication: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Unreadable response from Google authentication: {e}"))?;
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Cloud Google session has expired or is invalid.");
        return Err(format!(
            "Cloud Google sign-in required ({msg}). Reconnect your Google account."
        ));
    }
    let id_token = body
        .get("id_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Google authentication did not return an ID token.".to_string())?
        .to_string();
    let next_refresh = body
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(refresh_token)
        .to_string();
    let expires_in = body
        .get("expires_in")
        .and_then(|v| {
            v.as_str()
                .and_then(|s| s.parse::<u64>().ok())
                .or_else(|| v.as_u64())
        })
        .unwrap_or(3600);
    let user_id = body
        .get("user_id")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    Ok((id_token, next_refresh, expires_in, user_id))
}

pub async fn verify_account_via_id_token(
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
    id_token: &str,
) -> Result<(String, String, String, bool), String> {
    let url = format!(
        "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={}",
        cfg.api_key
    );
    let response = client
        .post(url)
        .json(&json!({ "idToken": id_token }))
        .send()
        .await
        .map_err(|e| format!("Could not verify Google account: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Unreadable response from Google account lookup: {e}"))?;
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Account verification failed.");
        return Err(format!("Could not verify Google account: {msg}"));
    }
    let user = body
        .get("users")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .ok_or_else(|| "Google account lookup returned no user profile.".to_string())?;
    let uid = user
        .get("localId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let email = user
        .get("email")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let name = user
        .get("displayName")
        .and_then(|v| v.as_str())
        .unwrap_or(&email)
        .to_string();
    let email_verified = user
        .get("emailVerified")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if uid.is_empty() {
        return Err("Google account profile has no user ID.".into());
    }
    Ok((uid, email, name, email_verified))
}

pub fn decode_cloud_connect_code(code: &str) -> Result<(String, String, String, String), String> {
    let trimmed = code.trim();
    let hex_part = trimmed
        .strip_prefix("HRMS-CLOUD:")
        .ok_or_else(|| "Enter a valid Desktop Cloud Connection Code starting with HRMS-CLOUD:.".to_string())?;
    let raw = hex_decode(hex_part)?;
    let parsed: Value = serde_json::from_slice(&raw)
        .map_err(|_| "The Desktop Cloud Connection Code is corrupted or incomplete.".to_string())?;
    let refresh_token = parsed
        .get("refreshToken")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "The connection code is missing a session token.".to_string())?
        .to_string();
    let uid = parsed
        .get("uid")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let email = parsed
        .get("email")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let name = parsed
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&email)
        .to_string();
    Ok((refresh_token, uid, email, name))
}

pub fn read_sync_key(connection: &Connection, key: &str) -> Result<Option<String>, String> {
    use rusqlite::OptionalExtension;
    connection
        .query_row("SELECT value FROM sync_state WHERE key=?1", [key], |row| row.get(0))
        .optional()
        .map_err(|e| e.to_string())
}

pub fn write_sync_key(connection: &Connection, key: &str, value: &str) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO sync_state(key,value,updated_at) VALUES(?1,?2,CURRENT_TIMESTAMP)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP",
            rusqlite::params![key, value],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn get_valid_cloud_session(
    db_mutex: &std::sync::Mutex<Connection>,
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
) -> Result<CloudAuthSession, String> {
    let (refresh_token, cached_token, cached_exp, cached_uid, cached_email, cached_name) = {
        let conn = db_mutex
            .lock()
            .map_err(|_| "Local database is busy".to_string())?;
        let refresh = read_sync_key(&conn, "cloud_refresh_token")?
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                "Connect your Google Cloud Account first before activating, pairing, or syncing."
                    .to_string()
            })?;
        let token = read_sync_key(&conn, "cloud_id_token")?.unwrap_or_default();
        let exp: u64 = read_sync_key(&conn, "cloud_id_token_expires_at")?
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        let uid = read_sync_key(&conn, "cloud_uid")?.unwrap_or_default();
        let email = read_sync_key(&conn, "cloud_email")?.unwrap_or_default();
        let name = read_sync_key(&conn, "cloud_name")?.unwrap_or_default();
        (refresh, token, exp, uid, email, name)
    };

    let now = unix_now_secs();
    if !cached_token.is_empty() && !cached_uid.is_empty() && cached_exp > now + 120 {
        let token_uid = uid_from_id_token(&cached_token).unwrap_or_else(|| cached_uid.clone());
        return Ok(CloudAuthSession {
            uid: token_uid,
            email: cached_email,
            name: cached_name,
            id_token: cached_token,
            refresh_token,
        });
    }

    let (id_token, next_refresh, expires_in, token_uid) =
        exchange_refresh_token(client, cfg, &refresh_token).await?;
    let resolved_uid = if !token_uid.is_empty() {
        token_uid
    } else {
        uid_from_id_token(&id_token).unwrap_or(cached_uid)
    };
    let next_exp = now.saturating_add(expires_in);
    let (uid, email, name) = if resolved_uid.is_empty() || cached_email.is_empty() {
        let (u, em, nm, verified) = verify_account_via_id_token(client, cfg, &id_token).await?;
        if !verified {
            return Err("A verified Google email address is required for cloud sync.".into());
        }
        (u, em, nm)
    } else {
        (resolved_uid, cached_email, cached_name)
    };

    {
        let conn = db_mutex
            .lock()
            .map_err(|_| "Local database is busy".to_string())?;
        write_sync_key(&conn, "cloud_refresh_token", &next_refresh)?;
        write_sync_key(&conn, "cloud_id_token", &id_token)?;
        write_sync_key(&conn, "cloud_id_token_expires_at", &next_exp.to_string())?;
        write_sync_key(&conn, "cloud_uid", &uid)?;
        write_sync_key(&conn, "cloud_email", &email)?;
        write_sync_key(&conn, "cloud_name", &name)?;
    }

    Ok(CloudAuthSession {
        uid,
        email,
        name,
        id_token,
        refresh_token: next_refresh,
    })
}

pub enum GetDocResult {
    Found(FirestoreDocument),
    NotFound,
    PermissionDenied(String),
}

pub async fn get_document(
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
    id_token: &str,
    relative_doc_path: &str,
) -> Result<GetDocResult, String> {
    let url = format!(
        "{}/{}",
        documents_base_url(cfg),
        relative_doc_path.trim_start_matches('/')
    );
    let response = client
        .get(url)
        .bearer_auth(id_token)
        .send()
        .await
        .map_err(|e| format!("Could not reach Cloud Firestore: {e}"))?;
    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Ok(GetDocResult::NotFound);
    }
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Unreadable Cloud Firestore response: {e}"))?;
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::UNAUTHORIZED {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Permission denied.")
            .to_string();
        return Ok(GetDocResult::PermissionDenied(msg));
    }
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Cloud Firestore request failed.");
        return Err(msg.to_string());
    }
    Ok(GetDocResult::Found(parse_firestore_document(&body)?))
}

pub fn split_collection_path(relative_collection_path: &str) -> Result<(Option<&str>, &str), String> {
    let trimmed = relative_collection_path.trim().trim_matches('/');
    if trimmed.is_empty() {
        return Err("Collection path cannot be empty.".into());
    }
    match trimmed.rsplit_once('/') {
        Some((parent, collection_id)) if !parent.is_empty() && !collection_id.is_empty() => {
            Ok((Some(parent), collection_id))
        }
        Some((_, collection_id)) if !collection_id.is_empty() => Ok((None, collection_id)),
        None => Ok((None, trimmed)),
        _ => Err("Invalid Cloud Firestore collection path.".into()),
    }
}

pub async fn list_collection(
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
    id_token: &str,
    relative_collection_path: &str,
    page_size: usize,
) -> Result<Vec<FirestoreDocument>, String> {
    let (parent_relative_doc_path, collection_id) = split_collection_path(relative_collection_path)?;
    let url = match parent_relative_doc_path {
        Some(parent) => format!("{}/{}:runQuery", documents_base_url(cfg), parent),
        None => format!("{}:runQuery", documents_base_url(cfg)),
    };
    let limit = (page_size.clamp(1, 1000)) as i64;
    let query_body = json!({
        "structuredQuery": {
            "from": [{ "collectionId": collection_id }],
            "limit": limit
        }
    });
    let response = client
        .post(url)
        .bearer_auth(id_token)
        .json(&query_body)
        .send()
        .await
        .map_err(|e| format!("Could not query Cloud Firestore: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Unreadable Cloud Firestore list response: {e}"))?;
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .or_else(|| {
                body.as_array()
                    .and_then(|a| a.first())
                    .and_then(|v| v.pointer("/error/message"))
                    .and_then(|v| v.as_str())
            })
            .unwrap_or("Cloud Firestore query failed.");
        return Err(msg.to_string());
    }
    let mut docs = Vec::new();
    if let Some(rows) = body.as_array() {
        for row in rows {
            if let Some(doc_val) = row.get("document") {
                docs.push(parse_firestore_document(doc_val)?);
            }
        }
    }
    Ok(docs)
}

pub async fn run_field_equals_query(
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
    id_token: &str,
    parent_relative_doc_path: Option<&str>,
    collection_id: &str,
    field_path: &str,
    field_value: Value,
    max_results: i64,
) -> Result<Vec<FirestoreDocument>, String> {
    let url = match parent_relative_doc_path {
        Some(parent) => format!(
            "{}/{}:runQuery",
            documents_base_url(cfg),
            parent.trim_start_matches('/')
        ),
        None => format!("{}:runQuery", documents_base_url(cfg)),
    };
    let query_body = json!({
        "structuredQuery": {
            "from": [{ "collectionId": collection_id }],
            "where": {
                "fieldFilter": {
                    "field": { "fieldPath": field_path },
                    "op": "EQUAL",
                    "value": json_to_firestore_value(&field_value)
                }
            },
            "limit": max_results
        }
    });
    let response = client
        .post(url)
        .bearer_auth(id_token)
        .json(&query_body)
        .send()
        .await
        .map_err(|e| format!("Could not query Cloud Firestore: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Unreadable Cloud Firestore query response: {e}"))?;
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .or_else(|| {
                body.as_array()
                    .and_then(|a| a.first())
                    .and_then(|v| v.pointer("/error/message"))
                    .and_then(|v| v.as_str())
            })
            .unwrap_or("Cloud Firestore query failed.");
        return Err(msg.to_string());
    }
    let mut out = Vec::new();
    if let Some(rows) = body.as_array() {
        for row in rows {
            if let Some(doc_val) = row.get("document") {
                out.push(parse_firestore_document(doc_val)?);
            }
        }
    }
    Ok(out)
}

pub async fn commit_writes(
    client: &reqwest::Client,
    cfg: &FirebaseConfig,
    id_token: &str,
    writes: Vec<Value>,
) -> Result<Value, String> {
    let url = format!("{}:commit", documents_base_url(cfg));
    let response = client
        .post(url)
        .bearer_auth(id_token)
        .json(&json!({ "writes": writes }))
        .send()
        .await
        .map_err(|e| format!("Could not write to Cloud Firestore: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Unreadable Cloud Firestore commit response: {e}"))?;
    if !status.is_success() {
        let msg = body
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or("Cloud Firestore write failed.");
        return Err(msg.to_string());
    }
    Ok(body)
}

pub fn build_create_write(
    cfg: &FirebaseConfig,
    relative_doc_path: &str,
    fields_obj: &Map<String, Value>,
) -> Value {
    json!({
        "update": {
            "name": doc_full_name(cfg, relative_doc_path),
            "fields": json_map_to_firestore_fields(fields_obj)
        },
        "updateTransforms": [
            { "fieldPath": "createdAt", "setToServerValue": "REQUEST_TIME" },
            { "fieldPath": "updatedAt", "setToServerValue": "REQUEST_TIME" }
        ],
        "currentDocument": { "exists": false }
    })
}

pub fn build_update_write(
    cfg: &FirebaseConfig,
    relative_doc_path: &str,
    fields_obj: &Map<String, Value>,
    expected_update_time: Option<&str>,
) -> Value {
    let field_paths: Vec<String> = fields_obj.keys().cloned().collect();
    let current_doc = match expected_update_time {
        Some(ts) if !ts.is_empty() => json!({ "updateTime": ts }),
        _ => json!({ "exists": true }),
    };
    json!({
        "update": {
            "name": doc_full_name(cfg, relative_doc_path),
            "fields": json_map_to_firestore_fields(fields_obj)
        },
        "updateMask": { "fieldPaths": field_paths },
        "updateTransforms": [
            { "fieldPath": "updatedAt", "setToServerValue": "REQUEST_TIME" }
        ],
        "currentDocument": current_doc
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_known_digest() {
        assert_eq!(
            sha256_hex("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn hex_round_trip_and_connect_code_work() {
        let sample = json!({
            "v": 1,
            "refreshToken": "rt_123",
            "uid": "UserABC",
            "email": "owner@example.com",
            "name": "Owner"
        })
        .to_string();
        let code = format!("HRMS-CLOUD:{}", hex_encode(sample.as_bytes()));
        let (rt, uid, email, name) = decode_cloud_connect_code(&code).expect("decode cloud code");
        assert_eq!(rt, "rt_123");
        assert_eq!(uid, "UserABC");
        assert_eq!(email, "owner@example.com");
        assert_eq!(name, "Owner");
    }

    #[test]
    fn firestore_value_round_trip_preserves_types() {
        let original = json!({
            "revision": 3,
            "price": 125.5,
            "active": true,
            "note": null,
            "name": "Cement 50kg",
            "tags": ["masonry", 42],
            "nested": { "k": "v" }
        });
        let fs_val = json_to_firestore_value(&original);
        assert_eq!(
            fs_val.pointer("/mapValue/fields/revision/integerValue"),
            Some(&json!("3"))
        );
        let back = firestore_value_to_json(&fs_val);
        assert_eq!(back, original);
    }

    #[test]
    fn firebase_config_parses_successfully() {
        let cfg = firebase_config().expect("firebase-applet-config.json should parse");
        assert!(!cfg.project_id.is_empty());
        assert!(!cfg.api_key.is_empty());
        assert!(!cfg.firestore_database_id.is_empty());
    }

    #[test]
    fn iso_timestamp_round_trip_and_comparison() {
        let iso = format_iso_utc(1_765_000_000);
        assert_eq!(parse_iso_epoch_secs(&iso), Some(1_765_000_000));
        assert!(is_timestamp_in_past("2020-01-01T00:00:00Z"));
        assert!(is_timestamp_in_future("2099-01-01T00:00:00Z"));
    }

    #[test]
    fn collection_path_splits_parent_and_collection() {
        assert_eq!(
            split_collection_path("tenants/abc123/desktop_devices").unwrap(),
            (Some("tenants/abc123"), "desktop_devices")
        );
        assert_eq!(
            split_collection_path("desktop_licences_global").unwrap(),
            (None, "desktop_licences_global")
        );
    }

    #[test]
    fn uid_extracted_from_jwt_payload() {
        // {"sub":"UidOne123","user_id":"UidOne123"} -> eyJzdWIiOiJVaWRPbmUxMjMiLCJ1c2VyX2lkIjoiVWlkT25lMTIzIn0
        let fake_jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJVaWRPbmUxMjMiLCJ1c2VyX2lkIjoiVWlkT25lMTIzIn0.sig";
        assert_eq!(uid_from_id_token(fake_jwt).as_deref(), Some("UidOne123"));
    }
}
