(() => {
  const API = '/api';
  const PASSCODE_KEY = 'mediassistAdminPasscode';

  const gate = document.getElementById('adminPasscodeGate');
  const workspace = document.getElementById('adminWorkspace');
  const passcodeForm = document.getElementById('adminPasscodeForm');
  const passcodeInput = document.getElementById('adminPasscodeInput');
  const passcodeError = document.getElementById('adminPasscodeError');

  const requestsHost = document.getElementById('requests');
  const savedSchedules = document.getElementById('savedSchedules');
  const availabilityResult = document.getElementById('availabilityResult');
  const noticeInput = document.getElementById('notice');
  const noticeResult = document.getElementById('noticeResult');
  const attendanceLogs = document.getElementById('attendanceLogs');
  const feedbackEntries = document.getElementById('feedbackEntries');

  let passcode = '';
  let activeFilter = 'All';
  let allAppointments = [];

  try {
    passcode = sessionStorage.getItem(PASSCODE_KEY) || '';
  } catch {}

  function authHeaders(extra = {}) {
    return passcode ? { ...extra, 'x-admin-passcode': passcode } : extra;
  }

  function setStatusMessage(el, text, isError = false) {
    if (!el) return;
    el.hidden = false;
    el.classList.toggle('is-error', Boolean(isError));
    el.textContent = text;
  }

  function showGate(show) {
    if (gate) gate.hidden = !show;
    if (workspace) workspace.hidden = show;
  }

  function renderAppointments() {
    requestsHost.innerHTML = '';
    const filtered = activeFilter === 'All'
      ? allAppointments
      : allAppointments.filter((x) => x.status === activeFilter);

    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'portal-muted';
      empty.textContent = activeFilter === 'All'
        ? 'No appointment requests yet.'
        : `No ${activeFilter.toLowerCase()} appointment requests.`;
      requestsHost.append(empty);
      return;
    }

    filtered.forEach((x) => {
      const row = document.createElement('div');
      row.className = 'portal-row';
      row.dataset.id = x._id;

      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${x.patientName} · ${x.doctor}`;
      const details = document.createElement('p');
      details.textContent = `${x.hospital} · ${x.appointmentDate} · ${x.visitType}`;
      const contact = document.createElement('p');
      contact.textContent = x.patientContact;
      const badge = document.createElement('span');
      badge.className = `status-pill ${String(x.status || 'Pending').toLowerCase()}`;
      badge.textContent = x.status || 'Pending';
      info.append(title, details, contact, badge);

      const actions = document.createElement('div');
      actions.className = 'portal-actions';

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'confirm';
      confirmBtn.textContent = x.status === 'Confirmed' ? 'Confirmed' : 'Confirm';
      confirmBtn.disabled = x.status === 'Confirmed';
      confirmBtn.addEventListener('click', () => setStatus(x._id, 'Confirmed'));

      const declineBtn = document.createElement('button');
      declineBtn.type = 'button';
      declineBtn.className = 'decline';
      declineBtn.textContent = x.status === 'Declined' ? 'Declined' : 'Decline';
      declineBtn.disabled = x.status === 'Declined';
      declineBtn.addEventListener('click', () => setStatus(x._id, 'Declined'));

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'delete-btn';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => deleteAppointment(x._id));

      actions.append(confirmBtn, declineBtn, deleteBtn);
      row.append(info, actions);
      requestsHost.append(row);
    });
  }

  async function loadAppointments() {
    try {
      const r = await fetch(`${API}/appointments`, { headers: authHeaders() });
      if (r.status === 401) {
        showGate(true);
        return;
      }
      const d = await r.json();
      if (!r.ok) throw new Error(d.message);
      allAppointments = d.appointments || [];

      document.getElementById('totalCount').textContent = allAppointments.length;
      document.getElementById('pendingCount').textContent = allAppointments.filter((x) => x.status === 'Pending').length;
      document.getElementById('confirmedCount').textContent = allAppointments.filter((x) => x.status === 'Confirmed').length;

      renderAppointments();
    } catch {
      requestsHost.innerHTML = '<p class="portal-muted">Could not load appointments. Check server and database connection.</p>';
    }
  }

  async function setStatus(id, status) {
    try {
      const r = await fetch(`${API}/appointments/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || 'Could not update appointment.');
      loadAppointments();
    } catch (e) {
      alert(e.message || 'Could not update appointment.');
    }
  }

  async function deleteAppointment(id) {
    try {
      const r = await fetch(`${API}/appointments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || 'Could not delete appointment.');
      loadAppointments();
    } catch (e) {
      alert(e.message || 'Could not delete appointment.');
    }
  }

  document.querySelectorAll('#appointmentFilters .filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#appointmentFilters .filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilter = btn.dataset.filter || 'All';
      renderAppointments();
    });
  });

  document.getElementById('availability')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const item = {
      doctor: document.getElementById('doc').value,
      hospital: document.getElementById('hospital').value,
      day: document.getElementById('day').value,
      startTime: document.getElementById('start').value,
      endTime: document.getElementById('end').value,
      slotMinutes: Number(document.getElementById('slot').value)
    };
    if (item.startTime >= item.endTime) {
      setStatusMessage(availabilityResult, 'End time must be later than start time.', true);
      return;
    }
    try {
      const r = await fetch(`${API}/availability`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(item)
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message);
      setStatusMessage(availabilityResult, 'Doctor availability saved.', false);
      loadSchedules();
    } catch (err) {
      setStatusMessage(availabilityResult, `${err.message} Check the server and database connection.`, true);
    }
  });

  async function loadSchedules() {
    try {
      const r = await fetch(`${API}/availability`);
      const d = await r.json();
      savedSchedules.innerHTML = '';
      const items = d.availability || [];
      if (!items.length) {
        savedSchedules.innerHTML = '<p class="portal-muted">No doctor availability schedules saved yet.</p>';
        return;
      }
      items.forEach((x) => {
        const el = document.createElement('div');
        el.className = 'portal-row';

        const copy = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${x.doctor} · ${x.day}`;
        const meta = document.createElement('p');
        meta.textContent = `${x.hospital} · ${x.startTime}–${x.endTime} · ${x.slotMinutes}-minute slots`;
        copy.append(title, meta);

        const actions = document.createElement('div');
        actions.className = 'portal-actions';
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'delete-btn';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          const delRes = await fetch(`${API}/availability/${encodeURIComponent(x._id)}`, {
            method: 'DELETE',
            headers: authHeaders()
          });
          if (delRes.ok) loadSchedules();
        });
        actions.append(delBtn);

        el.append(copy, actions);
        savedSchedules.append(el);
      });
    } catch {
      savedSchedules.innerHTML = '<p class="portal-muted">Could not load availability.</p>';
    }
  }

  async function loadAttendanceLogs() {
    try {
      const r = await fetch(`${API}/attendance`, { headers: authHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      const items = d.attendance || [];
      attendanceLogs.innerHTML = '';
      if (!items.length) {
        attendanceLogs.innerHTML = '<p class="portal-muted">No doctor attendance records yet.</p>';
        return;
      }
      items.slice(0, 12).forEach((entry) => {
        const row = document.createElement('div');
        row.className = 'portal-row';
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${entry.doctor} · ${entry.status}`;
        const meta = document.createElement('p');
        meta.textContent = `${entry.date} · Recorded ${new Date(entry.createdAt).toLocaleString()}`;
        info.append(title, meta);
        row.append(info);
        attendanceLogs.append(row);
      });
    } catch {
      attendanceLogs.innerHTML = '<p class="portal-muted">Could not load attendance logs.</p>';
    }
  }

  async function loadNotice() {
    try {
      const r = await fetch(`${API}/announcement`);
      if (!r.ok) return;
      const d = await r.json();
      if (noticeInput) noticeInput.value = d.message || '';
    } catch {}
  }

  document.getElementById('noticeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await fetch(`${API}/announcement`, {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ message: noticeInput.value })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message);
      setStatusMessage(noticeResult, noticeInput.value.trim() ? 'Notice saved and published.' : 'Notice cleared.', false);
    } catch (err) {
      setStatusMessage(noticeResult, `${err.message} Check the server and database connection.`, true);
    }
  });

  async function loadPatientFeedback() {
    try {
      const r = await fetch(`${API}/feedback`, { headers: authHeaders() });
      if (r.status === 401) return;
      const d = await r.json();
      feedbackEntries.innerHTML = '';
      if (!(d.feedback || []).length) {
        feedbackEntries.innerHTML = '<p class="portal-muted">No feedback has been submitted yet.</p>';
        return;
      }
      d.feedback.forEach((item) => {
        const row = document.createElement('article');
        row.className = 'portal-row';
        row.style.alignItems = 'flex-start';

        const body = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${item.ratingEmoji || '🙂'}  ${item.topic || 'General feedback'}`;
        const detail = document.createElement('p');
        detail.textContent = item.message || '';
        const meta = document.createElement('small');
        meta.className = 'portal-muted';
        meta.style.display = 'inline-block';
        meta.style.marginTop = '8px';
        meta.textContent = `${item.name || 'Anonymous'} · ${new Date(item.createdAt).toLocaleString()}`;
        body.append(title, detail, meta);
        row.append(body);
        feedbackEntries.append(row);
      });
    } catch {
      feedbackEntries.innerHTML = '<p class="portal-muted">Could not load feedback. Check server and database connection.</p>';
    }
  }

  function loadAll() {
    loadAppointments();
    loadSchedules();
    loadAttendanceLogs();
    loadNotice();
    loadPatientFeedback();
  }

  passcodeForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const candidate = passcodeInput.value.trim();
    try {
      const res = await fetch(`${API}/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'admin', passcode: candidate })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.valid) throw new Error(data.message || 'Incorrect passcode.');
      passcode = candidate;
      try { sessionStorage.setItem(PASSCODE_KEY, passcode); } catch {}
      showGate(false);
      loadAll();
    } catch (err) {
      setStatusMessage(passcodeError, err.message || 'Incorrect passcode.', true);
    }
  });

  async function init() {
    try {
      const res = await fetch(`${API}/auth/status`);
      const status = res.ok ? await res.json() : { adminProtected: false };
      if (status.adminProtected && !passcode) {
        showGate(true);
        return;
      }
    } catch {}
    showGate(false);
    loadAll();
  }

  init();
})();
