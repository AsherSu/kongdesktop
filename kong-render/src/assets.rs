//! Package-only PNG assets. Decode once, never read paths from plugin code.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::HashSet, io::Cursor};

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
#[repr(u32)]
pub(crate) enum Fit {
    Contain = 0,
    #[default]
    Cover = 1,
    Stretch = 2,
}
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Image {
    pub src: String,
    #[serde(default)]
    pub fit: Fit,
    #[serde(default = "opaque")]
    pub opacity: f32,
}
fn opaque() -> f32 {
    1.
}
pub(crate) fn valid_path(path: &str) -> bool {
    if path.len() > 128 || !path.starts_with("assets/") || !path.ends_with(".png") {
        return false;
    }
    let parts: Vec<_> = path.split('/').collect();
    parts.len() >= 2
        && parts.iter().enumerate().all(|(i, s)| {
            let stem = if i == parts.len() - 1 {
                &s[..s.len() - 4]
            } else {
                s
            };
            !stem.is_empty()
                && stem
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-' || c == b'_')
                && !matches!(
                    stem,
                    "con"
                        | "prn"
                        | "aux"
                        | "nul"
                        | "com0"
                        | "com1"
                        | "com2"
                        | "com3"
                        | "com4"
                        | "com5"
                        | "com6"
                        | "com7"
                        | "com8"
                        | "com9"
                        | "lpt0"
                        | "lpt1"
                        | "lpt2"
                        | "lpt3"
                        | "lpt4"
                        | "lpt5"
                        | "lpt6"
                        | "lpt7"
                        | "lpt8"
                        | "lpt9"
                )
        })
}
fn dimensions(bytes: &[u8]) -> Result<(u32, u32), String> {
    if bytes.len() < 45
        || bytes.len() > 256 * 1024
        || &bytes[..8] != b"\x89PNG\r\n\x1a\n"
        || &bytes[8..16] != b"\x00\x00\x00\rIHDR"
    {
        return Err("invalid PNG header or size".into());
    }
    let u32_at = |i| u32::from_be_bytes(bytes[i..i + 4].try_into().unwrap());
    let (w, h) = (u32_at(16), u32_at(20));
    if w == 0 || h == 0 || w > 1024 || h > 1024 {
        return Err("PNG dimensions exceed 1024".into());
    }
    let mut offset = 8usize;
    while offset + 12 <= bytes.len() {
        let length = u32_at(offset) as usize;
        let end = offset
            .checked_add(length + 12)
            .filter(|end| *end <= bytes.len())
            .ok_or("truncated PNG chunk")?;
        let kind = &bytes[offset + 4..offset + 8];
        if kind == b"acTL" || kind == b"fcTL" || kind == b"fdAT" {
            return Err("animated PNG is unsupported".into());
        }
        if kind == b"IEND" {
            return if length == 0 && end == bytes.len() {
                Ok((w, h))
            } else {
                Err("invalid PNG end".into())
            };
        }
        offset = end;
    }
    Err("missing PNG end".into())
}
pub(crate) fn read(
    value: &Value,
    full: bool,
    mut emit: impl FnMut(&str, u32, u32, &[u32]) -> bool,
) -> Result<HashSet<String>, String> {
    let map = value
        .as_object()
        .filter(|m| m.len() <= 8)
        .ok_or("invalid image asset map")?;
    let mut total = 0;
    let mut pixels = 0u64;
    let mut names = HashSet::new();
    for (path, encoded) in map {
        if !valid_path(path) {
            return Err("invalid asset path".into());
        }
        let encoded = encoded
            .as_str()
            .filter(|s| s.len() <= 349528)
            .ok_or("invalid asset base64")?;
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|_| "invalid asset base64")?;
        if STANDARD.encode(&bytes) != encoded {
            return Err("noncanonical asset base64".into());
        }
        let (w, h) = dimensions(&bytes)?;
        total += bytes.len();
        pixels += u64::from(w) * u64::from(h);
        if total > 512 * 1024 || pixels > 4 * 1024 * 1024 {
            return Err("image asset budget exceeded".into());
        }
        if full {
            let mut decoder = png::Decoder::new_with_limits(
                Cursor::new(&bytes),
                png::Limits {
                    bytes: 16 * 1024 * 1024,
                },
            );
            decoder.set_ignore_text_chunk(true);
            decoder.set_ignore_iccp_chunk(true);
            decoder
                .set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
            let mut reader = decoder.read_info().map_err(|e| e.to_string())?;
            let mut output = vec![
                0;
                reader
                    .output_buffer_size()
                    .filter(|n| *n <= 4 * 1024 * 1024)
                    .ok_or("PNG output budget")?
            ];
            let info = reader.next_frame(&mut output).map_err(|e| e.to_string())?;
            reader.finish().map_err(|e| e.to_string())?;
            let channels = match info.color_type {
                png::ColorType::Rgb => 3,
                png::ColorType::Rgba => 4,
                png::ColorType::Grayscale => 1,
                png::ColorType::GrayscaleAlpha => 2,
                _ => return Err("unsupported PNG output".into()),
            };
            let decoded: Vec<u32> = output[..info.buffer_size()]
                .chunks_exact(channels)
                .map(|p| {
                    let (r, g, b, a) = match channels {
                        1 => (p[0], p[0], p[0], 255),
                        2 => (p[0], p[0], p[0], p[1]),
                        3 => (p[0], p[1], p[2], 255),
                        _ => (p[0], p[1], p[2], p[3]),
                    };
                    let premul = |c: u8| (u32::from(c) * u32::from(a) + 127) / 255;
                    (u32::from(a) << 24) | (premul(r) << 16) | (premul(g) << 8) | premul(b)
                })
                .collect();
            if !emit(path, w, h, &decoded) {
                return Err("asset consumer rejected image".into());
            }
        }
        names.insert(path.clone());
    }
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decode_png_checks_paths_crc_and_premultiplied_alpha() {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, 2, 1);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&[255, 0, 0, 128, 0, 255, 0, 255])
                .unwrap();
        }
        let good = serde_json::json!({"assets/test.png":STANDARD.encode(&bytes)});
        let mut seen = 0;
        read(&good, true, |name, w, h, pixels| {
            assert_eq!((name, w, h), ("assets/test.png", 2, 1));
            assert_eq!(pixels, &[0x80800000, 0xff00ff00]);
            seen += 1;
            true
        })
        .unwrap();
        assert_eq!(seen, 1);
        for path in [
            "assets/../test.png",
            "assets/CON.png",
            "assets/con.png",
            "assets/test.jpg",
            "assets/a.png/b.png",
            "C:/test.png",
            "https://test.png",
            "assets//test.png",
        ] {
            assert!(read(
                &serde_json::json!({path:STANDARD.encode(&bytes)}),
                true,
                |_, _, _, _| true
            )
            .is_err());
        }
        let mut corrupt = bytes.clone();
        corrupt[29] ^= 1;
        assert!(read(
            &serde_json::json!({"assets/test.png":STANDARD.encode(corrupt)}),
            true,
            |_, _, _, _| true
        )
        .is_err());
        let mut huge = bytes.clone();
        huge[16..20].copy_from_slice(&1025u32.to_be_bytes());
        assert!(read(
            &serde_json::json!({"assets/test.png":STANDARD.encode(huge)}),
            false,
            |_, _, _, _| true
        )
        .is_err());
        assert!(read(
            &serde_json::json!({"assets/test.png":format!("{}\n",STANDARD.encode(bytes))}),
            true,
            |_, _, _, _| true
        )
        .is_err());
    }
}
