(() => {
  'use strict';

  const form = document.getElementById('unlock-form');
  const field = document.getElementById('unlock-key');
  const submit = form.querySelector('button');
  const status = document.getElementById('unlock-status');
  const decoder = new TextDecoder();
  const context = new TextEncoder().encode('ourtab-pages-v1');
  let key;
  let initialPayload;
  let portraitUrl;
  let currentPortrait;

  function decodeBase64(value) {
    return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
  }

  async function readLedger(decryptionKey, signal) {
    const response = await fetch('ledger.enc.json', { cache: 'no-store', signal, credentials: 'omit' });
    if (!response.ok) throw new Error('暂时无法读取账本文件，请刷新页面。');
    const sealed = await response.json();
    if (sealed.version !== 1 || sealed.algorithm !== 'AES-256-GCM') {
      throw new Error('账本文件版本无法识别。');
    }
    let bytes;
    try {
      bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decodeBase64(sealed.iv), additionalData: context },
        decryptionKey, decodeBase64(sealed.ciphertext));
    } catch {
      throw new Error('密钥不匹配，或账本文件无法验证。');
    }
    const payload = JSON.parse(decoder.decode(bytes));
    if (payload.version !== 1 || !Array.isArray(payload.transactions) || !payload.members || !payload.categories) {
      throw new Error('账本内容格式有误。');
    }
    return payload;
  }

  function renderPortrait(portrait) {
    if (portrait === currentPortrait) return;
    const banner = document.querySelector('.intro');
    banner.querySelector('.family-hero')?.remove();
    if (portraitUrl) URL.revokeObjectURL(portraitUrl);
    currentPortrait = portrait;
    portraitUrl = undefined;
    if (!portrait) return;
    const image = new Image(1800, 600);
    image.alt = '';
    image.className = 'family-hero';
    portraitUrl = URL.createObjectURL(new Blob([decodeBase64(portrait)], { type: 'image/webp' }));
    image.src = portraitUrl;
    banner.prepend(image);
  }

  window.ourtabLoadDashboard = async (year, signal) => {
    if (!key) throw new Error('请先解锁账本。');
    const payload = initialPayload ?? await readLedger(key, signal);
    initialPayload = undefined;
    renderPortrait(payload.portrait);
    const yearOf = (row) => (row.month ?? row.date).slice(0, 4);
    const years = [...new Set(payload.transactions.map(yearOf))].sort().reverse();
    const activeYear = year || years[0] || String(new Date().getFullYear());
    return {
      granularity: payload.granularity,
      members: payload.members,
      categories: payload.categories,
      years,
      year: activeYear,
      transactions: payload.transactions.filter((row) => yearOf(row) === activeYear),
    };
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = field.value.trim();
    field.value = '';
    submit.disabled = true;
    status.textContent = '';
    try {
      if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error('请粘贴完整的 43 位解锁密钥。');
      if (!window.isSecureContext || !crypto.subtle) throw new Error('请用 HTTPS 地址打开账本。');
      const imported = await crypto.subtle.importKey('raw', decodeBase64(value), 'AES-GCM', false, ['decrypt']);
      initialPayload = await readLedger(imported);
      key = imported;
      document.body.classList.remove('pages-locked');
      document.getElementById('unlock-panel').hidden = true;
      document.getElementById('lock-ledger').hidden = false;
      window.dispatchEvent(new Event('ourtab:unlocked'));
    } catch (error) {
      status.textContent = error.message || '暂时无法解锁账本。';
      field.focus();
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById('lock-ledger').addEventListener('click', () => location.reload());
  field.disabled = false;
  submit.disabled = false;
})();
