//! A copy of Stellar's real network, in memory.
//!
//! The first time that a test needs something from the ledger, it is read over a public RPC server.
//! Everything that the test changes stays here. So our contracts can meet the real Blend, the real
//! exchange and the real prices, and nothing is ever signed, sent or spent.

use base64::{prelude::BASE64_STANDARD, Engine};
use serde_json::{json, Value};
use soroban_sdk::{
    testutils::{HostError, LedgerInfo, SnapshotSource, SnapshotSourceInput},
    xdr::{LedgerEntry, LedgerEntryData, LedgerEntryExt, LedgerKey, Limits, ReadXdr, WriteXdr},
    Bytes, Env,
};
use std::{cell::RefCell, collections::HashMap, rc::Rc, thread::sleep, time::Duration};

const DAY: u32 = 17_280;
/// The real network goes on while a test reads it. So the copy's clock is this many ledgers ahead, or it
/// would find entries from its own future.
const AHEAD: u32 = 60;

/// An entry, and the ledger until which it is paid for.
type Entry = Option<(Rc<LedgerEntry>, Option<u32>)>;

struct Network {
    url: String,
    seen: RefCell<HashMap<LedgerKey, Entry>>,
}

impl SnapshotSource for Network {
    fn get(&self, key: &Rc<LedgerKey>) -> Result<Entry, HostError> {
        if let Some(entry) = self.seen.borrow().get(key.as_ref()) {
            return Ok(entry.clone());
        }
        let name = BASE64_STANDARD.encode(key.to_xdr(Limits::none()).unwrap());
        let answer = ask(&self.url, "getLedgerEntries", json!({ "keys": [name] }));
        let entry = answer["entries"].get(0).map(|found| {
            let data = BASE64_STANDARD.decode(found["xdr"].as_str().unwrap()).unwrap();
            let entry = LedgerEntry {
                last_modified_ledger_seq: number(&found["lastModifiedLedgerSeq"]) as u32,
                data: LedgerEntryData::from_xdr(data, Limits::none()).unwrap(),
                ext: LedgerEntryExt::V0,
            };
            (Rc::new(entry), found["liveUntilLedgerSeq"].as_u64().map(|ledger| ledger as u32))
        });
        self.seen.borrow_mut().insert(key.as_ref().clone(), entry.clone());
        Ok(entry)
    }
}

/// The network as it is now.
pub fn copy() -> Env {
    let url = std::env::var("REAL_NETWORK").unwrap_or("https://mainnet.sorobanrpc.com".into());
    let (health, network) = (ask(&url, "getHealth", json!({})), ask(&url, "getNetwork", json!({})));
    let passphrase = network["passphrase"].as_str().unwrap();
    let env = Env::default();
    let ledger_info = LedgerInfo {
        protocol_version: number(&network["protocolVersion"]) as u32,
        sequence_number: number(&health["latestLedger"]) as u32 + AHEAD,
        timestamp: number(&health["latestLedgerCloseTime"]) + 5 * AHEAD as u64,
        network_id: env.crypto().sha256(&Bytes::from_slice(&env, passphrase.as_bytes())).to_array(),
        base_reserve: 5_000_000,
        min_temp_entry_ttl: DAY,
        min_persistent_entry_ttl: 120 * DAY,
        max_entry_ttl: 180 * DAY,
    };
    let source = Rc::new(Network { url, seen: RefCell::default() });
    Env::from_ledger_snapshot(SnapshotSourceInput { source, ledger_info: Some(ledger_info), snapshot: None })
}

/// One of our contracts, as `stellar contract build` made it.
pub fn code(name: &str) -> Vec<u8> {
    let path = format!("{}/../../target/wasm32v1-none/release/{name}.wasm", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|_| panic!("run `stellar contract build` first: {path}"))
}

/// Public servers turn some calls away when they are busy.
fn ask(url: &str, method: &str, params: Value) -> Value {
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
    let mut problem = String::new();
    for wait in [0, 1, 2, 4, 8] {
        sleep(Duration::from_secs(wait));
        let answer = ureq::post(url).send_json(&body).and_then(|mut answer| answer.body_mut().read_json::<Value>());
        match answer {
            Ok(answer) if answer["result"].is_object() => return answer["result"].clone(),
            other => problem = format!("{other:?}"),
        }
    }
    panic!("{method}: {problem}")
}

/// Some servers write a number as text.
fn number(value: &Value) -> u64 {
    value.as_u64().or_else(|| value.as_str()?.parse().ok()).unwrap()
}
