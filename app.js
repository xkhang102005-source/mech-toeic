/**
 * MechTOEIC PWA — Ứng dụng học từ vựng TOEIC 650 & Cơ khí / CAD / CAE (~1.928 từ)
 * Vanilla JavaScript · Offline-first · Tối ưu Safari iOS (iPhone 13)
 * Hỗ trợ phân phối từ mới tự động mỗi ngày + Spaced Repetition (SRS)
 */

const STORAGE_KEYS = {
  VOCAB: 'mech_toeic_vocab_v1',
  SRS: 'mech_toeic_srs_v1',
  META: 'mech_toeic_meta_v1'
};

const VALID_DECKS = ['TOEIC 650', 'Cơ khí & CAD', 'CAE & Mô phỏng'];
const DAILY_LIMIT_OPTIONS = [20, 30, 50, 15, 0]; // 0 = Mở khóa toàn bộ

// Dữ liệu dự phòng tối thiểu nếu người dùng mở trực tiếp file:// chưa chạy HTTP server
const FALLBACK_VOCAB = [
  {
    id: 'toeic-01',
    word: 'specification',
    ipa: '/ˌspesɪfɪˈkeɪʃn/',
    pos: 'n.',
    meaning: 'Thông số kỹ thuật, bản đặc tả',
    deck: 'TOEIC 650',
    example: "All machined parts must meet the client's exact technical specifications before shipment.",
    exampleVi: 'Tất cả các chi tiết gia công phải đáp ứng đúng thông số kỹ thuật của khách hàng trước khi xuất xưởng.'
  },
  {
    id: 'mech-01',
    word: 'dimensional tolerance',
    ipa: '/daɪˈmenʃənl ˈtɑːlərəns/',
    pos: 'n. phr.',
    meaning: 'Dung sai kích thước',
    deck: 'Cơ khí & CAD',
    example: 'In Autodesk Inventor, apply tight dimensional tolerances to mating bearing surfaces.',
    exampleVi: 'Trong Autodesk Inventor, hãy gán dung sai kích thước chặt chẽ cho các bề mặt lắp ghép ổ lăn.'
  },
  {
    id: 'cae-01',
    word: 'yield strength',
    ipa: '/jiːld streŋkθ/',
    pos: 'n. phr.',
    meaning: 'Giới hạn chảy, độ bền chảy dẻo',
    deck: 'CAE & Mô phỏng',
    example: 'Once the von Mises stress exceeds the yield strength, permanent plastic deformation occurs.',
    exampleVi: 'Khi ứng suất von Mises vượt quá giới hạn chảy, biến dạng dẻo vĩnh viễn sẽ xảy ra.'
  }
];

// ==================== TRẠNG THÁI ỨNG DỤNG ====================
const state = {
  vocab: [],
  srs: {},
  meta: {
    streak: 0,
    lastStudyDate: null,
    selectedDeck: 'Tất cả',
    dailyNewLimit: 20,
    dailyTrackerDate: null,
    newTouchedToday: 0,
    bonusNewToday: 0
  },
  activeTab: 'study',
  // Phiên học Flashcard
  studyQueue: [],
  sessionInitialTotal: 0,
  isFlipped: false,
  isPracticeAhead: false,
  // Phiên Trắc nghiệm 10 câu
  quizQuestions: [],
  quizIndex: 0,
  quizScore: 0,
  quizAnswered: false,
  quizMissed: [],
  // Tìm kiếm & phân trang kho từ
  searchQuery: '',
  previewLimit: 40,
  // Giọng đọc en-US
  preferredVoice: null
};

let toastTimer = null;

// ==================== TIỆN ÍCH NGÀY THÁNG (MÚI GIỜ LOCAL) ====================
function formatDateKey(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayKey() {
  return formatDateKey(new Date());
}

function addDaysToKey(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return formatDateKey(dt);
}

// Tự động sang ngày mới -> cấp hạn mức từ mới tiếp theo cho ngày hôm nay
function syncDailyQuotaTracker() {
  const today = getTodayKey();
  if (state.meta.dailyTrackerDate !== today) {
    state.meta.dailyTrackerDate = today;
    state.meta.newTouchedToday = 0;
    state.meta.bonusNewToday = 0;
    saveMeta();
  }
}

// ==================== LƯU TRỮ & ĐỒNG BỘ TỰ ĐỘNG VOCAB.JSON ====================
function saveVocab() {
  try {
    localStorage.setItem(STORAGE_KEYS.VOCAB, JSON.stringify(state.vocab));
  } catch (_) {}
}

function saveSRS() {
  try {
    localStorage.setItem(STORAGE_KEYS.SRS, JSON.stringify(state.srs));
  } catch (_) {}
}

function saveMeta() {
  try {
    localStorage.setItem(STORAGE_KEYS.META, JSON.stringify(state.meta));
  } catch (_) {}
}

async function loadInitialData() {
  // 1. Đọc SRS & Meta từ localStorage
  try {
    const rawSRS = localStorage.getItem(STORAGE_KEYS.SRS);
    if (rawSRS) state.srs = JSON.parse(rawSRS) || {};
  } catch (_) {
    state.srs = {};
  }

  try {
    const rawMeta = localStorage.getItem(STORAGE_KEYS.META);
    if (rawMeta) {
      const parsedMeta = JSON.parse(rawMeta);
      state.meta = { ...state.meta, ...parsedMeta };
    }
  } catch (_) {}

  syncDailyQuotaTracker();

  // 2. Đọc từ vựng đã lưu trong localStorage (bao gồm cả từ người dùng tự nhập)
  let localVocab = [];
  try {
    const rawVocab = localStorage.getItem(STORAGE_KEYS.VOCAB);
    if (rawVocab) {
      const parsed = JSON.parse(rawVocab);
      if (Array.isArray(parsed)) localVocab = parsed;
    }
  } catch (_) {}

  // 3. Tải vocab.json và tự động gộp (merge) từ mới nếu kho vocab.json được nâng cấp
  let jsonVocab = [];
  try {
    const res = await fetch('./vocab.json');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) jsonVocab = data;
    }
  } catch (_) {}

  if (localVocab.length === 0 && jsonVocab.length > 0) {
    state.vocab = jsonVocab;
    saveVocab();
  } else if (localVocab.length > 0 && jsonVocab.length > 0) {
    const seenWords = new Set(localVocab.map((w) => w.word.trim().toLowerCase()));
    const seenIds = new Set(localVocab.map((w) => w.id));
    let mergedCount = 0;

    for (const item of jsonVocab) {
      const wKey = item.word.trim().toLowerCase();
      if (!seenWords.has(wKey) && !seenIds.has(item.id)) {
        localVocab.push(item);
        seenWords.add(wKey);
        seenIds.add(item.id);
        mergedCount += 1;
      }
    }
    state.vocab = localVocab;
    if (mergedCount > 0) {
      saveVocab();
    }
  } else if (localVocab.length > 0) {
    state.vocab = localVocab;
  } else {
    state.vocab = [...FALLBACK_VOCAB];
  }
}

// ==================== LOGIC PHÂN PHỐI BÀI HỌC HÀNG NGÀY & THỐNG KÊ ====================
function getEffectiveStreak() {
  const { lastStudyDate, streak } = state.meta;
  if (!lastStudyDate || !streak) return 0;
  const today = getTodayKey();
  const yesterday = addDaysToKey(today, -1);
  if (lastStudyDate === today || lastStudyDate === yesterday) {
    return streak;
  }
  return 0;
}

function recordStudyActivity() {
  const today = getTodayKey();
  const yesterday = addDaysToKey(today, -1);

  if (state.meta.lastStudyDate === today) {
    return;
  }

  if (state.meta.lastStudyDate === yesterday) {
    state.meta.streak = (state.meta.streak || 0) + 1;
    showToast(`🔥 Chuỗi ${state.meta.streak} ngày học liên tiếp!`);
  } else {
    state.meta.streak = 1;
    showToast('🔥 Đã ghi nhận ngày học hôm nay (Streak: 1 ngày)!');
  }

  state.meta.lastStudyDate = today;
  saveMeta();
}

function isCardMastered(card) {
  const record = state.srs[card.id];
  return Boolean(record && record.easyCount >= 1);
}

function getFilteredVocab(deck = state.meta.selectedDeck) {
  if (!deck || deck === 'Tất cả') return state.vocab;
  return state.vocab.filter((item) => item.deck === deck);
}

function getRemainingDailyNewAllowance() {
  syncDailyQuotaTracker();
  if (state.meta.dailyNewLimit === 0) {
    return Infinity;
  }
  const totalQuotaToday =
    (state.meta.dailyNewLimit || 20) + (state.meta.bonusNewToday || 0);
  return Math.max(0, totalQuotaToday - (state.meta.newTouchedToday || 0));
}

/**
 * Lấy danh sách thẻ cần học hôm nay cho một bộ từ:
 * = (Toàn bộ thẻ đã từng học và đến hạn ôn <= hôm nay) + (Số thẻ mới trong hạn mức ngày hôm nay)
 */
function getDueCardsForDeck(deck = state.meta.selectedDeck) {
  const today = getTodayKey();
  const deckCards = getFilteredVocab(deck);

  const dueReviews = [];
  const unseenNew = [];

  for (const card of deckCards) {
    const rec = state.srs[card.id];
    if (rec && rec.reviews > 0) {
      if (!rec.dueDate || rec.dueDate <= today) {
        dueReviews.push(card);
      }
    } else {
      unseenNew.push(card);
    }
  }

  const allowance = getRemainingDailyNewAllowance();
  const todayNewBatch =
    allowance === Infinity ? unseenNew : unseenNew.slice(0, allowance);

  return {
    dueReviews,
    todayNewBatch,
    unseenTotal: unseenNew.length,
    combined: [...dueReviews, ...todayNewBatch]
  };
}

function renderStatsAndDecks() {
  syncDailyQuotaTracker();

  const globalPlan = getDueCardsForDeck('Tất cả');
  const activePlan =
    state.meta.selectedDeck === 'Tất cả'
      ? globalPlan
      : getDueCardsForDeck(state.meta.selectedDeck);

  const totalMastered = state.vocab.filter((c) => isCardMastered(c)).length;
  const streak = getEffectiveStreak();

  document.getElementById('stat-due').textContent = activePlan.combined.length;
  document.getElementById('stat-mastered').textContent = totalMastered;
  document.getElementById('stat-streak').textContent = streak;
  document.getElementById('total-vocab-pill').textContent = `${state.vocab.length} từ`;

  const goalBtn = document.getElementById('btn-daily-goal');
  if (goalBtn) {
    goalBtn.textContent =
      state.meta.dailyNewLimit === 0
        ? 'Mở tất cả từ'
        : `${state.meta.dailyNewLimit} từ mới/ngày`;
  }

  // Cập nhật các nút Bộ từ (Decks)
  document.querySelectorAll('.deck-btn').forEach((btn) => {
    const deckName = btn.dataset.deck;
    const deckWords = getFilteredVocab(deckName);
    const plan = getDueCardsForDeck(deckName);
    const isActive = deckName === state.meta.selectedDeck;

    btn.innerHTML = `${escapeHtml(deckName)} <span class="ml-1 opacity-80 text-[10px]">(${plan.combined.length}/${deckWords.length})</span>`;

    if (isActive) {
      btn.className =
        'deck-btn shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold bg-sky-500 text-slate-950 shadow-md shadow-sky-500/20 transition active:scale-95';
    } else {
      btn.className =
        'deck-btn shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold bg-slate-900 border border-slate-800 text-slate-300 transition active:scale-95';
    }
  });
}

// ==================== WEB SPEECH API (PHÁT ÂM EN-US) ====================
function initSpeechVoices() {
  if (!('speechSynthesis' in window)) return;

  const pickVoice = () => {
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;

    const preferredNames = ['Samantha', 'Ava', 'Allison', 'Alex', 'Aaron', 'Nicky', 'Google US English'];
    for (const name of preferredNames) {
      const found = voices.find(
        (v) => v.name.includes(name) && v.lang && v.lang.toLowerCase().replace('_', '-').startsWith('en-us')
      );
      if (found) {
        state.preferredVoice = found;
        return;
      }
    }

    state.preferredVoice =
      voices.find((v) => v.lang && v.lang.toLowerCase().replace('_', '-') === 'en-us') ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en')) ||
      null;
  };

  pickVoice();
  window.speechSynthesis.onvoiceschanged = pickVoice;
}

function speakEnglish(text) {
  if (!text) return;
  if (!('speechSynthesis' in window)) {
    showToast('Trình duyệt này không hỗ trợ Web Speech API');
    return;
  }

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.92;
  utterance.pitch = 1.0;

  if (state.preferredVoice) {
    utterance.voice = state.preferredVoice;
  }

  window.speechSynthesis.speak(utterance);
}

// ==================== LOGIC FLASHCARD & SPACED REPETITION ====================
function buildStudyQueue(practiceAhead = false) {
  const deckCards = getFilteredVocab(state.meta.selectedDeck);
  state.isPracticeAhead = practiceAhead;

  let queue = [];
  if (practiceAhead) {
    // Ưu tiên ôn ngẫu nhiên 25 thẻ đã từng học (hoặc lấy 25 thẻ ngẫu nhiên trong bộ)
    const learnedInDeck = deckCards.filter((c) => state.srs[c.id] && state.srs[c.id].reviews > 0);
    const pool = learnedInDeck.length >= 5 ? learnedInDeck : deckCards;
    queue = shuffleArray(pool).slice(0, 25);
  } else {
    const plan = getDueCardsForDeck(state.meta.selectedDeck);
    // Ưu tiên thẻ đến hạn ôn trước, xen kẽ thẻ mới của ngày hôm nay
    queue = [...shuffleArray(plan.dueReviews), ...shuffleArray(plan.todayNewBatch)];
  }

  state.studyQueue = queue;
  state.sessionInitialTotal = queue.length;
  state.isFlipped = false;

  renderStudyView();
}

function getDeckBadgeStyle(deck) {
  if (deck === 'Cơ khí & CAD') {
    return 'bg-amber-500/15 text-amber-300 border border-amber-500/30';
  }
  if (deck === 'CAE & Mô phỏng') {
    return 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/35';
  }
  return 'bg-sky-500/15 text-sky-300 border border-sky-500/30';
}

function resetCardFlipInstant() {
  const inner = document.getElementById('flashcard-inner');
  inner.style.transition = 'none';
  inner.classList.remove('is-flipped');
  inner.style.transform = '';
  state.isFlipped = false;
  void inner.offsetWidth;
  inner.style.transition = '';
}

function renderStudyView() {
  const stageEl = document.getElementById('study-stage');
  const completeEl = document.getElementById('study-complete');
  const deckLabelEl = document.getElementById('session-deck-label');
  const counterEl = document.getElementById('session-counter');
  const progressBar = document.getElementById('session-progress-bar');

  deckLabelEl.textContent = `Bộ: ${state.meta.selectedDeck}`;

  const deckAllCards = getFilteredVocab(state.meta.selectedDeck);
  if (deckAllCards.length === 0) {
    stageEl.classList.add('hidden');
    completeEl.classList.remove('hidden');
    completeEl.classList.add('flex');
    counterEl.textContent = 'Bộ từ trống';
    progressBar.style.width = '0%';
    document.getElementById('complete-desc').textContent =
      'Bộ từ này chưa có từ vựng nào. Hãy chuyển sang mục Nhập từ để bổ sung nhé!';
    return;
  }

  if (state.studyQueue.length === 0) {
    stageEl.classList.add('hidden');
    completeEl.classList.remove('hidden');
    completeEl.classList.add('flex');
    counterEl.textContent = 'Hoàn thành mục tiêu ngày!';
    progressBar.style.width = '100%';

    const plan = getDueCardsForDeck(state.meta.selectedDeck);
    const unlockBtn = document.getElementById('btn-unlock-more');
    if (plan.unseenTotal > 0) {
      unlockBtn.classList.remove('hidden');
      const batchSize = Math.min(20, plan.unseenTotal);
      unlockBtn.textContent = `➕ Học thêm ${batchSize} từ mới ngay hôm nay`;
      document.getElementById('complete-desc').textContent =
        `Bạn đã hoàn thành xong lượt từ hôm nay! Kho "${state.meta.selectedDeck}" vẫn còn ${plan.unseenTotal} từ mới sẽ tự động mở tiếp vào ngày mai (hoặc bấm mở thêm bên dưới).`;
    } else {
      unlockBtn.classList.add('hidden');
      document.getElementById('complete-desc').textContent =
        `Tuyệt vời! Bạn đã chinh phục hết toàn bộ thẻ đến hạn và từ mới trong bộ "${state.meta.selectedDeck}".`;
    }
    return;
  }

  completeEl.classList.add('hidden');
  completeEl.classList.remove('flex');
  stageEl.classList.remove('hidden');

  const remaining = state.studyQueue.length;
  const total = Math.max(state.sessionInitialTotal, remaining);
  const done = Math.max(0, total - remaining);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  counterEl.textContent = state.isPracticeAhead
    ? `Ôn tập thêm: còn ${remaining} thẻ`
    : `Hôm nay: còn ${remaining} thẻ`;
  progressBar.style.width = `${pct}%`;

  const card = state.studyQueue[0];
  const srs = state.srs[card.id] || { easyCount: 0, interval: 0, reviews: 0 };
  const easyDays = Math.min(365, 3 * Math.pow(2, srs.easyCount || 0));

  resetCardFlipInstant();

  // Mặt trước
  const deckBadge = document.getElementById('card-deck-front');
  deckBadge.textContent = card.deck || 'TOEIC 650';
  deckBadge.className = `rounded-full px-2.5 py-1 text-[11px] font-semibold ${getDeckBadgeStyle(card.deck)}`;

  const srsBadge = document.getElementById('card-srs-badge');
  if (!srs.reviews) {
    srsBadge.textContent = 'Từ mới hôm nay';
    srsBadge.className = 'rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-sky-300 border border-slate-700/70';
  } else if (srs.easyCount >= 1) {
    srsBadge.textContent = `Đã nhớ ×${srs.easyCount}`;
    srsBadge.className = 'rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 border border-emerald-500/30';
  } else {
    srsBadge.textContent = 'Đang ôn lại';
    srsBadge.className = 'rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 border border-amber-500/30';
  }

  document.getElementById('card-word').textContent = card.word;
  document.getElementById('card-ipa').textContent = card.ipa || '/.../';

  // Mặt sau
  document.getElementById('card-pos').textContent = card.pos || 'vocab';
  document.getElementById('card-word-back').textContent = card.word;
  document.getElementById('card-meaning').textContent = card.meaning;
  document.getElementById('card-example').textContent =
    card.example || `Example with "${card.word}".`;
  document.getElementById('card-example-vi').textContent =
    card.exampleVi || 'Chưa có câu dịch ví dụ.';

  document.getElementById('easy-interval-label').textContent = `+${easyDays} ngày`;
}

function toggleFlipCard() {
  if (state.studyQueue.length === 0) return;
  const inner = document.getElementById('flashcard-inner');
  state.isFlipped = !state.isFlipped;
  inner.classList.toggle('is-flipped', state.isFlipped);
}

function rateCurrentCard(rating) {
  if (state.studyQueue.length === 0) return;

  syncDailyQuotaTracker();
  const currentCard = state.studyQueue.shift();
  const today = getTodayKey();
  const prev = state.srs[currentCard.id] || {
    easyCount: 0,
    interval: 0,
    dueDate: today,
    reviews: 0
  };

  const wasBrandNew = !prev.reviews;

  if (rating === 'forgot') {
    state.srs[currentCard.id] = {
      easyCount: 0,
      interval: 0,
      dueDate: today,
      lastReviewed: today,
      reviews: (prev.reviews || 0) + 1
    };
    const insertIdx = Math.min(state.studyQueue.length, 2);
    state.studyQueue.splice(insertIdx, 0, currentCard);
  } else if (rating === 'hard') {
    state.srs[currentCard.id] = {
      easyCount: prev.easyCount || 0,
      interval: 1,
      dueDate: addDaysToKey(today, 1),
      lastReviewed: today,
      reviews: (prev.reviews || 0) + 1
    };
  } else if (rating === 'easy') {
    const currentEasyCount = prev.easyCount || 0;
    const nextInterval = Math.min(365, 3 * Math.pow(2, currentEasyCount));
    state.srs[currentCard.id] = {
      easyCount: currentEasyCount + 1,
      interval: nextInterval,
      dueDate: addDaysToKey(today, nextInterval),
      lastReviewed: today,
      reviews: (prev.reviews || 0) + 1
    };
  }

  if (wasBrandNew && !state.isPracticeAhead) {
    state.meta.newTouchedToday = (state.meta.newTouchedToday || 0) + 1;
    saveMeta();
  }

  saveSRS();
  recordStudyActivity();
  renderStatsAndDecks();
  renderStudyView();
}

function setupFlashcardTouchGestures() {
  const area = document.getElementById('flashcard-touch-area');
  const badgeLeft = document.getElementById('swipe-badge-left');
  const badgeRight = document.getElementById('swipe-badge-right');

  let startX = 0;
  let startY = 0;
  let deltaX = 0;
  let isSwiping = false;
  let suppressClick = false;

  area.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || state.studyQueue.length === 0) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      deltaX = 0;
      isSwiping = false;
    },
    { passive: true }
  );

  area.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length !== 1 || state.studyQueue.length === 0) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (!isSwiping && Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        isSwiping = true;
      }

      if (isSwiping) {
        deltaX = dx;
        const moveX = Math.max(-110, Math.min(110, dx * 0.55));
        const rotate = moveX * 0.06;
        area.style.transform = `translateX(${moveX}px) rotate(${rotate}deg)`;

        badgeLeft.style.opacity = dx < -45 ? Math.min(1, (-dx - 45) / 50) : 0;
        badgeRight.style.opacity = dx > 45 ? Math.min(1, (dx - 45) / 50) : 0;
      }
    },
    { passive: true }
  );

  const resetSwipeVisual = () => {
    area.style.transition = 'transform 0.2s ease-out';
    area.style.transform = '';
    badgeLeft.style.opacity = 0;
    badgeRight.style.opacity = 0;
    setTimeout(() => {
      area.style.transition = '';
    }, 200);
  };

  area.addEventListener('touchend', () => {
    if (!isSwiping) return;
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 250);

    const finalDx = deltaX;
    resetSwipeVisual();
    isSwiping = false;
    deltaX = 0;

    if (finalDx <= -85) {
      rateCurrentCard('forgot');
    } else if (finalDx >= 85) {
      rateCurrentCard('easy');
    }
  });

  area.addEventListener('touchcancel', () => {
    isSwiping = false;
    deltaX = 0;
    resetSwipeVisual();
  });

  area.addEventListener('click', (e) => {
    if (suppressClick) return;
    if (e.target.closest('button')) return;
    toggleFlipCard();
  });
}

// ==================== CHẾ ĐỘ TRẮC NGHIỆM NHANH (10 CÂU) ====================
function startQuiz() {
  const pool = getFilteredVocab(state.meta.selectedDeck);
  const sourcePool = pool.length > 0 ? pool : state.vocab;

  if (sourcePool.length === 0) {
    showToast('Kho từ đang trống, hãy thêm từ trước!');
    return;
  }

  // Kết hợp ưu tiên các từ đã/đang học gần đây + từ mới ngẫu nhiên trong bộ
  const studiedPool = shuffleArray(
    sourcePool.filter((c) => state.srs[c.id] && state.srs[c.id].reviews > 0)
  );
  const unstudiedPool = shuffleArray(
    sourcePool.filter((c) => !state.srs[c.id] || !state.srs[c.id].reviews)
  );
  const candidateOrder = shuffleArray([
    ...studiedPool.slice(0, 6),
    ...unstudiedPool.slice(0, 10)
  ]);
  const baseSource = candidateOrder.length >= 10 ? candidateOrder : sourcePool;

  const targetCount = 10;
  const selectedWords = [];

  while (selectedWords.length < targetCount) {
    const batch = shuffleArray([...baseSource]);
    if (
      selectedWords.length > 0 &&
      batch.length > 1 &&
      batch[0].id === selectedWords[selectedWords.length - 1].id
    ) {
      batch.push(batch.shift());
    }
    for (const item of batch) {
      if (selectedWords.length < targetCount) {
        selectedWords.push(item);
      }
    }
  }

  // Rút 3 đáp án nhiễu ngẫu nhiên siêu tốc (O(1) random sampling cho kho ~2000 từ)
  state.quizQuestions = selectedWords.map((target) => {
    const distractors = [];
    const usedMeanings = new Set([target.meaning.trim().toLowerCase()]);

    const pickFrom = (arr, maxAttempts = 30) => {
      let tries = 0;
      while (distractors.length < 3 && tries < maxAttempts && arr.length > 1) {
        tries += 1;
        const cand = arr[Math.floor(Math.random() * arr.length)];
        if (cand.id === target.id) continue;
        const norm = cand.meaning.trim().toLowerCase();
        if (!usedMeanings.has(norm)) {
          usedMeanings.add(norm);
          distractors.push(cand.meaning);
        }
      }
    };

    pickFrom(sourcePool, 40);
    if (distractors.length < 3) {
      pickFrom(state.vocab, 40);
    }

    const fallbackMeanings = [
      'Độ cứng vững kết cấu',
      'Biên bản nghiệm thu chất lượng',
      'Hệ số an toàn giới hạn'
    ];
    for (const fb of fallbackMeanings) {
      if (distractors.length >= 3) break;
      if (!usedMeanings.has(fb.toLowerCase())) {
        usedMeanings.add(fb.toLowerCase());
        distractors.push(fb);
      }
    }

    const options = shuffleArray([
      { text: target.meaning, isCorrect: true },
      ...distractors.map((d) => ({ text: d, isCorrect: false }))
    ]);

    return { card: target, options };
  });

  state.quizIndex = 0;
  state.quizScore = 0;
  state.quizAnswered = false;
  state.quizMissed = [];

  document.getElementById('quiz-result').classList.add('hidden');
  document.getElementById('quiz-result').classList.remove('flex');
  document.getElementById('quiz-active').classList.remove('hidden');
  document.getElementById('quiz-active').classList.add('flex');

  renderQuizQuestion();
}

function renderQuizQuestion() {
  const total = state.quizQuestions.length;
  const current = state.quizQuestions[state.quizIndex];
  if (!current) return;

  state.quizAnswered = false;
  document.getElementById('quiz-next-wrap').classList.add('hidden');

  document.getElementById('quiz-progress-text').textContent = `Câu ${state.quizIndex + 1} / ${total}`;
  document.getElementById('quiz-score-badge').textContent = `Đúng: ${state.quizScore}`;
  document.getElementById('quiz-progress-bar').style.width = `${Math.round(((state.quizIndex + 1) / total) * 100)}%`;

  document.getElementById('quiz-deck-tag').textContent = current.card.deck || 'TOEIC 650';
  document.getElementById('quiz-pos-tag').textContent = current.card.pos || 'vocab';
  document.getElementById('quiz-word').textContent = current.card.word;
  document.getElementById('quiz-ipa').textContent = current.card.ipa || '';

  const optionsWrap = document.getElementById('quiz-options');
  optionsWrap.innerHTML = '';
  const letters = ['A', 'B', 'C', 'D'];

  current.options.forEach((opt, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'quiz-opt-btn flex w-full items-center gap-3 rounded-2xl bg-slate-900/90 border border-slate-800 p-3.5 text-left text-sm font-medium text-slate-200 active:scale-98 transition';
    btn.innerHTML = `
      <span class="opt-letter flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-xs font-bold text-slate-300">
        ${letters[idx]}
      </span>
      <span class="flex-1 leading-snug">${escapeHtml(opt.text)}</span>
    `;
    btn.addEventListener('click', () => handleQuizAnswer(idx));
    optionsWrap.appendChild(btn);
  });
}

function handleQuizAnswer(selectedIdx) {
  if (state.quizAnswered) return;
  state.quizAnswered = true;

  const current = state.quizQuestions[state.quizIndex];
  const chosen = current.options[selectedIdx];
  const allBtns = document.querySelectorAll('.quiz-opt-btn');

  allBtns.forEach((btn, idx) => {
    const isRight = current.options[idx].isCorrect;
    if (isRight) {
      btn.className =
        'quiz-opt-btn flex w-full items-center gap-3 rounded-2xl bg-emerald-500/20 border-2 border-emerald-400 p-3.5 text-left text-sm font-bold text-emerald-200 transition';
    } else if (idx === selectedIdx && !isRight) {
      btn.className =
        'quiz-opt-btn flex w-full items-center gap-3 rounded-2xl bg-rose-500/20 border-2 border-rose-400 p-3.5 text-left text-sm font-semibold text-rose-200 transition';
    } else {
      btn.classList.add('opacity-45');
    }
  });

  if (chosen.isCorrect) {
    state.quizScore += 1;
    document.getElementById('quiz-score-badge').textContent = `Đúng: ${state.quizScore}`;
  } else {
    if (!state.quizMissed.some((m) => m.id === current.card.id)) {
      state.quizMissed.push(current.card);
    }
  }

  const nextBtn = document.getElementById('btn-quiz-next');
  nextBtn.textContent =
    state.quizIndex + 1 >= state.quizQuestions.length ? 'Xem kết quả 🏆' : 'Câu tiếp theo →';
  document.getElementById('quiz-next-wrap').classList.remove('hidden');
}

function nextQuizStep() {
  if (state.quizIndex + 1 < state.quizQuestions.length) {
    state.quizIndex += 1;
    renderQuizQuestion();
  } else {
    finishQuiz();
  }
}

function finishQuiz() {
  recordStudyActivity();
  renderStatsAndDecks();

  document.getElementById('quiz-active').classList.add('hidden');
  document.getElementById('quiz-active').classList.remove('flex');
  const resEl = document.getElementById('quiz-result');
  resEl.classList.remove('hidden');
  resEl.classList.add('flex');

  const total = state.quizQuestions.length;
  const score = state.quizScore;
  document.getElementById('quiz-final-score').textContent = `${score}/${total}`;

  const titleEl = document.getElementById('quiz-result-title');
  const msgEl = document.getElementById('quiz-result-msg');

  if (score >= 9) {
    titleEl.textContent = 'Xuất sắc! Đạt phong độ kỹ sư quốc tế';
    msgEl.textContent = 'Bạn phản xạ nghĩa từ vựng TOEIC & Cơ khí rất nhanh và chính xác.';
  } else if (score >= 7) {
    titleEl.textContent = 'Khá tốt! Tiếp tục phát huy';
    msgEl.textContent = 'Ôn lại vài từ bị nhầm bên dưới bằng Flashcard là bạn sẽ nhớ chắc 100%.';
  } else {
    titleEl.textContent = 'Cần ôn thêm Flashcard nhé!';
    msgEl.textContent = 'Hãy lật thẻ kết hợp nghe phát âm câu ví dụ để ghi nhớ sâu hơn.';
  }

  const missedBox = document.getElementById('quiz-missed-box');
  const missedList = document.getElementById('quiz-missed-list');
  missedList.innerHTML = '';

  if (state.quizMissed.length > 0) {
    missedBox.classList.remove('hidden');
    state.quizMissed.forEach((card) => {
      const li = document.createElement('li');
      li.className = 'flex items-baseline justify-between gap-2 border-b border-slate-800/80 pb-1 last:border-none';
      li.innerHTML = `
        <span class="font-bold text-white">${escapeHtml(card.word)}</span>
        <span class="text-right text-slate-300">${escapeHtml(card.meaning)}</span>
      `;
      missedList.appendChild(li);
    });
  } else {
    missedBox.classList.add('hidden');
  }
}

// ==================== NHẬP TỪ MỚI & TÌM KIẾM KHO ~2000 TỪ ====================
function normalizeDeckName(rawDeck, defaultDeck = 'TOEIC 650') {
  if (!rawDeck || typeof rawDeck !== 'string') return defaultDeck;
  const lower = rawDeck.trim().toLowerCase();
  if (lower.includes('toeic')) return 'TOEIC 650';
  if (lower.includes('cad') || lower.includes('cơ khí') || lower.includes('co khi') || lower.includes('inventor')) {
    return 'Cơ khí & CAD';
  }
  if (lower.includes('cae') || lower.includes('abaqus') || lower.includes('mô phỏng') || lower.includes('mo phong') || lower.includes('dẻo')) {
    return 'CAE & Mô phỏng';
  }
  return VALID_DECKS.includes(rawDeck.trim()) ? rawDeck.trim() : defaultDeck;
}

function parseImportedVocabulary(rawText, defaultDeck) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.vocab)
      ? parsed.vocab
      : Array.isArray(parsed.words)
      ? parsed.words
      : [parsed];

    return arr
      .map((item) => ({
        word: String(item.word || item.term || item.en || '').trim(),
        ipa: String(item.ipa || item.phonetic || '').trim(),
        pos: String(item.pos || item.type || 'vocab').trim(),
        meaning: String(item.meaning || item.vi || item.definition || '').trim(),
        deck: normalizeDeckName(item.deck || item.category, defaultDeck),
        example: String(item.example || item.sentence || '').trim(),
        exampleVi: String(item.exampleVi || item.translation || item.sentenceVi || '').trim()
      }))
      .filter((x) => x.word && x.meaning);
  }

  const lines = trimmed.split(/\r?\n/);
  const results = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    let parts = [];
    if (line.includes('|')) {
      parts = line.split('|').map((s) => s.trim());
    } else if (line.includes('\t')) {
      parts = line.split('\t').map((s) => s.trim());
    } else if (line.includes(' - ')) {
      parts = line.split(' - ').map((s) => s.trim());
    } else if (line.includes(': ')) {
      parts = line.split(': ').map((s) => s.trim());
    }

    if (parts.length === 2) {
      results.push({
        word: parts[0],
        ipa: '',
        pos: 'vocab',
        meaning: parts[1],
        deck: defaultDeck,
        example: '',
        exampleVi: ''
      });
    } else if (parts.length === 3) {
      const secondIsIpa = parts[1].startsWith('/') || parts[1].startsWith('[');
      results.push({
        word: parts[0],
        ipa: secondIsIpa ? parts[1] : '',
        pos: secondIsIpa ? 'vocab' : parts[1],
        meaning: parts[2],
        deck: defaultDeck,
        example: '',
        exampleVi: ''
      });
    } else if (parts.length >= 4) {
      results.push({
        word: parts[0],
        ipa: parts[1] || '',
        pos: parts[2] || 'vocab',
        meaning: parts[3] || '',
        deck: normalizeDeckName(parts[4], defaultDeck),
        example: parts[5] || '',
        exampleVi: parts[6] || ''
      });
    }
  }

  return results.filter((x) => x.word && x.meaning);
}

function mergeImportedWords(items) {
  let added = 0;
  let updated = 0;

  for (const item of items) {
    const key = item.word.toLowerCase();
    const existing = state.vocab.find((v) => v.word.toLowerCase() === key);

    if (existing) {
      existing.meaning = item.meaning || existing.meaning;
      if (item.ipa) existing.ipa = item.ipa;
      if (item.pos && item.pos !== 'vocab') existing.pos = item.pos;
      if (item.deck) existing.deck = item.deck;
      if (item.example) existing.example = item.example;
      if (item.exampleVi) existing.exampleVi = item.exampleVi;
      updated += 1;
    } else {
      // Đưa từ mới tự nhập lên đầu để người dùng thấy và học ngay trong phiên hôm nay
      state.vocab.unshift({
        id: 'custom-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
        word: item.word,
        ipa: item.ipa || '',
        pos: item.pos || 'vocab',
        meaning: item.meaning,
        deck: item.deck,
        example: item.example || `Make sure to review "${item.word}" in technical documents.`,
        exampleVi: item.exampleVi || `Hãy lưu ý thuật ngữ "${item.word}" trong tài liệu kỹ thuật.`
      });
      added += 1;
    }
  }

  saveVocab();
  renderStatsAndDecks();
  renderLibraryPreview();
  buildStudyQueue(false);

  return { added, updated };
}

function renderLibraryPreview() {
  const summaryEl = document.getElementById('library-summary');
  const listEl = document.getElementById('vocab-list-preview');

  let cToeic = 0;
  let cCad = 0;
  let cCae = 0;
  for (const v of state.vocab) {
    if (v.deck === 'TOEIC 650') cToeic += 1;
    else if (v.deck === 'Cơ khí & CAD') cCad += 1;
    else if (v.deck === 'CAE & Mô phỏng') cCae += 1;
  }
  summaryEl.textContent = `${state.vocab.length} từ (TOEIC: ${cToeic} · CAD: ${cCad} · CAE: ${cCae})`;

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = q
    ? state.vocab.filter(
        (v) =>
          v.word.toLowerCase().includes(q) ||
          v.meaning.toLowerCase().includes(q) ||
          (v.deck && v.deck.toLowerCase().includes(q))
      )
    : state.vocab;

  listEl.innerHTML = '';

  if (filtered.length === 0) {
    listEl.innerHTML =
      '<div class="py-4 text-center text-xs text-slate-500">Không tìm thấy từ khớp với từ khóa.</div>';
    return;
  }

  const visibleItems = filtered.slice(0, state.previewLimit);
  const fragment = document.createDocumentFragment();

  visibleItems.forEach((item) => {
    const row = document.createElement('div');
    row.className =
      'flex items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-slate-800/80 px-3 py-2 text-xs';
    row.innerHTML = `
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span class="font-bold text-white truncate">${escapeHtml(item.word)}</span>
          <span class="text-[10px] text-sky-400 shrink-0">${escapeHtml(item.deck)}</span>
        </div>
        <div class="text-slate-400 truncate">${escapeHtml(item.meaning)}</div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button
          type="button"
          data-speak-word="${escapeHtml(item.word)}"
          aria-label="Nghe phát âm"
          class="btn-row-speak rounded-lg p-1.5 text-sky-400 hover:bg-slate-800 active:scale-90"
        >
          🔊
        </button>
        <button
          type="button"
          data-delete-id="${escapeHtml(item.id)}"
          aria-label="Xoá từ"
          class="btn-del-word rounded-lg p-1.5 text-slate-500 hover:text-rose-400 active:scale-90"
        >
          ✕
        </button>
      </div>
    `;
    fragment.appendChild(row);
  });

  if (filtered.length > state.previewLimit) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className =
      'w-full rounded-xl bg-slate-800/80 border border-slate-700 py-2 text-xs font-semibold text-sky-300 active:scale-98';
    moreBtn.textContent = `Xem thêm (${filtered.length - state.previewLimit} từ còn lại)...`;
    moreBtn.addEventListener('click', () => {
      state.previewLimit += 50;
      renderLibraryPreview();
    });
    fragment.appendChild(moreBtn);
  }

  listEl.appendChild(fragment);

  listEl.querySelectorAll('.btn-row-speak').forEach((btn) => {
    btn.addEventListener('click', () => speakEnglish(btn.dataset.speakWord));
  });

  listEl.querySelectorAll('.btn-del-word').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.deleteId;
      if (state.vocab.length <= 1) {
        showToast('Cần giữ lại ít nhất 1 từ trong kho!');
        return;
      }
      state.vocab = state.vocab.filter((v) => v.id !== id);
      delete state.srs[id];
      saveVocab();
      saveSRS();
      renderStatsAndDecks();
      renderLibraryPreview();
      buildStudyQueue(false);
      showToast('Đã xoá từ khỏi kho');
    });
  });
}

// ==================== ĐIỀU HƯỚNG TAB & TIỆN ÍCH GIAO DIỆN ====================
function switchTab(tabName) {
  state.activeTab = tabName;

  const views = {
    study: document.getElementById('view-study'),
    quiz: document.getElementById('view-quiz'),
    import: document.getElementById('view-import')
  };

  Object.entries(views).forEach(([key, el]) => {
    if (key === tabName) {
      el.classList.remove('hidden');
      el.classList.add('flex');
    } else {
      el.classList.add('hidden');
      el.classList.remove('flex');
    }
  });

  document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    const isCurrent = btn.dataset.tab === tabName;
    btn.className = isCurrent
      ? 'nav-tab-btn flex flex-col items-center justify-center rounded-2xl bg-sky-500/10 py-1.5 text-sky-400 transition active:scale-95'
      : 'nav-tab-btn flex flex-col items-center justify-center rounded-2xl py-1.5 text-slate-400 transition active:scale-95';
  });

  if (tabName === 'quiz') {
    startQuiz();
  } else if (tabName === 'import') {
    state.previewLimit = 40;
    renderLibraryPreview();
  }
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('opacity-0');
  toast.classList.add('opacity-100');

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('opacity-100');
    toast.classList.add('opacity-0');
  }, 2500);
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ==================== GẮN SỰ KIỆN & KHỞI ĐỘNG ====================
function bindEvents() {
  // Nút chỉnh số lượng từ mới tự động mở khóa mỗi ngày
  document.getElementById('btn-daily-goal').addEventListener('click', () => {
    const currIdx = DAILY_LIMIT_OPTIONS.indexOf(state.meta.dailyNewLimit);
    const nextLimit = DAILY_LIMIT_OPTIONS[(currIdx + 1) % DAILY_LIMIT_OPTIONS.length];
    state.meta.dailyNewLimit = nextLimit;
    saveMeta();
    renderStatsAndDecks();
    buildStudyQueue(false);
    showToast(
      nextLimit === 0
        ? 'Đã mở khóa toàn bộ từ mới không giới hạn ngày!'
        : `Mục tiêu tự động: ${nextLimit} từ mới mỗi ngày`
    );
  });

  // Chọn bộ từ (Decks)
  document.querySelectorAll('.deck-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.meta.selectedDeck = btn.dataset.deck;
      saveMeta();
      renderStatsAndDecks();
      buildStudyQueue(false);
      if (state.activeTab === 'quiz') {
        startQuiz();
      }
    });
  });

  // Các nút nghe phát âm
  document.getElementById('btn-speak-front').addEventListener('click', (e) => {
    e.stopPropagation();
    const current = state.studyQueue[0];
    if (current) speakEnglish(current.word);
  });

  document.getElementById('btn-speak-back').addEventListener('click', (e) => {
    e.stopPropagation();
    const current = state.studyQueue[0];
    if (current) speakEnglish(current.word);
  });

  document.getElementById('btn-speak-example').addEventListener('click', (e) => {
    e.stopPropagation();
    const current = state.studyQueue[0];
    if (current && current.example) speakEnglish(current.example);
  });

  // 3 nút đánh giá SRS dưới cùng
  document.querySelectorAll('.srs-rate-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      rateCurrentCard(btn.dataset.rate);
    });
  });

  // Mở khóa thêm 20 từ mới ngay trong ngày
  document.getElementById('btn-unlock-more').addEventListener('click', () => {
    syncDailyQuotaTracker();
    state.meta.bonusNewToday = (state.meta.bonusNewToday || 0) + 20;
    saveMeta();
    renderStatsAndDecks();
    buildStudyQueue(false);
    showToast('Đã mở thêm 20 từ mới cho phiên hôm nay!');
  });

  document.getElementById('btn-practice-ahead').addEventListener('click', () => {
    buildStudyQueue(true);
  });

  document.getElementById('btn-go-quiz').addEventListener('click', () => {
    switchTab('quiz');
  });

  // Quiz
  document.getElementById('btn-quiz-speak').addEventListener('click', () => {
    const q = state.quizQuestions[state.quizIndex];
    if (q) speakEnglish(q.card.word);
  });

  document.getElementById('btn-quiz-next').addEventListener('click', nextQuizStep);
  document.getElementById('btn-quiz-restart').addEventListener('click', startQuiz);
  document.getElementById('btn-quiz-back-study').addEventListener('click', () => {
    switchTab('study');
  });

  // Tìm kiếm kho từ
  document.getElementById('vocab-search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value || '';
    state.previewLimit = 40;
    renderLibraryPreview();
  });

  // Nhập file JSON
  document.getElementById('input-file-json').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const defaultDeck = document.getElementById('import-default-deck').value;
      const items = parseImportedVocabulary(text, defaultDeck);
      if (items.length === 0) {
        showToast('File không có dữ liệu từ vựng hợp lệ!');
      } else {
        const { added, updated } = mergeImportedWords(items);
        showToast(`Đã nhập ${added} từ mới (${updated} từ cập nhật)!`);
      }
    } catch (_) {
      showToast('Lỗi đọc file JSON: Kiểm tra lại cú pháp!');
    }
    e.target.value = '';
  });

  // Dán từ Clipboard
  document.getElementById('btn-paste-clipboard').addEventListener('click', async () => {
    const textarea = document.getElementById('import-textarea');
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const clipText = await navigator.clipboard.readText();
        if (clipText && clipText.trim()) {
          textarea.value = clipText.trim();
          showToast('Đã dán nội dung từ Clipboard!');
          return;
        }
      }
      textarea.focus();
      showToast('Hãy chạm giữ ô nhập và chọn Dán (Paste)');
    } catch (_) {
      textarea.focus();
      showToast('Safari yêu cầu chạm giữ vào ô văn bản để Dán');
    }
  });

  // Chèn mẫu JSON
  document.getElementById('btn-insert-template').addEventListener('click', () => {
    const sample = [
      {
        word: 'viscoelasticity',
        ipa: '/ˌvɪskoʊɪlæsˈtɪsəti/',
        pos: 'n.',
        meaning: 'Tính đàn nhớt (của polymer / cao su giảm chấn)',
        deck: 'CAE & Mô phỏng',
        example: 'Define Prony series parameters to model rubber viscoelasticity in Abaqus.',
        exampleVi: 'Khai báo chuỗi tham số Prony để mô phỏng tính đàn nhớt của cao su trong Abaqus.'
      }
    ];
    document.getElementById('import-textarea').value = JSON.stringify(sample, null, 2);
    showToast('Đã chèn mẫu JSON ví dụ!');
  });

  // Lưu từ mới
  document.getElementById('btn-submit-import').addEventListener('click', () => {
    const textarea = document.getElementById('import-textarea');
    const defaultDeck = document.getElementById('import-default-deck').value;
    try {
      const items = parseImportedVocabulary(textarea.value, defaultDeck);
      if (items.length === 0) {
        showToast('Chưa nhận diện được từ nào. Hãy xem Mẫu ví dụ!');
        return;
      }
      const { added, updated } = mergeImportedWords(items);
      textarea.value = '';
      showToast(`Thành công: +${added} từ mới, ${updated} cập nhật!`);
    } catch (_) {
      showToast('Cú pháp JSON chưa hợp lệ, vui lòng kiểm tra dấu phẩy/ngoặc!');
    }
  });

  // Xuất file JSON
  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.vocab, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mech-toeic-vocab-${getTodayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Đã tải xuống file sao lưu JSON!');
  });

  // Khôi phục mặc định
  document.getElementById('btn-reset-data').addEventListener('click', async () => {
    const ok = window.confirm(
      'Khôi phục về bộ 1.928 từ gốc và đặt lại tiến độ ôn tập hiện tại?'
    );
    if (!ok) return;
    localStorage.removeItem(STORAGE_KEYS.VOCAB);
    localStorage.removeItem(STORAGE_KEYS.SRS);
    state.srs = {};
    state.meta.newTouchedToday = 0;
    state.meta.bonusNewToday = 0;
    saveMeta();
    await loadInitialData();
    renderStatsAndDecks();
    renderLibraryPreview();
    buildStudyQueue(false);
    showToast('Đã khôi phục kho 1.928 từ gốc!');
  });

  // Điều hướng tab
  document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Tự động kiểm tra khi người dùng mở lại app từ nền qua ngày mới trên iPhone
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const prevDate = state.meta.dailyTrackerDate;
      syncDailyQuotaTracker();
      if (prevDate !== state.meta.dailyTrackerDate) {
        renderStatsAndDecks();
        buildStudyQueue(false);
        showToast('🌅 Ngày mới! Đã mở khóa đợt từ mới hôm nay.');
      }
    }
  });

  setupFlashcardTouchGestures();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

(async function bootstrap() {
  initSpeechVoices();
  await loadInitialData();
  bindEvents();
  renderStatsAndDecks();
  buildStudyQueue(false);
  registerServiceWorker();
})();
