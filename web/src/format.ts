export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** Above this many whole tokens, the allowance is effectively unlimited. */
const UNLIMITED = 10n ** 15n;

export const isUnlimited = (amount: bigint, decimals: number) => amount / 10n ** BigInt(decimals) >= UNLIMITED;

export function formatAmount(amount: bigint, decimals: number): string {
  const unit = 10n ** BigInt(decimals);
  const whole = amount / unit;
  if (isUnlimited(amount, decimals)) return "Unlimited";
  const fraction = (amount % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole.toLocaleString("en-US")}.${fraction}` : whole.toLocaleString("en-US");
}
