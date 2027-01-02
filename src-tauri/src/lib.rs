use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;
use tauri::Manager;

const MAX_AUDIO_BYTES: usize = 45 * 1024 * 1024; // 45 MB safety cap
// Live-verified InnerTube client versions (19.09.x now returns HTTP 400 from YouTube)
const ANDROID_UA: &str = "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip";
const IOS_UA: &str = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)";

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
    "m4a" => "audio/mp4",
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

fn try_yt_dlp(video_id: &str, dir: &PathBuf) -> Option<(PathBuf, String)> {
  let output_tpl = dir.join(format!("{video_id}.%(ext)s"));
  let status = Command::new("yt-dlp")
    .args([
      "-f",
      "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio",
      "--no-playlist",
      "--no-warnings",
      "--max-filesize",
      "45m",
      "-o",
    ])
    .arg(output_tpl)
    .arg(format!("https://www.youtube.com/watch?v={video_id}"))
    .status()
    .ok()?;

  if !status.success() {
    return None;
  }

  for ext in ["m4a", "webm", "opus", "mp3"] {
    let p = dir.join(format!("{video_id}.{ext}"));
    if p.exists() {
      return Some((p, mime_for_ext(ext).to_string()));
    }
  }
  None
}

async fn resolve_innertube_audio_url(
  client: &reqwest::Client,
  video_id: &str,
) -> Result<(String, String, &'static str), String> {
  let clients = [
    (
      "ANDROID/20.10.38",
      ANDROID_UA,
      serde_json::json!({
        "videoId": video_id,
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
    ),
    (
      "IOS/20.10.4",
      IOS_UA,
      serde_json::json!({
        "videoId": video_id,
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
    ),
  ];

  let mut errors: Vec<String> = Vec::new();
  for (label, ua, body) in clients {
    let res = client
      .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
      .header("User-Agent", ua)
      .header("Referer", "https://www.youtube.com/")
      .json(&body)
      .send()
      .await;
    let resp = match res {
      Ok(r) => r,
      Err(e) => {
        errors.push(format!("{label}: request err ({e})"));
        continue;
      }
    };
    if !resp.status().is_success() {
      errors.push(format!("{label}: HTTP {}", resp.status()));
      continue;
    }
    let json = match resp.json::<serde_json::Value>().await {
      Ok(j) => j,
      Err(e) => {
        errors.push(format!("{label}: JSON err ({e})"));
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
      errors.push(format!("{label}: no adaptiveFormats (status={status} {reason})"));
      continue;
    };

    let mut best: Option<(i32, u64, String, String)> = None;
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
      let mime_clean = mime_full.split(';').next().unwrap_or("audio/mp4").to_string();
      match &best {
        Some((b_mp4, b_br, _, _)) if (*b_mp4, *b_br) >= (is_mp4, bitrate) => {}
        _ => best = Some((is_mp4, bitrate, url.to_string(), mime_clean)),
      }
    }

    if let Some((_, _, url, mime)) = best {
      return Ok((url, mime, ua));
    }
    errors.push(format!("{label}: no plain audio URL (status={status} {reason})"));
  }
  Err(errors.join(" | "))
}

#[tauri::command]
async fn download_youtube_audio(
  app: tauri::AppHandle,
  video_id: String,
) -> Result<YouTubeAudioResult, String> {
  let clean_id = video_id.trim().to_string();
  if !is_valid_video_id(&clean_id) {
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
  for ext in ["m4a", "webm", "opus", "mp3"] {
    let existing = dir.join(format!("{clean_id}.{ext}"));
    if existing.exists() {
      if let Ok(bytes) = fs::read(&existing) {
        if bytes.len() >= 10_000 && bytes.len() <= MAX_AUDIO_BYTES {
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
  }

  // 3. Method B: Pure Rust reqwest InnerTube + direct stream fetch (zero external binary needed)
  let client = reqwest::Client::builder()
    .timeout(Duration::from_secs(25))
    .build()
    .map_err(|e| format!("HTTP client error: {e}"))?;

  let (audio_url, mime, ua) = match resolve_innertube_audio_url(&client, &clean_id).await {
    Ok(v) => v,
    Err(detail) => {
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

  let resp = client
    .get(&audio_url)
    .header("User-Agent", ua)
    .header("Referer", "https://www.youtube.com/")
    .header("Origin", "https://www.youtube.com")
    .send()
    .await
    .map_err(|e| format!("Audio stream fetch failed: {e}"))?;

  if !resp.status().is_success() {
    return Ok(YouTubeAudioResult {
      ok: false,
      file_path: None,
      mime_type: mime,
      bytes: Vec::new(),
      method: "innertube-rust".into(),
      error: Some(format!("Upstream HTTP {}", resp.status())),
    });
  }

  let data = resp
    .bytes()
    .await
    .map_err(|e| format!("Failed reading audio bytes: {e}"))?;
  if data.len() < 10_000 || data.len() > MAX_AUDIO_BYTES {
    return Ok(YouTubeAudioResult {
      ok: false,
      file_path: None,
      mime_type: mime,
      bytes: Vec::new(),
      method: "innertube-rust".into(),
      error: Some("Downloaded audio size out of valid bounds".into()),
    });
  }

  let ext = if mime.contains("webm") { "webm" } else { "m4a" };
  let dest = dir.join(format!("{clean_id}.{ext}"));
  let _ = fs::write(&dest, &data);

  Ok(YouTubeAudioResult {
    ok: true,
    file_path: Some(dest.to_string_lossy().to_string()),
    mime_type: mime,
    bytes: data.to_vec(),
    method: "innertube-rust".into(),
    error: None,
  })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![download_youtube_audio])
    .setup(|app| {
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
