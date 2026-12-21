//! Bounded grid templates. All positions in the public API are one-based.
use serde::Deserialize;
use taffy::{prelude::*, style_helpers::flex};

#[derive(Clone, Deserialize, PartialEq)]
#[serde(untagged)]
enum Track {
    Dip(f32),
    Named(String),
}
impl Track {
    fn sizing(&self) -> Result<TrackSizingFunction, String> {
        match self {
            Self::Dip(n) if (0.0..=2048.).contains(n) => Ok(length(*n)),
            Self::Named(s) if s == "auto" => Ok(auto()),
            Self::Named(s) => {
                let value = s
                    .strip_suffix("fr")
                    .filter(|n| n.bytes().all(|c| c.is_ascii_digit() || c == b'.'))
                    .and_then(|n| n.parse::<f32>().ok())
                    .filter(|n| (0.01..=100.).contains(n))
                    .ok_or("invalid grid fraction")?;
                Ok(flex(value))
            }
            _ => Err("invalid grid length".into()),
        }
    }
}
#[derive(Clone, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Template {
    columns: Vec<Track>,
    #[serde(default)]
    rows: Vec<Track>,
}
impl Template {
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=8).contains(&self.columns.len()) || self.rows.len() > 8 {
            return Err("invalid grid track count".into());
        }
        for track in self.columns.iter().chain(&self.rows) {
            track.sizing()?;
        }
        Ok(())
    }
    pub fn apply(&self, style: &mut Style) -> Result<(), String> {
        style.display = Display::Grid;
        style.grid_template_columns = self
            .columns
            .iter()
            .map(Track::sizing)
            .collect::<Result<_, _>>()?;
        style.grid_template_rows = self
            .rows
            .iter()
            .map(Track::sizing)
            .collect::<Result<_, _>>()?;
        Ok(())
    }
}
#[derive(Clone, Deserialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Cell {
    column_start: Option<u8>,
    row_start: Option<u8>,
    column_span: Option<u8>,
    row_span: Option<u8>,
}
impl Cell {
    pub fn validate(&self, template: &Template) -> Result<(), String> {
        let valid = |start: Option<u8>, size: Option<u8>, max: usize| {
            let first = start.unwrap_or(1) as usize;
            let count = size.unwrap_or(1) as usize;
            first > 0 && count > 0 && first + count <= max + 1
        };
        if !valid(self.column_start, self.column_span, template.columns.len())
            || !valid(self.row_start, self.row_span, 16)
        {
            return Err("invalid grid cell".into());
        }
        Ok(())
    }
    pub fn apply(&self, style: &mut Style) {
        let axis = |first: Option<u8>, count: Option<u8>| Line {
            start: first.map_or(GridPlacement::Auto, |i| line(i as i16)),
            end: count.map_or(GridPlacement::Auto, |n| span(n as u16)),
        };
        style.grid_column = axis(self.column_start, self.column_span);
        style.grid_row = axis(self.row_start, self.row_span);
    }
}
