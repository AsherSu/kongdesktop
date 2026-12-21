//! Text participates in Flex sizing only when requested. Fixed-cell labels
//! keep the paint-only path even when their contents change every sample.
use super::{Node, Weight};
use taffy::prelude::*;

#[derive(Clone, PartialEq)]
pub(super) struct Label {
    text: Vec<u16>,
    weight: Weight,
    size: u8,
    wrap: bool,
    clamp: u8,
}
impl Node {
    pub(super) fn measured(&self) -> bool {
        self.typography.is_some_and(|t| t.fit || t.wrap)
    }
    pub(super) fn label(&self) -> Option<Label> {
        if !self.measured() {
            return None;
        }
        let style = self.typography.unwrap_or_default();
        Some(Label {
            text: self.text.encode_utf16().collect(),
            weight: style.weight,
            size: self.size.unwrap_or(16),
            wrap: style.wrap,
            clamp: style.clamp,
        })
    }
}

#[cfg(windows)]
extern "C" {
    fn kong_measure_text(
        label: *const u16,
        count: u32,
        size: f32,
        weight: u32,
        width: f32,
        wrap: u32,
        clamp: u32,
        w: *mut f32,
        h: *mut f32,
    ) -> i32;
}

impl Label {
    #[cfg(windows)]
    fn measure(&self, available: AvailableSpace) -> Option<Size<f32>> {
        if self.text.is_empty() {
            return Some(Size::ZERO);
        }
        let width = match available {
            AvailableSpace::Definite(w) if self.wrap => w.floor().clamp(1., 100000.),
            AvailableSpace::MinContent if self.wrap => 1.,
            _ => 100000.,
        };
        let mut size = Size::<f32>::ZERO;
        // SAFETY: the slice is valid for this synchronous call, both outputs
        // are distinct, and no pointer is retained by the DirectWrite adapter.
        let success = unsafe {
            kong_measure_text(
                self.text.as_ptr(),
                self.text.len() as u32,
                self.size.into(),
                self.weight as u32,
                width,
                self.wrap.into(),
                self.clamp.into(),
                &mut size.width,
                &mut size.height,
            )
        };
        if success == 0 || !size.width.is_finite() || !size.height.is_finite() {
            return None;
        }
        Some(Size {
            width: size.width.ceil(),
            height: size.height.ceil(),
        })
    }
    #[cfg(not(windows))]
    fn measure(&self, _: AvailableSpace) -> Option<Size<f32>> {
        None
    }
}

pub(super) fn layout(tree: &mut TaffyTree<Label>, root: NodeId) -> Result<(), String> {
    let mut failed = false;
    tree.compute_layout_with_measure(root, Size::MAX_CONTENT, |_, space, _, context, _| {
        let Some(label) = context else {
            return Size::ZERO;
        };
        label.measure(space.width).unwrap_or_else(|| {
            failed = true;
            Size::ZERO
        })
    })
    .map_err(|e| e.to_string())?;
    if failed {
        return Err("native text measurement failed".into());
    }
    Ok(())
}
