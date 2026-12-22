//! Decides whether an email may collect a payment.

use crate::Error;
use shared::{Ending, Inbox, MailClient, Recipient, SignedMail};
use soroban_sdk::{Address, Bytes, Env};

pub fn check(
    env: &Env,
    reader: &Address,
    recipient: &Recipient,
    opened: u64,
    to: &Address,
    mail: SignedMail,
    notice: Option<(SignedMail, Ending)>,
) -> Result<(), Error> {
    let reader = MailClient::new(env, reader);
    let inbox = match recipient {
        Recipient::Address(_) => return Err(Error::NothingWaiting),
        Recipient::Email(inbox) => inbox.clone(),
        Recipient::Handle(handle) => {
            let (mail, ending) = notice.ok_or(Error::NoticeNeeded)?;
            let notice = reader.read_x(&mail, &ending);
            // A handle can change hands. Only an email from after the payment opened shows who
            // has it now.
            let is_valid = notice.handle == handle.name && handle.x_keys.contains(&notice.key) && notice.time >= opened;
            if !is_valid {
                return Err(Error::Notice);
            }
            Inbox { owner: notice.to, keys: handle.mail_keys.clone() }
        }
    };
    let letter = reader.read(&mail);
    if letter.from != inbox.owner || !inbox.keys.contains(&letter.key) {
        return Err(Error::Sender);
    }
    if letter.subject != subject(env, to) {
        return Err(Error::Subject);
    }
    Ok(())
}

/// `Claim <this payment> to <the address>`. It names one payment, so it can't collect another.
fn subject(env: &Env, to: &Address) -> Bytes {
    let mut subject = Bytes::from_slice(env, b"Claim ");
    subject.append(&env.current_contract_address().to_string().to_bytes());
    subject.extend_from_slice(b" to ");
    subject.append(&to.to_string().to_bytes());
    subject
}
