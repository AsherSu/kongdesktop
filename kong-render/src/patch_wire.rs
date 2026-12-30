//! Bounded byte-exact encoding of a retained scene patch. The dictionary is private
//! to a single plugin instance. References never address the output being written.
use std::io::{self, Write};

#[derive(Default)]
pub struct PatchWriter {
    previous: Vec<u8>,
    sequence: u32,
}

fn key(bytes: &[u8]) -> usize {
    let word = u32::from_le_bytes(bytes[..4].try_into().unwrap());
    (word.wrapping_mul(2654435761) >> 20) as usize
}

fn literals(bytes: &[u8], output: &mut Vec<u8>) {
    for chunk in bytes.chunks(128) {
        output.push((chunk.len() - 1) as u8);
        output.extend_from_slice(chunk);
    }
}

fn delta(previous: &[u8], next: &[u8]) -> Vec<u8> {
    let mut offsets = [0u16; 4096];
    for (index, word) in previous.windows(4).enumerate() {
        offsets[key(word)] = index as u16;
    }
    let mut out = Vec::with_capacity(next.len());
    let (mut start, mut pos) = (0, 0);
    while pos + 4 <= next.len() {
        let offset = offsets[key(&next[pos..])] as usize;
        let mut best = (0, 0);
        for src in [pos, offset] {
            if src >= previous.len() {
                continue;
            }
            let length = previous[src..]
                .iter()
                .zip(&next[pos..])
                .take(131)
                .take_while(|(a, b)| a == b)
                .count();
            if length > best.0 {
                best = (length, src);
            }
        }
        if best.0 < 4 {
            pos += 1;
            continue;
        }
        literals(&next[start..pos], &mut out);
        out.push(128 | (best.0 - 4) as u8);
        out.extend_from_slice(&(best.1 as u16).to_le_bytes());
        pos += best.0;
        start = pos;
    }
    literals(&next[start..], &mut out);
    out
}

impl PatchWriter {
    // Repeat the last response verbatim, without evaluating a JS event twice.
    pub fn resend(&self, output: &mut impl Write) -> io::Result<()> {
        if self.sequence == 0 {
            return Err(io::Error::other("no patch to repeat"));
        }
        let size = self.previous.len() as u32;
        let mut packet = Vec::with_capacity(20 + self.previous.len());
        packet.extend_from_slice(b"KGP1");
        for field in [self.sequence, 0, size, size] {
            packet.extend_from_slice(&field.to_le_bytes());
        }
        packet.extend_from_slice(&self.previous);
        output.write_all(&packet)?;
        output.flush()
    }

    pub fn send(&mut self, output: &mut impl Write, tree: &str) -> io::Result<()> {
        let data = tree.as_bytes();
        let candidate = if self.sequence % 60 != 0 && data.len() >= 256 && !self.previous.is_empty()
        {
            delta(&self.previous, data)
        } else {
            Vec::new()
        };
        let compressed = !candidate.is_empty() && candidate.len() < data.len();
        let body = if compressed {
            candidate.as_slice()
        } else {
            data
        };
        let base = if compressed { self.sequence } else { 0 };
        self.sequence = self
            .sequence
            .checked_add(1)
            .ok_or_else(|| io::Error::other("sequence exhausted"))?;
        let mut packet = Vec::with_capacity(20 + body.len());
        packet.extend_from_slice(b"KGP1");
        for field in [self.sequence, base, body.len() as u32, data.len() as u32] {
            packet.extend_from_slice(&field.to_le_bytes());
        }
        packet.extend_from_slice(body);
        output.write_all(&packet)?;
        output.flush()?;
        self.previous.clear();
        self.previous.extend_from_slice(data);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip_mixed_patches_and_refresh_dictionary() {
        let mut writer = PatchWriter::default();
        let mut previous = Vec::new();
        for n in 1..=122 {
            let text = format!("{}{}{}", "你好\t".repeat(200), n, "[1,2,3]".repeat(n % 9));
            let mut bytes = Vec::new();
            writer.send(&mut bytes, &text).unwrap();
            let mut out = Vec::new();
            let mut i = 20;
            if (n - 1) % 60 == 0 {
                assert_eq!(&bytes[8..12], &[0; 4]);
                out.extend_from_slice(&bytes[20..]);
            } else {
                assert!(bytes.len() < text.len());
                while i < bytes.len() {
                    let op = bytes[i] as usize;
                    i += 1;
                    if op < 128 {
                        out.extend_from_slice(&bytes[i..=i + op]);
                        i += op + 1;
                    } else {
                        let src = u16::from_le_bytes([bytes[i], bytes[i + 1]]) as usize;
                        i += 2;
                        out.extend_from_slice(&previous[src..src + op - 124]);
                    }
                }
            }
            assert_eq!(out, text.as_bytes());
            let mut repeated = Vec::new();
            writer.resend(&mut repeated).unwrap();
            assert_eq!(&repeated[4..8], &bytes[4..8]);
            assert_eq!(&repeated[8..12], &[0; 4]);
            assert_eq!(&repeated[20..], text.as_bytes());
            previous = out;
        }
    }
}
