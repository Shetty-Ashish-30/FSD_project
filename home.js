(() => {
  const tips = [
    ['Take short movement breaks', 'Stand up, stretch gently or take a short walk when you have been sitting for a long time. Choose activity that is appropriate for your health.'],
    ['Keep water nearby', 'Drink water regularly throughout the day. Your needs may vary with activity, weather and health.'],
    ['Build a regular sleep routine', 'Try to keep a consistent bedtime and wake-up time, including on weekends.'],
    ['Choose a variety of foods', 'Include vegetables, fruit, whole grains and protein sources in balanced meals.'],
    ['Stay up to date with checkups', 'Ask your healthcare professional which checkups and vaccinations are appropriate for you.']
  ];

  let tipIndex = Math.floor(Date.now() / 86400000) % tips.length;
  const tipTitle = document.getElementById('tipTitle');
  const tipText = document.getElementById('tipText');
  const nextTip = document.getElementById('nextTip');

  function showTip() {
    if (!tipTitle || !tipText) return;
    tipTitle.textContent = tips[tipIndex][0];
    tipText.textContent = tips[tipIndex][1];
  }

  nextTip?.addEventListener('click', () => {
    tipIndex = (tipIndex + 1) % tips.length;
    showTip();
  });
  showTip();

  const homeNotice = document.getElementById('homeNotice');
  if (homeNotice) {
    fetch('/api/announcement')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.message) {
          homeNotice.hidden = false;
          homeNotice.textContent = `Clinic notice: ${data.message}`;
        }
      })
      .catch(() => {});
  }
})();
