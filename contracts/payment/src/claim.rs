//! Decides whether an email may collect a payment.

use crate::Error;
use shared::{Ending, MailClient, Recipient, SignedMail};
use soroban_sdk::{Address, Bytes, BytesN, Env};

#[allow(clippy::too_many_arguments)]
pub fn check(
    env: &Env,
    reader: &Address,
    recipient: &Recipient,
    number: u32,
    opened: u64,
    to: &Address,
    mail: SignedMail,
    notice: Option<(SignedMail, Ending)>,
    secret: &BytesN<32>,
) -> Result<(), Error> {
    let reader = MailClient::new(env, reader);
    let code = match recipient {
        Recipient::Address(_) => return Err(Error::NothingWaiting),
        Recipient::Email(inbox) => &inbox.code,
        Recipient::Handle(handle) => &handle.code,
    };
    if BytesN::from(env.crypto().sha256(&secret.clone().into())) != *code {
        return Err(Error::Secret);
    }
    let (owner, keys) = match recipient {
        Recipient::Address(_) => return Err(Error::NothingWaiting),
        Recipient::Email(inbox) => (inbox.owner.clone(), inbox.keys.clone()),
        Recipient::Handle(handle) => {
            let (mail, ending) = notice.ok_or(Error::NoticeNeeded)?;
            let notice = reader.read_x(&mail, &ending);
            // A handle can change hands. Only an email from after the payment opened shows who
            // has it now.
            let is_valid = notice.handle == handle.name && handle.x_keys.contains(&notice.key) && notice.time >= opened;
            if !is_valid {
                return Err(Error::Notice);
            }
            (notice.to, handle.mail_keys.clone())
        }
    };
    let letter = reader.read(&mail);
    if letter.from != owner || !keys.contains(&letter.key) {
        return Err(Error::Sender);
    }
    let claim = subject(env, number, to);
    if letter.subject != claim && letter.subject != readable(env, number, to) {
        return Err(Error::Subject);
    }
    Ok(())
}

/// The only words that may come before the claim, so that the email reads as what it is. Any other
/// words, such as the `Re: ` of a reply, still collect nothing: someone could get a reply to a
/// subject that they wrote themselves.
const LEAD: &[u8] = b"Collecting my Pata payment: ";

/// The subject that the app writes: `Collecting my Pata payment: Claim <this contract>-<number> to
/// <the address>`.
pub fn readable(env: &Env, number: u32, to: &Address) -> Bytes {
    let mut readable = Bytes::from_slice(env, LEAD);
    readable.append(&subject(env, number, to));
    readable
}

/// `Claim <this contract>-<number> to <the address>`. It names one payment, so it can't collect
/// another.
fn subject(env: &Env, number: u32, to: &Address) -> Bytes {
    let mut subject = Bytes::from_slice(env, b"Claim ");
    subject.append(&env.current_contract_address().to_string().to_bytes());
    subject.push_back(b'-');
    append_number(&mut subject, number);
    subject.extend_from_slice(b" to ");
    subject.append(&to.to_string().to_bytes());
    subject
}

fn append_number(text: &mut Bytes, number: u32) {
    if number > 9 {
        append_number(text, number / 10);
    }
    text.push_back(b'0' + (number % 10) as u8);
}
