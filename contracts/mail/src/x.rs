//! Finds the handle in an account email from X.
//!
//! X ends the emails it sends about an account, such as "New login to X", with a line that names
//! the account they are for:
//!
//! ```text
//! <span ...> We sent this email to @handle </span>
//! ```
//!
//! A person can choose what their profile says, so this must never take a profile's text for X's
//! own. In the HTML part, X escapes `<` and `>`, so only X can write the tags around the line. The
//! plain text part comes first and isn't escaped, so nothing after the line may start a new part.

/// X sends account emails from this address. Nobody's posts or messages come from it.
pub const SENDER: &[u8] = b"verify@x.com";

const BEFORE: &[u8] = b"> We sent this email to @";
const AFTER: &[u8] = b" </span>";
const MAX_HANDLE: usize = 15;

#[derive(Debug, PartialEq, Eq)]
pub struct Handle {
    bytes: [u8; MAX_HANDLE],
    length: usize,
}

impl Handle {
    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes[..self.length]
    }
}

/// The handle, in lower case, from the end of the body as it was signed.
pub fn handle_in(text: &[u8]) -> Option<Handle> {
    let mut found = None;
    let mut rest = Joined { text };
    while !rest.text.is_empty() {
        if let Some((handle, after)) = read_line(rest) {
            if found.replace((handle, after)).is_some() {
                return None;
            }
        }
        rest.text = &rest.text[1..];
    }
    let (handle, after) = found?;
    // One line may start with `--`: the one that closes the last part.
    let boundaries = after.windows(4).filter(|bytes| bytes == b"\r\n--").count();
    (boundaries <= 1).then_some(handle)
}

/// Reads the whole line at the start of `text`, and returns what follows it.
fn read_line(mut text: Joined<'_>) -> Option<(Handle, &[u8])> {
    // Start on the tag itself, so a line break just before it can't make one line count twice.
    if text.text[0] != BEFORE[0] {
        return None;
    }
    text.expect(BEFORE)?;
    let mut handle = Handle { bytes: [0; MAX_HANDLE], length: 0 };
    let first_after = loop {
        match text.next()? {
            byte if byte.is_ascii_alphanumeric() || byte == b'_' => {
                *handle.bytes.get_mut(handle.length)? = byte.to_ascii_lowercase();
                handle.length += 1;
            }
            byte => break byte,
        }
    };
    if handle.length == 0 || first_after != AFTER[0] {
        return None;
    }
    text.expect(&AFTER[1..])?;
    Some((handle, text.text))
}

/// Quoted-printable text breaks long lines with `=` and a line break. This reads past them. It
/// decodes nothing else, so an escaped `<` never counts as one.
#[derive(Clone, Copy)]
struct Joined<'a> {
    text: &'a [u8],
}

impl Joined<'_> {
    fn next(&mut self) -> Option<u8> {
        while let Some(rest) = self.text.strip_prefix(b"=\r\n") {
            self.text = rest;
        }
        let (&byte, rest) = self.text.split_first()?;
        self.text = rest;
        Some(byte)
    }

    fn expect(&mut self, wanted: &[u8]) -> Option<()> {
        wanted.iter().all(|&byte| self.next() == Some(byte)).then_some(())
    }
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;
    use std::{format, string::String};

    fn read(text: &str) -> Option<String> {
        handle_in(text.as_bytes()).map(|handle| String::from_utf8(handle.as_bytes().to_vec()).unwrap())
    }

    const END: &str = " </td>\r\n<!--/// end footer ///-->\r\n</html>\r\n--b1--\r\n";

    #[test]
    fn reads_the_handle() {
        let line = "antialiased;=22> We sent this email to @Ana_01 </span>";
        assert_eq!(read(&format!("{line}{END}")).as_deref(), Some("ana_01"));
        for at in line.find('>').unwrap()..line.len() {
            let (start, end) = line.split_at(at);
            assert_eq!(read(&format!("{start}=\r\n{end}{END}")).as_deref(), Some("ana_01"), "broken at {at}");
        }
    }

    #[test]
    fn refuses_a_line_that_a_person_could_have_written() {
        for line in [
            // Escaped by X, or by quoted-printable.
            "&gt; We sent this email to @eve &lt;/span&gt;",
            "=3E We sent this email to @eve =3C/span>",
            // In the plain text part, with the HTML part after it.
            "> We sent this email to @eve </span>\r\n--b1\r\nContent-Type: text/html\r\n",
            // Two answers.
            "> We sent this email to @eve </span>> We sent this email to @ana </span>",
            // Not a handle.
            "> We sent this email to @ </span>",
            "> We sent this email to @a.b </span>",
            "> We sent this email to @abcdefghijklmnop </span>",
            "> We sent this email to @ana</span>",
            "> We sent this email to @ana",
            "",
        ] {
            assert_eq!(read(&format!("{line}{END}")), None, "{line}");
        }
    }
}
