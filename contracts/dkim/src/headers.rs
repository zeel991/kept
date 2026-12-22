//! Reads the exact bytes that the provider signed.
//!
//! In `relaxed` form (RFC 6376, 3.4.2) every header is one line, `name:value`, with a lower-case
//! name and folded lines joined. So a line break can only end a header, and no value can pretend
//! to be another header. The last line is the signature's own header, with an empty `b=`.

use crate::Error;

const SIGNATURE: &[u8] = b"dkim-signature";

/// Signed headers, checked for form. Check the signature over the same bytes separately.
#[derive(Debug)]
pub struct Headers<'a> {
    lines: &'a [u8],
    /// What the signature says about itself.
    pub tags: Tags<'a>,
}

/// The parts of the DKIM signature header that matter here.
#[derive(Debug, PartialEq, Eq)]
pub struct Tags<'a> {
    /// `d=`, the domain that signed.
    pub domain: &'a [u8],
    /// `bh=`, the SHA-256 hash of the body.
    pub body_hash: [u8; 32],
    /// `t=`, when it was signed, in seconds since 1970.
    pub time: Option<u64>,
}

impl<'a> Headers<'a> {
    pub fn parse(signed: &'a [u8]) -> Result<Self, Error> {
        let start = signed
            .windows(2)
            .rposition(|pair| pair == b"\r\n")
            .map(|at| at + 2)
            .ok_or(Error::Malformed)?;
        let (lines, last) = signed.split_at(start);
        let (name, value) = split_header(last)?;
        if name != SIGNATURE {
            return Err(Error::Malformed);
        }
        for line in split_lines(lines) {
            let (name, _) = split_header(line)?;
            if name == SIGNATURE {
                return Err(Error::HeaderCount);
            }
        }
        Ok(Self { lines, tags: Tags::parse(value)? })
    }

    /// The value of a header that must have been signed exactly once.
    pub fn only(&self, wanted: &[u8]) -> Result<&'a [u8], Error> {
        let mut found = None;
        for line in split_lines(self.lines) {
            let (name, value) = split_header(line)?;
            if name == wanted && found.replace(value).is_some() {
                return Err(Error::HeaderCount);
            }
        }
        found.ok_or(Error::HeaderCount)
    }
}

impl<'a> Tags<'a> {
    fn parse(value: &'a [u8]) -> Result<Self, Error> {
        let (mut version, mut algorithm, mut form) = (None, None, None);
        let (mut domain, mut body_hash, mut signature, mut time) = (None, None, None, None);
        for tag in value.split(|&byte| byte == b';') {
            let tag = trim(tag);
            if tag.is_empty() {
                continue;
            }
            let at = tag.iter().position(|&byte| byte == b'=').ok_or(Error::Malformed)?;
            let (name, value) = (trim(&tag[..at]), trim(&tag[at + 1..]));
            let slot = match name {
                b"v" => &mut version,
                b"a" => &mut algorithm,
                b"c" => &mut form,
                b"d" => &mut domain,
                b"bh" => &mut body_hash,
                b"b" => &mut signature,
                b"t" => &mut time,
                // `l=` signs only the start of the body, so anyone could add to its end.
                b"l" => return Err(Error::Unsupported),
                _ => continue,
            };
            if slot.replace(value).is_some() {
                return Err(Error::Malformed);
            }
        }
        if version != Some(b"1") || signature != Some(b"") {
            return Err(Error::Malformed);
        }
        let is_relaxed = form.is_some_and(|form| form == b"relaxed" || form.starts_with(b"relaxed/"));
        if algorithm != Some(b"rsa-sha256") || !is_relaxed {
            return Err(Error::Unsupported);
        }
        Ok(Self {
            domain: domain.ok_or(Error::Malformed)?,
            body_hash: decode_hash(body_hash.ok_or(Error::Malformed)?)?,
            time: time.map(parse_number).transpose()?,
        })
    }
}

/// The lines without their line breaks. `Headers::parse` has already split after the last one.
fn split_lines(lines: &[u8]) -> impl Iterator<Item = &[u8]> {
    let mut rest = lines;
    core::iter::from_fn(move || {
        let end = rest.windows(2).position(|pair| pair == b"\r\n")?;
        let line = &rest[..end];
        rest = &rest[end + 2..];
        Some(line)
    })
}

fn split_header(line: &[u8]) -> Result<(&[u8], &[u8]), Error> {
    let at = line.iter().position(|&byte| byte == b':').ok_or(Error::Malformed)?;
    let (name, value) = (&line[..at], &line[at + 1..]);
    let is_name = !name.is_empty()
        && name.iter().all(|byte| byte.is_ascii_graphic() && !byte.is_ascii_uppercase());
    let is_single_line = !value.iter().any(|&byte| byte == b'\r' || byte == b'\n');
    if is_name && is_single_line {
        Ok((name, value))
    } else {
        Err(Error::Malformed)
    }
}

fn trim(mut bytes: &[u8]) -> &[u8] {
    while let [b' ', rest @ ..] = bytes {
        bytes = rest;
    }
    while let [rest @ .., b' '] = bytes {
        bytes = rest;
    }
    bytes
}

fn parse_number(digits: &[u8]) -> Result<u64, Error> {
    if digits.is_empty() || digits.len() > 12 {
        return Err(Error::Malformed);
    }
    digits.iter().try_fold(0u64, |number, &digit| match digit {
        b'0'..=b'9' => Ok(number * 10 + (digit - b'0') as u64),
        _ => Err(Error::Malformed),
    })
}

/// Base64 of exactly 32 bytes. A folded line can leave spaces inside.
fn decode_hash(text: &[u8]) -> Result<[u8; 32], Error> {
    let mut hash = [0; 32];
    let (mut bits, mut held, mut length) = (0u32, 0, 0);
    let text = text.strip_suffix(b"=").ok_or(Error::Malformed)?;
    for &byte in text.iter().filter(|&&byte| byte != b' ') {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return Err(Error::Malformed),
        };
        bits = (bits << 6) | value as u32;
        held += 6;
        if held >= 8 {
            held -= 8;
            *hash.get_mut(length).ok_or(Error::Malformed)? = (bits >> held) as u8;
            bits &= (1 << held) - 1;
            length += 1;
        }
    }
    if length == 32 && bits == 0 {
        Ok(hash)
    } else {
        Err(Error::Malformed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BH: &str = "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";

    fn signed(lines: &str, tags: &str) -> Vec<u8> {
        format!("{lines}dkim-signature:{tags}").into_bytes()
    }
    fn usual() -> String {
        format!("v=1; a=rsa-sha256; c=relaxed/relaxed; d=gmail.com; s=20251104; t=1797940000; h=from:subject; bh={BH}; b=")
    }

    #[test]
    fn reads_headers_and_tags() {
        let data = signed("to:pay@kept.example\r\nsubject:Claim it\r\nfrom:Ana <ana@gmail.com>\r\n", &usual());
        let headers = Headers::parse(&data).unwrap();
        assert_eq!(headers.tags.domain, b"gmail.com");
        assert_eq!(headers.tags.time, Some(1797940000));
        assert_eq!(headers.tags.body_hash[..4], [0xe3, 0xb0, 0xc4, 0x42]);
        assert_eq!(headers.only(b"subject"), Ok(&b"Claim it"[..]));
        assert_eq!(headers.only(b"cc"), Err(Error::HeaderCount));
    }

    #[test]
    fn refuses_a_repeated_header() {
        let data = signed("from:a@x.com\r\nfrom:b@x.com\r\n", &usual());
        assert_eq!(Headers::parse(&data).unwrap().only(b"from"), Err(Error::HeaderCount));
        let data = signed("from:a@x.com\r\ndkim-signature:v=1\r\n", &usual());
        assert_eq!(Headers::parse(&data).unwrap_err(), Error::HeaderCount);
    }

    #[test]
    fn refuses_other_forms() {
        for (from, to, error) in [
            ("relaxed/relaxed", "simple/relaxed", Error::Unsupported),
            ("rsa-sha256", "rsa-sha1", Error::Unsupported),
            ("rsa-sha256", "ed25519-sha256", Error::Unsupported),
            ("; h=", "; l=10; h=", Error::Unsupported),
            ("; h=", "; d=evil.com; h=", Error::Malformed),
            ("; b=", "; b=abcd", Error::Malformed),
            ("v=1", "v=2", Error::Malformed),
            ("t=1797940000", "t=17979x", Error::Malformed),
            ("d=gmail.com; ", "", Error::Malformed),
        ] {
            let data = signed("from:a@x.com\r\n", &usual().replacen(from, to, 1));
            assert_eq!(Headers::parse(&data).unwrap_err(), error, "{from} -> {to}");
        }
    }

    #[test]
    fn refuses_lines_that_were_not_joined() {
        for lines in ["", "from:a@x.com", "from:a\rb\r\n", "from:a\nto:b\r\n", "From:a\r\n", ":a\r\n", "from\r\n", " x:y\r\n"] {
            assert!(Headers::parse(&signed(lines, &usual())).is_err(), "{lines:?}");
        }
        assert!(Headers::parse(b"from:a@x.com\r\n").is_err());
        assert!(Headers::parse(b"").is_err());
    }

    #[test]
    fn reads_a_folded_body_hash() {
        let folded = BH.replacen("mW+5", "mW +5", 1);
        assert_eq!(decode_hash(folded.as_bytes()), decode_hash(BH.as_bytes()));
        for bad in ["", "=", "AAAA=", &BH[1..], &format!("A{BH}"), &BH.replace('+', "-")] {
            assert_eq!(decode_hash(bad.as_bytes()), Err(Error::Malformed));
        }
    }
}
