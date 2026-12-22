extern crate std;

use crate::{Error, Mail, MailClient, MAX_BYTES};
use shared::SignedMail;
use soroban_sdk::{Bytes, Env};
use std::{string::String, sync::LazyLock};
use testkit::{ending, fingerprint, Provider};

static PROVIDER: LazyLock<Provider> = LazyLock::new(|| Provider::new("example.com", 9));

fn client(env: &Env) -> MailClient<'_> {
    MailClient::new(env, &env.register(Mail, ()))
}

macro_rules! refused {
    ($call:expr, $error:expr) => {
        assert_eq!($call.map(|_| ()).unwrap_err().unwrap(), $error.into())
    };
}

#[test]
fn reads_who_sent_a_letter_and_its_subject() {
    let env = Env::default();
    let mail = PROVIDER.sign(&env, &["subject:Hello there", "from:Ana <Ana@Example.com>"], b"", 1);
    let letter = client(&env).read(&mail);
    assert_eq!(letter.from, fingerprint(&env, "ana@example.com"));
    assert_eq!(letter.subject, Bytes::from_slice(&env, b"Hello there"));
    assert_eq!(letter.key, PROVIDER.key_id(&env));
}

#[test]
fn refuses_what_was_not_signed_that_way() {
    let env = Env::default();
    let client = client(&env);
    let good = PROVIDER.sign(&env, &["subject:Hello", "from:ana@example.com"], b"", 1);

    let mut headers = good.headers.clone();
    headers.set(8, b'h');
    refused!(client.try_read(&SignedMail { headers, ..good.clone() }), Error::Signature);
    let mut signature = good.signature.clone();
    signature.set(100, signature.get(100).unwrap() ^ 1);
    refused!(client.try_read(&SignedMail { signature, ..good.clone() }), Error::Signature);
    let other = Provider::new("example.com", 10).sign(&env, &["from:ana@example.com"], b"", 1);
    refused!(client.try_read(&SignedMail { modulus: other.modulus, ..good }), Error::Signature);

    let sign = |lines: &[&str]| PROVIDER.sign(&env, lines, b"", 1);
    refused!(client.try_read(&sign(&["subject:Hi", "from:ana@bank.com"])), Error::Domain);
    refused!(client.try_read(&sign(&["subject:Hi", "from:ana@mail.example.com"])), Error::Domain);
    refused!(client.try_read(&sign(&["subject:Hi", "from:a@example.com, b@example.com"])), Error::Address);
    refused!(client.try_read(&sign(&["subject:Hi"])), Error::HeaderCount);
    refused!(client.try_read(&sign(&["from:ana@example.com"])), Error::HeaderCount);
    let long: String = std::format!("subject:{}", "a".repeat(MAX_BYTES));
    refused!(client.try_read(&sign(&[&long, "from:ana@example.com"])), Error::TooLong);
}

#[test]
fn reads_a_notice_from_x_without_its_private_part() {
    let env = Env::default();
    let x = Provider::new("x.com", 11);
    let body = std::format!(
        "--b\r\n\r\nReset: https://x.com/token\r\n--b\r\n\r\n{}<span> We sent this email to=\r\n @Ana_01 </span></html>\r\n--b--\r\n",
        "<p>private</p>".repeat(1_000)
    );
    let mail = x.sign(&env, &["from:X <verify@x.com>", "to:a.na@gmail.com", "subject:New login"], body.as_bytes(), 77);
    let end = ending(&env, body.as_bytes(), 150);
    assert!(end.text.len() < 214);
    let notice = client(&env).read_x(&mail, &end);
    assert_eq!(notice.handle, fingerprint(&env, "ana_01"));
    assert_eq!(notice.to, fingerprint(&env, "ana@gmail.com"));
    assert_eq!((notice.key, notice.time), (x.key_id(&env), 77));

    let mut changed = end.clone();
    changed.hashed += 64;
    refused!(client(&env).try_read_x(&mail, &changed), Error::Body);
    let mut changed = end;
    changed.state.set(0, changed.state.get(0).unwrap() ^ 1);
    refused!(client(&env).try_read_x(&mail, &changed), Error::Body);
    let empty = ending(&env, b"", 0);
    let from_info = x.sign(&env, &["from:info@x.com", "to:ana@gmail.com", "subject:Hi"], b"", 77);
    refused!(client(&env).try_read_x(&from_info, &empty), Error::NotFromX);
}
