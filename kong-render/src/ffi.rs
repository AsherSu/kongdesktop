//! Narrow C ABI for the Windows worker. Frame slices are borrowed until its
//! next call. Only the worker that created a renderer may use or destroy it.
use crate::{retained::Hit, Renderer};
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    slice, str,
};
#[repr(C)]
struct Polygon {
    count: u32,
    points: [[f32; 2]; 288],
}
impl Polygon {
    fn from(points: Option<&[crate::effects::Point]>) -> Self {
        let mut out = Self {
            count: u32::MAX,
            points: [[0.; 2]; 288],
        };
        if let Some(points) = points {
            out.count = points.len().min(288) as u32;
            out.points[..out.count as usize].copy_from_slice(&points[..out.count as usize]);
        }
        out
    }
}
#[repr(C)]
struct Visual {
    matrix: [f32; 6],
    opacity: f32,
    clip: Polygon,
}
#[repr(C)]
struct NativeHit {
    hit: Hit,
    shape: Polygon,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct GradientStop {
    offset: f32,
    rgba: u32,
}
#[repr(C)]
#[derive(Default)]
struct Gradient {
    start_x: f32,
    start_y: f32,
    end_x: f32,
    end_y: f32,
    count: u32,
    linear: u32,
    stops: [GradientStop; 8],
}
#[repr(C)]
struct Command {
    kind: u32,
    color: u32,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    size: f32,
    fraction: f32,
    label: *const u8,
    bytes: usize,
    align: u32,
    weight: u32,
    truncate: u32,
    wrap: u32,
    clamp: u32,
    clipped: u32,
    clip: crate::retained::Clip,
    gradient: Gradient,
    visual: Visual,
}
#[repr(C)]
struct Frame {
    ops: *const Command,
    count: usize,
    hits: *const NativeHit,
    hit_count: usize,
    dependencies: u32,
    active: u32,
    legacy: u32,
    frame_rate: u32,
    commits: u64,
    layouts: u64,
    repaints: u64,
    samples: u64,
}
#[derive(Default)]
struct Worker {
    scene: Renderer,
    commands: Vec<Command>,
    hits: Vec<NativeHit>,
}

#[no_mangle]
extern "C" fn kong_scene_create() -> *mut Worker {
    Box::into_raw(Box::<Worker>::default())
}
#[no_mangle]
unsafe extern "C" fn kong_scene_external_image(handle: *mut Worker, present: u32) -> i32 {
    if handle.is_null() {
        return 0;
    }
    let worker = unsafe { &mut *handle };
    if present != 0 {
        worker.scene.assets.insert("media:cover".into());
    } else {
        worker.scene.assets.remove("media:cover");
    }
    1
}

#[no_mangle]
unsafe extern "C" fn kong_scene_destroy(handle: *mut Worker) {
    if !handle.is_null() {
        // SAFETY: the sole owner releases its handle exactly once.
        unsafe {
            drop(Box::from_raw(handle));
        }
    }
}

#[no_mangle]
unsafe extern "C" fn kong_scene_frame(
    handle: *mut Worker,
    bytes: *const u8,
    len: usize,
    width: f32,
    height: f32,
    ms: u64,
    out: *mut Frame,
) -> i32 {
    if handle.is_null() || out.is_null() || len > 35000 || (len != 0 && bytes.is_null()) {
        return 0;
    }
    catch_unwind(AssertUnwindSafe(|| -> Option<()> {
        // SAFETY: the host owns the handle and input/output storage for this call.
        let worker = unsafe { &mut *handle };
        let scene = &mut worker.scene;
        if len != 0 {
            let raw = str::from_utf8(unsafe { slice::from_raw_parts(bytes, len) }).ok()?;
            scene.commit(raw, width, height, ms).ok()?;
        }
        let active = scene.sample(ms);
        if scene.ops.is_empty() {
            return None;
        }
        worker.commands.clear();
        worker
            .commands
            .extend(scene.ops.iter().enumerate().map(|(index, op)| {
                let style = scene.typography(index);
                let mut gradient = Gradient::default();
                if let Some(g) = scene.gradient(index) {
                    gradient.start_x = g.start[0];
                    gradient.start_y = g.start[1];
                    gradient.end_x = g.end[0];
                    gradient.end_y = g.end[1];
                    gradient.count = g.stops.len() as u32;
                    gradient.linear = g.linear.into();
                    for (out, stop) in gradient.stops.iter_mut().zip(&g.stops) {
                        *out = GradientStop {
                            offset: stop.offset,
                            rgba: crate::rgba(&stop.color).unwrap(),
                        };
                    }
                }
                Command {
                    visual: Visual {
                        matrix: scene.visuals[index].matrix,
                        opacity: scene.visuals[index].opacity,
                        clip: Polygon::from(scene.visuals[index].clip.as_deref()),
                    },
                    gradient,
                    align: style.align as u32,
                    weight: style.weight as u32,
                    truncate: style.truncate.into(),
                    wrap: style.wrap.into(),
                    clamp: style.clamp.into(),
                    clipped: scene.clips[index].is_some().into(),
                    clip: scene.clips[index].unwrap_or_default(),
                    kind: op.0.into(),
                    color: op.1,
                    x: op.2,
                    y: op.3,
                    w: op.4,
                    h: op.5,
                    size: op.6,
                    fraction: op.7,
                    label: op.8.as_ptr(),
                    bytes: op.8.len(),
                }
            }));
        worker.hits = scene
            .hits
            .iter()
            .enumerate()
            .map(|(index, &hit)| NativeHit {
                hit,
                shape: Polygon::from(scene.hit_shapes.get(index).map(Vec::as_slice)),
            })
            .collect();
        unsafe {
            out.write(Frame {
                ops: worker.commands.as_ptr(),
                count: worker.commands.len(),
                hits: worker.hits.as_ptr(),
                hit_count: worker.hits.len(),
                dependencies: scene.dependencies,
                active: active.into(),
                legacy: scene.legacy().into(),
                frame_rate: scene.frame_rate.into(),
                commits: scene.commits,
                layouts: scene.layouts,
                repaints: scene.repaints,
                samples: scene.samples,
            });
        }
        Some(())
    }))
    .ok()
    .flatten()
    .is_some()
    .into()
}

// Called once before the first frame. The callback copies borrowed decoded pixels.
#[no_mangle]
unsafe extern "C" fn kong_scene_assets(
    handle: *mut Worker,
    bytes: *const u8,
    len: usize,
    full: u32,
    callback: Option<
        unsafe extern "C" fn(
            *mut std::ffi::c_void,
            *const u8,
            usize,
            u32,
            u32,
            *const u32,
            usize,
        ) -> i32,
    >,
    context: *mut std::ffi::c_void,
) -> i32 {
    if bytes.is_null() || len > 1024 * 1024 || (full != 0 && handle.is_null()) {
        return 0;
    }
    catch_unwind(AssertUnwindSafe(|| -> Option<()> {
        if !handle.is_null() && unsafe { &*handle }.scene.scene_initialized() {
            return None;
        }
        let value: serde_json::Value =
            serde_json::from_slice(unsafe { slice::from_raw_parts(bytes, len) }).ok()?;
        let names = crate::assets::read(&value, full != 0, |name, w, h, pixels| {
            callback.is_none_or(|cb| unsafe {
                cb(
                    context,
                    name.as_ptr(),
                    name.len(),
                    w,
                    h,
                    pixels.as_ptr(),
                    pixels.len(),
                ) != 0
            })
        })
        .ok()?;
        if !handle.is_null() {
            unsafe { &mut *handle }.scene.assets = names;
        }
        Some(())
    }))
    .ok()
    .flatten()
    .is_some()
    .into()
}

#[no_mangle]
unsafe extern "C" fn kong_scene_gpu(handle: *mut Worker, data: *const u8, len: usize) -> i32 {
    if data.is_null() || len > 32768 { return 0; }
    catch_unwind(AssertUnwindSafe(|| {
        let Ok(value) = serde_json::from_slice(unsafe { slice::from_raw_parts(data, len) }) else { return 0; };
        if handle.is_null() { return crate::gpu_scene::catalog(&value).is_ok() as i32; }
        unsafe { &mut *handle }.scene.load_gpu(&value).is_ok() as i32
    })).unwrap_or(0)
}
