// The same rules as crates/dkim/src/address.rs. Both have to agree on what one inbox is.

/** An address in its usual form, or `null` if it isn't one that the contract can read. */
export function normalize(address: string): string | null {
  const [local, domain, ...rest] = address.trim().toLowerCase().split("@");
  const isValid =
    rest.length === 0 && /^[a-z0-9.\-_+']+$/.test(local) && /^[a-z0-9.-]+\.[a-z0-9.-]+$/.test(domain ?? "");
  if (!isValid || address.trim().length > 128) return null;
  const name = domain === "gmail.com" ? local.split("+")[0].replaceAll(".", "") : local;
  return name ? `${name}@${domain}` : null;
}

/** A handle on X without its `@`, in lower case, or `null`. */
export function readHandle(text: string): string | null {
  return /^@[a-z0-9_]{1,15}$/i.test(text.trim()) ? text.trim().slice(1).toLowerCase() : null;
}
