import type { GameModule, PlayerInfo, GameEvent, MatchResult } from '../../shared/src/index.ts';

interface TemplateState {
  players: Array<{ userId: number; nickname: string; score: number; secret: string }>;
  turnUserId: number;
  round: number;
  finished: boolean;
}

function pickSecret(userId: number): string {
  // Детерминированная «тайна» для демонстрации приватности
  const secrets = ['🌙', '⭐', '🔥', '💧', '🌿', '⚡'];
  return secrets[userId % secrets.length];
}

const game: GameModule = {
  id: '_template',
  name: 'Шаблон (тест ядра)',
  version: '0.1.0',
  minPlayers: 2,
  maxPlayers: 30,

  createState(players: PlayerInfo[]): TemplateState {
    return {
      players: players.map(p => ({
        userId: p.userId,
        nickname: p.nickname,
        score: 0,
        secret: pickSecret(p.userId),
      })),
      turnUserId: players[0]?.userId ?? 0,
      round: 1,
      finished: false,
    };
  },

  onAction(state: TemplateState, playerId: number, action: string, data: any): { state: TemplateState; events: GameEvent[] } {
    if (state.finished) return { state, events: [] };
    const events: GameEvent[] = [];

    if (action === 'move') {
      if (playerId !== state.turnUserId) {
        events.push({ type: 'error', data: { message: 'Не ваш ход' } });
        return { state, events };
      }
      const p = state.players.find(x => x.userId === playerId);
      if (!p) return { state, events: [] };
      const delta = Number(data?.delta ?? 1);
      p.score += delta;
      events.push({ type: 'move', data: { userId: playerId, delta, score: p.score } });

      const nextIdx = (state.players.indexOf(p) + 1) % state.players.length;
      state.turnUserId = state.players[nextIdx].userId;
      state.round += 1;
      if (state.round > state.players.length * 3) {
        state.finished = true;
        events.push({ type: 'finished', data: {} });
      }
      return { state, events };
    }

    if (action === 'finish') {
      state.finished = true;
      events.push({ type: 'finished', data: {} });
      return { state, events };
    }

    events.push({ type: 'error', data: { message: `Неизвестное действие: ${action}` } });
    return { state, events };
  },

  getPublicView(state: TemplateState) {
    return {
      round: state.round,
      turnUserId: state.turnUserId,
      finished: state.finished,
      players: state.players.map(p => ({ userId: p.userId, nickname: p.nickname, score: p.score })),
    };
  },

  getPrivateView(state: TemplateState, playerId: number) {
    const me = state.players.find(p => p.userId === playerId);
    return {
      mySecret: me?.secret || null,
      myScore: me?.score || 0,
      isMyTurn: state.turnUserId === playerId,
      finished: state.finished,
    };
  },

  isFinished(state: TemplateState) {
    return state.finished;
  },

  getResults(state: TemplateState): MatchResult[] {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    return sorted.map((p, idx) => ({
      userId: p.userId,
      place: idx + 1,
      score: p.score,
      stats: {},
    }));
  },
};

export default game;