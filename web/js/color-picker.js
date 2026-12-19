/**
 * Shared 4x4 Morandi Color Picker Popover (Tasks + Ledger)
 * Provides curated swatches plus HEX input and built-in 2D HSV color picker.
 */

export const MORANDI_PALETTE = [
  { name: '番茄陶紅', hex: '#d0634f' },
  { name: '乾燥玫瑰', hex: '#c67b88' },
  { name: '暖杏陶橘', hex: '#d48b62' },
  { name: '焦糖芥黃', hex: '#cfa055' },
  { name: '橄欖苔綠', hex: '#93a369' },
  { name: '鼠尾草綠', hex: '#6e9e83' },
  { name: '青瓷霧綠', hex: '#5e9e9a' },
  { name: '霧海湖青', hex: '#5e8ea3' },
  { name: '霧霾靜藍', hex: '#6685b2' },
  { name: '丹寧靛藍', hex: '#5d6e96' },
  { name: '煙燻紫丁', hex: '#8e7ba8' },
  { name: '梅子霧紫', hex: '#a67594' },
  { name: '焦糖可可', hex: '#9c7a63' },
  { name: '燕麥奶茶', hex: '#b89b7a' },
  { name: '藍調岩灰', hex: '#7c8798' },
  { name: '暖炭石磨', hex: '#6e6a67' }
];

export function normalizeHexColor(raw, fallback = '#6e9e83') {
  const s = String(raw || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  if (/^[0-9a-f]{3}$/.test(s)) {
    return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
  }
  return fallback;
}

function hexToHsv(hex) {
  const n = normalizeHexColor(hex, '#6e9e83');
  const r = parseInt(n.slice(1, 3), 16) / 255;
  const g = parseInt(n.slice(3, 5), 16) / 255;
  const b = parseInt(n.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h, s, v };
}

function hsvToHex(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) {
    r1 = c; g1 = x;
  } else if (hh < 120) {
    r1 = x; g1 = c;
  } else if (hh < 180) {
    g1 = c; b1 = x;
  } else if (hh < 240) {
    g1 = x; b1 = c;
  } else if (hh < 300) {
    r1 = x; b1 = c;
  } else {
    r1 = c; b1 = x;
  }
  const toHex = (val) => Math.round((val + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

let activeBackdrop = null;
let activePopover = null;
let activeKeyHandler = null;
let activeResizeHandler = null;

export function closeColorPickerPopover() {
  if (activeKeyHandler) {
    document.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
  if (activeResizeHandler) {
    window.removeEventListener('resize', activeResizeHandler);
    activeResizeHandler = null;
  }
  if (activeBackdrop && activeBackdrop.parentNode) {
    activeBackdrop.parentNode.removeChild(activeBackdrop);
  }
  if (activePopover && activePopover.parentNode) {
    activePopover.parentNode.removeChild(activePopover);
  }
  activeBackdrop = null;
  activePopover = null;
}

export function openColorPickerPopover({ anchorEl, value, theme = 'tasks', onSelect } = {}) {
  if (!anchorEl) return;
  closeColorPickerPopover();

  const currentHex = normalizeHexColor(value, theme === 'ledger' ? '#6685b2' : '#6e9e83');
  let draftHex = currentHex;
  const hsv = hexToHsv(currentHex);
  const matchedSwatch = MORANDI_PALETTE.find((c) => c.hex === currentHex);

  const backdrop = document.createElement('div');
  backdrop.className = 'color-picker-backdrop';
  backdrop.addEventListener('click', (e) => {
    e.stopPropagation();
    closeColorPickerPopover();
  });

  const popover = document.createElement('div');
  popover.className = `color-picker-popover${theme === 'ledger' ? ' is-ledger-theme' : ''}`;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', '選擇分類顏色');

  const dotsHtml = MORANDI_PALETTE.map((c) => {
    const isActive = c.hex === currentHex;
    return `<button type="button" class="cp-dot-btn${isActive ? ' active' : ''}" data-hex="${c.hex}" style="background:${c.hex};" title="${c.name} ${c.hex.toUpperCase()}" aria-label="${c.name} ${c.hex.toUpperCase()}"></button>`;
  }).join('');

  popover.innerHTML = `
    <div class="cp-header">
      <span class="cp-title">選擇分類顏色</span>
      <span class="cp-active-label">${matchedSwatch ? matchedSwatch.name : currentHex.toUpperCase()}</span>
      <button type="button" class="cp-close-btn" aria-label="關閉選色視窗" title="關閉">✕</button>
    </div>
    <div class="cp-grid">${dotsHtml}</div>
    <div class="cp-hsv-panel hidden" aria-label="自訂色盤">
      <div class="cp-sv-box" role="slider" aria-label="飽和度與明度">
        <span class="cp-sv-thumb" aria-hidden="true"></span>
      </div>
      <div class="cp-hue-bar" role="slider" aria-label="色相">
        <span class="cp-hue-thumb" aria-hidden="true"></span>
      </div>
    </div>
    <div class="cp-footer">
      <span class="cp-preview-dot" style="background:${currentHex};"></span>
      <input type="text" class="cp-hex-input" value="${currentHex.toUpperCase()}" maxlength="7" spellcheck="false" autocomplete="off" aria-label="HEX 色碼">
      <button type="button" class="cp-apply-btn">套用</button>
      <button type="button" class="cp-custom-btn" aria-expanded="false" title="展開自訂 2D 色盤">自訂</button>
    </div>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(popover);
  activeBackdrop = backdrop;
  activePopover = popover;

  const hexInput = popover.querySelector('.cp-hex-input');
  const previewDot = popover.querySelector('.cp-preview-dot');
  const activeLabel = popover.querySelector('.cp-active-label');
  const applyBtn = popover.querySelector('.cp-apply-btn');
  const customBtn = popover.querySelector('.cp-custom-btn');
  const hsvPanel = popover.querySelector('.cp-hsv-panel');
  const svBox = popover.querySelector('.cp-sv-box');
  const svThumb = popover.querySelector('.cp-sv-thumb');
  const hueBar = popover.querySelector('.cp-hue-bar');
  const hueThumb = popover.querySelector('.cp-hue-thumb');
  const dotBtns = popover.querySelectorAll('.cp-dot-btn');

  const commit = (hex) => {
    const normalized = normalizeHexColor(hex, draftHex);
    closeColorPickerPopover();
    if (typeof onSelect === 'function') {
      onSelect(normalized);
    }
  };

  const syncDraftUI = ({ updateHexInput = true } = {}) => {
    if (previewDot) previewDot.style.background = draftHex;
    if (updateHexInput && hexInput) {
      hexInput.value = draftHex.toUpperCase();
    }
    if (activeLabel) {
      const sw = MORANDI_PALETTE.find((c) => c.hex === draftHex);
      activeLabel.textContent = sw ? sw.name : draftHex.toUpperCase();
    }
    dotBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hex === draftHex);
    });
    if (svBox) {
      svBox.style.backgroundColor = hsvToHex(hsv.h, 1, 1);
    }
    if (svThumb) {
      svThumb.style.left = `${(hsv.s * 100).toFixed(2)}%`;
      svThumb.style.top = `${((1 - hsv.v) * 100).toFixed(2)}%`;
      svThumb.style.backgroundColor = draftHex;
    }
    if (hueThumb) {
      hueThumb.style.left = `${((hsv.h / 360) * 100).toFixed(2)}%`;
      hueThumb.style.backgroundColor = hsvToHex(hsv.h, 1, 1);
    }
  };

  // Position within viewport bounds
  const positionPopover = () => {
    if (!activePopover || !anchorEl.isConnected) {
      closeColorPickerPopover();
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const popW = popRect.width || 248;
    const popH = popRect.height || 236;
    const margin = 10;

    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = window.innerWidth - popW - margin;
    }
    left = Math.max(margin, left);

    let top = rect.bottom + 8;
    if (top + popH > window.innerHeight - margin) {
      const aboveTop = rect.top - popH - 8;
      top = aboveTop >= margin ? aboveTop : Math.max(margin, window.innerHeight - popH - margin);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  };
  syncDraftUI();
  positionPopover();

  popover.querySelector('.cp-close-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeColorPickerPopover();
  });

  dotBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      commit(btn.dataset.hex);
    });
  });

  customBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = hsvPanel.classList.contains('hidden');
    hsvPanel.classList.toggle('hidden', !willOpen);
    customBtn.classList.toggle('active', willOpen);
    customBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    syncDraftUI();
    positionPopover();
  });

  const bindPointerDrag = (el, onPoint) => {
    if (!el) return;
    let dragging = false;
    const handleEvent = (e) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const rx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const ry = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      onPoint(rx, ry);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      handleEvent(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      e.preventDefault();
      e.stopPropagation();
      handleEvent(e);
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      e.stopPropagation();
      try {
        if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
      } catch {}
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  };

  bindPointerDrag(svBox, (rx, ry) => {
    hsv.s = rx;
    hsv.v = 1 - ry;
    draftHex = hsvToHex(hsv.h, hsv.s, hsv.v);
    syncDraftUI();
  });

  bindPointerDrag(hueBar, (rx) => {
    hsv.h = rx * 360;
    draftHex = hsvToHex(hsv.h, hsv.s, hsv.v);
    syncDraftUI();
  });

  hexInput?.addEventListener('input', () => {
    const valid = normalizeHexColor(hexInput.value, '');
    if (valid) {
      draftHex = valid;
      const nextHsv = hexToHsv(valid);
      if (nextHsv.s > 0 && nextHsv.v > 0) hsv.h = nextHsv.h;
      hsv.s = nextHsv.s;
      hsv.v = nextHsv.v;
      syncDraftUI({ updateHexInput: false });
    }
  });

  hexInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const valid = normalizeHexColor(hexInput.value, '');
      commit(valid || draftHex);
    }
  });

  applyBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const valid = normalizeHexColor(hexInput?.value, '');
    commit(valid || draftHex);
  });

  activeKeyHandler = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeColorPickerPopover();
    }
  };
  document.addEventListener('keydown', activeKeyHandler);

  activeResizeHandler = () => positionPopover();
  window.addEventListener('resize', activeResizeHandler);
}
