/** Who plays, the same in X01 and Cricket: you, linked profiles, guests and the computer, and who throws first. */
import { useState } from 'react';
import { SKILL_LEVELS } from '@dft/core';
import { useProfiles } from '../../app/profiles';
import { Segmented } from '../checkout-trainer/TrainerSetup';
import { ratesText } from './computer';

const LEVELS = Object.values(SKILL_LEVELS);
const OPPONENTS: [string, string][] = [['none', 'None'], ...LEVELS.map((l): [string, string] => [l.id, l.name])];

export const LINE_UP = { names: 'You', opponent: 'none', linked: [] as string[], first: '0' };
export type LineUpChoices = typeof LINE_UP;

export interface LineUp {
  /** What to remember of it. */
  readonly choices: LineUpChoices;
  /** The part of the game's config it stands for. A random start is drawn now and stored, so replays stay the same. */
  config(): { players: string[]; firstThrow: number; profiles?: (string | null)[]; bots?: Record<number, number>; seed?: number };
  readonly fields: React.ReactNode;
}

export function useLineUp(last: LineUpChoices, text: { /** How the computer plays. */ computer: string; /** Shown under "Who throws first". */ after?: string }): LineUp {
  const { profiles, active } = useProfiles();
  const [names, setNames] = useState(last.names);
  const [opponent, setOpponent] = useState(OPPONENTS.some(([id]) => id === last.opponent) ? last.opponent : 'none');
  const [linked, setLinked] = useState<string[]>(last.linked);
  const [first, setFirst] = useState(last.first);
  const others = profiles.filter((p) => p.id !== active.id);
  const joined = others.filter((p) => linked.includes(p.id));
  const level = LEVELS.find((l) => l.id === opponent);
  const typed = names.split(',').map((x) => x.trim()).filter(Boolean);
  const [me = 'You', ...guests] = typed;
  const humans = [me, ...joined.map((p) => p.name), ...guests];
  const players = level ? [...humans, `Computer (${level.name})`] : humans;
  const firstThrow = first === 'random' ? 'random' : Math.min(Number(first) || 0, players.length - 1);
  return {
    choices: { names, opponent, linked: joined.map((p) => p.id), first: String(firstThrow) },
    config: () => ({
      players,
      firstThrow: firstThrow === 'random' ? Math.floor(Math.random() * players.length) : firstThrow,
      // Which profile plays in which seat, so the game counts for every profile in it.
      ...(joined.length ? { profiles: [active.id, ...joined.map((p) => p.id), ...guests.map(() => null), ...(level ? [null] : [])] } : {}),
      ...(level ? { bots: { [humans.length]: level.sigma }, seed: Math.floor(Math.random() * 2 ** 31) } : {}),
    }),
    fields: (
      <>
        <label className="field wide"><span>Players (comma separated; the first is you)</span>
          <input type="text" value={names} aria-label="Players" onChange={(e) => setNames(e.target.value)} />
        </label>
        {others.length > 0 && (
          <div className="field">
            <span>Other profiles playing (the game counts for them too)</span>
            <div className="row wrap">
              {others.map((p) => (
                <label key={p.id} className="check">
                  <input type="checkbox" checked={linked.includes(p.id)} onChange={(e) => setLinked((l) => (e.target.checked ? [...l, p.id] : l.filter((x) => x !== p.id)))} /> {p.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <label className="field"><span>Computer opponent</span>
          <Segmented value={opponent} options={OPPONENTS} onChange={setOpponent} />
        </label>
        {level && <p className="muted small">{text.computer} and lands where a {level.name.toLowerCase()} player would ({ratesText(level.sigma)}).</p>}
        {players.length > 1 && (
          <label className="field"><span>Who throws first</span>
            <Segmented value={String(firstThrow)} options={[...players.map((n, i): [string, string] => [String(i), n]), ['random', 'Random']]} onChange={setFirst} />
          </label>
        )}
        {players.length > 1 && text.after && <p className="muted small">{text.after}</p>}
      </>
    ),
  };
}
