use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Layer {
    source: String,
    pub fallback_image: String,
    uniforms: BTreeMap<String, f32>,
    transitions: BTreeMap<String, Transition>,
    fps: u8,
    pointer: bool,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Transition {
    duration_ms: u16,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Range {
    min: f32,
    max: f32,
    default: f32,
}
pub(crate) type Catalog = BTreeMap<String, BTreeMap<String, Range>>;
fn name(s: &str) -> bool {
    s.len() <= 48
        && s.starts_with(|c: char| c.is_ascii_lowercase())
        && s.bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'_' | b'-'))
}
pub(super) fn catalog(value: &serde_json::Value) -> Result<Catalog, String> {
    let scenes: Catalog = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
    if scenes.is_empty()
        || scenes.len() > 8
        || scenes.iter().any(|(key, u)| {
            !name(key)
                || u.len() > 256
                || u.iter().any(|(k, r)| {
                    !name(k)
                        || !(-1e6 <= r.min
                            && r.min <= r.default
                            && r.default <= r.max
                            && r.max <= 1e6)
                })
        })
    {
        return Err("invalid GPU catalog".into());
    }
    Ok(scenes)
}
impl Layer {
    pub(super) fn validate(&self, catalog: &Catalog) -> Result<(), String> {
        let spec = catalog.get(&self.source).ok_or("missing GPU scene")?;
        if self.fps > 60
            || self
                .uniforms
                .iter()
                .any(|(k, v)| !spec.get(k).is_some_and(|r| (r.min..=r.max).contains(v)))
            || self
                .transitions
                .iter()
                .any(|(k, t)| !spec.contains_key(k) || t.duration_ms > 10000)
            || serde_json::to_vec(self).map_err(|e| e.to_string())?.len() > 12288
        {
            return Err("invalid GPU uniforms or timing".into());
        }
        Ok(())
    }
}
#[test]
fn bounded_catalog() {
    use serde_json::json;
    let c = catalog(&json!({"main":{"gain":{"min":0,"max":1,"default":1}}})).unwrap();
    let mut l:Layer=serde_json::from_value(json!({"source":"main","fallbackImage":"assets/a.png","uniforms":{"gain":1},"transitions":{},"fps":60,"pointer":true})).unwrap();
    assert!(l.validate(&c).is_ok());
    l.uniforms.insert("gain".into(), 2.);
    assert!(l.validate(&c).is_err());
    l.uniforms.clear();
    l.transitions
        .insert("missing".into(), Transition { duration_ms: 1 });
    assert!(l.validate(&c).is_err());
}
