export type StrikeMark = {
  color: string;
  arrow: "up" | "down";
  label: string;
};

/** Short strikes are red, long strikes are green. Up is bullish (long call, short put). */
export function strikeMark(right: "C" | "P", quantity: number): StrikeMark {
  const short = quantity < 0;
  const bullish = (right === "C" && quantity > 0) || (right === "P" && quantity < 0);
  const arrow = bullish ? "up" : "down";
  return {
    color: short ? "#F23645" : "#089981",
    arrow,
    label: `${arrow === "up" ? "↑" : "↓"} ${right}`,
  };
}
