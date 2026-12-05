// Clockwise from the top, then the middle bar. The dark segments stay visible inside the lens.
const segments = [
  "M2 1H12L10 3H4Z",
  "M12.6 1.7V10.5L11.4 11.7L10.4 10.5V4Z",
  "M11.4 12.4L12.6 13.6V22.4L10.4 20.2V13.6Z",
  "M2 23H12L10 21H4Z",
  "M1.4 13.6L2.6 12.4L3.6 13.6V20.2L1.4 22.4Z",
  "M1.4 1.7L3.6 4V10.5L2.6 11.7L1.4 10.5Z",
  "M2.9 12L4.1 10.9H9.9L11.1 12L9.9 13.1H4.1Z",
];
export const digitPaths = [
  "abcdef",
  "bc",
  "abdeg",
  "abcdg",
  "bcfg",
  "acdfg",
  "acdefg",
  "abc",
  "abcdefg",
  "abcdfg",
].map((bars) => [...bars].map((bar) => segments["abcdefg".indexOf(bar)]).join(""));

export const unlitDigitPath = segments.join("");
