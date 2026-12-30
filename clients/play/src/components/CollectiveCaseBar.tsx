import { useEffect, useState } from 'react';
import { api } from '../api';

export function CollectiveCaseBar({ roomId }: { roomId: number }) {
  const [cc, setCc] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    try {
      const d = await api(`/api/collective-cases/by-room/${roomId}`);
      setCc(d.collectiveCase);
    } catch {}
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [roomId]);

  async function contribute() {
    setErr(''); setBusy(true);
    try {
      await api(`/api/collective-cases/${cc.id}/contribute`, { method: 'POST' });
      await load();
    } catch (e: any) { setErr(e.message || 'Ошибка'); }
    finally { setBusy(false); }
  }

  if (!cc || cc.status !== 'collecting') return null;

  const pct = Math.min(100, Math.round((cc.keysCollected / cc.keysNeeded) * 100));

  return (
    <div className="lg" style={{
      padding: 14, background: 'var(--card-bg)',
      borderRadius: 'var(--radius)', border: '1px solid #ec489966',
      boxShadow: '0 0 24px rgba(236,72,153,0.15)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <span style={{ fontSize: 20 }}>🎁</span>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#ec4899' }}>Коллективный кейс</div>
      </div>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{cc.caseName}</div>
      <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>
        Ключей: {cc.keysCollected} / {cc.keysNeeded} ·{' '}
        <span style={{ color: cc.distribution === 'even' ? 'var(--accent)' : cc.distribution === 'winner' ? '#facc15' : '#ec4899' }}>
          {cc.distribution === 'even' ? 'поровну' : cc.distribution === 'winner' ? 'кто больше внёс' : 'случайный игрок'}
        </span>
      </div>
      <div style={{ marginTop: 8, height: 8, background: 'var(--bg-input)', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg,#ec4899,#8b5cf6)', transition: 'width 0.4s' }} />
      </div>
      {cc.contributions?.length > 0 && (
        <div style={{ fontSize: 11, opacity: 0.7, marginTop: 8 }}>
          {cc.contributions.slice(0, 4).map((c: any, i: number) => (
            <div key={i}>{c.nickname} — {c.count} 🔑</div>
          ))}
        </div>
      )}
      <button
        onClick={contribute}
        disabled={busy}
        style={{
          width: '100%', marginTop: 10, padding: 12, fontSize: 14, fontWeight: 700,
          background: 'linear-gradient(90deg,#ec4899,#8b5cf6)', color: '#fff',
          border: 'none', borderRadius: 10, cursor: busy ? 'wait' : 'pointer',
          opacity: busy ? 0.6 : 1,
        }}
      >
        {busy ? '…' : 'Сдать 1 ключ'}
      </button>
      {err && <div style={{ color: '#f87171', fontSize: 11, marginTop: 6 }}>{err}</div>}
    </div>
  );
}