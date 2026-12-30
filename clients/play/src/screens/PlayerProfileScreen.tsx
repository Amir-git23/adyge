import { useEffect, useState, type CSSProperties } from 'react';
import { api, resolveAssetUrl } from '../api';
import { backBtnCss, cardCss, fmtDate, fmtPoints, gameLabel, PLACE_COLORS, PlayerLink, RARITY_COLORS, relativeTime, roleLabel, ROLE_META, SectionTitle, StatTile } from './ui';

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export function PlayerProfileScreen({ userId, onBack, onOpenPlayer }: {
  userId: number;
  onBack: () => void;
  onOpenPlayer?: (userId: number) => void;
}) {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setProfile(null);
    api(`/api/users/${userId}/profile`)
      .then((d: any) => { if (!cancelled) setProfile(d.profile); })
      .catch((e: any) => { if (!cancelled) setError(e.message || 'Не удалось загрузить профиль'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId]);

  if (loading) {
    return (
      <div style={{ padding: 16, minHeight: '100vh' }}>
        <button onClick={onBack} style={backBtnCss}>← Назад</button>
        <div style={{ opacity: 0.6, marginTop: 20 }}>Загрузка профиля…</div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div style={{ padding: 16, minHeight: '100vh' }}>
        <button onClick={onBack} style={backBtnCss}>← Назад</button>
        <div className="lg" style={{ ...cardCss, marginTop: 20, color: '#f87171' }}>{error || 'Профиль не найден'}</div>
      </div>
    );
  }

  const ed = profile.equippedDetails || {};
  const avatar = ed.avatar;
  const title = ed.title;
  const stats = profile.stats || {};
  const games = profile.games || [];
  const roles = profile.favoriteRoles || [];
  const matches = profile.recentMatches || [];
  const ach = profile.achievements || { unlocked: 0, recent: [] };

  const avatarUrl = avatar?.previewConfig?.url ? resolveAssetUrl(avatar.previewConfig.url) : null;
  const rarityColor = avatar?.rarityColor || RARITY_COLORS[avatar?.rarityName?.toLowerCase?.()] || '#22d3ee';
  const lastSeen = profile.lastSeenAt ? new Date(profile.lastSeenAt < 1e12 ? profile.lastSeenAt * 1000 : profile.lastSeenAt) : null;
  const online = lastSeen ? Date.now() - lastSeen.getTime() < ONLINE_WINDOW_MS : false;

  return (
    <div style={{ padding: 16, minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <button onClick={onBack} style={{ ...backBtnCss, alignSelf: 'flex-start' }}>← Назад</button>

      {/* Шапка профиля */}
      <div className="lg" style={{ ...cardCss, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 20 }}>
        {avatarUrl ? (
          <img src={avatarUrl} alt="Аватар игрока"
            style={{
              width: 84, height: 84, borderRadius: '50%', objectFit: 'cover',
              border: `3px solid ${rarityColor}`, boxShadow: `0 0 18px ${rarityColor}66`,
            }} />
        ) : (
          <div style={{
            width: 84, height: 84, borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: `${rarityColor}22`, border: `3px solid ${rarityColor}`,
            fontSize: 34, fontWeight: 800, color: rarityColor,
            boxShadow: `0 0 18px ${rarityColor}44`,
          }}>
            {(avatar?.previewConfig?.emoji) || (profile.nickname || '?').slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ fontSize: 22, fontWeight: 800, marginTop: 12 }}>{profile.nickname}</div>
        {title && (
          <div style={{
            marginTop: 6, fontSize: 11.5, fontWeight: 800, padding: '3px 10px', borderRadius: 999,
            background: 'rgba(0,0,0,0.3)',
            border: `1px solid ${(title.previewConfig?.color || '#facc15')}55`,
            color: title.previewConfig?.color || '#facc15',
            textShadow: `0 0 8px ${(title.previewConfig?.color || '#facc15')}66`,
          }}>
            {title.previewConfig?.text || title.name}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, fontSize: 12 }}>
          <span style={{
            width: 8, height: 8, borderRadius: '50%', display: 'inline-block',
            background: online ? '#4ade80' : '#7c86a6',
            boxShadow: online ? '0 0 8px #4ade80' : 'none',
          }} />
          <span style={{ color: online ? '#4ade80' : '#a9b2cc', fontWeight: 700 }}>
            {online ? 'В сети' : `Был(а) ${relativeTime(profile.lastSeenAt)}`}
          </span>
        </div>
        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 6 }}>
          В ауле с {fmtDate(profile.createdAt)}
        </div>
      </div>

      {/* Общая статистика */}
      <div className="lg" style={cardCss}>
        <SectionTitle>Общая статистика</SectionTitle>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <StatTile label="Матчей" value={stats.matchesPlayed ?? 0} />
          <StatTile label="Побед" value={stats.wins ?? 0} color="#4ade80" />
          <StatTile label="Винрейт" value={Math.round((stats.winrate ?? 0) * 100) + '%'} color="#f59e0b" />
        </div>
      </div>

      {/* Рейтинг по играм */}
      {games.length > 0 && (
        <div className="lg" style={cardCss}>
          <SectionTitle>Рейтинг по играм</SectionTitle>
          {games.map(g => (
            <div key={g.gameModuleId} style={{
              padding: '9px 0', borderBottom: '1px solid var(--card-border)',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
            }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{gameLabel(g.gameModuleId)}</div>
                <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>
                  {g.matchesPlayed} матчей · {g.wins} побед · {Math.round((g.winrate ?? 0) * 100)}%
                </div>
                {g.rank != null && (
                  <div style={{ fontSize: 11, color: '#f59e0b', fontWeight: 800, marginTop: 3 }}>
                    #{g.rank} в рейтинге
                  </div>
                )}
              </div>
              <div style={{ fontSize: 20, fontWeight: 900, color: 'var(--accent, #22d3ee)' }}>{g.rating}</div>
            </div>
          ))}
        </div>
      )}

      {/* Любимые роли */}
      {roles.length > 0 && (
        <div className="lg" style={cardCss}>
          <SectionTitle>Любимые роли</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {roles.map((r: any) => {
              const max = Math.max(...roles.map((x: any) => x.count || 0), 1);
              const color = ROLE_META[r.role]?.color || '#22d3ee';
              const pct = Math.round(((r.count || 0) / max) * 100);
              return (
                <div key={r.role}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, color }}>{roleLabel(r.role)}</span>
                    <span style={{ opacity: 0.6 }}>{r.count}</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 999, background: 'rgba(0,0,0,0.3)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', width: `${Math.max(6, pct)}%`, borderRadius: 999,
                      background: `linear-gradient(90deg, ${color}, ${color}88)`,
                      boxShadow: `0 0 8px ${color}55`,
                    }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Последние матчи */}
      {matches.length > 0 && (
        <div className="lg" style={cardCss}>
          <SectionTitle>Последние матчи</SectionTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {matches.map(m => {
              const others = (m.players || []).filter((p: any) => p.userId !== profile.id);
              const placeColor = PLACE_COLORS[m.place] || '#7c86a6';
              return (
                <div key={m.matchId} style={{
                  padding: 10, borderRadius: 12, background: 'rgba(0,0,0,0.22)',
                  border: '1px solid var(--card-border)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{
                      width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 13, fontWeight: 900,
                      background: m.place === 1 ? 'rgba(245,158,11,0.2)' : 'rgba(0,0,0,0.3)',
                      border: `1.5px solid ${m.place === 1 ? '#f59e0b' : placeColor}`,
                      color: m.place === 1 ? '#f59e0b' : placeColor,
                      boxShadow: m.place === 1 ? '0 0 12px rgba(245,158,11,0.4)' : 'none',
                    }}>{m.place ?? '—'}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>{gameLabel(m.gameModuleId)}</div>
                      <div style={{ fontSize: 11, opacity: 0.6, marginTop: 2 }}>
                        {relativeTime(m.startedAt)} · {m.durationMin != null ? `${m.durationMin} мин` : '—'}
                        {m.roomCode ? ` · комната ${m.roomCode}` : ''}
                      </div>
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 900, color: 'var(--accent, #22d3ee)' }}>{fmtPoints(m.score)} очк.</div>
                  </div>
                  {others.length > 0 && (
                    <div style={{ fontSize: 11, opacity: 0.65, marginTop: 7, lineHeight: 1.5 }}>
                      С игрой против:{' '}
                      {others.slice(0, 4).map((p: any, i: number) => (
                        <span key={p.userId}>
                          {i > 0 && ', '}
                          <PlayerLink userId={p.userId} nickname={p.nickname} onOpen={onOpenPlayer} />
                        </span>
                      ))}
                      {others.length > 4 && <span> +{others.length - 4}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Достижения */}
      <div className="lg" style={cardCss}>
        <SectionTitle>Достижения</SectionTitle>
        <div style={{ fontSize: 12.5, marginBottom: 8 }}>
          Разблокировано: <b style={{ color: '#f59e0b' }}>{ach.unlocked ?? 0}</b>
        </div>
        {(ach.recent || []).length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.55 }}>Пока ничего не выбито</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {ach.recent.map((a: any, i: number) => {
              const color = a.rarityColor || RARITY_COLORS[a.rarity] || '#94a3b8';
              return (
                <div key={`${a.name}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, boxShadow: `0 0 6px ${color}`, flexShrink: 0 }} />
                  <span style={{ fontWeight: 700, flex: 1, minWidth: 0 }}>{a.name}</span>
                  <span style={{ fontSize: 10.5, opacity: 0.55 }}>{relativeTime(a.unlockedAt)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
