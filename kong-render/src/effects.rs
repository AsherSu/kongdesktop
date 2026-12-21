//! Paint-space transforms, convex clipping and deterministic numeric keyframes.
use serde::Deserialize;
pub type Point = [f32; 2];
pub type Matrix = [f32; 6];
pub const IDENTITY: Matrix = [1., 0., 0., 1., 0., 0.];
pub fn multiply(a: Matrix, b: Matrix) -> Matrix {
    [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
    ]
}
pub fn point(m: Matrix, p: Point) -> Point {
    [
        m[0] * p[0] + m[2] * p[1] + m[4],
        m[1] * p[0] + m[3] * p[1] + m[5],
    ]
}
pub fn rect(x: f32, y: f32, w: f32, h: f32) -> Vec<Point> {
    vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
}
fn cross(a: Point, b: Point, p: Point) -> f32 {
    (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
}
pub fn intersect(mut subject: Vec<Point>, clip: &[Point]) -> Vec<Point> {
    if clip.len() < 3 {
        return vec![];
    }
    let area: f32 = clip
        .iter()
        .zip(clip.iter().cycle().skip(1))
        .take(clip.len())
        .map(|(a, b)| a[0] * b[1] - b[0] * a[1])
        .sum();
    let sign = if area >= 0. { 1. } else { -1. };
    for (&a, &b) in clip
        .iter()
        .zip(clip.iter().cycle().skip(1))
        .take(clip.len())
    {
        if subject.is_empty() {
            break;
        }
        let input = std::mem::take(&mut subject);
        let mut p = *input.last().unwrap();
        let mut d = sign * cross(a, b, p);
        for q in input {
            let e = sign * cross(a, b, q);
            if (e >= 0.) != (d >= 0.) {
                let t = d / (d - e);
                subject.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
            }
            if e >= 0. {
                subject.push(q)
            }
            p = q;
            d = e;
        }
    }
    subject
}
#[derive(Clone, Debug, serde::Serialize)]
pub struct Visual {
    pub matrix: Matrix,
    pub opacity: f32,
    pub clip: Option<Vec<Point>>,
}
impl Default for Visual {
    fn default() -> Self {
        Self {
            matrix: IDENTITY,
            opacity: 1.,
            clip: None,
        }
    }
}
#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Transform {
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub scale_x: f32,
    pub scale_y: f32,
    pub rotate: f32,
    pub opacity: f32,
}
impl Default for Transform {
    fn default() -> Self {
        Self {
            x: 0.,
            y: 0.,
            scale: 1.,
            scale_x: 1.,
            scale_y: 1.,
            rotate: 0.,
            opacity: 1.,
        }
    }
}
impl Transform {
    pub fn validate(self) -> Result<(), String> {
        if !(-4096.0..=4096.).contains(&self.x)
            || !(-4096.0..=4096.).contains(&self.y)
            || [self.scale, self.scale_x, self.scale_y]
                .iter()
                .any(|v| !(0.01..=8.).contains(v))
            || !(-3600.0..=3600.).contains(&self.rotate)
            || !(0.0..=1.).contains(&self.opacity)
        {
            return Err("invalid node transform".into());
        }
        Ok(())
    }
    pub fn matrix(self, b: [f32; 4]) -> Matrix {
        let [x, y, w, h] = b;
        let (cx, cy) = (x + w / 2., y + h / 2.);
        let (s, c) = self.rotate.to_radians().sin_cos();
        let (sx, sy) = (self.scale * self.scale_x, self.scale * self.scale_y);
        let mut m = [c * sx, s * sx, -s * sy, c * sy, 0., 0.];
        m[4] = cx + self.x - m[0] * cx - m[2] * cy;
        m[5] = cy + self.y - m[1] * cx - m[3] * cy;
        m
    }
}
#[derive(Clone, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Frames {
    Target(f32),
    Keys(Vec<f32>),
}
impl Frames {
    fn values(&self) -> &[f32] {
        match self {
            Self::Target(v) => std::slice::from_ref(v),
            Self::Keys(v) => v,
        }
    }
    fn validate(&self, min: f32, max: f32) -> Result<(), String> {
        if self.values().is_empty()
            || self.values().len() > 32
            || matches!(self,Self::Keys(v) if v.len()<2)
            || self.values().iter().any(|v| !(min..=max).contains(v))
        {
            return Err("invalid animation keyframes".into());
        }
        Ok(())
    }
    fn sample(&self, from: f32, t: f32) -> f32 {
        match self {
            Self::Target(to) => from + (*to - from) * t,
            Self::Keys(keys) => {
                let f = t * (keys.len() - 1) as f32;
                let i = (f.floor() as usize).min(keys.len() - 2);
                keys[i] + (keys[i + 1] - keys[i]) * (f - i as f32)
            }
        }
    }
}
#[derive(Clone, Default, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Animation {
    x: Option<Frames>,
    y: Option<Frames>,
    scale: Option<Frames>,
    scale_x: Option<Frames>,
    scale_y: Option<Frames>,
    rotate: Option<Frames>,
    opacity: Option<Frames>,
}
impl Animation {
    pub fn validate(&self) -> Result<(), String> {
        for (f, min, max) in [
            (&self.x, -4096., 4096.),
            (&self.y, -4096., 4096.),
            (&self.scale, 0.01, 8.),
            (&self.scale_x, 0.01, 8.),
            (&self.scale_y, 0.01, 8.),
            (&self.rotate, -3600., 3600.),
            (&self.opacity, 0., 1.),
        ] {
            if let Some(f) = f {
                f.validate(min, max)?
            }
        }
        Ok(())
    }
}
#[derive(Clone, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Repeat {
    Count(u16),
    Name(String),
}
#[derive(Clone, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Timing {
    pub duration_ms: u32,
    pub repeat: Repeat,
    pub alternate: bool,
    pub easing: super::Curve,
}
impl Default for Timing {
    fn default() -> Self {
        Self {
            duration_ms: 300,
            repeat: Repeat::Count(0),
            alternate: false,
            easing: super::Curve::EaseOutCubic,
        }
    }
}
impl Timing {
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=60000).contains(&self.duration_ms)
            || match &self.repeat {
                Repeat::Count(n) => *n > 1000,
                Repeat::Name(s) => s != "infinite",
            }
        {
            return Err("invalid animation timing".into());
        }
        Ok(())
    }
}
#[derive(Clone)]
pub struct Track {
    pub spec: Animation,
    requested: Animation,
    pub timing: Timing,
    from: Transform,
    start: u64,
}
impl Track {
    pub fn retarget(
        old: Option<&Self>,
        spec: Animation,
        timing: Timing,
        base: Transform,
        ms: u64,
    ) -> Self {
        if let Some(track) = old {
            if track.requested == spec && track.timing == timing {
                return track.clone();
            }
        }
        let from = old.map_or(base, |track| track.sample(ms).0);
        let requested = spec.clone();
        let mut spec = spec;
        // Explicit arrays retain their initial frame on mount and continue
        // from the displayed value when an existing animation is interrupted.
        if old.is_some() {
            for (frames, value) in [
                (&mut spec.x, from.x),
                (&mut spec.y, from.y),
                (&mut spec.scale, from.scale),
                (&mut spec.scale_x, from.scale_x),
                (&mut spec.scale_y, from.scale_y),
                (&mut spec.rotate, from.rotate),
                (&mut spec.opacity, from.opacity),
            ] {
                if let Some(Frames::Keys(keys)) = frames {
                    keys[0] = value
                }
            }
        }
        Self {
            spec,
            requested,
            timing,
            from,
            start: ms,
        }
    }
    pub fn sample(&self, ms: u64) -> (Transform, bool) {
        let elapsed = ms.saturating_sub(self.start);
        let duration = u64::from(self.timing.duration_ms);
        let cycles = match self.timing.repeat {
            Repeat::Count(n) => u64::from(n) + 1,
            Repeat::Name(_) => u64::MAX / duration,
        };
        let varying = [
            (&self.spec.x, self.from.x),
            (&self.spec.y, self.from.y),
            (&self.spec.scale, self.from.scale),
            (&self.spec.scale_x, self.from.scale_x),
            (&self.spec.scale_y, self.from.scale_y),
            (&self.spec.rotate, self.from.rotate),
            (&self.spec.opacity, self.from.opacity),
        ]
        .iter()
        .any(|(frames, from)| {
            frames
                .as_ref()
                .is_some_and(|f| f.values().iter().any(|v| v != from))
        });
        let active = varying && elapsed < duration * cycles;
        let cycle = (elapsed / duration).min(cycles - 1);
        let mut t = if active {
            (elapsed % duration) as f32 / duration as f32
        } else {
            1.
        };
        if self.timing.alternate && cycle % 2 == 1 {
            t = 1. - t
        }
        t = match self.timing.easing {
            super::Curve::Linear => t,
            super::Curve::EaseOutCubic => 1. - (1. - t).powi(3),
            super::Curve::EaseInOutQuad => {
                if t < 0.5 {
                    2. * t * t
                } else {
                    1. - (-2. * t + 2.).powi(2) / 2.
                }
            }
        };
        let mut out = self.from;
        for (frames, value) in [
            (&self.spec.x, &mut out.x),
            (&self.spec.y, &mut out.y),
            (&self.spec.scale, &mut out.scale),
            (&self.spec.scale_x, &mut out.scale_x),
            (&self.spec.scale_y, &mut out.scale_y),
            (&self.spec.rotate, &mut out.rotate),
            (&self.spec.opacity, &mut out.opacity),
        ] {
            if let Some(frames) = frames {
                *value = frames.sample(*value, t)
            }
        }
        (out, active)
    }
}
pub fn validate_clip(points: &[Point]) -> Result<(), String> {
    if !(3..=32).contains(&points.len()) || points.iter().flatten().any(|v| !(0.0..=1.).contains(v))
    {
        return Err("clipPath requires 3–32 normalized convex points".into());
    }
    let mut sign = 0_f32;
    for i in 0..points.len() {
        let c = cross(
            points[i],
            points[(i + 1) % points.len()],
            points[(i + 2) % points.len()],
        );
        if c.abs() < 0.000001 {
            continue;
        }
        if sign * c < 0. {
            return Err("clipPath must be convex".into());
        }
        sign = c;
    }
    if sign == 0. {
        return Err("empty clipPath".into());
    }
    for i in 0..points.len() {
        if points
            .iter()
            .any(|&p| sign * cross(points[i], points[(i + 1) % points.len()], p) < -0.000001)
        {
            return Err("clipPath must be a simple convex polygon".into());
        }
    }
    Ok(())
}
