export const PHONE_VIEW_IDS = ["patterns", "volume", "strikes", "lines"] as const;

export type PhoneViewId = (typeof PHONE_VIEW_IDS)[number];

export type PhoneViewOption = {
  id: PhoneViewId | `sma-${number}`;
  label: string;
  detail: string;
};

/** Overlay rows in the phone Views sheet. Chart Patterns is the shape-identification drawing. */
export function phoneViewOptions(maLines: readonly { index: number; label: string }[]): PhoneViewOption[] {
  return [
    { id: "patterns", label: "Chart Patterns", detail: "Shape identification drawing" },
    ...maLines.map((line) => ({
      id: `sma-${line.index}` as const,
      label: line.label,
      detail: "Moving average",
    })),
    { id: "volume", label: "Vol", detail: "Volume profile" },
    { id: "strikes", label: "Strikes", detail: "Option strikes and average cost" },
    { id: "lines", label: "Lines", detail: "Desktop drawings" },
  ];
}

export function phoneViewOn(
  id: PhoneViewOption["id"],
  state: {
    patternsOn: boolean;
    smaOn: readonly boolean[];
    volOn: boolean;
    strikesOn: boolean;
    showDesktop: boolean;
  },
): boolean {
  if (id === "patterns") return state.patternsOn;
  if (id === "volume") return state.volOn;
  if (id === "strikes") return state.strikesOn;
  if (id === "lines") return state.showDesktop;
  const index = Number(id.slice(4));
  return state.smaOn[index] !== false;
}
