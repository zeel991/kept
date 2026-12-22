//! An example for other apps: how to use the `mail` contract from yours.
//!
//! It links a Stellar address to an email address. The owner of the inbox sends one email with the
//! subject `Link <address>` to anywhere, and anyone hands in its signed headers. A voting app, an
//! airdrop or an account recovery would start the same way.

#![no_std]

use shared::{KeyId, MailClient, SignedMail};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Bytes, BytesN, Env, Vec,
};

#[contracttype]
enum Key {
    Mail,
    Providers,
    /// By the SHA-256 of the email address.
    Link(BytesN<32>),
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The email isn't signed with one of the keys that this app trusts.
    Provider = 1,
    /// The subject isn't `Link <the address>`.
    Subject = 2,
}

#[contract]
pub struct EmailLink;

#[contractimpl]
impl EmailLink {
    /// `providers` are the keys to trust, such as Gmail's. The mail contract says which key signed an
    /// email, but it can't know which keys are real. Look them up in DNS, as `web/src/mail/keys.ts` does.
    pub fn __constructor(env: Env, mail: Address, providers: Vec<KeyId>) {
        env.storage().instance().set(&Key::Mail, &mail);
        env.storage().instance().set(&Key::Providers, &providers);
    }

    pub fn link(env: Env, address: Address, mail: SignedMail) {
        let storage = env.storage().instance();
        // Fails if the signature is wrong, or if the sender's own domain didn't make it.
        let letter = MailClient::new(&env, &storage.get(&Key::Mail).unwrap()).read(&mail);
        if !storage.get::<_, Vec<KeyId>>(&Key::Providers).unwrap().contains(&letter.key) {
            panic_with_error!(&env, Error::Provider);
        }
        // The subject has to say all that the email may do. Otherwise it could be used for something else.
        let mut subject = Bytes::from_slice(&env, b"Link ");
        subject.append(&address.to_string().to_bytes());
        if letter.subject != subject {
            panic_with_error!(&env, Error::Subject);
        }
        env.storage().persistent().set(&Key::Link(letter.from), &address);
    }

    pub fn address_of(env: Env, email_hash: BytesN<32>) -> Option<Address> {
        env.storage().persistent().get(&Key::Link(email_hash))
    }
}

#[cfg(test)]
mod tests {
    extern crate std;

    use super::*;
    use soroban_sdk::{testutils::Address as _, vec};
    use std::format;
    use testkit::{fingerprint, Provider, NOW};

    #[test]
    fn one_email_links_an_address() {
        let env = Env::default();
        env.cost_estimate().budget().reset_unlimited();
        let (gmail, other) = (Provider::new("gmail.com", 1), Provider::new("gmail.com", 2));
        let mail = env.register(mail::Mail, ());
        let app = EmailLinkClient::new(&env, &env.register(EmailLink, (mail, vec![&env, gmail.key_id(&env)])));
        let (address, stranger) = (Address::generate(&env), Address::generate(&env));
        let subject = format!("subject:Link {}", std::string::ToString::to_string(&address.to_string()));
        let lines = ["from:Ana <ana@gmail.com>", "to:me@example.com", &subject];

        // A key that this app doesn't trust, and an address that the email doesn't name.
        let forged = app.try_link(&address, &other.sign(&env, &lines, b"\r\n", NOW));
        assert_eq!(forged, Err(Ok(Error::Provider.into())));
        let signed = gmail.sign(&env, &lines, b"\r\n", NOW);
        assert_eq!(app.try_link(&stranger, &signed), Err(Ok(Error::Subject.into())));

        app.link(&address, &signed);
        assert_eq!(app.address_of(&fingerprint(&env, "ana@gmail.com")), Some(address));
    }
}
