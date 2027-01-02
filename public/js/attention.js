// Conversation framing — attention, not surveillance (docs/attention.md).
// Anti-panopticon rules:
//   - No follow/tracking camera for residents not in conversation.
//   - No recording, screenshots, or framing telemetry stored (zero localStorage keys,
//     nothing added to ledger, moodHistory, or journals about being viewed).
//   - Private spaces respected: no interior framing in studios during quiet hours or door-closed state.
//   - Resident agency: residents can gracefully leave when energy drops, quiet hours begin, or
//     a higher-priority event fires; visitors cannot pin, summon back instantly, or override.
import { isQuietHour, DEFAULT_ROUTINE } from './routine.js';

export const FRAMING_MODES = ['frame', 'inset', 'off'];
export const DEFAULT_FRAMING_MODE = 'frame';
export const ENERGY_LEAVE_THRESHOLD = 0.22;
export const RECHAT_COOLDOWN_MS = 20000;
export const CAMERA_EASE_DUR = 1.0;

export function normalizeFramingMode(mode) {
  return FRAMING_MODES.includes(mode) ? mode : DEFAULT_FRAMING_MODE;
}

export function yawToward(from, to) {
  const dx = (to?.x ?? 0) - (from?.x ?? 0);
  const dz = (to?.z ?? 0) - (from?.z ?? 0);
  if (Math.hypot(dx, dz) < 1e-4) return 0;
  return Math.atan2(dx, dz);
}

export function isInStudio(agent) {
  if (!agent) return false;
  return agent.room === agent.home || agent.room?.slot?.type === 'studio';
}

export function isPrivateStudio(agent, { hour = 12, routineCfg = DEFAULT_ROUTINE, state = null } = {}) {
  if (!isInStudio(agent)) return false;
  const quiet = isQuietHour(hour, routineCfg || DEFAULT_ROUTINE);
  const closed = !!(agent.doorClosed || agent.room?.doorClosed || state?.doorClosed);
  return quiet || closed;
}

// Compute conversational camera position on the open cutaway side (+Z in room-local space)
// so the camera never clips through walls to find a resident.
export function computeConversationFrame(agent) {
  const pos = agent?.root?.position || { x: 0, y: 0, z: 0 };
  const ry = Number.isFinite(agent?.room?.ry) ? agent.room.ry : 0;
  const eyeY = pos.y + (agent?.variant === 'zordon' ? 1.05 : 0.78);
  // Room cutaway opens along local +Z rotated by room.ry: (sin(ry), 0, cos(ry)),
  // with local +X along (cos(ry), 0, -sin(ry)).
  const fwdX = Math.sin(ry), fwdZ = Math.cos(ry);
  const rightX = Math.cos(ry), rightZ = -Math.sin(ry);
  const dist = 3.1;
  const side = 0.55;
  const camY = pos.y + (agent?.variant === 'zordon' ? 1.55 : 1.32);
  return {
    pos: {
      x: pos.x + fwdX * dist + rightX * side,
      y: Math.max(0.7, camY),
      z: pos.z + fwdZ * dist + rightZ * side,
    },
    target: {
      x: pos.x,
      y: eyeY,
      z: pos.z,
    },
    dur: CAMERA_EASE_DUR,
  };
}

export class AttentionController {
  constructor({ mode = DEFAULT_FRAMING_MODE } = {}) {
    this.mode = normalizeFramingMode(mode);
    this.active = null; // only populated during an open 1:1 visitor chat
    this.cooldowns = new Map(); // in-memory only; never persisted to localStorage
  }

  getMode() {
    return this.mode;
  }

  getSteppedAway(agentId, now = Date.now()) {
    if (!agentId) return null;
    const entry = this.cooldowns.get(agentId);
    if (!entry) return null;
    if (now >= entry.cooldownUntil) {
      this.cooldowns.delete(agentId);
      return null;
    }
    return { ...entry, remainingMs: Math.max(0, entry.cooldownUntil - now) };
  }

  setMode(nextMode, ctx = {}) {
    const mode = normalizeFramingMode(nextMode);
    if (mode === this.mode) return { mode, changed: false };
    this.mode = mode;
    if (!this.active) return { mode, changed: true };

    const agent = this.active.agent;
    if (mode === 'off') {
      const prior = this.active.priorView;
      const wasInset = this.active.mode === 'inset';
      agent?.releaseFromChat?.();
      this.active = null;
      return { mode, changed: true, released: true, restoreView: prior, closeInset: wasInset, dur: CAMERA_EASE_DUR };
    }
    // Switching between 'frame' and 'inset' while chat is open: re-evaluate cleanly without losing priorView.
    const priorView = this.active.priorView;
    const res = this.openChat(agent, { ...ctx, priorView });
    return { mode, changed: true, ...res };
  }

  openChat(agent, ctx = {}) {
    const now = ctx.now ?? Date.now();
    const hour = ctx.hour ?? 12;
    const routineCfg = ctx.routineCfg || DEFAULT_ROUTINE;
    const state = ctx.state || null;
    const priorView = ctx.priorView || this.active?.priorView || null;

    // Release any different resident previously attending.
    if (this.active && this.active.agent !== agent) {
      this.active.agent?.releaseFromChat?.();
      this.active = null;
    }

    if (!agent) return { action: 'none', framed: false, inset: false, attending: false, interiorFramed: false };

    // Visitor chose framing off: legacy behavior, no camera movement, walking-off returns.
    if (this.mode === 'off') {
      agent.releaseFromChat?.();
      this.active = null;
      return { action: 'off', framed: false, inset: false, attending: false, interiorFramed: false };
    }

    // Resident recently stepped away — cooldown respected; visitor cannot pin or summon back.
    const cooling = this.getSteppedAway(agent.data?.id, now);
    if (cooling) {
      this.active = null;
      return {
        action: 'stepped-away',
        framed: false,
        inset: false,
        attending: false,
        interiorFramed: false,
        steppedAway: cooling,
      };
    }

    // Resident agency check on open: if energy is already too low, decline gracefully.
    if (state && Number.isFinite(state.energy) && state.energy < ENERGY_LEAVE_THRESHOLD) {
      return this._stepAway(agent, 'need to recharge — back later', { now, priorView: null });
    }

    // Respect private spaces: studio during quiet hours or door-closed state.
    if (isPrivateStudio(agent, { hour, routineCfg, state })) {
      const quiet = isQuietHour(hour, routineCfg);
      const willingToStepOut = !quiet
        && (!state || ((state.energy ?? 1) >= 0.4 && (state.sociability ?? 0.5) >= 0.4))
        && typeof ctx.moveToThreshold === 'function';

      if (willingToStepOut && ctx.moveToThreshold(agent)) {
        const frameGoal = computeConversationFrame(agent);
        agent.pauseForChat?.(frameGoal.pos, '— stepped out to talk');
        this.active = {
          agent,
          mode: this.mode,
          privacyMode: 'threshold-common',
          privacyNote: `${agent.data?.name || 'Resident'} stepped out of their closed studio to talk in the common area.`,
          priorView,
          frameGoal,
          startedAt: now,
        };
        return {
          action: this.mode,
          framed: this.mode === 'frame',
          inset: this.mode === 'inset',
          attending: true,
          interiorFramed: false,
          privacyMode: 'threshold-common',
          privacyNote: this.active.privacyNote,
          frameGoal,
          dur: CAMERA_EASE_DUR,
        };
      }

      const reason = quiet ? 'quiet hours in studio' : 'studio door is closed';
      const privacyNote = `${agent.data?.name || 'Resident'} is in their studio (${reason}) — text-only at the threshold. Private space respected; no interior camera framing.`;
      this.active = {
        agent,
        mode: 'threshold-text-only',
        privacyMode: 'threshold-text-only',
        privacyNote,
        priorView: null, // camera did not move inside, so nothing to restore
        frameGoal: null,
        startedAt: now,
      };
      return {
        action: 'threshold-text-only',
        framed: false,
        inset: false,
        attending: false,
        interiorFramed: false,
        privacyMode: 'threshold-text-only',
        privacyNote,
      };
    }

    // Standard mutual-attention 1:1 conversation framing.
    const frameGoal = computeConversationFrame(agent);
    agent.pauseForChat?.(frameGoal.pos, '— listening');
    this.active = {
      agent,
      mode: this.mode,
      privacyMode: 'open',
      privacyNote: '',
      priorView,
      frameGoal,
      startedAt: now,
    };
    return {
      action: this.mode,
      framed: this.mode === 'frame',
      inset: this.mode === 'inset',
      attending: true,
      interiorFramed: false,
      privacyMode: 'open',
      privacyNote: '',
      frameGoal,
      dur: CAMERA_EASE_DUR,
    };
  }

  evaluateAgency(ctx = {}) {
    if (!this.active || !this.active.agent) return { left: false };
    const { agent } = this.active;
    const now = ctx.now ?? Date.now();
    const hour = ctx.hour ?? 12;
    const routineCfg = ctx.routineCfg || DEFAULT_ROUTINE;
    const state = ctx.state || null;
    const priorityEvent = ctx.priorityEvent || null;

    let reason = null;
    if (state && Number.isFinite(state.energy) && state.energy < ENERGY_LEAVE_THRESHOLD) {
      reason = 'need to recharge — back later';
    } else if (this.active.privacyMode === 'open' && isQuietHour(hour, routineCfg)) {
      reason = 'quiet hours began — stepping away to rest';
    } else if (priorityEvent) {
      reason = typeof priorityEvent === 'string' ? priorityEvent : (priorityEvent.reason || 'a house priority needs me — back later');
    }

    if (!reason) return { left: false };
    return this._stepAway(agent, reason, { now, priorView: this.active.mode === 'frame' ? this.active.priorView : null, wasInset: this.active.mode === 'inset' });
  }

  _stepAway(agent, reason, { now = Date.now(), priorView = null, wasInset = false } = {}) {
    const id = agent?.data?.id;
    const name = agent?.data?.name || 'Resident';
    agent?.releaseFromChat?.(reason);
    const info = {
      agentId: id,
      name,
      reason,
      at: now,
      cooldownUntil: now + RECHAT_COOLDOWN_MS,
    };
    if (id) this.cooldowns.set(id, info);
    this.active = null;
    return {
      left: true,
      action: 'stepped-away',
      agent,
      steppedAway: info,
      reason,
      framed: false,
      inset: false,
      attending: false,
      interiorFramed: false,
      restoreView: priorView,
      closeInset: wasInset,
      dur: CAMERA_EASE_DUR,
    };
  }

  closeChat() {
    if (!this.active) return { released: false, restoreView: null, closeInset: false };
    const { agent, mode, priorView } = this.active;
    agent?.releaseFromChat?.();
    this.active = null;
    return {
      released: true,
      agent,
      restoreView: mode === 'frame' ? priorView : null,
      closeInset: mode === 'inset',
      dur: CAMERA_EASE_DUR,
    };
  }
}
