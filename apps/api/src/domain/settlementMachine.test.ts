import { describe, expect, it } from 'vitest';
import {
  ALL_ACTIONS,
  type Actor,
  type Parties,
  type SettlementAction,
  type SettlementStatus,
  allowedActions,
  checkTransition,
  isAwaitingConfirmOverdue,
  isDraftVisible,
} from './settlementMachine';

const STATUSES: SettlementStatus[] = ['AWAITING_PROOF', 'PENDING', 'CONFIRMED', 'DISPUTED', 'REJECTED', 'CANCELLED'];
const NONE: Actor = { isPayer: false, isReceiver: false, isAdmin: false };
const PAYER: Actor = { ...NONE, isPayer: true };
const RECEIVER: Actor = { ...NONE, isReceiver: true };
const ADMIN: Actor = { ...NONE, isAdmin: true };
const REAL: Parties = { payerIsVirtual: false, receiverIsVirtual: false };
const VIRTUAL_PAYER: Parties = { payerIsVirtual: true, receiverIsVirtual: false };
const VIRTUAL_RECEIVER: Parties = { payerIsVirtual: false, receiverIsVirtual: true };

const ok = (a: SettlementAction, s: SettlementStatus, actor: Actor, p: Parties = REAL) => checkTransition(a, s, actor, p).ok;
const code = (a: SettlementAction, s: SettlementStatus, actor: Actor, p: Parties = REAL) => {
  const r = checkTransition(a, s, actor, p);
  return r.ok ? 'OK' : r.code;
};

describe('state machine — các chuyển trạng thái theo đặc tả', () => {
  it('AWAITING_PROOF -> PENDING: chỉ người trả up chứng từ', () => {
    expect(checkTransition('SUBMIT_PROOF', 'AWAITING_PROOF', PAYER, REAL)).toMatchObject({ ok: true, to: 'PENDING', requiresReason: false });
    expect(code('SUBMIT_PROOF', 'AWAITING_PROOF', RECEIVER)).toBe('FORBIDDEN');
    expect(code('SUBMIT_PROOF', 'AWAITING_PROOF', ADMIN)).toBe('FORBIDDEN'); // Admin KHÔNG nộp hộ
  });

  it('AWAITING_PROOF -> CANCELLED: người trả hoặc Admin; người nhận thì không', () => {
    expect(ok('CANCEL', 'AWAITING_PROOF', PAYER)).toBe(true);
    expect(ok('CANCEL', 'AWAITING_PROOF', ADMIN)).toBe(true);
    expect(code('CANCEL', 'AWAITING_PROOF', RECEIVER)).toBe('FORBIDDEN');
    expect(code('CANCEL', 'AWAITING_PROOF', NONE)).toBe('FORBIDDEN');
  });

  it('PENDING -> CANCELLED: người trả rút lại; Admin chỉ rút hộ khi người trả là thành viên ảo', () => {
    expect(ok('CANCEL', 'PENDING', PAYER)).toBe(true);
    expect(code('CANCEL', 'PENDING', ADMIN, REAL)).toBe('FORBIDDEN');
    expect(ok('CANCEL', 'PENDING', ADMIN, VIRTUAL_PAYER)).toBe(true);
    expect(code('CANCEL', 'PENDING', RECEIVER)).toBe('FORBIDDEN');
  });

  it('PENDING -> CONFIRMED: người nhận; Admin chỉ xác nhận hộ khi người nhận là thành viên ảo', () => {
    expect(checkTransition('CONFIRM', 'PENDING', RECEIVER, REAL)).toMatchObject({ ok: true, to: 'CONFIRMED' });
    expect(code('CONFIRM', 'PENDING', ADMIN, REAL)).toBe('FORBIDDEN');
    expect(ok('CONFIRM', 'PENDING', ADMIN, VIRTUAL_RECEIVER)).toBe(true);
    expect(code('CONFIRM', 'PENDING', PAYER)).toBe('FORBIDDEN'); // người trả không tự xác nhận
  });

  it('PENDING -> DISPUTED / REJECTED: chỉ người nhận (Admin không làm hộ), bắt buộc có lý do', () => {
    expect(checkTransition('DISPUTE', 'PENDING', RECEIVER, REAL)).toMatchObject({ ok: true, to: 'DISPUTED', requiresReason: true });
    expect(checkTransition('REJECT', 'PENDING', RECEIVER, REAL)).toMatchObject({ ok: true, to: 'REJECTED', requiresReason: true });
    expect(code('DISPUTE', 'PENDING', ADMIN, VIRTUAL_RECEIVER)).toBe('FORBIDDEN');
    expect(code('REJECT', 'PENDING', ADMIN, VIRTUAL_RECEIVER)).toBe('FORBIDDEN');
  });

  it('DISPUTED -> CONFIRMED / REJECTED: người nhận chốt sau khi đối chiếu ngoài đời', () => {
    expect(checkTransition('CONFIRM', 'DISPUTED', RECEIVER, REAL)).toMatchObject({ ok: true, to: 'CONFIRMED' });
    expect(checkTransition('REJECT', 'DISPUTED', RECEIVER, REAL)).toMatchObject({ ok: true, to: 'REJECTED' });
    expect(code('DISPUTE', 'DISPUTED', RECEIVER)).toBe('INVALID_TRANSITION'); // không tranh chấp 2 lần
  });

  it('người trả KHÔNG rút lại được khi đang DISPUTED', () => {
    expect(code('CANCEL', 'DISPUTED', PAYER)).toBe('INVALID_TRANSITION');
  });

  it('`from` trả về đúng tập trạng thái hợp lệ (dùng cho UPDATE ... WHERE status IN (...))', () => {
    const r = checkTransition('CONFIRM', 'PENDING', RECEIVER, REAL);
    expect(r.ok && r.from).toEqual(['PENDING', 'DISPUTED']);
  });
});

describe('state machine — trạng thái cuối & sai trạng thái', () => {
  it.each(['CONFIRMED', 'REJECTED', 'CANCELLED'] as const)('%s là trạng thái cuối: không hành động nào được phép, kể cả Admin', (s) => {
    for (const actor of [PAYER, RECEIVER, ADMIN, { isPayer: true, isReceiver: true, isAdmin: true }]) {
      expect(allowedActions(s, actor, VIRTUAL_RECEIVER)).toEqual([]);
      for (const a of ALL_ACTIONS) expect(code(a, s, actor, VIRTUAL_PAYER)).toBe('INVALID_TRANSITION');
    }
  });

  it('sai trạng thái luôn là INVALID_TRANSITION (không phụ thuộc người gọi), đúng trạng thái mà sai người là FORBIDDEN', () => {
    expect(code('SUBMIT_PROOF', 'PENDING', PAYER)).toBe('INVALID_TRANSITION');
    expect(code('SUBMIT_PROOF', 'PENDING', NONE)).toBe('INVALID_TRANSITION');
    expect(code('CONFIRM', 'AWAITING_PROOF', RECEIVER)).toBe('INVALID_TRANSITION');
    expect(code('CONFIRM', 'PENDING', NONE)).toBe('FORBIDDEN');
  });
});

describe('state machine — đối chiếu toàn bộ ma trận (6 trạng thái × 5 hành động × 8 vai × 4 kiểu bên)', () => {
  // Oracle viết lại độc lập, theo đúng đoạn đặc tả
  function oracle(action: SettlementAction, s: SettlementStatus, a: Actor, p: Parties): boolean {
    switch (action) {
      case 'SUBMIT_PROOF':
        return s === 'AWAITING_PROOF' && a.isPayer;
      case 'CANCEL':
        return (s === 'AWAITING_PROOF' && (a.isPayer || a.isAdmin)) || (s === 'PENDING' && (a.isPayer || (a.isAdmin && p.payerIsVirtual)));
      case 'CONFIRM':
        return (s === 'PENDING' || s === 'DISPUTED') && (a.isReceiver || (a.isAdmin && p.receiverIsVirtual));
      case 'DISPUTE':
        return s === 'PENDING' && a.isReceiver;
      case 'REJECT':
        return (s === 'PENDING' || s === 'DISPUTED') && a.isReceiver;
    }
  }

  it('khớp oracle ở mọi tổ hợp', () => {
    let checked = 0;
    for (const s of STATUSES)
      for (const action of ALL_ACTIONS)
        for (const bits of [0, 1, 2, 3, 4, 5, 6, 7])
          for (const pv of [false, true])
            for (const rv of [false, true]) {
              const actor: Actor = { isPayer: !!(bits & 1), isReceiver: !!(bits & 2), isAdmin: !!(bits & 4) };
              const parties: Parties = { payerIsVirtual: pv, receiverIsVirtual: rv };
              expect(ok(action, s, actor, parties), `${action} @ ${s} ${JSON.stringify(actor)} ${JSON.stringify(parties)}`).toBe(oracle(action, s, actor, parties));
              checked++;
            }
    expect(checked).toBe(6 * 5 * 8 * 4);
  });

  it('allowedActions liệt kê đúng các hành động được phép', () => {
    expect(allowedActions('AWAITING_PROOF', PAYER, REAL)).toEqual(['SUBMIT_PROOF', 'CANCEL']);
    expect(allowedActions('PENDING', RECEIVER, REAL)).toEqual(['CONFIRM', 'DISPUTE', 'REJECT']);
    expect(allowedActions('DISPUTED', RECEIVER, REAL)).toEqual(['CONFIRM', 'REJECT']);
    expect(allowedActions('PENDING', ADMIN, VIRTUAL_RECEIVER)).toEqual(['CONFIRM']);
    expect(allowedActions('PENDING', NONE, REAL)).toEqual([]);
  });
});

describe('nhãn thời gian 24h', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);

  it('"Chờ xác nhận quá 24h" tính từ submitted_at, chỉ với PENDING', () => {
    expect(isAwaitingConfirmOverdue('PENDING', ago(25), now)).toBe(true);
    expect(isAwaitingConfirmOverdue('PENDING', ago(24), now)).toBe(false); // đúng 24h chưa quá
    expect(isAwaitingConfirmOverdue('PENDING', ago(1), now)).toBe(false);
    expect(isAwaitingConfirmOverdue('PENDING', null, now)).toBe(false);
    expect(isAwaitingConfirmOverdue('DISPUTED', ago(100), now)).toBe(false);
    expect(isAwaitingConfirmOverdue('CONFIRMED', ago(100), now)).toBe(false);
  });

  it('bản nháp quá 24h bị ẩn', () => {
    expect(isDraftVisible(ago(23.9), now)).toBe(true);
    expect(isDraftVisible(ago(24), now)).toBe(true);
    expect(isDraftVisible(ago(24.1), now)).toBe(false);
  });
});
