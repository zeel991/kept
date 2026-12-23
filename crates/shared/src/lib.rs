//! The types and interfaces that the contracts share.

#![no_std]

use soroban_sdk::{contractclient, contracttype, Address, Bytes, BytesN, Env, Symbol, Vec};

/// Dollars, XLM and prices all have 7 decimals. A price is dollars for one XLM.
pub const ONE: i128 = 10_000_000;

/// What every payment from one desk has in common. Fixed when the desk is deployed.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Setup {
    /// The Blend pool that lends the dollars.
    pub pool: Address,
    /// The token that is paid.
    pub dollars: Address,
    /// The token that the payer keeps: XLM.
    pub xlm: Address,
    /// The SEP-40 price feed.
    pub feed: Address,
    pub price_of: PriceOf,
    /// The contract that reads signed email.
    pub mail: Address,
    /// The contract that sells XLM on an exchange.
    pub seller: Address,
}

/// What to ask the price feed for.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PriceOf {
    Asset(Asset),
    /// Only in practice: the feed has a price for each payer.
    Payer,
}

/// Who is paid, how much, and until when it waits for them.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Terms {
    pub payer: Address,
    pub recipient: Recipient,
    pub amount: i128,
    /// After this time, dollars that nobody collected can go back. In seconds since 1970.
    pub expires: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Recipient {
    /// Paid at once.
    Address(Address),
    /// Whoever can send email from this inbox.
    Email(Inbox),
    /// Whoever has this handle on X.
    Handle(Handle),
}

/// A key is known by the SHA-256 of `domain`, a zero byte and the RSA modulus. The payer looks it
/// up in DNS and fixes it here, so that nobody can change it later.
pub type KeyId = BytesN<32>;

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Inbox {
    /// SHA-256 of the address, in the form that `dkim::normalize` gives.
    pub owner: BytesN<32>,
    /// The keys that the provider signs with.
    pub keys: Vec<KeyId>,
    /// SHA-256 of a secret that only the payment's link carries. See `Handle::code`.
    pub code: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Handle {
    /// SHA-256 of the handle in lower case, without the `@`.
    pub name: BytesN<32>,
    /// The keys that X signs its email with.
    pub x_keys: Vec<KeyId>,
    /// The keys of the email providers that the owner can answer from.
    pub mail_keys: Vec<KeyId>,
    /// SHA-256 of a secret that only the payment's link carries. Collecting needs the secret too,
    /// so nobody can collect with an email that they tricked out of the inbox, such as an automatic
    /// answer that repeats the subject.
    pub code: BytesN<32>,
}

/// The XLM that stays behind a payment in place of being sold.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Keep {
    pub xlm: i128,
    pub limits: Limits,
}

/// The two prices at which the loan pays itself off.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Limits {
    pub low: i128,
    pub high: i128,
}

/// A signed email. See `dkim::Headers` for the exact form of `headers`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignedMail {
    pub headers: Bytes,
    pub signature: BytesN<256>,
    pub modulus: BytesN<256>,
}

/// The end of an email's body. The part before it stays private: `state` is SHA-256's state after
/// the first `hashed` bytes.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ending {
    pub state: BytesN<32>,
    pub hashed: u32,
    pub text: Bytes,
}

/// What a signed email proves.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Letter {
    /// SHA-256 of the sender's address.
    pub from: BytesN<32>,
    pub key: KeyId,
    pub subject: Bytes,
}

/// What an account email from X proves: this inbox belonged to this handle at this time.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Notice {
    /// SHA-256 of the handle in lower case.
    pub handle: BytesN<32>,
    /// SHA-256 of the address that X wrote to.
    pub to: BytesN<32>,
    pub key: KeyId,
    pub time: u64,
}

#[contractclient(name = "MailClient")]
pub trait Mail {
    fn read(env: Env, mail: SignedMail) -> Letter;
    fn read_x(env: Env, mail: SignedMail, ending: Ending) -> Notice;
}

/// Where a payment finds its setup, and where its contract goes when it is over.
#[contractclient(name = "DeskClient")]
pub trait Desk {
    fn setup(env: Env) -> Setup;
    fn take_back(env: Env, payment: Address, salt: BytesN<32>);
}

/// How the desk opens a payment.
#[contractclient(name = "PaymentClient")]
pub trait Payment {
    fn open(env: Env, setup: Setup, terms: Terms, keep: Option<Keep>) -> u32;
}

/// How a payment sells XLM.
#[contractclient(name = "SellerClient")]
pub trait Seller {
    fn quote(env: Env, dollars: i128) -> i128;
    /// Sells XLM that was sent there just before. Returns the dollars, which go to `to`.
    fn sell(env: Env, xlm: i128, to: Address) -> i128;
}

/// The part of Soroswap's router that we use. `path` goes from the token that is sold to the one that
/// is bought, and so do the amounts that come back.
#[contractclient(name = "RouterClient")]
pub trait Router {
    fn router_pair_for(env: Env, token_a: Address, token_b: Address) -> Address;
    fn router_get_amounts_in(env: Env, amount_out: i128, path: Vec<Address>) -> Vec<i128>;
    fn swap_exact_tokens_for_tokens(
        env: Env,
        amount_in: i128,
        amount_out_min: i128,
        path: Vec<Address>,
        to: Address,
        deadline: u64,
    ) -> Vec<i128>;
}

/// The part of an Aquarius pool that we use. A token is known by its place in `get_tokens`.
#[contractclient(name = "PoolClient")]
pub trait Pool {
    fn get_tokens(env: Env) -> Vec<Address>;
    /// How much to sell to get `out_amount`.
    fn estimate_swap_strict_receive(env: Env, in_idx: u32, out_idx: u32, out_amount: u128) -> u128;
    fn swap(env: Env, user: Address, in_idx: u32, out_idx: u32, in_amount: u128, out_min: u128) -> u128;
}

/// SEP-40's name for an asset.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

/// The part of SEP-40 that a payment uses.
#[contractclient(name = "FeedClient")]
pub trait Feed {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

/// What a feed remembers of a price. `timestamp` is a post's own time, in seconds.
#[contractclient(name = "HistoryClient")]
pub trait History {
    /// How many seconds lie between two posts.
    fn resolution(env: Env) -> u32;
    fn price(env: Env, asset: Asset, timestamp: u64) -> Option<PriceData>;
}

/// Testnet only: how far a person has moved a price for themselves, in percent.
#[contractclient(name = "MovesClient")]
pub trait Moves {
    fn percent(env: Env, person: Address, market: Symbol) -> u32;
}
