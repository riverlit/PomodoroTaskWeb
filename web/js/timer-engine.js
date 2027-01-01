/**
 * PomodoroTaskWeb — Drift-Free Offline Timer Engine
 * Persists endAtMs in localStorage ('ptw_timer_state') so background sleep,
 * screen lock, or page reloads settle accurately with zero drift.
 */

import * as db from './storage-idb.js';
import { playSoundSlot, unlockAudio } from './sound.js';
import {
  acquireWakeLock,
  releaseWakeLock,
  sendWebNotification,
  vibrateComplete,
  triggerExternalTimerHelpers
} from './mobile-bridge.js';

const TIMER_STORAGE_KEY = 'ptw_timer_state';

function phaseDurationSeconds(phase, settings, customWorkMinutes = null) {
  let mins;
  if (phase === 'work') {
    mins = Math.max(1, Math.min(180, Number(customWorkMinutes || settings.workMinutes) || 25));
  } else if (phase === 'shortBreak') {
    mins = Math.max(1, Math.min(60, Number(settings.shortBreakMinutes) || 5));
  } else {
    mins = Math.max(1, Math.min(120, Number(settings.longBreakMinutes) || 15));
  }
  return mins * 60;
}

export class TimerEngine {
  constructor({ onSnapshot, onTasksUpdated, onToast }) {
    this.onSnapshot = onSnapshot || (() => {});
    this.onTasksUpdated = onTasksUpdated || (() => {});
    this.onToast = onToast || (() => {});

    this.settings = { ...db.DEFAULT_SETTINGS };
    this.tickHandle = null;
    this.settling = false;

    this.state = {
      phase: 'work', // 'work' | 'shortBreak' | 'longBreak'
      status: 'idle', // 'idle' | 'running' | 'paused'
      totalSeconds: 1500,
      remainingSeconds: 1500,
      endAtMs: null,
      startedAtMs: null,
      phaseStartedAt: null,
      completedCyclesInRound: 0,
      activeTaskId: null,
      activeTaskTitle: null,
      activeTaskCompletedPomodoros: 0,
      activeTaskEstimatedPomodoros: null,
      activeTaskWorkMinutes: null,
      allowAutoStartNextWork: false,
      lastWorkTaskId: null,
      lastWorkSessionId: null,
      lastWorkSessionTitle: null,
      lastWorkSessionQuality: null,
      pendingSwitchFromTaskId: null,
      pendingSwitchScheduledDate: null
    };
  }

  async init(settings) {
    this.settings = settings;
    this._restoreState();

    // Refresh active task metadata from IndexedDB in case it changed
    if (this.state.activeTaskId !== null) {
      const t = await db.getTask(this.state.activeTaskId);
      if (t) {
        this._syncActiveTaskMeta(t);
      } else {
        this._syncActiveTaskMeta(null);
      }
    }

    if (this.state.status === 'idle') {
      const dur = this._currentPhaseDuration();
      this.state.totalSeconds = dur;
      this.state.remainingSeconds = dur;
    }

    // Check if an offline timer finished while the app was closed
    await this.reconcileClock(true);
    this._startTicker();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.reconcileClock(false);
        if (this.state.status === 'running') {
          acquireWakeLock(this.settings);
        }
      }
    });
    window.addEventListener('focus', () => {
      this.reconcileClock(false);
    });

    this._emitSnapshot();
  }

  _currentPhaseDuration() {
    return phaseDurationSeconds(this.state.phase, this.settings, this.state.activeTaskWorkMinutes);
  }

  _persistState() {
    try {
      localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(this.state));
    } catch (_) {}
  }

  _restoreState() {
    try {
      const raw = localStorage.getItem(TIMER_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      this.state = { ...this.state, ...saved };
      if (!['work', 'shortBreak', 'longBreak'].includes(this.state.phase)) {
        this.state.phase = 'work';
      }
      if (!['idle', 'running', 'paused'].includes(this.state.status)) {
        this.state.status = 'idle';
      }
    } catch (_) {}
  }

  _syncActiveTaskMeta(task) {
    if (task) {
      this.state.activeTaskId = task.id;
      this.state.activeTaskTitle = task.title;
      this.state.activeTaskCompletedPomodoros = task.completedPomodoros || 0;
      this.state.activeTaskEstimatedPomodoros = task.estimatedPomodoros ?? null;
      this.state.activeTaskWorkMinutes = (task.workMinutes && task.workMinutes > 0)
        ? Math.max(1, Math.min(180, Math.round(task.workMinutes)))
        : null;
    } else {
      this.state.activeTaskId = null;
      this.state.activeTaskTitle = null;
      this.state.activeTaskCompletedPomodoros = 0;
      this.state.activeTaskEstimatedPomodoros = null;
      this.state.activeTaskWorkMinutes = null;
    }
  }

  getSnapshot() {
    return {
      phase: this.state.phase,
      status: this.state.status,
      totalSeconds: this.state.totalSeconds,
      remainingSeconds: this.state.remainingSeconds,
      completedCyclesInRound: this.state.completedCyclesInRound,
      activeTaskId: this.state.activeTaskId,
      activeTaskTitle: this.state.activeTaskTitle,
      activeTaskCompletedPomodoros: this.state.activeTaskCompletedPomodoros,
      activeTaskEstimatedPomodoros: this.state.activeTaskEstimatedPomodoros,
      lastWorkSessionId: this.state.lastWorkSessionId,
      lastWorkSessionTitle: this.state.lastWorkSessionTitle,
      lastWorkSessionQuality: this.state.lastWorkSessionQuality
    };
  }

  _emitSnapshot() {
    this._persistState();
    const snap = this.getSnapshot();
    this._updateDocumentTitle(snap);
    this.onSnapshot(snap);
  }

  _updateDocumentTitle(snap) {
    if (snap.status === 'running' || snap.status === 'paused') {
      const mm = String(Math.floor(snap.remainingSeconds / 60)).padStart(2, '0');
      const ss = String(snap.remainingSeconds % 60).padStart(2, '0');
      const icon = snap.phase === 'work' ? '🍅' : '☕';
      const pauseMark = snap.status === 'paused' ? '⏸ ' : '';
      document.title = `${pauseMark}${icon} ${mm}:${ss} — 番本活力`;
    } else {
      document.title = '番本活力';
    }
  }

  _startTicker() {
    if (this.tickHandle) clearInterval(this.tickHandle);
    this.tickHandle = setInterval(() => {
      if (this.state.status === 'running') {
        this.reconcileClock(false);
      }
    }, 250);
  }

  async reconcileClock(isStartup = false) {
    if (this.settling) return;
    if (this.state.status !== 'running' || !this.state.endAtMs) return;

    const now = Date.now();
    const newRem = Math.max(0, Math.ceil((this.state.endAtMs - now) / 1000));

    if (newRem <= 0) {
      this.settling = true;
      try {
        const finishedAtMs = this.state.endAtMs;
        await this._completeCurrentPhase(finishedAtMs, isStartup);
      } finally {
        this.settling = false;
      }
    } else if (newRem !== this.state.remainingSeconds) {
      this.state.remainingSeconds = newRem;
      this._emitSnapshot();
    }
  }

  // ---------- User Actions ----------

  async toggle() {
    unlockAudio();
    if (this.state.status === 'running') {
      // Pause
      const now = Date.now();
      if (this.state.endAtMs) {
        this.state.remainingSeconds = Math.max(0, Math.ceil((this.state.endAtMs - now) / 1000));
      }
      this.state.status = 'paused';
      this.state.endAtMs = null;
      await releaseWakeLock();
      this._emitSnapshot();
      return this.getSnapshot();
    }

    if (this.state.status === 'paused') {
      // Resume
      const now = Date.now();
      this.state.status = 'running';
      this.state.endAtMs = now + this.state.remainingSeconds * 1000;
      await acquireWakeLock(this.settings);
      this._emitSnapshot();
      return this.getSnapshot();
    }

    // Idle -> fresh start
    let wasFreeFocus = false;
    let createdAutoTask = false;
    if (this.state.phase === 'work') {
      this.state.lastWorkTaskId = null;
      this.state.lastWorkSessionId = null;
      this.state.lastWorkSessionTitle = null;
      this.state.lastWorkSessionQuality = null;

      if (this.state.activeTaskId === null) {
        wasFreeFocus = true;
        const today = db.logicalTodayStr(this.settings.dayStartHour);
        const autoTask = await db.createTask({
          title: '無設定任務',
          notes: '',
          categoryId: null,
          scheduleType: 'day',
          scheduledDate: today,
          estimatedPomodoros: 1
        });
        this._syncActiveTaskMeta(autoTask);
        createdAutoTask = true;
      }
    }

    const dur = this._currentPhaseDuration();
    const now = Date.now();
    this.state.totalSeconds = dur;
    this.state.remainingSeconds = dur;
    this.state.startedAtMs = now;
    this.state.endAtMs = now + dur * 1000;
    this.state.phaseStartedAt = db.formatDateTime(new Date(now));
    this.state.status = 'running';

    await acquireWakeLock(this.settings);
    this._emitSnapshot();
    if (createdAutoTask) this.onTasksUpdated();

    if (this.state.phase === 'work') {
      playSoundSlot(this.settings, 'workStart');
    }
    const notifyBody = this.state.phase === 'work'
      ? (wasFreeFocus || !this.state.activeTaskTitle ? '上工啦' : `任務開始：${this.state.activeTaskTitle}`)
      : '休息啦';
    sendWebNotification('番本活力', notifyBody, this.settings);

    triggerExternalTimerHelpers(this.settings, {
      phase: this.state.phase,
      durationSeconds: dur,
      taskTitle: this.state.activeTaskTitle
    });

    return this.getSnapshot();
  }

  async reset() {
    const dur = this._currentPhaseDuration();
    this.state.status = 'idle';
    this.state.totalSeconds = dur;
    this.state.remainingSeconds = dur;
    this.state.endAtMs = null;
    this.state.startedAtMs = null;
    this.state.phaseStartedAt = null;
    this.state.allowAutoStartNextWork = false;
    await releaseWakeLock();
    this._emitSnapshot();
    return this.getSnapshot();
  }

  async _applyPendingNextTaskSwitch() {
    if (this.state.pendingSwitchFromTaskId === null || this.state.pendingSwitchFromTaskId === undefined) {
      return null;
    }
    const fromId = this.state.pendingSwitchFromTaskId;
    const schedDate = this.state.pendingSwitchScheduledDate || null;
    this.state.pendingSwitchFromTaskId = null;
    this.state.pendingSwitchScheduledDate = null;

    const nextTask = await db.findNextIncompleteTask(
      fromId,
      schedDate,
      this.settings.dayStartHour
    );
    if (nextTask) {
      this._syncActiveTaskMeta(nextTask);
      return nextTask.title;
    }
    this._syncActiveTaskMeta(null);
    return null;
  }

  async switchPhase(phase) {
    if (!['work', 'shortBreak', 'longBreak'].includes(phase)) return this.getSnapshot();
    if (phase === 'work') {
      await this._applyPendingNextTaskSwitch();
    }
    this.state.phase = phase;
    return this.reset();
  }

  async skip() {
    let next;
    if (this.state.phase === 'work') {
      if (
        this.settings.longBreakEnabled &&
        this.settings.longBreakInterval > 0 &&
        this.state.completedCyclesInRound + 1 >= this.settings.longBreakInterval
      ) {
        next = 'longBreak';
      } else {
        next = 'shortBreak';
      }
    } else {
      if (this.state.phase === 'longBreak') {
        this.state.completedCyclesInRound = 0;
      }
      next = 'work';
    }
    return this.switchPhase(next);
  }

  async finishEarly() {
    if (this.state.phase !== 'work' || this.state.status === 'idle') {
      throw new Error('目前不在專注計時中，無法結算');
    }
    const now = Date.now();
    const currentRem = (this.state.status === 'running' && this.state.endAtMs)
      ? Math.max(0, Math.ceil((this.state.endAtMs - now) / 1000))
      : this.state.remainingSeconds;
    const elapsed = Math.max(0, this.state.totalSeconds - currentRem);
    if (elapsed < 60) {
      throw new Error('專注時間未滿 1 分鐘，不需結算');
    }

    const endedAt = db.formatDateTime(new Date(now));
    const startedAt = this.state.phaseStartedAt || db.formatDateTime(new Date(now - elapsed * 1000));
    const tid = this.state.activeTaskId;

    await this.reset();
    await db.recordCompletedSession(tid, 'work_partial', elapsed, startedAt, endedAt);
    this.onTasksUpdated();
    return Math.floor((elapsed + 30) / 60);
  }

  async selectTask(taskId, autoStart = false) {
    unlockAudio();
    this.state.pendingSwitchFromTaskId = null;
    this.state.pendingSwitchScheduledDate = null;
    const task = taskId !== null && taskId !== undefined ? await db.getTask(taskId) : null;
    if (task && task.estimatedPomodoros === 0) {
      throw new Error('預估番茄數為 0 的純待辦任務不可啟動番茄鐘');
    }

    const prevTaskId = this.state.activeTaskId;
    this._syncActiveTaskMeta(task);
    if (prevTaskId !== this.state.activeTaskId) {
      this.state.allowAutoStartNextWork = false;
    }

    if (this.state.status === 'idle') {
      const dur = this._currentPhaseDuration();
      this.state.totalSeconds = dur;
      this.state.remainingSeconds = dur;
    }

    if (autoStart) {
      if (this.state.phase !== 'work') {
        await this.switchPhase('work');
      }
      if (this.state.status !== 'running') {
        return this.toggle();
      }
    }

    this._emitSnapshot();
    return this.getSnapshot();
  }

  // ---------- Phase Completion (including Offline Settlement) ----------

  async _completeCurrentPhase(finishedAtMs, isStartup) {
    const finishedPhase = this.state.phase;
    const endedAt = db.formatDateTime(new Date(finishedAtMs || Date.now()));
    const startedAt = this.state.phaseStartedAt || endedAt;
    const durationSeconds = this.state.totalSeconds;
    const activeTaskId = this.state.activeTaskId;

    let finishedTaskTitle = this.state.activeTaskTitle;
    let newCompletedPomodoros = this.state.activeTaskCompletedPomodoros;
    let taskAutoCompleted = false;
    let spawnedNextTask = null;
    let allSubtasksCompletedParentTitle = null;
    let switchedToTaskTitle = null;
    let canContinueSameTask = false;

    const sessionTaskId = finishedPhase === 'work'
      ? activeTaskId
      : (this.state.lastWorkTaskId ?? activeTaskId);

    const { updatedTask, sessionId } = await db.recordCompletedSession(
      sessionTaskId,
      finishedPhase,
      durationSeconds,
      startedAt,
      endedAt
    );

    if (finishedPhase === 'work') {
      if (updatedTask) {
        finishedTaskTitle = updatedTask.title;
        newCompletedPomodoros = updatedTask.completedPomodoros || 0;

        const isAutoFreeTask = updatedTask.title === '無設定任務' && updatedTask.categoryId === null;
        const reachedTarget = !updatedTask.isCompleted && (
          isAutoFreeTask ||
          (this.settings.autoCompleteTaskOnTarget &&
            updatedTask.estimatedPomodoros != null &&
            updatedTask.estimatedPomodoros > 0 &&
            updatedTask.completedPomodoros >= updatedTask.estimatedPomodoros)
        );

        if (reachedTarget) {
          const completedTask = await db.markTaskCompleted(updatedTask.id, endedAt);
          if (completedTask?._blockedByIncompleteChildren) {
            this.state.pendingSwitchFromTaskId = null;
            this.state.pendingSwitchScheduledDate = null;
            this._syncActiveTaskMeta(updatedTask);
          } else {
            spawnedNextTask = completedTask?._spawnedTask || null;
            allSubtasksCompletedParentTitle = completedTask?._allSubtasksCompletedParentTitle || null;
            taskAutoCompleted = true;
            // Keep the completed task bound through its paired break so the break
            // visually & persistently belongs to this task; switch to next task when
            // returning to Work phase (break finishes or is skipped).
            this.state.pendingSwitchFromTaskId = updatedTask.id;
            this.state.pendingSwitchScheduledDate = updatedTask.scheduledDate || null;
            this._syncActiveTaskMeta(updatedTask);
          }
        } else {
          this.state.pendingSwitchFromTaskId = null;
          this.state.pendingSwitchScheduledDate = null;
          canContinueSameTask = !isAutoFreeTask &&
            !updatedTask.isCompleted &&
            updatedTask.estimatedPomodoros != null &&
            updatedTask.estimatedPomodoros > 0 &&
            updatedTask.completedPomodoros < updatedTask.estimatedPomodoros;
          this._syncActiveTaskMeta(updatedTask);
        }
      }

      this.state.lastWorkTaskId = activeTaskId;
      this.state.lastWorkSessionId = sessionId;
      this.state.lastWorkSessionTitle = finishedTaskTitle;
      this.state.lastWorkSessionQuality = null;
      this.state.allowAutoStartNextWork = canContinueSameTask;
    }

    // Determine next phase
    let nextPhase;
    if (finishedPhase === 'work') {
      this.state.completedCyclesInRound += 1;
      if (
        this.settings.longBreakEnabled &&
        this.settings.longBreakInterval > 0 &&
        this.state.completedCyclesInRound >= this.settings.longBreakInterval
      ) {
        nextPhase = 'longBreak';
      } else {
        nextPhase = 'shortBreak';
      }
    } else if (finishedPhase === 'shortBreak') {
      nextPhase = 'work';
      switchedToTaskTitle = await this._applyPendingNextTaskSwitch();
    } else {
      this.state.completedCyclesInRound = 0;
      nextPhase = 'work';
      switchedToTaskTitle = await this._applyPendingNextTaskSwitch();
    }

    this.state.phase = nextPhase;
    const nextDur = this._currentPhaseDuration();
    this.state.totalSeconds = nextDur;
    this.state.remainingSeconds = nextDur;

    // If settled after returning from background/startup, avoid surprise auto-start if long overdue
    const overdueSecs = Math.max(0, (Date.now() - (finishedAtMs || Date.now())) / 1000);
    const allowAuto = !isStartup && overdueSecs < 120;

    let shouldAutoStart = false;
    if (allowAuto) {
      if (nextPhase === 'shortBreak' || nextPhase === 'longBreak') {
        shouldAutoStart = Boolean(this.settings.autoStartBreak);
      } else {
        shouldAutoStart = Boolean(
          this.settings.autoStartWork &&
          this.state.allowAutoStartNextWork &&
          this.state.activeTaskId !== null
        );
        this.state.allowAutoStartNextWork = false;
      }
    } else {
      this.state.allowAutoStartNextWork = false;
    }

    if (shouldAutoStart) {
      if (nextPhase === 'work') {
        this.state.lastWorkTaskId = null;
        this.state.lastWorkSessionId = null;
        this.state.lastWorkSessionTitle = null;
        this.state.lastWorkSessionQuality = null;
      }
      const now = Date.now();
      this.state.status = 'running';
      this.state.startedAtMs = now;
      this.state.endAtMs = now + nextDur * 1000;
      this.state.phaseStartedAt = db.formatDateTime(new Date(now));
    } else {
      this.state.status = 'idle';
      this.state.startedAtMs = null;
      this.state.endAtMs = null;
      this.state.phaseStartedAt = null;
      await releaseWakeLock();
    }

    this._emitSnapshot();
    this.onTasksUpdated();

    // Sound, vibration, notification & toast
    playSoundSlot(this.settings, finishedPhase === 'work' ? 'workEnd' : 'breakEnd');
    vibrateComplete(this.settings);

    let title;
    let body;
    if (finishedPhase === 'work') {
      const nextLabel = nextPhase === 'longBreak'
        ? `長休息 ${this.settings.longBreakMinutes} 分鐘`
        : `休息 ${this.settings.shortBreakMinutes} 分鐘`;
      if (finishedTaskTitle) {
        if (taskAutoCompleted) {
          const nextTaskHint = spawnedNextTask?.scheduledDate
            ? `（已自動建立下次任務 ${spawnedNextTask.scheduledDate}）`
            : (spawnedNextTask ? '（已自動建立下次任務）' : '');
          const parentDoneHint = allSubtasksCompletedParentTitle
            ? `（「${allSubtasksCompletedParentTitle}」子任務已全數完成）`
            : '';
          body = switchedToTaskTitle
            ? `「${finishedTaskTitle}」已完成目標並自動打勾！${nextTaskHint}${parentDoneHint}下一輪將切換至「${switchedToTaskTitle}」，先${nextLabel}吧！`
            : `「${finishedTaskTitle}」已完成目標並自動打勾！${nextTaskHint}${parentDoneHint}先${nextLabel}吧！`;
        } else {
          body = `「${finishedTaskTitle}」已完成第 ${newCompletedPomodoros} 顆番茄，${nextLabel}吧！`;
        }
      } else {
        body = `專注時段完成，${nextLabel}吧！`;
      }
      title = '專注完成 🍅';
    } else {
      body = shouldAutoStart
        ? '休息結束，已自動開始下一輪專注！'
        : '休息結束，準備好開始下一輪專注了嗎？';
      title = '休息結束 ⏰';
    }

    sendWebNotification(title, body, this.settings);
    this.onToast(`${title} ${body}`, { duration: 5000 });
  }

  // ---------- External State Sync Hooks ----------

  applySettings(newSettings) {
    this.settings = newSettings;
    if (this.state.status === 'idle') {
      const dur = this._currentPhaseDuration();
      this.state.totalSeconds = dur;
      this.state.remainingSeconds = dur;
      this._emitSnapshot();
    }
  }

  async syncActiveTaskAfterEdit(task) {
    if (!task || this.state.activeTaskId !== task.id) return;
    if (task.estimatedPomodoros === 0) {
      this._syncActiveTaskMeta(null);
      await this.reset();
    } else {
      this._syncActiveTaskMeta(task);
      if (this.state.status === 'idle') {
        const dur = this._currentPhaseDuration();
        this.state.totalSeconds = dur;
        this.state.remainingSeconds = dur;
      }
      this._emitSnapshot();
    }
  }

  async handleTaskDeleted(taskId) {
    if (this.state.activeTaskId === taskId) {
      this._syncActiveTaskMeta(null);
      await this.reset();
    }
  }

  async handleOverwriteImport() {
    this._syncActiveTaskMeta(null);
    this.state.lastWorkTaskId = null;
    this.state.lastWorkSessionId = null;
    this.state.lastWorkSessionTitle = null;
    this.state.lastWorkSessionQuality = null;
    this.state.pendingSwitchFromTaskId = null;
    this.state.pendingSwitchScheduledDate = null;
    await this.reset();
  }

  syncLastWorkSessionQuality(sessionId, quality) {
    if (this.state.lastWorkSessionId === sessionId) {
      this.state.lastWorkSessionQuality = quality || null;
      this._emitSnapshot();
    }
  }
}
