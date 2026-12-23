import type { ModeInfo } from './game-mode';

/** Every mode the app knows about. The UI lists these; planned ones show as "coming soon". */
export const MODE_REGISTRY: readonly ModeInfo[] = Object.freeze([
  { id: 'checkout-drill', name: 'Checkout trainer', description: 'Random or chosen finishes, with the best route and why.', status: 'available', phase: 1 },
  { id: 'setup-drill', name: 'Setup trainer', description: 'Leave yourself a good finish from above 170 or a bogey number.', status: 'available', phase: 3 },
  { id: '121', name: '121', description: 'Checkout ladder: finish in 9 darts and the target goes up by one.', status: 'available', phase: 9 },
  { id: 'finish-duel', name: 'Finish duel', description: 'Race the computer to check out the same finish, round by round.', status: 'available', phase: 35 },
  { id: 'x01', name: 'X01', description: '501 / 301 legs and sets, solo or against others.', status: 'available', phase: 5 },
  { id: 'scoring', name: 'Scoring trainer', description: 'Visits at T20 or wherever scores most for you: average, tons and 180s.', status: 'available', phase: 12 },
  { id: 'around-the-clock', name: 'Around the Clock', description: 'Hit 1 to 20 and the bull in order.', status: 'available', phase: 5 },
  { id: 'bobs-27', name: "Bob's 27", description: 'Doubles practice: start on 27, gain or lose by double.', status: 'available', phase: 5 },
  { id: 'cricket', name: 'Cricket', description: 'Close 15–20 and the bull.', status: 'available', phase: 5 },
] satisfies ModeInfo[]);
