//! Reads one email address from a From or To header, without guessing.
//!
//! Mail programs disagree about odd headers, and each disagreement is a way to look like someone
//! else. So this accepts two shapes and refuses the rest: `ana@example.com`, and a name followed
//! by `<ana@example.com>`.

use crate::Error;

/// The longest address that this crate reads.
pub const MAX_ADDRESS: usize = 128;

/// One mailbox, in the form that providers treat as the same inbox.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mailbox {
    bytes: [u8; MAX_ADDRESS],
    length: usize,
    at: usize,
}

impl Mailbox {
    /// Reads the single address in a header's value.
    pub fn parse(value: &[u8]) -> Result<Self, Error> {
        let address = match value.iter().position(|&byte| byte == b'<') {
            None => value,
            Some(_) => {
                let end = value.strip_suffix(b">").ok_or(Error::Address)?;
                let open = end.iter().rposition(|&byte| byte == b'<').ok_or(Error::Address)?;
                check_name(&end[..open])?;
                &end[open + 1..]
            }
        };
        normalize(address)
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes[..self.length]
    }

    /// The domain as it was written, in lower case.
    pub fn domain(&self) -> &[u8] {
        &self.bytes[self.at + 1..self.length]
    }
}

/// Puts a bare address in its usual form: lower case, and for Gmail without dots or a `+tag`,
/// because Gmail delivers all of those to one inbox.
pub fn normalize(address: &[u8]) -> Result<Mailbox, Error> {
    let at = address.iter().position(|&byte| byte == b'@').ok_or(Error::Address)?;
    let (local, domain) = (&address[..at], &address[at + 1..]);
    let is_plain = |byte: &u8| byte.is_ascii_alphanumeric() || b".-_+'".contains(byte);
    let is_host = |byte: &u8| byte.is_ascii_alphanumeric() || b".-".contains(byte);
    let is_valid = address.len() <= MAX_ADDRESS
        && !local.is_empty()
        && local.iter().all(is_plain)
        && domain.contains(&b'.')
        && domain.iter().all(is_host);
    if !is_valid {
        return Err(Error::Address);
    }
    let is_gmail = domain.eq_ignore_ascii_case(b"gmail.com");
    let local = match local.iter().position(|&byte| byte == b'+') {
        Some(plus) if is_gmail => &local[..plus],
        _ => local,
    };
    let mut mailbox = Mailbox { bytes: [0; MAX_ADDRESS], length: 0, at: 0 };
    for &byte in local.iter().filter(|&&byte| !(is_gmail && byte == b'.')) {
        mailbox.push(byte);
    }
    if mailbox.length == 0 {
        return Err(Error::Address);
    }
    mailbox.at = mailbox.length;
    mailbox.push(b'@');
    domain.iter().for_each(|&byte| mailbox.push(byte));
    Ok(mailbox)
}

impl Mailbox {
    fn push(&mut self, byte: u8) {
        self.bytes[self.length] = byte.to_ascii_lowercase();
        self.length += 1;
    }
}

/// The name before `<`. Quoted, it can hold anything but another quote. Unquoted, it can't hold
/// the characters that start a second address.
fn check_name(name: &[u8]) -> Result<(), Error> {
    let name = name.strip_suffix(b" ").unwrap_or(name);
    let is_fine = match name.strip_prefix(b"\"").and_then(|name| name.strip_suffix(b"\"")) {
        Some(quoted) => !quoted.iter().any(|&byte| byte == b'"' || byte == b'\\'),
        None => !name.iter().any(|byte| b"\"\\<>@,;:".contains(byte)),
    };
    is_fine.then_some(()).ok_or(Error::Address)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(value: &str) -> Result<String, Error> {
        Mailbox::parse(value.as_bytes()).map(|mailbox| String::from_utf8(mailbox.as_bytes().to_vec()).unwrap())
    }

    #[test]
    fn reads_the_two_usual_shapes() {
        for value in [
            "ana@example.com",
            "<ana@example.com>",
            "Ana <ana@example.com>",
            "\"Ana (work), Lda.\" <Ana@Example.com>",
            "=?UTF-8?Q?Jos=C3=A9?= <ana@example.com>",
        ] {
            assert_eq!(read(value).as_deref(), Ok("ana@example.com"), "{value}");
        }
        assert_eq!(Mailbox::parse(b"a@mail.example.com").unwrap().domain(), b"mail.example.com");
    }

    #[test]
    fn joins_the_spellings_of_one_gmail_inbox() {
        for value in ["anasilva@gmail.com", "Ana.Silva@gmail.com", "ana.silva+shop@Gmail.com"] {
            assert_eq!(read(value).as_deref(), Ok("anasilva@gmail.com"));
        }
        assert_eq!(read("ana.silva+shop@example.com").as_deref(), Ok("ana.silva+shop@example.com"));
        assert_eq!(read("+x@gmail.com"), Err(Error::Address));
        assert_eq!(read("...@gmail.com"), Err(Error::Address));
    }

    #[test]
    fn refuses_anything_that_could_be_read_two_ways() {
        for value in [
            "",
            "ana",
            "@example.com",
            "ana@localhost",
            "ana@example.com, eve@example.com",
            "eve@evil.com <ana@example.com>",
            "\"ana@example.com\" <eve@evil.com> <ana@example.com>",
            "\"a\" <eve@evil.com>, \"b\" <ana@example.com>",
            "\"a\\\" <ana@example.com>",
            "Eve <eve@evil.com>, Ana <ana@example.com>",
            "ana@example.com <",
            "Ana <ana@example.com> x",
            "ana@example.com@evil.com",
            "ana @example.com",
            "ana@example.com ",
            "\u{430}na@example.com",
            "ana@example.com\0",
        ] {
            assert_eq!(read(value), Err(Error::Address), "{value:?}");
        }
        let long = format!("{}@example.com", "a".repeat(MAX_ADDRESS));
        assert_eq!(read(&long), Err(Error::Address));
    }
}
