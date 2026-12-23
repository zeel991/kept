// Small pieces that several pages use.

import { ArrowLeft, EnvelopeSimple, GlobeHemisphereWest, Storefront, User, XLogo } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import usdc from "../images/usdc.svg";
import xlm from "../images/xlm.svg";
import type { Person } from "../lib/format";

export const Coin = ({ of, size = 38 }: { of: "xlm" | "dollars"; size?: number }) => (
  <img className="coin" src={of === "xlm" ? xlm : usdc} width={size} height={size} alt="" />
);

const initials = (name: string) =>
  name
    .replace("@", "")
    .split(/[\s_]+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

const TINTS = ["rose", "slate", "plum", "sand", "sage"];
const tintOf = (text: string) =>
  TINTS[[...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7) % TINTS.length];

export function Avatar({ person, size = 44 }: { person: Person; size?: number }) {
  const { kind, value, name } = person;
  const icon = name === "Practice shop" ? <Storefront /> : kind === "chain" ? <GlobeHemisphereWest /> : <User />;
  const isPlain = kind === "address" || kind === "chain";
  return (
    <span
      className={`avatar ${isPlain ? "plain" : tintOf(value)}`}
      style={{ width: size, height: size, fontSize: size * 0.33 }}
      aria-hidden="true"
    >
      {isPlain ? icon : initials(name)}
      {!isPlain && (
        <i className={kind}>{kind === "email" ? <EnvelopeSimple weight="fill" /> : <XLogo weight="bold" />}</i>
      )}
    </span>
  );
}

export const TopBar = ({
  back = "#/",
  title,
  children,
}: {
  back?: string | (() => void);
  title?: ReactNode;
  children?: ReactNode;
}) => (
  <header className="top">
    {typeof back === "string" ? (
      <a className="round" href={back} aria-label="Back">
        <ArrowLeft />
      </a>
    ) : (
      <button className="round" onClick={back} aria-label="Back">
        <ArrowLeft />
      </button>
    )}
    {typeof title === "string" ? <h1>{title}</h1> : title}
    <span className="round">{children}</span>
  </header>
);

export const Line = ({
  icon,
  title,
  detail,
  end,
}: {
  icon: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  end?: ReactNode;
}) => (
  <div className="line">
    {icon}
    <div className="text">
      <b>{title}</b>
      {detail && <small>{detail}</small>}
    </div>
    {end}
  </div>
);

export const Amount = ({ value, detail, isIn = false }: { value: ReactNode; detail?: ReactNode; isIn?: boolean }) => (
  <div className={isIn ? "amount in" : "amount"}>
    <b>{value}</b>
    {detail && <small>{detail}</small>}
  </div>
);

export const Problem = ({ text }: { text: string }) =>
  text ? (
    <p className="problem" role="alert">
      {text}
    </p>
  ) : null;
