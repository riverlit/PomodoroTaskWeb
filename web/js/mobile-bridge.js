/**
 * PomodoroTaskWeb — Mobile Bridge
 * - iOS Shortcuts native timer integration (100% offline lock-screen alarm)
 * - Screen Wake Lock API (keep screen awake on Android / desktop while running)
 * - Web Notification (via ServiceWorker when available) + Vibration API
 * - Optional custom automation URL / Deep Link (e.g. MacroDroid / HTTP Shortcuts)
 */

let wakeLockSentinel = null;

export function isIOSDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isWakeLockSupported() {
  return 'wakeLock' in navigator && typeof navigator.wakeLock?.request === 'function';
}

export async function acquireWakeLock(settings) {
  if (!settings || settings.wakeLockEnabled === false) return false;
  if (!isWakeLockSupported()) return false;
  if (document.visibilityState !== 'visible') return false;
  if (wakeLockSentinel) return true;

  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
    });
    return true;
  } catch (_) {
    wakeLockSentinel = null;
    return false;
  }
}

export async function releaseWakeLock() {
  if (!wakeLockSentinel) return;
  try {
    await wakeLockSentinel.release();
  } catch (_) {}
  wakeLockSentinel = null;
}

export async function requestNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try {
    return await Notification.requestPermission();
  } catch (_) {
    return Notification.permission;
  }
}

export async function sendWebNotification(title, body, settings) {
  if (!settings || !settings.notificationsEnabled) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const opts = {
    body,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: 'pomodoro-task-web',
    renotify: true
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, opts);
        return;
      }
    }
    new Notification(title, opts);
  } catch (_) {}
}

export function vibrateComplete(settings) {
  if (!settings || settings.vibrateEnabled === false) return;
  if (typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([220, 120, 220, 120, 320]);
    } catch (_) {}
  }
}

export function triggerExternalTimerHelpers(settings, { phase, durationSeconds, taskTitle }) {
  if (!settings) return;
  const mins = Math.max(1, Math.round((durationSeconds || 0) / 60));

  // 1. iOS Shortcut bridge (only triggers if user enabled it)
  if (settings.iosShortcutEnabled && settings.iosShortcutName) {
    const name = encodeURIComponent(settings.iosShortcutName.trim());
    const shortcutUrl = `shortcuts://run-shortcut?name=${name}&input=text&text=${encodeURIComponent(String(mins))}`;
    try {
      // Delay slightly so localStorage state flush completes cleanly before app switch
      setTimeout(() => {
        window.location.href = shortcutUrl;
      }, 120);
    } catch (_) {}
  }

  // 2. Optional Android / custom automation Webhook or Deep Link
  const rawUrl = (settings.androidWebhookUrl || '').trim();
  if (rawUrl) {
    const resolved = rawUrl
      .replace(/\{minutes\}/gi, encodeURIComponent(String(mins)))
      .replace(/\{seconds\}/gi, encodeURIComponent(String(Math.round(durationSeconds || 0))))
      .replace(/\{phase\}/gi, encodeURIComponent(String(phase || 'work')))
      .replace(/\{task\}/gi, encodeURIComponent(String(taskTitle || '')));

    if (/^https?:\/\//i.test(resolved)) {
      fetch(resolved, { mode: 'no-cors' }).catch(() => {});
    } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(resolved)) {
      try {
        setTimeout(() => {
          window.location.href = resolved;
        }, 150);
      } catch (_) {}
    }
  }
}
