/**
 * Shared 4x4 Morandi Color Picker Popover (Tasks + Ledger)
 * Provides curated swatches plus HEX input and native custom color picker fallback.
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
    <div class="cp-footer">
      <span class="cp-preview-dot" style="background:${currentHex};"></span>
      <input type="text" class="cp-hex-input" value="${currentHex.toUpperCase()}" maxlength="7" spellcheck="false" autocomplete="off" aria-label="HEX 色碼">
      <button type="button" class="cp-apply-btn">套用</button>
      <label class="cp-custom-btn" title="開啟系統色盤自由選色">
        自訂
        <input type="color" class="cp-native-input" value="${currentHex}">
      </label>
    </div>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(popover);
  activeBackdrop = backdrop;
  activePopover = popover;

  const commit = (hex) => {
    const normalized = normalizeHexColor(hex, currentHex);
    closeColorPickerPopover();
    if (typeof onSelect === 'function') {
      onSelect(normalized);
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
  positionPopover();

  popover.querySelector('.cp-close-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeColorPickerPopover();
  });

  popover.querySelectorAll('.cp-dot-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      commit(btn.dataset.hex);
    });
  });

  const hexInput = popover.querySelector('.cp-hex-input');
  const previewDot = popover.querySelector('.cp-preview-dot');
  const activeLabel = popover.querySelector('.cp-active-label');
  const applyBtn = popover.querySelector('.cp-apply-btn');

  hexInput?.addEventListener('input', () => {
    const valid = normalizeHexColor(hexInput.value, '');
    if (valid) {
      if (previewDot) previewDot.style.background = valid;
      if (activeLabel) {
        const sw = MORANDI_PALETTE.find((c) => c.hex === valid);
        activeLabel.textContent = sw ? sw.name : valid.toUpperCase();
      }
    }
  });

  hexInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const valid = normalizeHexColor(hexInput.value, '');
      if (valid) commit(valid);
    }
  });

  applyBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const valid = normalizeHexColor(hexInput?.value, '');
    if (valid) commit(valid);
  });

  const nativeInput = popover.querySelector('.cp-native-input');
  nativeInput?.addEventListener('change', () => {
    commit(nativeInput.value);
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
