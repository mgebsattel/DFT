import type { ReactNode } from 'react';

/**
 * A round or game in progress (phase 33): what you read, then what you tap. One below the other on a phone; on a
 * tablet in landscape side by side, with the input staying in view. `after` follows the input on the phone and sits
 * under the read side on the tablet.
 */
export function PlayArea({ children, input, after }: { children: ReactNode; input: ReactNode; after?: ReactNode }) {
  return (
    <div className="play-area">
      <div className="play-info">{children}</div>
      <div className="play-input">{input}</div>
      {after && <div className="play-after">{after}</div>}
    </div>
  );
}
