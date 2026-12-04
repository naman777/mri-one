const negativeWeight = "247, 143, 120";
const positiveWeight = "116, 237, 255";

export function weightColour(weight: number, extent: number) {
  const strength = Math.min(1, Math.abs(weight) / extent);
  return `rgba(${weight < 0 ? negativeWeight : positiveWeight}, ${0.13 + strength * 0.87})`;
}
