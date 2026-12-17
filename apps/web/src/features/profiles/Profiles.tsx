import { useState } from 'react';
import { DEFAULT_PROFILE_ID } from '@dft/storage';
import { useProfiles } from '../../app/profiles';
import { navigate } from '../../app/router';

/** Compact switcher for the top bar. */
export function ProfileSwitcher() {
  const { profiles, active, switchTo } = useProfiles();
  return (
    <select
      className="profile-switch"
      aria-label="Profile"
      value={active.id}
      onChange={(e) => {
        if (e.target.value === '__manage') navigate('profiles');
        else void switchTo(e.target.value);
      }}
    >
      {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      <option value="__manage">Manage profiles…</option>
    </select>
  );
}

/** Create, rename, switch and remove profiles. */
export function Profiles() {
  const { profiles, active, switchTo, create, rename, remove } = useProfiles();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<string | null>(null);

  return (
    <div className="page profiles-page">
      <h1>Profiles</h1>
      <p className="muted">Each profile has its own history, stats, insights and strategy. X01 games between profiles count for every profile that plays.</p>
      <ul className="profile-list">
        {profiles.map((p) => (
          <li key={p.id} className={p.id === active.id ? 'on' : ''}>
            <input
              aria-label={`Name of ${p.name}`}
              value={editing[p.id] ?? p.name}
              onChange={(e) => setEditing({ ...editing, [p.id]: e.target.value })}
              onBlur={() => { const v = editing[p.id]; if (v !== undefined && v.trim() && v !== p.name) void rename(p.id, v); }}
            />
            {p.id === active.id ? <span className="muted small">In use</span> : <button type="button" onClick={() => void switchTo(p.id)}>Use</button>}
            {p.id !== DEFAULT_PROFILE_ID && (confirm === p.id ? (
              <span className="row">
                <button type="button" className="danger" onClick={() => { setConfirm(null); void remove(p.id); }}>Delete {p.name} and their sessions</button>
                <button type="button" onClick={() => setConfirm(null)}>Keep</button>
              </span>
            ) : (
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setConfirm(p.id)}>Remove</button>
            ))}
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          void create(name).then((p) => { setName(''); return switchTo(p.id); });
        }}
      >
        <label className="field grow"><span>New profile</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" /></label>
        <button type="submit" className="primary" disabled={!name.trim()}>Add</button>
      </form>
    </div>
  );
}
