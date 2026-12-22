import { CaretRight, Wallet } from "@phosphor-icons/react";
import { acceptDollars, readReadiness, server } from "../lib/chain";
import { isFree } from "../lib/network";
import { askWallet, switchTo, walletOf, WALLETS, WalletError, type WalletName } from "../lib/wallet";
import { Line, Problem } from "./bits";
import { useTask } from "./useTask";

/** The wallets that people can use here. */
export function ConnectWallet() {
  const task = useTask();
  const connect = async (name: WalletName) => {
    let connection: Awaited<ReturnType<typeof askWallet>> | undefined;
    await task.run(`Asking ${name}`, async (say) => {
      const answer = await askWallet(name);
      say("Looking up your account");
      const readiness = await readReadiness(answer.address);
      if (readiness === "missing") {
        if (!isFree) throw new WalletError("That account isn't open yet. Send it some XLM first.");
        await server.fundAddress(answer.address);
      }
      if (readiness !== "ready") {
        say(`${name} asks you once to accept USDC, the dollars here`);
        await acceptDollars(walletOf(answer));
      }
      connection = answer;
    });
    if (connection) switchTo(connection);
  };
  return (
    <div className="wallets">
      {(Object.keys(WALLETS) as WalletName[]).map((name) => (
        <button key={name} className="wide" disabled={task.isBusy} onClick={() => connect(name)}>
          <Line
            icon={
              <span className="avatar plain">
                <Wallet />
              </span>
            }
            title={name}
            detail={WALLETS[name]}
            end={<CaretRight />}
          />
        </button>
      ))}
      <p className="status" role="status">
        {task.step && `${task.step}…`}
      </p>
      <Problem text={task.problem} />
    </div>
  );
}
