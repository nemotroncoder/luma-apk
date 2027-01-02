use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Manager;

fn append_yt_log(app: &tauri::AppHandle, msg: &str) {
  let Ok(base) = app.path().app_data_dir() else { return };
  let _ = fs::create_dir_all(&base);
  let log_path = base.join("yt_download.log");
  let ts = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs())
    .unwrap_or(0);
  if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&log_path) {
    let _ = writeln!(f, "[{ts}] {msg}");
  }
}

const MAX_AUDIO_BYTES: usize = 45 * 1024 * 1024; // 45 MB safety cap
const RANGE_CHUNK_BYTES: u64 = 512 * 1024; // 512 KiB bounded chunks (avoids open-ended Range 403)

// Exact matching User-Agents per InnerTube client (19.09.x returns HTTP 400 from YouTube)
const ANDROID_UA: &str = "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip";
const IOS_20_42_UA: &str = "com.google.ios.youtube/20.42.3 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)";
const IOS_20_10_UA: &str = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)";
const ANDROID_VR_UA: &str = "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const TV_EMBED_UA: &str = "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version";

struct InnerTubeClientSpec {
  label: &'static str,
  ua: &'static str,
  send_web_headers: bool,
  body: serde_json::Value,
}

fn build_innertube_clients(video_id: &str) -> Vec<InnerTubeClientSpec> {
  vec![
    InnerTubeClientSpec {
      label: "ANDROID_20.10.38",
      ua: ANDROID_UA,
      send_web_headers: false,
      body: serde_json::json!({
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true,
        "context": {
          "client": {
            "clientName": "ANDROID",
            "clientVersion": "20.10.38",
            "androidSdkVersion": 34,
            "hl": "en",
            "gl": "US"
          }
        }
      }),
    },
    InnerTubeClientSpec {
      label: "IOS_20.42.3",
      ua: IOS_20_42_UA,
      send_web_headers: false,
      body: serde_json::json!({
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true,
        "context": {
          "client": {
            "clientName": "IOS",
            "clientVersion": "20.42.3",
            "deviceModel": "iPhone16,2",
            "hl": "en",
            "gl": "US"
          }
        }
      }),
    },
    InnerTubeClientSpec {
      label: "IOS_20.10.4",
      ua: IOS_20_10_UA,
      send_web_headers: false,
      body: serde_json::json!({
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true,
        "context": {
          "client": {
            "clientName": "IOS",
            "clientVersion": "20.10.4",
            "deviceModel": "iPhone16,2",
            "hl": "en",
            "gl": "US"
          }
        }
      }),
    },
    InnerTubeClientSpec {
      label: "ANDROID_VR_1.62.27",
      ua: ANDROID_VR_UA,
      send_web_headers: false,
      body: serde_json::json!({
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true,
        "context": {
          "client": {
            "clientName": "ANDROID_VR",
            "clientVersion": "1.62.27",
            "androidSdkVersion": 32,
            "osName": "Android",
            "osVersion": "12L",
            "deviceMake": "Oculus",
            "deviceModel": "Quest 3",
            "hl": "en",
            "gl": "US"
          }
        }
      }),
    },
    InnerTubeClientSpec {
      label: "TVHTML5_SIMPLY_EMBEDDED_PLAYER_2.0",
      ua: TV_EMBED_UA,
      send_web_headers: true,
      body: serde_json::json!({
        "videoId": video_id,
        "contentCheckOk": true,
        "racyCheckOk": true,
        "context": {
          "client": {
            "clientName": "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
            "clientVersion": "2.0",
            "hl": "en",
            "gl": "US"
          },
          "thirdParty": {
            "embedUrl": "https://www.youtube.com"
          }
        }
      }),
    },
  ]
}

fn parse_content_range_total(header_val: Option<&reqwest::header::HeaderValue>) -> Option<u64> {
  let s = header_val?.to_str().ok()?;
  let total_str = s.rsplit('/').next()?.trim();
  if total_str == "*" {
    return None;
  }
  total_str.parse::<u64>().ok()
}

fn apply_client_headers(
  req: reqwest::RequestBuilder,
  ua: &str,
  send_web_headers: bool,
) -> reqwest::RequestBuilder {
  // Never send desktop Origin/Referer on ANDROID/IOS/ANDROID_VR googlevideo URLs (triggers 403).
  let mut builder = req.header("User-Agent", ua);
  if send_web_headers {
    builder = builder
      .header("Referer", "https://www.youtube.com/")
      .header("Origin", "https://www.youtube.com");
  }
  builder
}

async fn download_googlevideo_chunked<F>(
  client: &reqwest::Client,
  audio_url: &str,
  spec: &InnerTubeClientSpec,
  known_len: Option<u64>,
  log: &F,
) -> Result<Vec<u8>, String>
where
  F: Fn(&str),
{
  let mut total = known_len.filter(|&n| n > 0);
  if let Some(t) = total {
    if t > MAX_AUDIO_BYTES as u64 {
      return Err(format!("stream exceeds max size ({t} bytes)"));
    }
  }

  let mut buf: Vec<u8> = match total {
    Some(t) => Vec::with_capacity(t.min(MAX_AUDIO_BYTES as u64) as usize),
    None => Vec::new(),
  };

  let mut offset: u64 = 0;
  let mut first_chunk = true;
  loop {
    let end = match total {
      Some(t) if offset >= t => break,
      Some(t) => (offset + RANGE_CHUNK_BYTES - 1).min(t - 1),
      None => offset + RANGE_CHUNK_BYTES - 1,
    };

    let range_hdr = format!("bytes={offset}-{end}");
    let resp = apply_client_headers(client.get(audio_url), spec.ua, spec.send_web_headers)
      .header("Range", &range_hdr)
      .send()
      .await
      .map_err(|e| format!("send err at {offset}: {e}"))?;

    let status = resp.status();
    if first_chunk {
      log(&format!(
        "stream_http client={} range={} status={}",
        spec.label, range_hdr, status
      ));
    }

    if !status.is_success() {
      // One open-ended Range: bytes=0- retry if the very first bounded chunk fails
      if first_chunk {
        let retry_resp = apply_client_headers(client.get(audio_url), spec.ua, spec.send_web_headers)
          .header("Range", "bytes=0-")
          .send()
          .await
          .map_err(|e| format!("open-range send err: {e}"))?;
        let rstatus = retry_resp.status();
        log(&format!(
          "stream_http client={} range=bytes=0- status={}",
          spec.label, rstatus
        ));
        if rstatus.is_success() {
          let bytes = retry_resp
            .bytes()
            .await
            .map_err(|e| format!("open-range read err: {e}"))?;
          if let Some(t) = total {
            if (bytes.len() as u64) < t {
              return Err(format!("truncated open-range {}/{t} bytes", bytes.len()));
            }
          }
          if bytes.len() < 10_000 || bytes.len() > MAX_AUDIO_BYTES {
            return Err(format!("size out of bounds ({} bytes)", bytes.len()));
          }
          return Ok(bytes.to_vec());
        }
        return Err(format!(
          "HTTP {status} (bounded) / HTTP {rstatus} (bytes=0-) at byte {offset}"
        ));
      }
      let total_str = total.map(|t| t.to_string()).unwrap_or_else(|| "?".into());
      return Err(format!("HTTP {status} at byte {offset}/{total_str}"));
    }

    if total.is_none() {
      total = parse_content_range_total(resp.headers().get(reqwest::header::CONTENT_RANGE));
    }

    let chunk = resp
      .bytes()
      .await
      .map_err(|e| format!("read err at {offset}: {e}"))?;
    if chunk.is_empty() {
      break;
    }

    if buf.len() + chunk.len() > MAX_AUDIO_BYTES {
      return Err("downloaded audio exceeded 45 MB cap".into());
    }
    offset += chunk.len() as u64;
    buf.extend_from_slice(&chunk);
    first_chunk = false;

    if status == reqwest::StatusCode::OK && total.is_none() {
      // Server returned the entire entity in a 200 OK response
      break;
    }
  }

  if let Some(t) = total {
    if (buf.len() as u64) < t {
      return Err(format!("incomplete download {}/{t} bytes", buf.len()));
    }
  }
  if buf.len() < 10_000 || buf.len() > MAX_AUDIO_BYTES {
    return Err(format!("size out of bounds ({} bytes)", buf.len()));
  }

  Ok(buf)
}

async fn fetch_audio_via_innertube<F>(
  client: &reqwest::Client,
  video_id: &str,
  log: F,
) -> Result<(Vec<u8>, String, &'static str), String>
where
  F: Fn(&str),
{
  let clients = build_innertube_clients(video_id);
  let mut errors: Vec<String> = Vec::new();

  for spec in &clients {
    let res = apply_client_headers(
      client.post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false"),
      spec.ua,
      spec.send_web_headers,
    )
    .json(&spec.body)
    .send()
    .await;

    let resp = match res {
      Ok(r) => r,
      Err(e) => {
        let msg = format!("{}: player request err ({e})", spec.label);
        log(&format!("MISS innertube {msg}"));
        errors.push(msg);
        continue;
      }
    };

    if !resp.status().is_success() {
      let msg = format!("{}: player HTTP {}", spec.label, resp.status());
      log(&format!("MISS innertube {msg}"));
      errors.push(msg);
      continue;
    }

    let json = match resp.json::<serde_json::Value>().await {
      Ok(j) => j,
      Err(e) => {
        let msg = format!("{}: player JSON err ({e})", spec.label);
        log(&format!("MISS innertube {msg}"));
        errors.push(msg);
        continue;
      }
    };

    let status = json
      .get("playabilityStatus")
      .and_then(|p| p.get("status"))
      .and_then(|s| s.as_str())
      .unwrap_or("UNKNOWN");
    let reason = json
      .get("playabilityStatus")
      .and_then(|p| p.get("reason"))
      .and_then(|s| s.as_str())
      .unwrap_or("");
    let Some(formats) = json
      .get("streamingData")
      .and_then(|s| s.get("adaptiveFormats"))
      .and_then(|f| f.as_array())
    else {
      let msg = format!(
        "{}: no adaptiveFormats (status={status} {reason})",
        spec.label
      );
      log(&format!("MISS innertube {msg}"));
      errors.push(msg);
      continue;
    };

    let mut candidates: Vec<(i32, u64, String, String, Option<u64>, u64)> = Vec::new();
    for f in formats {
      let mime_full = f.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
      let Some(url) = f.get("url").and_then(|u| u.as_str()) else {
        continue;
      };
      if !mime_full.starts_with("audio/") {
        continue;
      }
      let is_mp4 = if mime_full.contains("mp4") { 1 } else { 0 };
      let bitrate = f.get("bitrate").and_then(|b| b.as_u64()).unwrap_or(0);
      let itag = f.get("itag").and_then(|i| i.as_u64()).unwrap_or(0);
      let clen = f
        .get("contentLength")
        .and_then(|c| c.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| c.as_u64()));
      let mime_clean = mime_full.split(';').next().unwrap_or("audio/mp4").to_string();
      candidates.push((is_mp4, bitrate, url.to_string(), mime_clean, clen, itag));
    }

    // Prefer audio/mp4 highest bitrate, then audio/webm (e.g., itag 251) as fallback
    candidates.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));

    if candidates.is_empty() {
      let msg = format!(
        "{}: no plain audio URL (status={status} {reason})",
        spec.label
      );
      log(&format!("MISS innertube {msg}"));
      errors.push(msg);
      continue;
    }

    // Try best mp4 + best webm (plus next bitrate if distinct) up to 3 candidates per client
    let mut selected: Vec<(i32, u64, String, String, Option<u64>, u64)> = Vec::new();
    if let Some(mp4) = candidates.iter().find(|c| c.0 == 1) {
      selected.push(mp4.clone());
    }
    if let Some(webm) = candidates.iter().find(|c| c.0 == 0) {
      selected.push(webm.clone());
    }
    for c in &candidates {
      if selected.len() >= 3 {
        break;
      }
      if !selected.iter().any(|s| s.5 == c.5) {
        selected.push(c.clone());
      }
    }

    for (_, _, audio_url, mime, clen, itag) in selected {
      log(&format!(
        "RESOLVED innertube client={} video_id={} itag={} mime={} clen={}",
        spec.label,
        video_id,
        itag,
        mime,
        clen.map(|c| c.to_string()).unwrap_or_else(|| "?".into())
      ));

      match download_googlevideo_chunked(client, &audio_url, spec, clen, &log).await {
        Ok(data) => {
          return Ok((data, mime, spec.label));
        }
        Err(err) => {
          let msg = format!("{}[itag={itag}]: {err}", spec.label);
          log(&format!(
            "FAIL stream client={} video_id={} itag={} err={err}",
            spec.label, video_id, itag
          ));
          errors.push(msg);
        }
      }
    }
  }

  Err(errors.join(" | "))
}

#[derive(Serialize)]
pub struct YouTubeAudioResult {
  pub ok: bool,
  pub file_path: Option<String>,
  pub mime_type: String,
  pub bytes: Vec<u8>,
  pub method: String,
  pub error: Option<String>,
}

fn is_valid_video_id(id: &str) -> bool {
  id.len() == 11
    && id
      .bytes()
      .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn mime_for_ext(ext: &str) -> &'static str {
  match ext {
    "m4a" | "mp4" => "audio/mp4",
    "mp3" => "audio/mpeg",
    "webm" => "audio/webm",
    "opus" => "audio/opus",
    _ => "audio/mp4",
  }
}

fn offline_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let base = app
    .path()
    .app_data_dir()
    .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
  let dir = base.join("offline-audio");
  fs::create_dir_all(&dir).map_err(|e| format!("Could not create offline-audio dir: {e}"))?;
  Ok(dir)
}

fn find_yt_dlp_candidates() -> (Vec<PathBuf>, Option<PathBuf>) {
  let mut candidates = vec![PathBuf::from("yt-dlp")];
  let winget_links = std::env::var_os("LOCALAPPDATA")
    .map(|d| PathBuf::from(d).join("Microsoft").join("WinGet").join("Links"));
  if let Some(ref links_dir) = winget_links {
    let winget_bin = links_dir.join("yt-dlp.exe");
    if winget_bin.exists() {
      candidates.push(winget_bin);
    }
  }
  (candidates, winget_links)
}

fn try_yt_dlp(video_id: &str, dir: &PathBuf) -> Option<(PathBuf, String)> {
  let output_tpl = dir.join(format!("{video_id}.%(ext)s"));
  let url = format!("https://www.youtube.com/watch?v={video_id}");
  let (candidates, winget_links) = find_yt_dlp_candidates();

  // Ensure WinGet\Links is on PATH for child process so yt-dlp finds deno.exe & ffmpeg.exe
  let augmented_path = winget_links.and_then(|links| {
    let existing = std::env::var_os("PATH").unwrap_or_default();
    let mut paths: Vec<PathBuf> = std::env::split_paths(&existing).collect();
    if !paths.iter().any(|p| p == &links) {
      paths.push(links);
    }
    std::env::join_paths(paths).ok()
  });

  let mut ran_ok = false;
  for bin in candidates {
    let mut cmd = Command::new(&bin);
    cmd
      .args([
        "-f",
        "234/233/bestaudio[protocol=m3u8_native]/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio",
        "--no-playlist",
        "--no-warnings",
        "--no-part",
        "--max-filesize",
        "45m",
        "-o",
      ])
      .arg(&output_tpl)
      .arg(&url);

    if let Some(ref p) = augmented_path {
      cmd.env("PATH", p);
    }
    #[cfg(target_os = "windows")]
    {
      use std::os::windows::process::CommandExt;
      cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    match cmd.status() {
      Ok(status) if status.success() => {
        ran_ok = true;
        break;
      }
      Ok(_) => {
        // Binary executed and exited non-zero; stop retrying fallback paths
        break;
      }
      Err(_) => {
        // Binary not found / failed to spawn; try next candidate (e.g., WinGet\Links\yt-dlp.exe)
        continue;
      }
    }
  }

  if !ran_ok {
    return None;
  }

  for ext in ["m4a", "mp4", "webm", "opus", "mp3"] {
    let p = dir.join(format!("{video_id}.{ext}"));
    if p.exists() {
      return Some((p, mime_for_ext(ext).to_string()));
    }
  }
  None
}

#[tauri::command]
async fn download_youtube_audio(
  app: tauri::AppHandle,
  video_id: String,
) -> Result<YouTubeAudioResult, String> {
  let clean_id = video_id.trim().to_string();
  append_yt_log(&app, &format!("CALL download_youtube_audio video_id={clean_id}"));
  if !is_valid_video_id(&clean_id) {
    append_yt_log(&app, &format!("REJECT invalid video_id={clean_id}"));
    return Ok(YouTubeAudioResult {
      ok: false,
      file_path: None,
      mime_type: "audio/mp4".into(),
      bytes: Vec::new(),
      method: "invalid-id".into(),
      error: Some("Invalid YouTube videoId".into()),
    });
  }

  let dir = offline_dir(&app)?;

  // 1. Return already-downloaded local file immediately
  for ext in ["m4a", "mp4", "webm", "opus", "mp3"] {
    let existing = dir.join(format!("{clean_id}.{ext}"));
    if existing.exists() {
      if let Ok(bytes) = fs::read(&existing) {
        if bytes.len() >= 10_000 && bytes.len() <= MAX_AUDIO_BYTES {
          append_yt_log(&app, &format!("CACHE HIT video_id={clean_id} bytes={} path={}", bytes.len(), existing.display()));
          return Ok(YouTubeAudioResult {
            ok: true,
            file_path: Some(existing.to_string_lossy().to_string()),
            mime_type: mime_for_ext(ext).to_string(),
            bytes,
            method: "disk-cache".into(),
            error: None,
          });
        }
      }
    }
  }

  // 2. Method A: local yt-dlp binary (no shell invocation)
  let id_clone = clean_id.clone();
  let dir_clone = dir.clone();
  if let Ok(Some((path, mime))) =
    tauri::async_runtime::spawn_blocking(move || try_yt_dlp(&id_clone, &dir_clone)).await
  {
    if let Ok(bytes) = fs::read(&path) {
      if bytes.len() >= 10_000 && bytes.len() <= MAX_AUDIO_BYTES {
        append_yt_log(&app, &format!("OK yt-dlp video_id={clean_id} bytes={} path={}", bytes.len(), path.display()));
        return Ok(YouTubeAudioResult {
          ok: true,
          file_path: Some(path.to_string_lossy().to_string()),
          mime_type: mime,
          bytes,
          method: "yt-dlp".into(),
          error: None,
        });
      }
    }
  } else {
    append_yt_log(&app, &format!("MISS yt-dlp video_id={clean_id} (not installed or failed)"));
  }

  // 3. Method B: Pure Rust reqwest InnerTube + direct stream fetch (zero external binary needed)
  let client = reqwest::Client::builder()
    .timeout(Duration::from_secs(25))
    .build()
    .map_err(|e| format!("HTTP client error: {e}"))?;

  let app_for_log = app.clone();
  let (data, mime, client_label) = match fetch_audio_via_innertube(&client, &clean_id, move |m| {
    append_yt_log(&app_for_log, m);
  })
  .await
  {
    Ok(v) => v,
    Err(detail) => {
      append_yt_log(&app, &format!("FAIL innertube_all video_id={clean_id} detail={detail}"));
      return Ok(YouTubeAudioResult {
        ok: false,
        file_path: None,
        mime_type: "audio/mp4".into(),
        bytes: Vec::new(),
        method: "innertube-rust".into(),
        error: Some(format!("InnerTube failed: {detail}")),
      });
    }
  };

  let ext = if mime.contains("webm") { "webm" } else { "m4a" };
  let dest = dir.join(format!("{clean_id}.{ext}"));
  let _ = fs::write(&dest, &data);
  append_yt_log(
    &app,
    &format!(
      "OK innertube-rust client={client_label} video_id={clean_id} bytes={} path={}",
      data.len(),
      dest.display()
    ),
  );

  Ok(YouTubeAudioResult {
    ok: true,
    file_path: Some(dest.to_string_lossy().to_string()),
    mime_type: mime,
    bytes: data,
    method: format!("innertube-rust:{client_label}"),
    error: None,
  })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![download_youtube_audio])
    .setup(|app| {
      let start_url = app
        .config()
        .app
        .windows
        .first()
        .map(|w| format!("{:?}", w.url))
        .unwrap_or_else(|| "frontendDist".into());
      append_yt_log(app.handle(), &format!("STARTUP window_url={start_url}"));
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  #[ignore = "live network probe against YouTube InnerTube"]
  fn probe_u0ei7xfkkv4() {
    let client = reqwest::Client::builder()
      .timeout(Duration::from_secs(25))
      .build()
      .expect("client build");
    let res = tauri::async_runtime::block_on(fetch_audio_via_innertube(
      &client,
      "U0EI7XFkkV4",
      |msg| println!("[PROBE] {msg}"),
    ));
    match res {
      Ok((bytes, mime, label)) => {
        println!("[PROBE] SUCCESS client={label} mime={mime} bytes={}", bytes.len());
      }
      Err(err) => {
        println!("[PROBE] FAILED detail={err}");
      }
    }
  }
}
