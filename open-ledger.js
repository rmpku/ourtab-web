(() => {
  'use strict';

  const field = new URLSearchParams(location.hash.slice(1));
  const access = field.get('access');
  // Keep the link credential only in this page's memory.
  if (access !== null) history.replaceState(history.state, '', location.pathname + location.search);
  const decoder = new TextDecoder();
  const context = new TextEncoder().encode('ourtab-pages-v2');
  const members = { self: 'MR', partner: 'YF' };
  const decode = (value) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
  let key;
  let portraitUrl;
  let currentPortrait;

  async function readLedger(signal) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(access)) throw new Error('链接格式错误');
    key ??= await crypto.subtle.importKey('raw', decode(access), 'AES-GCM', false, ['decrypt']);
    const response = await fetch('ledger.enc.json', { cache: 'no-store', credentials: 'omit', signal });
    if (!response.ok) throw new Error('账本暂时不可用');
    const sealed = await response.json();
    if (sealed.version !== 2 || sealed.algorithm !== 'AES-256-GCM') throw new Error('账本格式错误');
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(sealed.iv), additionalData: context },
      key, decode(sealed.ciphertext),
    );
    const payload = JSON.parse(decoder.decode(decrypted));
    if (payload.version !== 2 || !Array.isArray(payload.transactions) || !payload.categories) {
      throw new Error('账本格式错误');
    }
    return payload;
  }

  function renderPortrait(encoded) {
    if (encoded === currentPortrait) return;
    if (portraitUrl) URL.revokeObjectURL(portraitUrl);
    const banner = document.querySelector('.intro');
    banner.querySelector('.family-hero')?.remove();
    portraitUrl = undefined;
    currentPortrait = encoded;
    if (!encoded) return;
    portraitUrl = URL.createObjectURL(new Blob([decode(encoded)], { type: 'image/webp' }));
    const image = new Image(1800, 600);
    image.alt = '';
    image.className = 'family-hero';
    image.src = portraitUrl;
    banner.prepend(image);
  }

  function preview(year, notice) {
    return { year: year || String(new Date().getFullYear()), years: [], members, categories: {}, transactions: [], notice };
  }

  window.ourtabLoadDashboard = async (year, signal) => {
    if (access === null) return preview(year, '从私有 OurTab 仓库 README 的链接打开，即可查看实际账目。');
    try {
      const payload = await readLedger(signal);
      if (signal.aborted) throw new DOMException('请求已取消', 'AbortError');
      renderPortrait(payload.portrait);
      const yearOf = (row) => row.date.slice(0, 4);
      const years = [...new Set(payload.transactions.map(yearOf))].sort().reverse();
      const activeYear = year || years[0] || String(new Date().getFullYear());
      return {
        year: activeYear, years, members, categories: payload.categories,
        transactions: payload.transactions.filter((row) => yearOf(row) === activeYear),
      };
    } catch (error) {
      if (signal.aborted) throw error;
      return preview(year, '暂未读取到家庭账目。请从私有 OurTab 仓库 README 重新打开，或刷新账目。');
    }
  };
})();
