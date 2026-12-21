use serde::Deserialize;

#[derive(Copy, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scale {
    pub target: f32,
    pub stiffness: f32,
    pub damping: f32,
}

#[derive(Copy, Clone)]
pub struct Spring {
    spec: Scale,
    time: u64,
    offset: f32,
    velocity: f32,
}

impl Spring {
    pub fn retarget(prev: Option<Self>, spec: Scale, time: u64) -> Result<Self, String> {
        if !(0.5..=1.25).contains(&spec.target)
            || !(10.0..=1000.0).contains(&spec.stiffness)
            || !(4.0..=80.0).contains(&spec.damping)
        {
            return Err("invalid scale or spring coefficients".into());
        }
        if let Some(old) = prev {
            if old.spec.target == spec.target
                && old.spec.stiffness == spec.stiffness
                && old.spec.damping == spec.damping
            {
                return Ok(old);
            }
        }
        let (x, v, _) = prev.map_or((spec.target, 0., false), |old| old.sample(time));
        Ok(Self {
            spec,
            time,
            offset: x - spec.target,
            velocity: v,
        })
    }

    // Exact solution of x'' + damping*x' + stiffness*x = 0 (unit mass).
    // Evaluate from the origin of this segment, independent of frame cadence.
    pub fn sample(self, time: u64) -> (f32, f32, bool) {
        let t = time.saturating_sub(self.time) as f32 / 1000.;
        let a = self.spec.damping * 0.5;
        let d = a * a - self.spec.stiffness;
        let x0 = self.offset;
        let v0 = self.velocity;
        let (x, v) = if d > 0.0001 {
            let r = -a + d.sqrt();
            let s = -a - d.sqrt();
            let u = (v0 - s * x0) / (r - s);
            let p = u * (r * t).exp();
            let q = (x0 - u) * (s * t).exp();
            (p + q, r * p + s * q)
        } else {
            let (c, s) = if d < -0.0001 {
                let w = (-d).sqrt();
                ((w * t).cos(), (w * t).sin() / w)
            } else {
                (1., t)
            };
            let f = (-a * t).exp();
            (
                f * (x0 * c + (v0 + a * x0) * s),
                f * (v0 * c - (self.spec.stiffness * x0 + a * v0) * s),
            )
        };
        if x.abs() < 0.0001 && v.abs() < 0.001 {
            (self.spec.target, 0., false)
        } else {
            (self.spec.target + x, v, true)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reversing_preserves_position_and_velocity_and_settles() {
        for damping in [12., 20., 32.] {
            let start = Scale {
                target: 1.,
                stiffness: 100.,
                damping,
            };
            let idle = Spring::retarget(None, start, 0).unwrap();
            let up = Spring::retarget(
                Some(idle),
                Scale {
                    target: 1.1,
                    ..start
                },
                100,
            )
            .unwrap();
            let (x, v, active) = up.sample(200);
            assert!(active && x > 1. && v > 0.);
            let reverse = Spring::retarget(Some(up), start, 200).unwrap();
            let (x2, v2, _) = reverse.sample(200);
            assert!((x - x2).abs() < 0.00001 && (v - v2).abs() < 0.00001);
            assert_eq!(reverse.sample(5000), (1., 0., false));
        }
    }
}
