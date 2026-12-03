import pusher from "../core/pusher";

export const arenaDeck = pusher.create({
  width: 500,
  front: 422,
  back: 98,
  edge: 199,
  stroke: 37,
  period: 2.7,
  radius: 14,
  thickness: 4.3,
  shelfHeight: 22,
  lipTravel: 12,
  continuousClock: true,
  spillStacks: true,
});
