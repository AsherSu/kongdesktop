//! Optional geometry backend. Only trusted native drawing commands cross this ABI.
use std::sync::Mutex;
use vello::{
    kurbo::{Affine, BezPath, RoundedRect},
    peniko::{Color, Fill},
    wgpu, AaConfig, RenderParams, Renderer, RendererOptions, Scene,
};

struct DeviceState {
    context: vello::util::RenderContext,
    index: usize,
    renderer: Renderer,
}
static DEVICE: Mutex<Option<DeviceState>> = Mutex::new(None);
impl DeviceState {
    fn create() -> Option<Self> {
        let mut context = vello::util::RenderContext::new();
        let index = pollster::block_on(context.device(None))?;
        let handle = &context.devices[index];
        let renderer = Renderer::new(&handle.device, RendererOptions::default()).ok()?;
        Some(Self {
            context,
            index,
            renderer,
        })
    }
    fn pixels(&mut self, scene: &Scene, width: u32, height: u32, out: &mut [u32]) -> Option<()> {
        let handle = &self.context.devices[self.index];
        let device = &handle.device;
        let extent = wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        };
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Kong widget geometry"),
            size: extent,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        self.renderer
            .render_to_texture(
                device,
                &handle.queue,
                scene,
                &view,
                &RenderParams {
                    width,
                    height,
                    base_color: Color::TRANSPARENT,
                    antialiasing_method: AaConfig::Area,
                },
            )
            .ok()?;
        let stride = (width * 4).div_ceil(256) * 256;
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: u64::from(stride) * u64::from(height),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(stride),
                    rows_per_image: None,
                },
            },
            extent,
        );
        handle.queue.submit([encoder.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        buffer
            .slice(..)
            .map_async(wgpu::MapMode::Read, move |result| {
                let _ = tx.send(result);
            });
        let _ = device.poll(wgpu::Maintain::Wait);
        rx.recv().ok()?.ok()?;
        let pixels = buffer.slice(..).get_mapped_range();
        for (src, dst) in pixels
            .chunks_exact(stride as usize)
            .zip(out.chunks_exact_mut(width as usize))
        {
            for (p, pixel) in src.chunks_exact(4).zip(dst) {
                let alpha = u32::from(p[3]);
                let channel = |v: u8| (u32::from(v) * alpha + 127) / 255;
                *pixel =
                    (alpha << 24) | (channel(p[0]) << 16) | (channel(p[1]) << 8) | channel(p[2]);
            }
        }
        Some(())
    }
}
fn geometry(kind: u32, w: f64, h: f64, size: f64, fraction: f64, rgb: u32) -> Scene {
    let mut scene = Scene::new();
    let color = |alpha| Color::from_rgba8((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8, alpha);
    if kind == 1 {
        scene.fill(
            Fill::NonZero,
            Affine::IDENTITY,
            color(255),
            None,
            &RoundedRect::new(0., 0., w, h, size),
        );
    } else {
        for (amount, alpha) in [(1., 46), (fraction, 255)] {
            if amount <= 0. {
                continue;
            }
            if kind == 4 {
                let height = h.min(size);
                scene.fill(
                    Fill::NonZero,
                    Affine::IDENTITY,
                    color(alpha),
                    None,
                    &RoundedRect::new(
                        0.,
                        (h - height) / 2.,
                        w * amount,
                        (h + height) / 2.,
                        height / 2.,
                    ),
                );
            } else {
                let radius = w.min(h) / 2.;
                let mut path = BezPath::new();
                let steps = (amount * std::f64::consts::TAU * radius)
                    .ceil()
                    .clamp(4., 4096.) as usize;
                for i in 0..=2 * steps + 1 {
                    let (r, j) = if i <= steps {
                        (radius, i)
                    } else {
                        ((radius - size).max(0.), 2 * steps + 1 - i)
                    };
                    let a = std::f64::consts::TAU * amount * j as f64 / steps as f64;
                    let point = (w / 2. + r * a.sin(), h / 2. - r * a.cos());
                    if i == 0 {
                        path.move_to(point)
                    } else {
                        path.line_to(point)
                    }
                }
                path.close_path();
                scene.fill(Fill::NonZero, Affine::IDENTITY, color(alpha), None, &path);
            }
        }
    }
    scene
}
/// # Safety
/// The caller supplies an exclusive, aligned buffer of width * height u32 pixels for this call.
#[no_mangle]
pub unsafe extern "C" fn kong_vello_geometry(
    kind: u32,
    width: u32,
    height: u32,
    size: f32,
    fraction: f32,
    rgb: u32,
    pixels: *mut u32,
) -> i32 {
    if !matches!(kind, 1 | 3 | 4)
        || pixels.is_null()
        || !(1..=4096).contains(&width)
        || !(1..=4096).contains(&height)
        || width * height > 4194304
        || !size.is_finite()
        || !(0.0..=1.0).contains(&fraction)
    {
        return 0;
    }
    let result = std::panic::catch_unwind(|| {
        let mut guard = DEVICE.lock().ok()?;
        if guard.is_none() {
            *guard = DeviceState::create()
        }
        let scene = geometry(
            kind,
            width as f64,
            height as f64,
            size as f64,
            fraction as f64,
            rgb,
        );
        let out = unsafe { std::slice::from_raw_parts_mut(pixels, (width * height) as usize) };
        let ok = guard.as_mut()?.pixels(&scene, width, height, out);
        if ok.is_none() {
            *guard = None;
        }
        ok
    });
    i32::from(matches!(result, Ok(Some(()))))
}
