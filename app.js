// Frontend logic for the MediAssist Patient Portal.
const API_BASE = '/api/ai';
const LAST_CONTACT_KEY = 'mediassistLastContact';

const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const chatMessages = document.getElementById('chatMessages');
const reportFile = document.getElementById('reportFile');
const fileSelected = document.getElementById('fileSelected');
const scanProgress = document.getElementById('scanProgress');
const reportResult = document.getElementById('reportResult');
const reportText = document.getElementById('reportText');
const toast = document.getElementById('toast');
const uploadZone = document.getElementById('uploadZone');
const assistantPanel = document.getElementById('assistant');
const chatClose = document.getElementById('chatClose');
const chatHistory = [];
let toastTimer;

function showToast(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4200);
}

function setFeedbackBox(el, message, isError = false) {
  if (!el) return;
  el.hidden = false;
  el.classList.toggle('is-error', Boolean(isError));
  el.textContent = message;
}

function openAssistant({ focusInput = true } = {}) {
  if (!assistantPanel) return;
  assistantPanel.hidden = false;
  if (focusInput) chatInput?.focus();
}

chatClose?.addEventListener('click', () => {
  if (assistantPanel) assistantPanel.hidden = true;
});

document.getElementById('openAssistantBtn')?.addEventListener('click', () => openAssistant());

function addMessage(text, who = 'assistant') {
  const row = document.createElement('div');
  row.className = `message ${who === 'user' ? 'user-message' : 'assistant-message'}`;

  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = who === 'user' ? '●' : '✦';

  const content = document.createElement('div');
  content.className = 'message-content';

  const author = document.createElement('span');
  author.className = 'message-author';
  author.textContent = who === 'user' ? 'You' : 'MediAssist AI';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;

  content.append(author, bubble);
  row.append(avatar, content);
  chatMessages.appendChild(row);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return row;
}

function setChatBusy(busy) {
  const button = chatForm?.querySelector('button[type="submit"]');
  if (!button || !chatInput) return;
  button.disabled = busy;
  button.querySelector('span').textContent = busy ? 'Thinking…' : 'Send';
  chatInput.disabled = busy;
}

async function sendMessage(message) {
  const cleanMessage = String(message || '').trim();
  if (!cleanMessage) return;
  openAssistant({ focusInput: false });
  addMessage(cleanMessage, 'user');
  chatInput.value = '';
  setChatBusy(true);
  const pending = addMessage('Thinking through your question…', 'assistant');

  try {
    const response = await fetch(`${API_BASE}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: cleanMessage, history: chatHistory })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.message || `Server returned ${response.status}`);
    const reply = data.reply || data.answer || data.message || 'I could not create a response. Please try again.';
    pending.querySelector('.bubble').textContent = reply;
    chatHistory.push({ role: 'user', content: cleanMessage }, { role: 'assistant', content: reply });
    if (chatHistory.length > 12) chatHistory.splice(0, chatHistory.length - 12);
    if (data.emergency) showToast('If this is an emergency, contact your local emergency service immediately.');
  } catch (error) {
    pending.querySelector('.bubble').textContent = `${error.message || 'Unable to reach MediAssist AI.'} Please check that the server is running and try again.`;
    showToast('Could not reach AI assistant.');
  } finally {
    setChatBusy(false);
    chatInput?.focus();
    if (chatMessages) chatMessages.scrollTop = chatMessages.scrollHeight;
  }
}

chatForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage(chatInput.value);
});

document.querySelectorAll('[data-prompt]').forEach((button) => {
  button.addEventListener('click', () => sendMessage(button.dataset.prompt));
});

function showFile(file) {
  if (!file) return;
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    reportFile.value = '';
    showToast('Please choose a PNG, JPG, or WEBP image.');
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    reportFile.value = '';
    showToast('That image is larger than 8 MB. Please choose a smaller file.');
    return;
  }
  fileSelected.hidden = false;
  fileSelected.textContent = `Selected: ${file.name}`;
  analyzeReport(file);
}

reportFile?.addEventListener('change', () => showFile(reportFile.files[0]));

async function analyzeReport(file) {
  scanProgress.hidden = false;
  reportResult.hidden = true;
  const formData = new FormData();
  formData.append('report', file);
  try {
    const response = await fetch(`${API_BASE}/analyze-report`, { method: 'POST', body: formData });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.message || `Server returned ${response.status}`);
    const analysis = data.analysis || data.result || data.reply || data.text || 'No analysis was returned. Please try another clear image.';
    reportText.textContent = typeof analysis === 'string' ? analysis : JSON.stringify(analysis, null, 2);
    reportResult.hidden = false;
    reportResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) {
    reportText.textContent = `${error.message || 'Could not analyze this image.'} Make sure the MediAssist server is running and try again.`;
    reportResult.hidden = false;
    showToast('Report scan failed. Please check the server connection.');
  } finally {
    scanProgress.hidden = true;
  }
}

document.getElementById('clearResult')?.addEventListener('click', () => {
  reportResult.hidden = true;
  reportText.textContent = '';
  reportFile.value = '';
  fileSelected.hidden = true;
  fileSelected.textContent = '';
});

if (uploadZone) {
  ['dragenter', 'dragover'].forEach((eventName) => uploadZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadZone.classList.add('drag-active');
  }));
  ['dragleave', 'drop'].forEach((eventName) => uploadZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadZone.classList.remove('drag-active');
  }));
  uploadZone.addEventListener('drop', (event) => showFile(event.dataTransfer.files[0]));
}

// Voice assistant using browser speech recognition when supported.
const voiceAssistant = document.getElementById('voiceAssistant');
const voiceAssistantStatus = document.getElementById('voiceAssistantStatus');
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isListening = false;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'en-IN';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.addEventListener('start', () => {
    isListening = true;
    voiceAssistant?.classList.add('listening');
    if (voiceAssistantStatus) voiceAssistantStatus.textContent = 'Listening… speak now';
  });
  recognition.addEventListener('result', (event) => {
    const spokenText = event.results[0][0].transcript;
    if (chatInput) chatInput.value = spokenText;
    openAssistant({ focusInput: false });
    sendMessage(spokenText);
  });
  recognition.addEventListener('error', (event) => {
    if (event.error === 'not-allowed') showToast('Please allow microphone access in your browser to use voice chat.');
    else if (event.error !== 'no-speech' && event.error !== 'aborted') showToast('Voice input stopped. Please try again.');
  });
  recognition.addEventListener('end', () => {
    isListening = false;
    voiceAssistant?.classList.remove('listening');
    if (voiceAssistantStatus) voiceAssistantStatus.textContent = 'Tap to speak';
  });
}

voiceAssistant?.addEventListener('click', () => {
  openAssistant();
  if (!recognition) {
    showToast('Voice input is not supported in this browser. You can type your question in the chat.');
    return;
  }
  try {
    if (isListening) recognition.stop();
    else recognition.start();
  } catch {
    showToast('Voice input is already starting. Please try again in a moment.');
  }
});

// Sidebar navigation & active link state.
const menuButton = document.getElementById('menuButton');
const sidebar = document.getElementById('sidebar');
const sidebarLinks = [...document.querySelectorAll('.sidebar .nav-link')];

menuButton?.addEventListener('click', () => sidebar?.classList.toggle('open'));
sidebarLinks.forEach((link) => {
  link.addEventListener('click', (event) => {
    sidebarLinks.forEach((item) => item.classList.remove('active'));
    link.classList.add('active');
    sidebar?.classList.remove('open');

    if (link.getAttribute('href') === '#assistant') {
      event.preventDefault();
      openAssistant();
    }
  });
});

// Patient announcement & service health.
async function loadPortalMeta() {
  const noticeEl = document.getElementById('patientNotice');
  const aiSidebarEl = document.getElementById('sidebarAiStatus');
  const aiModeEl = document.getElementById('aiModeStatus');

  try {
    const [noticeRes, healthRes] = await Promise.all([
      fetch('/api/announcement'),
      fetch('/api/health')
    ]);
    if (noticeRes.ok) {
      const noticeData = await noticeRes.json();
      if (noticeData.message && noticeEl) {
        noticeEl.hidden = false;
        noticeEl.textContent = `Clinic announcement: ${noticeData.message}`;
      }
    }
    if (healthRes.ok) {
      const health = await healthRes.json();
      const aiLabel = health.aiConfigured ? 'Live AI connected' : 'Educational AI mode';
      if (aiSidebarEl) aiSidebarEl.textContent = aiLabel;
      if (aiModeEl) aiModeEl.innerHTML = `<i></i> ${health.aiConfigured ? 'Live AI' : 'Ready'}`;
    }
  } catch {
    if (aiSidebarEl) aiSidebarEl.textContent = 'Server offline';
  }
}

// Patient appointment request tracker.
const lookupForm = document.getElementById('lookupForm');
const lookupContact = document.getElementById('lookupContact');
const lookupResults = document.getElementById('lookupResults');
const lookupStatus = document.getElementById('lookupStatus');

function renderTrackedAppointments(items) {
  if (!lookupResults) return;
  lookupResults.innerHTML = '';
  if (!items.length) {
    setFeedbackBox(lookupStatus, 'No appointment requests found for that contact yet.', false);
    return;
  }
  if (lookupStatus) lookupStatus.hidden = true;

  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'tracker-row';

    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${item.doctor} · ${item.appointmentDate}`;
    const sub = document.createElement('p');
    sub.textContent = `${item.hospital} · ${item.visitType} · Patient: ${item.patientName}`;
    info.append(title, sub);

    const badge = document.createElement('span');
    badge.className = `status-pill ${String(item.status || 'Pending').toLowerCase()}`;
    badge.textContent = item.status || 'Pending';

    row.append(info, badge);
    lookupResults.append(row);
  });
}

async function lookupAppointments(contact) {
  const clean = String(contact || '').trim();
  if (clean.length < 3) return;
  setFeedbackBox(lookupStatus, 'Checking your appointment requests…', false);
  try {
    const res = await fetch(`/api/appointments/lookup?contact=${encodeURIComponent(clean)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Could not look up appointments.');
    renderTrackedAppointments(data.appointments || []);
  } catch (err) {
    setFeedbackBox(lookupStatus, err.message || 'Could not look up appointments.', true);
  }
}

lookupForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = lookupContact?.value.trim() || '';
  try { localStorage.setItem(LAST_CONTACT_KEY, value); } catch {}
  lookupAppointments(value);
});

// Patient appointment booking form.
const patientBookingForm = document.getElementById('bookingForm');
if (patientBookingForm) {
  const preferredDate = document.getElementById('appointmentDate');
  if (preferredDate) {
    const today = new Date();
    const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    preferredDate.min = localToday;
  }

  patientBookingForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!patientBookingForm.reportValidity()) return;

    const feedback = document.getElementById('bookingFeedback');
    const payload = {
      patientName: document.getElementById('patientName').value.trim(),
      patientContact: document.getElementById('patientContact').value.trim(),
      hospital: document.getElementById('hospitalSelect').value,
      doctor: document.getElementById('doctorSelect').value,
      appointmentDate: document.getElementById('appointmentDate').value,
      visitType: document.getElementById('visitType').value
    };
    setFeedbackBox(feedback, 'Submitting your appointment request…', false);
    try {
      const response = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || 'Could not save appointment.');
      setFeedbackBox(
        feedback,
        `Thank you, ${payload.patientName}. Your appointment request has been saved. Status: ${result.appointment.status}.`,
        false
      );
      try { localStorage.setItem(LAST_CONTACT_KEY, payload.patientContact); } catch {}
      if (lookupContact) lookupContact.value = payload.patientContact;
      lookupAppointments(payload.patientContact);
      patientBookingForm.reset();
    } catch (error) {
      setFeedbackBox(
        feedback,
        `${error.message} Make sure the Node.js server is running and the database is connected.`,
        true
      );
    }
    feedback?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

// Live Doctor Availability list.
const availabilityList = document.getElementById('availabilityList');
async function loadDoctorAvailability() {
  if (!availabilityList) return;
  try {
    const res = await fetch('/api/availability');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Could not load schedules.');
    const items = data.availability || [];
    availabilityList.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'availability-empty';
      empty.textContent = 'No doctor schedules published yet. You can still submit an appointment request above.';
      availabilityList.append(empty);
      return;
    }

    items.slice(0, 8).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'availability-row';

      const copy = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${item.doctor} · ${item.day}`;
      const meta = document.createElement('p');
      meta.textContent = `${item.hospital} · ${item.startTime}–${item.endTime} (${item.slotMinutes} min slots)`;
      copy.append(title, meta);

      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'outline-button';
      useBtn.textContent = 'Select';
      useBtn.addEventListener('click', () => {
        const docSelect = document.getElementById('doctorSelect');
        const hospSelect = document.getElementById('hospitalSelect');
        if (docSelect && [...docSelect.options].some((o) => o.value === item.doctor || o.text === item.doctor)) {
          docSelect.value = item.doctor;
        }
        if (hospSelect && [...hospSelect.options].some((o) => o.value === item.hospital || o.text === item.hospital)) {
          hospSelect.value = item.hospital;
        }
        document.getElementById('bookingForm')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        showToast(`Selected ${item.doctor} for booking.`);
      });

      row.append(copy, useBtn);
      availabilityList.append(row);
    });
  } catch {
    availabilityList.innerHTML = '<p class="availability-empty">Could not load doctor schedules right now.</p>';
  }
}

document.getElementById('availabilityRefresh')?.addEventListener('click', loadDoctorAvailability);

// Patient feedback form.
document.getElementById('feedbackForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const rating = form.querySelector('input[name="rating"]:checked')?.value || '';
  const ratingEmojis = { 5: '😍', 4: '🙂', 3: '😐', 2: '🙁', 1: '😠' };
  const item = {
    name: document.getElementById('feedbackName').value.trim(),
    topic: document.getElementById('feedbackType').value,
    message: document.getElementById('feedbackMessage').value.trim(),
    rating: Number(rating),
    ratingEmoji: ratingEmojis[rating] || '🙂'
  };
  const status = document.getElementById('feedbackStatus');
  setFeedbackBox(status, 'Sending feedback…', false);
  try {
    const response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Could not save feedback.');
    setFeedbackBox(status, 'Thank you! Your feedback has been saved.', false);
    form.reset();
  } catch (error) {
    setFeedbackBox(status, `${error.message} Please check that the server is running and the database is connected.`, true);
  }
});

// Initial load.
loadPortalMeta();
loadDoctorAvailability();
try {
  const savedContact = localStorage.getItem(LAST_CONTACT_KEY);
  if (savedContact && lookupContact) {
    lookupContact.value = savedContact;
    lookupAppointments(savedContact);
  }
} catch {}
