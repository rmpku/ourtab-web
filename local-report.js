(() => {
  'use strict';

  const field = document.getElementById('report-file');
  const feedback = document.getElementById('report-feedback');
  let report;
  let portraitUrl;

  function validRow(row, categories) {
    return row && Object.keys(row).length === 7 &&
      typeof row.month === 'string' && typeof row.currency === 'string' &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(row.month) && /^[A-Z]{3}$/.test(row.currency) &&
      ['self', 'partner'].includes(row.member) && ['expense', 'refund', 'income'].includes(row.type) &&
      Object.hasOwn(categories, row.category) && ((row.type === 'income') === (row.category === 'income')) &&
      Number.isSafeInteger(row.amount_units) && row.amount_units > 0 &&
      Number.isSafeInteger(row.count) && row.count > 0;
  }

  function parseReport(data) {
    if (data?.version !== 1 || data.granularity !== 'monthly' ||
        data.members?.self !== 'MR' || data.members?.partner !== 'YF' ||
        !data.categories || typeof data.categories !== 'object' || Array.isArray(data.categories) ||
        !Object.values(data.categories).every((label) => typeof label === 'string') ||
        !Array.isArray(data.transactions) || !data.transactions.every((row) => validRow(row, data.categories))) {
      throw new Error('请选择 OurTab 导出的月度汇总文件。');
    }
    const rows = [...data.transactions].sort((a, b) => b.month.localeCompare(a.month));
    return { ...data, transactions: rows };
  }

  function renderPortrait(encoded) {
    const bytes = encoded ? Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0)) : null;
    const banner = document.querySelector('.intro');
    banner.querySelector('.family-hero')?.remove();
    if (portraitUrl) URL.revokeObjectURL(portraitUrl);
    portraitUrl = undefined;
    if (!bytes) return;
    const image = new Image(1800, 600);
    image.alt = '';
    image.className = 'family-hero';
    portraitUrl = URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }));
    image.src = portraitUrl;
    banner.prepend(image);
  }

  window.ourtabLoadDashboard = (year) => {
    const years = [...new Set(report.transactions.map((row) => row.month.slice(0, 4)))];
    const activeYear = year || years[0] || String(new Date().getFullYear());
    return {
      granularity: report.granularity,
      members: report.members,
      categories: report.categories,
      years,
      year: activeYear,
      transactions: report.transactions.filter((row) => row.month.startsWith(`${activeYear}-`)),
    };
  };

  field.addEventListener('change', async () => {
    const [file] = field.files;
    if (!file) return;
    field.disabled = true;
    feedback.classList.remove('error');
    feedback.textContent = '正在读取本机报表…';
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('汇总文件超过 16 MB。');
      const next = parseReport(JSON.parse(await file.text()));
      renderPortrait(next.portrait);
      report = next;
      document.body.classList.remove('awaiting-report');
      feedback.textContent = '已读取本机汇总。可重新选择文件以更新图表。';
      window.dispatchEvent(new Event('ourtab:report-loaded'));
    } catch (error) {
      feedback.classList.add('error');
      feedback.textContent = error instanceof SyntaxError
        ? '文件无法读取。请选择 OurTab 导出的 JSON 汇总文件。'
        : error.message;
    } finally {
      field.value = '';
      field.disabled = false;
    }
  });
})();
