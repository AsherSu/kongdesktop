//! The script describes a scene on input only. Ticks interpolate retained values without JS.
mod assets;
mod canvas;
mod effects;
mod ffi;
mod gpu_scene;
mod grid;
mod measure;
mod motion;
mod retained;
use keyframe::{ease, functions};
pub use retained::Renderer;
use serde::Deserialize;
use std::collections::HashMap;
use std::rc::Rc;
use taffy::prelude::*;

#[derive(Clone, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Row,
    Column,
    Text,
    Ring,
    Bar,
    Box,
    Stack,
    Grid,
    Image,
    Canvas,
    Particles,
    #[serde(rename = "gpuScene")]
    GpuScene,
    #[serde(rename = "webScene")]
    WebScene,
}

#[derive(Default, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Placement {
    #[default]
    Relative,
    Absolute,
}

#[derive(Clone, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct GradientStop {
    offset: f32,
    color: String,
}

#[derive(Clone, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct LinearGradient {
    start: [f32; 2],
    end: [f32; 2],
    stops: Vec<GradientStop>,
    linear: bool,
}
impl LinearGradient {
    fn validate(&self) -> Result<(), String> {
        if !(2..=8).contains(&self.stops.len())
            || self.start == self.end
            || self
                .start
                .iter()
                .chain(&self.end)
                .any(|v| !(0.0..=1.).contains(v))
            || self.stops.windows(2).any(|s| s[0].offset > s[1].offset)
        {
            return Err("invalid linear gradient".into());
        }
        for stop in &self.stops {
            if !(0.0..=1.).contains(&stop.offset) {
                return Err("invalid gradient stop".into());
            }
            rgba(&stop.color)?;
        }
        Ok(())
    }
}

fn rgba(s: &str) -> Result<u32, String> {
    if s.len() != 9 || !s.starts_with('#') || !s[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("expected #RRGGBBAA".into());
    }
    u32::from_str_radix(&s[1..], 16).map_err(|e| e.to_string())
}

#[derive(Default, Deserialize, Copy, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
enum Curve {
    Linear,
    #[default]
    EaseOutCubic,
    EaseInOutQuad,
}

#[derive(Default, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
#[repr(u32)]
enum Align {
    Start = 0,
    #[default]
    Center = 1,
    End = 2,
}

#[derive(Default, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
#[repr(u32)]
enum Weight {
    Light = 300,
    Normal = 400,
    Medium = 500,
    #[default]
    Semibold = 600,
    Bold = 700,
}

#[derive(Default, Deserialize, Clone, Copy)]
#[serde(deny_unknown_fields, default)]
struct Typography {
    align: Align,
    weight: Weight,
    truncate: bool,
    fit: bool,
    wrap: bool,
    clamp: u8,
}

#[derive(Clone, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Particles {
    preset: String,
    fallback_image: String,
    seed: u32,
    count: u32,
    snow_count: u32,
    rotation_speed: f32,
    yaw: f32,
    tilt: f32,
    burst_id: u32,
    #[serde(default)]
    drag_rotate: bool,
    paused: bool,
    intensity: f32,
}

#[derive(Clone, Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct WebScene {
    source: String,
    fallback_image: String,
    fps: u8,
    input: WebInput,
    uniforms: std::collections::BTreeMap<String, serde_json::Value>,
}
#[derive(Clone, Deserialize, serde::Serialize, Default)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct WebInput {
    pointer: bool,
    wheel: bool,
    #[serde(default)]
    drag_height: u8,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Node {
    #[serde(skip)]
    target: u32,
    #[serde(skip)]
    events: u8,
    #[serde(rename = "type")]
    kind: Kind,
    #[serde(default)]
    children: Vec<Node>,
    #[serde(default)]
    gap: u8,
    #[serde(default)]
    padding: u8,
    #[serde(default)]
    height: Option<u16>,
    #[serde(default)]
    width: Option<u16>,
    grow: Option<f32>,
    #[serde(default)]
    clip: bool,
    scroll_y: Option<f32>,
    #[serde(default)]
    no_shrink: bool,
    #[serde(default)]
    position: Placement,
    left: Option<f32>,
    top: Option<f32>,
    right: Option<f32>,
    bottom: Option<f32>,
    #[serde(default)]
    z_index: i16,
    transform: Option<effects::Transform>,
    animation: Option<effects::Animation>,
    timing: Option<effects::Timing>,
    clip_path: Option<Vec<effects::Point>>,
    grid: Option<grid::Template>,
    cell: Option<grid::Cell>,
    image: Option<assets::Image>,
    drawing: Option<canvas::Drawing>,
    particles: Option<Particles>,
    gpu_scene: Option<gpu_scene::Layer>,
    web_scene: Option<WebScene>,
    gradient: Option<LinearGradient>,
    #[serde(default)]
    color: Option<String>,
    #[serde(default)]
    background: Option<String>,
    #[serde(default)]
    text: String,
    typography: Option<Typography>,
    #[serde(default)]
    value: Option<f32>,
    #[serde(default)]
    bind: Option<String>,
    #[serde(default)]
    size: Option<u8>,
    #[serde(default)]
    radius: u16,
    #[serde(default)]
    duration_ms: u16,
    #[serde(default)]
    easing: Curve,
    #[serde(default)]
    id: String,
}

fn rgb(s: &str) -> Result<u32, String> {
    if s.len() != 7 || !s.starts_with('#') || !s[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("expected #RRGGBB".into());
    }
    u32::from_str_radix(&s[1..], 16).map_err(|e| e.to_string())
}

struct Track {
    start: u64,
    from: f32,
    to: f32,
    duration: u16,
    easing: Curve,
}
impl Track {
    fn sample(&self, ms: u64) -> (f32, bool) {
        let elapsed = ms.saturating_sub(self.start);
        if self.from == self.to || elapsed >= self.duration as u64 {
            return (self.to, false);
        }
        let t = elapsed as f32 / self.duration as f32;
        let v = match self.easing {
            Curve::Linear => self.from + (self.to - self.from) * t,
            Curve::EaseOutCubic => ease(functions::EaseOutCubic, self.from, self.to, t),
            Curve::EaseInOutQuad => ease(functions::EaseInOutQuad, self.from, self.to, t),
        };
        (v, true)
    }
}

// [opcode, rgb, x, y, width, height, radius/font/thickness, fraction, text]
pub type Op = (u8, u32, f32, f32, f32, f32, f32, f32, String);
#[derive(Default)]
pub struct Scene {
    layout: Option<Rc<LayoutCache>>,
    ops: Vec<Op>,
    hits: Vec<retained::Hit>,
    clips: Vec<Option<retained::Clip>>,
    slots: HashMap<u32, (usize, [f32; 4])>,
    ranges: HashMap<u32, std::ops::Range<usize>>,
    // Keep the legacy nine-element wire commands unchanged.
    typography: HashMap<usize, Typography>,
    gradients: HashMap<usize, LinearGradient>,
    tracks: HashMap<String, (usize, Track)>,
    bindings: Vec<(usize, String, String)>,
}
// Only intrinsically sized labels invalidate geometry on text/font updates.
#[derive(PartialEq)]
struct Geometry {
    grid: Option<grid::Template>,
    cell: Option<grid::Cell>,
    stack: bool,
    position: Placement,
    inset: [Option<f32>; 4],
    label: Option<measure::Label>,
    scroll: bool,
    no_shrink: bool,
    row: bool,
    children: usize,
    gap: u8,
    padding: u8,
    width: Option<u16>,
    grow: Option<f32>,
    height: Option<u16>,
}
struct LayoutCache {
    tree: TaffyTree<measure::Label>,
    root: NodeId,
    viewport: (f32, f32),
    geometry: Vec<Geometry>,
}
fn validate(node: &Node, depth: usize, geometry: &mut Vec<Geometry>) -> Result<(), String> {
    if let Some(transform) = node.transform {
        transform.validate()?
    }
    if let Some(animation) = &node.animation {
        animation.validate()?
    }
    if let Some(timing) = &node.timing {
        timing.validate()?
    }
    if let Some(points) = &node.clip_path {
        effects::validate_clip(points)?
    }
    if (node.kind == Kind::GpuScene) != node.gpu_scene.is_some()
        || (node.gpu_scene.is_some() && (node.target == 0 || !node.children.is_empty()))
    {
        return Err("invalid GPU node".into());
    }
    if (node.kind == Kind::WebScene) != node.web_scene.is_some()
        || (node.web_scene.is_some() && (node.target == 0 || !node.children.is_empty()))
    {
        return Err("invalid WebGL node".into());
    }
    if let Some(scene) = &node.web_scene {
        let valid_source = scene.source.starts_with("web/")
            && scene.source.ends_with(".html")
            && scene.source.len() <= 192
            && !scene.source.contains("..")
            && scene
                .source
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b));
        let valid_fallback = scene.fallback_image.starts_with("assets/")
            && scene.fallback_image.ends_with(".png")
            && scene.fallback_image.len() <= 128;
        if !valid_source
            || !valid_fallback
            || scene.fps > 60
            || scene.input.drag_height > 96
            || scene.uniforms.len() > 32
            || scene.uniforms.keys().any(|key| {
                key.is_empty()
                    || key.len() > 32
                    || !key.as_bytes()[0].is_ascii_alphabetic()
                    || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            })
            || scene.uniforms.values().any(|value| {
                !(value.is_boolean()
                    || value.is_number()
                    || value.as_str().is_some_and(|text| text.len() <= 4096))
            })
            || scene
                .uniforms
                .values()
                .filter_map(serde_json::Value::as_f64)
                .any(|value| !value.is_finite() || value.abs() > 1e9)
        {
            return Err("invalid WebGL scene descriptor".into());
        }
    }
    if (node.kind == Kind::Particles) != node.particles.is_some() {
        return Err("invalid particle properties".into());
    }
    if let Some(p) = &node.particles {
        if node.target == 0
            || !node.children.is_empty()
            || p.preset != "winterTree.v1"
            || p.count == 0
            || u64::from(p.count) + u64::from(p.snow_count) > 65536
            || !(0.0..=3.).contains(&p.intensity)
            || !(-10.0..=10.).contains(&p.rotation_speed)
            || !(-65536.0..=65536.).contains(&p.yaw)
            || !(-1.57..=1.57).contains(&p.tilt)
        {
            return Err("invalid particle layer".into());
        }
    }
    if let Some(drawing) = &node.drawing {
        drawing.validate()?;
    }
    if (node.kind == Kind::Canvas) != node.drawing.is_some()
        || (node.target == 0 && node.drawing.is_some())
    {
        return Err("invalid canvas properties".into());
    }
    if (node.kind == Kind::Grid) != node.grid.is_some()
        || (node.kind == Kind::Image) != node.image.is_some()
        || (node.target == 0
            && (node.grid.is_some() || node.image.is_some() || node.cell.is_some()))
        || node
            .image
            .as_ref()
            .is_some_and(|image| !(0.0..=1.).contains(&image.opacity))
    {
        return Err("invalid grid or image properties".into());
    }
    if let Some(template) = &node.grid {
        template.validate()?;
    }
    for child in &node.children {
        if let Some(cell) = &child.cell {
            cell.validate(
                node.grid
                    .as_ref()
                    .ok_or("grid placement requires a grid parent")?,
            )?;
        }
    }
    if let Some(gradient) = &node.gradient {
        if node.target == 0
            || !matches!(
                node.kind,
                Kind::Box | Kind::Row | Kind::Column | Kind::Stack | Kind::Grid
            )
        {
            return Err("gradient requires a container".into());
        }
        gradient.validate()?;
    }
    let style = node.typography.unwrap_or_default();
    if depth > 8
        || geometry.len() >= 64
        || node.children.len() > 16
        || (node.typography.is_some() && node.kind != Kind::Text)
        || node.text.encode_utf16().count() > 96
        || style.clamp > 8
        || (style.clamp > 0 && !style.wrap)
        || (style.truncate && style.wrap)
        || (node.measured() && (node.bind.is_some() || node.target == 0))
        || node
            .text
            .chars()
            .any(|c| c.is_control() && !(style.wrap && c == '\n'))
        || node.duration_ms > 2000
        || node.size.is_some_and(|v| v == 0 || v > 96)
        || node
            .grow
            .is_some_and(|g| !(0.0..=16.).contains(&g) || node.target == 0)
        || ((node.clip || node.scroll_y.is_some())
            && (node.target == 0
                || !matches!(
                    node.kind,
                    Kind::Box | Kind::Row | Kind::Column | Kind::Stack | Kind::Grid
                )))
        || node.scroll_y.is_some_and(|v| !(0.0..=65536.).contains(&v))
        || (node.no_shrink && node.target == 0)
        || !(-1024..=1024).contains(&node.z_index)
        || [node.left, node.top, node.right, node.bottom]
            .iter()
            .flatten()
            .any(|v| !(-4096.0..=4096.).contains(v))
        || node.gap > 64
        || node.padding > 64
        || node.radius > 9999
        || node.height.unwrap_or(0) > 2048
        || node.width.unwrap_or(0) > 2048
        || node.value.is_some_and(|v| !(0.0..=100.).contains(&v))
        || (!node.children.is_empty()
            && !matches!(
                node.kind,
                Kind::Row | Kind::Column | Kind::Box | Kind::Stack | Kind::Grid
            ))
    {
        return Err("layout or resource limit".into());
    }
    geometry.push(Geometry {
        grid: node.grid.clone(),
        cell: node.cell.clone(),
        stack: node.kind == Kind::Stack,
        position: node.position,
        inset: [node.left, node.top, node.right, node.bottom],
        label: node.label(),
        scroll: node.scroll_y.is_some(),
        no_shrink: node.no_shrink,
        row: node.kind == Kind::Row,
        children: node.children.len(),
        gap: node.gap,
        padding: node.padding,
        width: node.width,
        grow: node.grow,
        height: node.height,
    });
    for child in &node.children {
        validate(child, depth + 1, geometry)?;
    }
    Ok(())
}
fn build(
    tree: &mut TaffyTree<measure::Label>,
    node: &Node,
    depth: usize,
    viewport: Size<Dimension>,
    scroll_parent: bool,
    stack_parent: bool,
) -> Result<NodeId, String> {
    let mut children = vec![];
    let row = node.kind == Kind::Row;
    for child in &node.children {
        children.push(build(
            tree,
            child,
            depth + 1,
            viewport,
            node.scroll_y.is_some() && !row,
            node.kind == Kind::Stack,
        )?);
    }
    let mut style = Style {
        position: if stack_parent || node.position == Placement::Absolute {
            Position::Absolute
        } else {
            Position::Relative
        },
        inset: {
            let axis = |a: Option<f32>, b: Option<f32>| {
                if stack_parent && a.is_none() && b.is_none() {
                    (length(0.), length(0.))
                } else {
                    (a.map_or(auto(), length), b.map_or(auto(), length))
                }
            };
            let (left, right) = axis(node.left, node.right);
            let (top, bottom) = axis(node.top, node.bottom);
            Rect {
                left,
                right,
                top,
                bottom,
            }
        },
        size: if depth == 0 {
            viewport
        } else {
            Size {
                width: node.width.map_or(auto(), |v| length(v as f32)),
                height: node.height.map_or(auto(), |v| length(v as f32)),
            }
        },
        flex_direction: if row {
            FlexDirection::Row
        } else {
            FlexDirection::Column
        },
        flex_shrink: if node.no_shrink || scroll_parent {
            0.
        } else {
            1.
        },
        min_size: if node.measured() || node.scroll_y.is_some() {
            length(0.)
        } else {
            auto()
        },
        flex_grow: node.grow.unwrap_or(
            if node.width.is_some() || node.height.is_some() || node.measured() {
                0.
            } else {
                1.
            },
        ),
        padding: length(node.padding as f32),
        gap: length(node.gap as f32),
        ..Default::default()
    };
    if let Some(template) = &node.grid {
        template.apply(&mut style)?;
    }
    if let Some(cell) = &node.cell {
        cell.apply(&mut style);
    }
    if let Some(label) = node.label() {
        tree.new_leaf_with_context(style, label)
    } else {
        tree.new_with_children(style, &children)
    }
    .map_err(|e| e.to_string())
}
struct Composer<'a> {
    tree: &'a TaffyTree<measure::Label>,
    prev: &'a Scene,
    ms: u64,
    next: Scene,
}
impl Composer<'_> {
    fn visit(
        &mut self,
        id: NodeId,
        mut node: Node,
        ox: f32,
        oy: f32,
        clip: Option<retained::Clip>,
    ) -> Result<(), String> {
        let l = self.tree.layout(id).map_err(|e| e.to_string())?;
        let (x, y, w, h) = (
            ox + l.location.x,
            oy + l.location.y,
            l.size.width,
            l.size.height,
        );
        let bounds = retained::Clip { x, y, w, h };
        let visible = clip.map_or(bounds, |outer| outer.intersect(bounds));
        if node.events != 0 && visible.w > 0. && visible.h > 0. {
            self.next.hits.push(retained::Hit {
                target: node.target,
                events: node.events.into(),
                x: visible.x,
                y: visible.y,
                w: visible.w,
                h: visible.h,
            });
        }
        let children = std::mem::take(&mut node.children);
        if node.target != 0 {
            self.next
                .slots
                .insert(node.target, (self.next.ops.len(), [x, y, w, h]));
        }
        let child_clip = if node.clip || node.scroll_y.is_some() {
            Some(visible)
        } else {
            clip
        };
        let ids = self.tree.children(id).map_err(|e| e.to_string())?;
        let mut offset = 0.;
        if let Some(requested) = node.scroll_y {
            let mut bottom = 0_f32;
            for &child in &ids {
                let layout = self.tree.layout(child).map_err(|e| e.to_string())?;
                bottom = bottom.max(layout.location.y + layout.size.height);
            }
            offset = requested.min((bottom + node.padding as f32 - h).max(0.));
        }
        let target = node.target;
        let first = self.next.ops.len();
        self.paint(node, x, y, w, h)?;
        self.next.ranges.insert(target, first..self.next.ops.len());
        self.next.clips.resize(self.next.ops.len(), clip);
        let mut layers: Vec<_> = ids.into_iter().zip(children).collect();
        layers.sort_by_key(|(_, child)| child.z_index);
        for (child_id, child) in layers {
            self.visit(child_id, child, x, y - offset, child_clip)?;
        }
        Ok(())
    }
    fn paint(&mut self, node: Node, x: f32, y: f32, w: f32, h: f32) -> Result<(), String> {
        let color = rgb(node.color.as_deref().unwrap_or("#ffffff"))?;
        let inset = if node.measured() {
            node.padding as f32
        } else {
            0.
        };
        if node.background.is_some() || node.gradient.is_some() {
            let bg = node.background.as_deref().unwrap_or("#ffffff");
            if let Some(gradient) = node.gradient {
                self.next.gradients.insert(self.next.ops.len(), gradient);
            }
            self.next.ops.push((
                1,
                rgb(bg)?,
                x,
                y,
                w,
                h,
                node.radius as f32,
                1.,
                String::new(),
            ));
        }
        if let Some(key) = node.bind {
            if !matches!(node.kind, Kind::Text | Kind::Bar | Kind::Ring)
                || !matches!(key.as_str(), "cpu" | "gpu" | "memory")
                || node.value.is_some()
            {
                return Err("invalid binding".into());
            }
            self.next
                .bindings
                .push((self.next.ops.len(), key, node.id.clone()));
        }
        if let Some(style) = node.typography {
            self.next.typography.insert(self.next.ops.len(), style);
        }
        match node.kind {
            Kind::GpuScene => {
                let layer = node.gpu_scene.ok_or("missing GPU scene")?;
                self.next.ops.push((
                    8,
                    node.target,
                    x,
                    y,
                    w,
                    h,
                    0.,
                    1.,
                    serde_json::to_string(&layer).map_err(|e| e.to_string())?,
                ));
            }
            Kind::WebScene => {
                let layer = node.web_scene.ok_or("missing WebGL scene")?;
                self.next.ops.push((
                    9,
                    node.target,
                    x,
                    y,
                    w,
                    h,
                    (node.radius as f32).min(w.min(h) * 0.5),
                    1.,
                    serde_json::to_string(&layer).map_err(|e| e.to_string())?,
                ));
            }
            Kind::Particles => {
                let layer = node.particles.ok_or("missing particle layer")?;
                self.next.ops.push((
                    7,
                    node.target,
                    x,
                    y,
                    w,
                    h,
                    0.,
                    1.,
                    serde_json::to_string(&layer).map_err(|e| e.to_string())?,
                ));
            }
            Kind::Canvas => {
                let drawing = node.drawing.ok_or("missing canvas drawing")?;
                self.next.ops.push((
                    6,
                    0,
                    x,
                    y,
                    w,
                    h,
                    0.,
                    1.,
                    serde_json::to_string(&drawing).map_err(|e| e.to_string())?,
                ));
            }
            Kind::Image => {
                let image = node.image.ok_or("missing image")?;
                self.next.ops.push((
                    5,
                    image.fit as u32,
                    x,
                    y,
                    w,
                    h,
                    node.radius as f32,
                    image.opacity,
                    image.src,
                ));
            }
            Kind::Text => self.next.ops.push((
                2,
                color,
                x + inset,
                y + inset,
                (w - 2. * inset).max(0.),
                (h - 2. * inset).max(0.),
                node.size.unwrap_or(16) as f32,
                1.,
                node.text,
            )),
            Kind::Ring | Kind::Bar => {
                if node.id.is_empty()
                    || node.id.len() > 48
                    || self.next.tracks.contains_key(&node.id)
                {
                    return Err("missing or duplicate gauge id".into());
                }
                let index = self.next.ops.len();
                let to = node.value.unwrap_or(0.);
                let track = match self.prev.tracks.get(&node.id) {
                    Some((_, old))
                        if old.to == to
                            && old.duration == node.duration_ms
                            && old.easing == node.easing =>
                    {
                        Track { ..*old }
                    }
                    old => Track {
                        start: self.ms,
                        from: old.map_or(to, |(_, t)| t.sample(self.ms).0),
                        to,
                        duration: node.duration_ms,
                        easing: node.easing,
                    },
                };
                self.next.tracks.insert(node.id, (index, track));
                self.next.ops.push((
                    if node.kind == Kind::Ring { 3 } else { 4 },
                    color,
                    x,
                    y,
                    w,
                    h,
                    node.size.unwrap_or(6) as f32,
                    0.,
                    node.text,
                ));
            }
            _ => {}
        }
        Ok(())
    }
}
impl Scene {
    pub fn update(&mut self, json: &str, w: f32, h: f32, ms: u64) -> Result<(), String> {
        if json.len() > 32768 || !(1.0..=4096.).contains(&w) || !(1.0..=4096.).contains(&h) {
            return Err("invalid viewport or scene".into());
        }
        let node: Node = serde_json::from_str(json).map_err(|e| e.to_string())?;
        self.compose(node, w, h, ms, false)
    }
    fn compose(
        &mut self,
        node: Node,
        w: f32,
        h: f32,
        ms: u64,
        allow_empty: bool,
    ) -> Result<(), String> {
        let mut geometry = Vec::new();
        if node.cell.is_some() {
            return Err("grid placement requires a grid parent".into());
        }
        validate(&node, 0, &mut geometry)?;
        let layout = match &self.layout {
            Some(old) if old.viewport == (w, h) && old.geometry == geometry => Rc::clone(old),
            _ => {
                let mut tree = TaffyTree::new();
                let root = build(
                    &mut tree,
                    &node,
                    0,
                    Size {
                        width: length(w),
                        height: length(h),
                    },
                    false,
                    false,
                )?;
                measure::layout(&mut tree, root)?;
                Rc::new(LayoutCache {
                    tree,
                    root,
                    viewport: (w, h),
                    geometry,
                })
            }
        };
        let mut composer = Composer {
            tree: &layout.tree,
            prev: self,
            ms,
            next: Scene::default(),
        };
        composer.visit(layout.root, node, 0., 0., None)?;
        if composer.next.ops.is_empty() && !allow_empty {
            return Err("empty scene".into());
        }
        composer.next.layout = Some(Rc::clone(&layout));
        *self = composer.next;
        Ok(())
    }
    // A live binding changes a specific drawing operation without rerunning script or layout.
    pub fn bind(&mut self, data: &serde_json::Value, ms: u64) -> Result<(), String> {
        for (_, key, _) in &self.bindings {
            if data.get(key).is_none() {
                return Err(format!("undeclared data: {key}"));
            }
        }
        for (index, key, id) in &self.bindings {
            let value = data[key]
                .as_f64()
                .filter(|v| (0.0..=100.).contains(v))
                .map(|x| x.round() as f32);
            let op = &mut self.ops[*index];
            if op.0 != 2 {
                let (_, track) = self.tracks.get_mut(id).ok_or("invalid gauge")?;
                let to = value.unwrap_or(0.);
                if track.to != to || value.is_none() {
                    track.from = if op.8.is_empty() || op.8 == "—" || value.is_none() {
                        to
                    } else {
                        track.sample(ms).0
                    };
                    track.to = to;
                    track.start = ms;
                }
            }
            op.8 = value.map_or_else(|| "—".into(), |v| format!("{v:.0}%"));
        }
        Ok(())
    }
    pub fn frame(&mut self, ms: u64) -> (bool, &[Op]) {
        let mut running = false;
        for (index, track) in self.tracks.values() {
            let (value, active) = track.sample(ms);
            self.ops[*index].7 = value / 100.;
            running |= active;
        }
        (running, &self.ops)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn interrupted_tween_and_idle() {
        let mut s = Scene::default();
        let render = |s: &mut Scene, v, ms| {
            s.update(
                &format!(r##"{{"type":"ring","id":"cpu","value":{v},"durationMs":600}}"##),
                400.,
                190.,
                ms,
            )
            .unwrap()
        };
        render(&mut s, 20, 0);
        assert!(!s.frame(0).0);
        render(&mut s, 80, 1);
        assert!((s.frame(301).1[0].7 - 0.725).abs() < 0.0001);
        render(&mut s, 30, 301);
        assert!((s.frame(301).1[0].7 - 0.725).abs() < 0.0001);
        assert!(!s.frame(901).0);
        assert_eq!(s.frame(901).1[0].7, 0.3);
    }
    #[test]
    fn text_and_paint_reuse_layout_but_resize_invalidates_it() {
        let mut scene = Scene::default();
        scene
            .update(r#"{"type":"text","text":"—"}"#, 240., 120., 0)
            .unwrap();
        let old = scene.layout.clone().unwrap();
        let next = r##"{"type":"text","text":"0%","color":"#80ccff"}"##;
        scene.update(next, 240., 120., 1).unwrap();
        assert!(Rc::ptr_eq(&old, scene.layout.as_ref().unwrap()));
        assert_eq!(scene.frame(1).1[0].8, "0%");
        scene.update(next, 300., 120., 2).unwrap();
        assert!(!Rc::ptr_eq(&old, scene.layout.as_ref().unwrap()));
    }
    #[test]
    fn binding_skips_layout_and_missing_values_stay_unknown() {
        let mut s = Scene::default();
        s.update(
            r#"{"type":"ring","id":"load","bind":"cpu","durationMs":300}"#,
            400.,
            190.,
            0,
        )
        .unwrap();
        assert!(s.bind(&serde_json::json!({}), 0).is_err());
        s.bind(&serde_json::json!({"cpu":null}), 0).unwrap();
        assert_eq!(s.frame(0).1[0].8, "—");
        s.bind(&serde_json::json!({"cpu":50}), 10).unwrap();
        assert_eq!(s.frame(10).1[0].7, 0.5);
        s.bind(&serde_json::json!({"cpu":90}), 30).unwrap();
        assert!(s.frame(31).0);
        assert!(s.update(r#"{"type":"evil"}"#, 400., 190., 50).is_err());
        assert_eq!(s.frame(330).1[0].8, "90%");
    }
    #[test]
    fn rejects_invalid_nodes() {
        for bad in [
            r#"{"type":"ring","value":101}"#,
            r#"{"type":"native"}"#,
            r#"{"type":"text","src":"file"}"#,
            r#"{"type":"row","children":[{"type":"bar","id":"x"},{"type":"bar","id":"x"}]}"#,
        ] {
            assert!(Scene::default().update(bad, 400., 190., 0).is_err())
        }
    }
}
