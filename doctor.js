(() => {
  const API = '/api';
  const DOCTOR_KEY = 'mediassistActiveDoctor';
  const PASSCODE_KEY = 'mediassistDoctorPasscode';

  const gate = document.getElementById('doctorPasscodeGate');
  const workspace = document.getElementById('doctorWorkspace');
  const passcodeForm = document.getElementById('doctorPasscodeForm');
  const passcodeInput = document.getElementById('doctorPasscodeInput');
  const passcodeError = document.getElementById('doctorPasscodeError');

  const doctorSelect = document.getElementById('doctorProfileSelect');
  const activeDoctorLabel = document.getElementById('activeDoctorLabel');
  const appointmentsHost = document.getElementById('doctorAppointmentsList');
  const attendanceResult = document.getElementById('attendanceResult');
  const attendanceHistory = document.getElementById('attendanceHistory');
  const availabilityResult = document.getElementById('doctorAvailabilityResult');
  const schedulesHost = document.getElementById('doctorSchedulesList');

  let passcode = '';
  try {
    passcode = sessionStorage.getItem(PASSCODE_KEY) || '';
    const savedDoctor = localStorage.getItem(DOCTOR_KEY);
    if (savedDoctor && doctorSelect && [...doctorSelect.options].some((o) => o.value === savedDoctor || o.text === savedDoctor)) {
      doctorSelect.value = savedDoctor;
    }
  } catch {}

  function authHeaders(extra = {}) {
    return passcode ? { ...extra, 'x-doctor-passcode': passcode } : extra;
  }

  function currentDoctor() {
    return doctorSelect ? doctorSelect.value : 'Dr. Riya Sharma';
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

  async function loadAppointments() {
    const doctor = currentDoctor();
    if (activeDoctorLabel) activeDoctorLabel.textContent = doctor;

    try {
      const res = await fetch(`${API}/appointments?doctor=${encodeURIComponent(doctor)}`, {
        headers: authHeaders()
      });
      if (res.status === 401) {
        showGate(true);
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not load appointments.');

      const items = data.appointments || [];
      document.getElementById('docTotalCount').textContent = items.length;
      document.getElementById('docPendingCount').textContent = items.filter((x) => x.status === 'Pending').length;
      document.getElementById('docConfirmedCount').textContent = items.filter((x) => x.status === 'Confirmed').length;

      appointmentsHost.innerHTML = '';
      if (!items.length) {
        appointmentsHost.innerHTML = '<p class="portal-muted">No appointment requests assigned to this doctor yet.</p>';
        return;
      }

      items.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'portal-row';

        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${item.patientName} · ${item.appointmentDate}`;
        const detail = document.createElement('p');
        detail.textContent = `${item.hospital} · ${item.visitType} · Contact: ${item.patientContact}`;
        info.append(title, detail);

        const actions = document.createElement('div');
        actions.className = 'portal-actions';

        const badge = document.createElement('span');
        badge.className = `status-pill ${String(item.status || 'Pending').toLowerCase()}`;
        badge.textContent = item.status || 'Pending';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.textContent = item.status === 'Confirmed' ? 'Confirmed' : 'Confirm';
        confirmBtn.disabled = item.status === 'Confirmed';
        confirmBtn.addEventListener('click', () => updateAppointmentStatus(item._id, 'Confirmed'));

        const declineBtn = document.createElement('button');
        declineBtn.type = 'button';
        declineBtn.className = 'decline-btn';
        declineBtn.textContent = item.status === 'Declined' ? 'Declined' : 'Decline';
        declineBtn.disabled = item.status === 'Declined';
        declineBtn.addEventListener('click', () => updateAppointmentStatus(item._id, 'Declined'));

        actions.append(badge, confirmBtn, declineBtn);
        row.append(info, actions);
        appointmentsHost.append(row);
      });
    } catch (err) {
      appointmentsHost.innerHTML = `<p class="portal-muted">${err.message || 'Could not load appointments.'}</p>`;
    }
  }

  async function updateAppointmentStatus(id, status) {
    try {
      const res = await fetch(`${API}/appointments/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not update status.');
      await loadAppointments();
    } catch (err) {
      alert(err.message || 'Could not update appointment status.');
    }
  }

  async function loadAttendance() {
    const doctor = currentDoctor();
    try {
      const res = await fetch(`${API}/attendance?doctor=${encodeURIComponent(doctor)}`, {
        headers: authHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      const items = data.attendance || [];
      attendanceHistory.innerHTML = '';
      if (!items.length) {
        attendanceHistory.innerHTML = '<p class="portal-muted">No attendance logs saved for this doctor yet.</p>';
        return;
      }
      items.slice(0, 5).forEach((entry) => {
        const row = document.createElement('div');
        row.className = 'portal-row';
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${entry.date} · ${entry.status}`;
        const meta = document.createElement('p');
        meta.textContent = `${entry.doctor} · Logged ${new Date(entry.createdAt).toLocaleString()}`;
        info.append(title, meta);
        row.append(info);
        attendanceHistory.append(row);
      });
    } catch {}
  }

  async function loadSchedules() {
    const doctor = currentDoctor();
    try {
      const res = await fetch(`${API}/availability?doctor=${encodeURIComponent(doctor)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not load availability.');
      const items = data.availability || [];
      schedulesHost.innerHTML = '';
      if (!items.length) {
        schedulesHost.innerHTML = '<p class="portal-muted">No availability slots saved for this doctor yet.</p>';
        return;
      }
      items.forEach((slot) => {
        const row = document.createElement('div');
        row.className = 'portal-row';

        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${slot.day} · ${slot.startTime}–${slot.endTime}`;
        const meta = document.createElement('p');
        meta.textContent = `${slot.hospital} · ${slot.slotMinutes}-minute slots`;
        info.append(title, meta);

        const actions = document.createElement('div');
        actions.className = 'portal-actions';
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'decline-btn';
        delBtn.textContent = 'Remove';
        delBtn.addEventListener('click', async () => {
          const delRes = await fetch(`${API}/availability/${encodeURIComponent(slot._id)}`, {
            method: 'DELETE',
            headers: authHeaders()
          });
          if (delRes.ok) loadSchedules();
        });
        actions.append(delBtn);

        row.append(info, actions);
        schedulesHost.append(row);
      });
    } catch (err) {
      schedulesHost.innerHTML = `<p class="portal-muted">${err.message || 'Could not load availability.'}</p>`;
    }
  }

  async function loadAll() {
    await Promise.all([loadAppointments(), loadAttendance(), loadSchedules()]);
  }

  doctorSelect?.addEventListener('change', () => {
    try { localStorage.setItem(DOCTOR_KEY, currentDoctor()); } catch {}
    setStatusMessage(attendanceResult, '', false);
    attendanceResult.textContent = '';
    availabilityResult.textContent = '';
    loadAll();
  });

  document.getElementById('attendanceForm')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const res = await fetch(`${API}/attendance`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          doctor: currentDoctor(),
          status: document.getElementById('attendance').value
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not save attendance.');
      setStatusMessage(attendanceResult, `Attendance saved: ${data.attendance.status} (${data.attendance.date}).`, false);
      loadAttendance();
    } catch (err) {
      setStatusMessage(attendanceResult, `${err.message} Check server and database connection.`, true);
    }
  });

  document.getElementById('doctorAvailability')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const from = document.getElementById('availableFrom').value;
    const to = document.getElementById('availableTo').value;
    if (from >= to) {
      setStatusMessage(availabilityResult, 'Please choose an end time later than the start time.', true);
      return;
    }
    try {
      const res = await fetch(`${API}/availability`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          doctor: currentDoctor(),
          hospital: document.getElementById('availableHospital').value,
          day: document.getElementById('availableDay').value,
          startTime: from,
          endTime: to,
          slotMinutes: Number(document.getElementById('availableSlot').value)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Could not save availability.');
      setStatusMessage(availabilityResult, 'Availability saved to database.', false);
      loadSchedules();
    } catch (err) {
      setStatusMessage(availabilityResult, `${err.message} Check server and database connection.`, true);
    }
  });

  passcodeForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const candidate = passcodeInput.value.trim();
    try {
      const res = await fetch(`${API}/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'doctor', passcode: candidate })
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
      const status = res.ok ? await res.json() : { doctorProtected: false };
      if (status.doctorProtected && !passcode) {
        showGate(true);
        return;
      }
    } catch {}
    showGate(false);
    loadAll();
  }

  init();
})();
