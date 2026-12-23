import * as format from "../lib/format";

/** What goes with a payment's link when it's shared, as a mail's subject and first lines. */
export const collectNote = (amount: bigint, expires: bigint) => ({
  title: `${format.dollars(amount)} for you on Pata`,
  text: `I sent you ${format.dollars(amount)} on Pata. Open this link to collect it by ${format.date(expires)}. There's nothing to install.`,
});
