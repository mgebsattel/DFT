import type { OutRule } from '@dft/core';

/** Which out rule a game uses (phase 40). It is the one of the last checkout drill you started, so say where it comes from. */
export function OutRuleNote({ rule }: { rule: OutRule }) {
  return (
    <p className="muted small">
      Played with {rule} out, the rule of your last drill in the <a href="#/train">Checkout trainer</a>.
    </p>
  );
}
