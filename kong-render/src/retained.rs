//! Per-instance retained scene. No script runtime or native resources here.
#[cfg(test)]
mod tests;
use super::{
    motion::{Scale, Spring},
    Node, Op, Scene,
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Commit {
    dependencies: u32,
    circle: Option<Value>,
    #[serde(default)]
    bindings: u32,
    #[serde(default)]
    values: Option<Value>,
    #[serde(default)]
    clock: bool,
    #[serde(default, rename = "frameRate")]
    frame_rate: u8,
    #[serde(default, rename = "gameRate")]
    game_rate: u8,
    scene: Option<Value>, // Bundles built before the patch protocol.
    patch: Option<Patch>,
    scale: Option<Scale>,
    storage: Option<Value>,
    #[serde(default)]
    actions: Vec<Value>,
    tone: Option<(u16, u16, u8)>,
    regions: Option<Vec<[f32; 4]>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Patch {
    root: u32,
    put: Vec<(u32, Value, Vec<u32>, u8)>,
    remove: Vec<u32>,
}

struct Entry {
    node: Node,
    children: Vec<u32>,
    bytes: usize,
}

#[derive(Clone, Default)]
struct Tree {
    root: u32,
    nodes: HashMap<u32, Rc<Entry>>,
}

// Check depth before deserializing recursive Node fields in a legacy bundle.
fn check_depth(value: &Value, depth: usize) -> Result<(), String> {
    if depth > 8 || !value.is_object() {
        return Err("invalid scene depth or node".into());
    }
    if let Some(children) = value.get("children").and_then(Value::as_array) {
        for child in children {
            check_depth(child, depth + 1)?;
        }
    }
    Ok(())
}

impl Tree {
    fn stage(&self, patch: Patch) -> Result<Self, String> {
        if patch.put.len() > 64 || patch.remove.len() > 64 {
            return Err("patch too large".into());
        }
        let mut next = self.clone();
        next.root = patch.root;
        let mut touched = HashSet::new();
        for id in patch.remove {
            if !touched.insert(id) || next.nodes.remove(&id).is_none() {
                return Err("unknown or duplicate removal".into());
            }
        }
        for (id, props, children, events) in patch.put {
            if id == 0
                || !touched.insert(id)
                || children.len() > 16
                || !props.is_object()
                || props.get("children").is_some()
            {
                return Err("invalid node operation".into());
            }
            let bytes = props.to_string().len() + children.len() * 4;
            let mut node: Node = serde_json::from_value(props).map_err(|e| e.to_string())?;
            node.target = id;
            node.events = events;
            next.nodes.insert(
                id,
                Rc::new(Entry {
                    node,
                    children,
                    bytes,
                }),
            );
        }
        if next.nodes.len() > 64 || next.nodes.values().map(|n| n.bytes).sum::<usize>() > 32768 {
            return Err("retained scene too large".into());
        }
        Ok(next)
    }
    fn expand(&self, id: u32, depth: usize, seen: &mut HashSet<u32>) -> Result<Node, String> {
        if depth > 8 || !seen.insert(id) {
            return Err("cycle, shared child or excessive depth".into());
        }
        let entry = self.nodes.get(&id).ok_or("unknown node")?;
        let mut node = entry.node.clone();
        for &child in &entry.children {
            node.children.push(self.expand(child, depth + 1, seen)?);
        }
        Ok(node)
    }
    // A paint-only change preserves every edge, hit region, gauge identity
    // and operation slot. Stage only replacement commands until all validate.
    fn repaint(&self, previous: &Tree, scene: &mut Scene, ms: u64) -> Result<bool, String> {
        if self.root != previous.root || self.nodes.len() != previous.nodes.len() {
            return Ok(false);
        }
        let Some(layout) = scene.layout.as_ref() else {
            return Ok(false);
        };
        let mut composer = super::Composer {
            tree: &layout.tree,
            prev: scene,
            ms,
            next: Scene::default(),
        };
        let mut slots = Vec::new();
        let mut geometry = Vec::new();
        for (id, entry) in &self.nodes {
            let Some(old) = previous.nodes.get(id) else {
                return Ok(false);
            };
            if Rc::ptr_eq(entry, old) {
                continue;
            }
            let (a, b) = (&entry.node, &old.node);
            if entry.children != old.children
                || a.grid != b.grid
                || a.cell != b.cell
                || a.bind != b.bind
                || a.kind != b.kind
                || a.label() != b.label()
                || a.events != b.events
                || a.id != b.id
                || a.width != b.width
                || a.height != b.height
                || a.padding != b.padding
                || a.gap != b.gap
                || a.grow != b.grow
                || a.clip != b.clip
                || a.scroll_y != b.scroll_y
                || a.no_shrink != b.no_shrink
                || a.position != b.position
                || a.left != b.left
                || a.top != b.top
                || a.right != b.right
                || a.bottom != b.bottom
                || a.z_index != b.z_index
                || (a.background.is_some() || a.gradient.is_some())
                    != (b.background.is_some() || b.gradient.is_some())
            {
                return Ok(false);
            }
            super::validate(a, 0, &mut geometry)?;
            let (start, [x, y, w, h]) = scene.slots[id];
            let before = composer.next.ops.len();
            composer.paint(a.clone(), x, y, w, h)?;
            let count = composer.next.ops.len() - before;
            slots.extend(start..start + count);
        }
        let replacements = composer.next;
        for (key, (index, track)) in replacements.tracks {
            scene.tracks.insert(key, (slots[index], track));
        }
        for (local, (index, op)) in slots.into_iter().zip(replacements.ops).enumerate() {
            if let Some(style) = replacements.typography.get(&local) {
                scene.typography.insert(index, *style);
            } else {
                scene.typography.remove(&index);
            }
            if let Some(gradient) = replacements.gradients.get(&local) {
                scene.gradients.insert(index, gradient.clone());
            } else {
                scene.gradients.remove(&index);
            }
            scene.ops[index] = op;
        }
        Ok(true)
    }

    fn root_node(&self) -> Result<Node, String> {
        let mut seen = HashSet::new();
        let root = self.expand(self.root, 0, &mut seen)?;
        if seen.len() != self.nodes.len() {
            return Err("unreachable nodes".into());
        }
        Ok(root)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub(crate) struct Clip {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}
impl Clip {
    pub fn intersect(self, b: Self) -> Self {
        let x = self.x.max(b.x);
        let y = self.y.max(b.y);
        Self {
            x,
            y,
            w: ((self.x + self.w).min(b.x + b.w) - x).max(0.),
            h: ((self.y + self.h).min(b.y + b.h) - y).max(0.),
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit {
    pub target: u32,
    pub events: u32,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Default)]
pub struct Renderer {
    pub(crate) gpu: super::gpu_scene::Catalog,
    pub(crate) assets: HashSet<String>,
    tree: Tree,
    scene: Scene,
    spring: Option<Spring>,
    pub dependencies: u32,
    pub clock: bool,
    pub(crate) frame_rate: u8,
    pub(crate) commits: u64,
    pub(crate) layouts: u64,
    pub(crate) repaints: u64,
    pub(crate) samples: u64,
    viewport: (f32, f32),
    pub ops: Vec<Op>,
    pub hits: Vec<Hit>,
    pub(crate) clips: Vec<Option<Clip>>,
    pub(crate) visuals: Vec<super::effects::Visual>,
    pub(crate) hit_shapes: Vec<Vec<super::effects::Point>>,
    animations: HashMap<u32, super::effects::Track>,
}

impl Renderer {
    pub(crate) fn scene_initialized(&self) -> bool {
        self.scene.layout.is_some()
    }

    pub fn load_gpu(&mut self, value: &Value) -> Result<(), String> {
        self.gpu = super::gpu_scene::catalog(value)?;
        Ok(())
    }
    pub fn load_assets(&mut self, assets: &Value) -> Result<(), String> {
        self.assets = super::assets::read(assets, true, |_, _, _, _| true)?;
        Ok(())
    }
    // Diagnostic transport only. Live frames use the typed native ABI.
    pub fn paint_metadata(&self) -> Value {
        let gradients: std::collections::BTreeMap<_, _> = self.scene.gradients.iter().collect();
        serde_json::json!({"linearGradients":gradients,"visuals":self.visuals,"hitShapes":self.hit_shapes})
    }

    pub fn commit(&mut self, raw: &str, w: f32, h: f32, ms: u64) -> Result<(), String> {
        if raw.len() > 35000 || !(1.0..=4096.).contains(&w) || !(1.0..=4096.).contains(&h) {
            return Err("invalid commit size or viewport".into());
        }
        let old_layout = self.scene.layout.clone();
        let mut painted = false;
        let c: Commit = serde_json::from_str(raw).map_err(|e| e.to_string())?;
        if let Some(circle) = &c.circle {
            let text = |key: &str, max: usize| {
                circle[key]
                    .as_str()
                    .is_some_and(|s| s.chars().count() <= max && !s.chars().any(char::is_control))
            };
            if !circle.is_object()
                || circle.as_object().unwrap().len() > 6
                || !text("value", 4)
                || !text("hint", 80)
                || !matches!(
                    circle["state"].as_str(),
                    Some("idle" | "active" | "warning" | "error" | "unknown")
                )
                || circle
                    .get("badge")
                    .is_some_and(|v| !v.as_u64().is_some_and(|v| v <= 99999))
                || circle
                    .get("progress")
                    .is_some_and(|v| !v.as_f64().is_some_and(|v| (0.0..=1.0).contains(&v)))
                || circle.get("visible").is_some_and(|v| !v.is_boolean())
            {
                return Err("invalid circle summary".into());
            }
        }
        if c.tone.is_some_and(|(hz, ms, volume)| {
            !(80..=4000).contains(&hz) || !(10..=400).contains(&ms) || volume > 100
        }) || c.regions.as_ref().is_some_and(|areas| {
            areas.len() > 24
                || areas
                    .iter()
                    .any(|r| r.iter().any(|v| v.abs() > 8192.) || r[2] <= 0. || r[3] <= 0.)
        }) {
            return Err("invalid game effects".into());
        }
        if c.actions.len() > 8
            || c.actions
                .iter()
                .any(|a| a["name"] != "media.toggle" || !a["id"].is_u64())
        {
            return Err("invalid host actions".into());
        }
        if let Some(saved) = &c.storage {
            if saved.to_string().len() > 9216
                || !saved["data"].is_object()
                || !saved["version"]
                    .as_u64()
                    .is_some_and(|v| (1..=65535).contains(&v))
            {
                return Err("invalid persisted state".into());
            }
        }
        if c.bindings > 7
            || c.frame_rate > 144
            || c.game_rate > 60
            || c.dependencies > 0x3fffffff
            || (c.patch.is_some() && c.scene.is_some())
        {
            return Err("invalid commit".into());
        }
        let spring = c
            .scale
            .map(|s| Spring::retarget(self.spring, s, ms))
            .transpose()?;
        if let Some(patch) = c.patch {
            let tree = self.tree.stage(patch)?;
            let mut has_layer = false;
            for entry in tree.nodes.values() {
                if let Some(layer) = &entry.node.gpu_scene {
                    if has_layer
                        || !entry.children.is_empty()
                        || !self.assets.contains(&layer.fallback_image)
                    {
                        return Err("expected one GPU leaf with a packaged fallback".into());
                    }
                    layer.validate(&self.gpu)?;
                    has_layer = true;
                }
                if let Some(layer) = &entry.node.web_scene {
                    if has_layer
                        || !entry.children.is_empty()
                        || !self.assets.contains(&layer.fallback_image)
                    {
                        return Err("expected one WebGL leaf with a packaged fallback".into());
                    }
                    has_layer = true;
                }
                if let Some(p) = &entry.node.particles {
                    if has_layer
                        || !entry.children.is_empty()
                        || !self.assets.contains(&p.fallback_image)
                    {
                        return Err(
                            "expected one leaf particle layer with a packaged fallback image"
                                .into(),
                        );
                    }
                    has_layer = true;
                }
                if let Some(image) = &entry.node.image {
                    if !self.assets.contains(&image.src) {
                        return Err(format!("missing packaged image: {}", image.src));
                    }
                }
            }
            painted = self.viewport == (w, h) && tree.repaint(&self.tree, &mut self.scene, ms)?;
            if !painted {
                self.scene
                    .compose(tree.root_node()?, w, h, ms, c.circle.is_some())?;
            }
            self.animations = tree
                .nodes
                .iter()
                .filter_map(|(&id, entry)| {
                    entry.node.animation.as_ref().map(|spec| {
                        (
                            id,
                            super::effects::Track::retarget(
                                self.animations.get(&id),
                                spec.clone(),
                                entry.node.timing.clone().unwrap_or_default(),
                                entry.node.transform.unwrap_or_default(),
                                ms,
                            ),
                        )
                    })
                })
                .collect();
            self.tree = tree;
        } else if let Some(scene) = c.scene {
            check_depth(&scene, 0)?;
            if scene.to_string().len() > 32768 {
                return Err("scene too large".into());
            }
            let node = serde_json::from_value(scene).map_err(|e| e.to_string())?;
            self.scene.compose(node, w, h, ms, c.circle.is_some())?;
            self.tree = Tree::default();
        } else if self.scene.layout.is_none() && c.circle.is_none() {
            return Err("missing initial scene".into());
        } else if self.scene.layout.is_some() && self.viewport != (w, h) {
            self.scene
                .compose(self.tree.root_node()?, w, h, ms, c.circle.is_some())?;
        }
        if self
            .scene
            .layout
            .as_ref()
            .is_some_and(|next| old_layout.as_ref().is_none_or(|old| !Rc::ptr_eq(old, next)))
        {
            self.layouts += 1;
        }
        self.commits += 1;
        if painted {
            self.repaints += 1;
        }
        self.viewport = (w, h);
        if let Some(values) = c.values {
            self.update_bindings(&values, ms)?;
        }
        self.dependencies = c.dependencies | c.bindings;
        self.clock = c.clock;
        self.frame_rate = c.frame_rate;
        self.spring = spring;
        Ok(())
    }

    pub fn update_bindings(&mut self, values: &Value, ms: u64) -> Result<(), String> {
        if self.scene.bindings.is_empty() {
            return Ok(());
        }
        let filtered =
            serde_json::json!({"cpu":values["cpu"],"memory":values["memory"],"gpu":values["gpu"]});
        self.scene.bind(&filtered, ms)
    }

    pub(crate) fn typography(&self, index: usize) -> super::Typography {
        self.scene
            .typography
            .get(&index)
            .copied()
            .unwrap_or_default()
    }

    pub(crate) fn gradient(&self, index: usize) -> Option<&super::LinearGradient> {
        self.scene.gradients.get(&index)
    }

    pub(crate) fn legacy(&self) -> bool {
        self.tree.root == 0
    }

    pub fn sample(&mut self, ms: u64) -> bool {
        self.samples += 1;
        let (mut active, ops) = self.scene.frame(ms);
        if self.ops.len() == ops.len() {
            self.ops.clone_from_slice(ops);
        } else {
            self.ops = ops.to_vec();
        }
        self.hits.clone_from(&self.scene.hits);
        self.clips.clone_from(&self.scene.clips);
        self.visuals = vec![super::effects::Visual::default(); self.ops.len()];
        self.hit_shapes.clear();
        let mut root = super::effects::IDENTITY;
        let mut inverse = super::effects::IDENTITY;
        if let Some(track) = self.spring {
            let (scale, _, moving) = track.sample(ms);
            active |= moving;
            let scale = scale.clamp(0.4, 1.4);
            let dx = self.viewport.0 * 0.5 * (1. - scale);
            let dy = self.viewport.1 * 0.5 * (1. - scale);
            root = [scale, 0., 0., scale, dx, dy];
            inverse = [1. / scale, 0., 0., 1. / scale, -dx / scale, -dy / scale];
            for op in &mut self.ops {
                op.2 = dx + scale * op.2;
                op.3 = dy + scale * op.3;
                op.4 *= scale;
                op.5 *= scale;
                op.6 *= scale;
            }
            for rect in self.clips.iter_mut().flatten() {
                rect.x = dx + scale * rect.x;
                rect.y = dy + scale * rect.y;
                rect.w *= scale;
                rect.h *= scale;
            }
            for hit in &mut self.hits {
                hit.x = dx + scale * hit.x;
                hit.y = dy + scale * hit.y;
                hit.w *= scale;
                hit.h *= scale;
            }
        }
        if self.tree.nodes.values().any(|entry| {
            entry.node.transform.is_some()
                || entry.node.animation.is_some()
                || entry.node.clip_path.is_some()
        }) {
            self.hits.clear();
            self.clips.fill(None);
            active |= self.effect_node(self.tree.root, ms, root, inverse, 1., None);
        }
        active
    }

    fn effect_node(
        &mut self,
        id: u32,
        ms: u64,
        parent: super::effects::Matrix,
        inverse: super::effects::Matrix,
        opacity: f32,
        inherited: Option<Vec<super::effects::Point>>,
    ) -> bool {
        use super::effects::{intersect, multiply, point, rect, Visual};
        let entry = Rc::clone(&self.tree.nodes[&id]);
        let node = &entry.node;
        let Some(&(_, bounds)) = self.scene.slots.get(&id) else {
            return false;
        };
        let (transform, mut active) = self
            .animations
            .get(&id)
            .map_or((node.transform.unwrap_or_default(), false), |track| {
                track.sample(ms)
            });
        let matrix = multiply(parent, transform.matrix(bounds));
        let opacity = opacity * transform.opacity;
        let [x, y, w, h] = bounds;
        let polygon: Vec<_> = rect(x, y, w, h)
            .into_iter()
            .map(|p| point(matrix, p))
            .collect();
        let mut clip = inherited;
        if let Some(path) = &node.clip_path {
            let shape: Vec<_> = path
                .iter()
                .map(|p| point(matrix, [x + w * p[0], y + h * p[1]]))
                .collect();
            clip = Some(clip.map_or(shape.clone(), |outer| intersect(outer, &shape)));
        }
        if let Some(range) = self.scene.ranges.get(&id) {
            for index in range.clone() {
                self.visuals[index] = Visual {
                    matrix: multiply(matrix, inverse),
                    opacity,
                    clip: clip.clone(),
                };
            }
        }
        if node.events != 0 && opacity > 0.001 {
            let shape = clip
                .as_ref()
                .map_or(polygon.clone(), |clip| intersect(polygon.clone(), clip));
            if shape.len() >= 3 {
                let minx = shape.iter().map(|p| p[0]).fold(f32::INFINITY, f32::min);
                let miny = shape.iter().map(|p| p[1]).fold(f32::INFINITY, f32::min);
                let maxx = shape.iter().map(|p| p[0]).fold(f32::NEG_INFINITY, f32::max);
                let maxy = shape.iter().map(|p| p[1]).fold(f32::NEG_INFINITY, f32::max);
                self.hits.push(Hit {
                    target: id,
                    events: node.events.into(),
                    x: minx,
                    y: miny,
                    w: maxx - minx,
                    h: maxy - miny,
                });
                self.hit_shapes.push(shape);
            }
        }
        if (node.clip || node.scroll_y.is_some()) && node.clip_path.is_none() {
            clip = Some(clip.map_or(polygon.clone(), |outer| intersect(outer, &polygon)));
        }
        let mut children = entry.children.clone();
        children.sort_by_key(|id| self.tree.nodes[id].node.z_index);
        for child in children {
            active |= self.effect_node(child, ms, matrix, inverse, opacity, clip.clone())
        }
        active
    }
}
