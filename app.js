(() => {
  "use strict";

  const cfg = window.CHRIS_CLASS_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const state = {
    mode: "login", supabase: null, user: null, profile: null,
    users: [], classes: [], classRequests: [], timetable: [], calendarEvents: [], notifications: [], notificationFilter: "all", learningSessions: [], learningStartedAt: null, learningTimer: null, learningFlight: null,
    learningMap: null, learningRouteLayer: null, learningPlaneMarker: null, learningSeat: "12A",
    learningPresenceTimer: null, learningPresenceChannel: null, busy: false
  };

  const weekdays = ["", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

  function setMessage(id, message, isError = false) {
    const el = $(id);
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("error", Boolean(isError));
  }
  function show(el, visible) { if (el) el.classList.toggle("hidden", !visible); }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll(".auth-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.mode === mode));
    show($("name-field"), mode === "signup");
    $("auth-submit").innerHTML = mode === "login" ? 'Anmelden <span>→</span>' : 'Konto erstellen <span>→</span>';
    $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
    setMessage("auth-message", "");
  }

  function showAuth() {
    show($("auth-view"), true); show($("app-view"), false); show($("logout-btn"), false); show($("notification-toggle"), false); show($("notifications-panel"), false);
    state.user = null; state.profile = null;
  }

  async function loadProfile(user) {
    const { data, error } = await state.supabase.from("cc_profiles")
      .select("user_id, display_name, role, approval_status, school_id, class_id")
      .eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Dein Profil wurde noch nicht angelegt. Bitte lade die Seite neu oder wende dich an den Admin.");
    state.user = user; state.profile = data; renderApp();
  }

  function renderApp() {
    const p = state.profile;
    show($("auth-view"), false); show($("app-view"), true); show($("logout-btn"), true); show($("notification-toggle"), true);
    $("welcome-title").textContent = `Willkommen, ${p.display_name || "zurück"}.`;
    const isAdmin = p.role === "admin" && p.approval_status === "approved";
    $("role-chip").textContent = isAdmin ? "ADMINISTRATION" : "SCHÜLERBEREICH";
    $("welcome-subtitle").textContent = isAdmin ? "Verwalte Chris Class und deine Klassen." : "Dein Schulbereich auf einen Blick.";
    show($("pending-panel"), !isAdmin && p.approval_status === "pending");
    show($("rejected-panel"), !isAdmin && ["rejected", "suspended"].includes(p.approval_status));
    show($("student-panel"), !isAdmin && p.approval_status === "approved");
    show($("admin-panel"), isAdmin);
    if (p.approval_status === "approved") loadNotifications();
    if (!isAdmin && p.approval_status === "approved") {
      loadStudentClassOptions();
      loadStudentTimetable();
      loadStudentCalendar();
      loadLearningFlights();
      updateLearningPresence();
      if (!state.learningPresenceTimer) state.learningPresenceTimer = window.setInterval(updateLearningPresence, 30000);
    }
    if (isAdmin) {
      loadUsers(); loadClasses(); loadClassRequests();
      fillTimetableClassSelect();
    }
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function statusLabel(status) {
    return ({ pending: "Wartet auf Freigabe", approved: "Freigeschaltet", rejected: "Abgelehnt", suspended: "Gesperrt" })[status] || "Unbekannter Status";
  }

  function renderUsers() {
    const query = $("user-search").value.trim().toLocaleLowerCase("de");
    const filter = $("user-filter").value;
    const users = state.users.filter(u => (filter === "all" || u.approval_status === filter) &&
      `${u.display_name || ""} ${u.user_id || ""}`.toLocaleLowerCase("de").includes(query));
    if (!users.length) { $("users-list").innerHTML = '<div class="empty-state">Keine passenden Accounts gefunden.</div>'; return; }
    $("users-list").innerHTML = users.map(u => {
      const own = u.user_id === state.user.id, admin = u.role === "admin";
      const date = u.created_at ? new Date(u.created_at).toLocaleDateString("de-DE") : "—";
      let actions = "";
      if (own) actions = '<span class="muted small">Dein Account</span>';
      else if (admin) actions = '<span class="muted small">Admin-Konto geschützt</span>';
      else if (u.approval_status === "pending") actions = `<button class="mini-button approve" data-user="${escapeHtml(u.user_id)}" data-status="approved">Freischalten</button><button class="mini-button reject" data-user="${escapeHtml(u.user_id)}" data-status="rejected">Ablehnen</button>`;
      else if (u.approval_status === "approved") actions = `<button class="mini-button reject" data-user="${escapeHtml(u.user_id)}" data-status="suspended">Sperren</button>`;
      else actions = `<button class="mini-button approve" data-user="${escapeHtml(u.user_id)}" data-status="approved">Freischalten</button>`;
      return `<div class="user-row"><div class="user-main"><div class="user-name">${escapeHtml(u.display_name || "Ohne Namen")}${admin ? " · Admin" : ""}</div><div class="user-meta">${escapeHtml(statusLabel(u.approval_status))} · Registriert ${escapeHtml(date)}</div><div class="user-meta">${escapeHtml(u.user_id)}</div></div><div class="user-actions">${actions}</div></div>`;
    }).join("");
  }

  async function loadUsers() {
    if (state.busy) return;
    $("users-list").innerHTML = '<div class="loading-line">Lade Benutzer …</div>';
    setMessage("admin-message", "");
    const { data, error } = await state.supabase.from("cc_profiles")
      .select("user_id, display_name, role, approval_status, created_at").order("created_at", { ascending: false });
    if (error) {
      $("users-list").innerHTML = '<div class="empty-state">Benutzer konnten nicht geladen werden.</div>';
      setMessage("admin-message", `${error.message} — Bitte Admin-Leserechte und RLS prüfen.`, true); return;
    }
    state.users = data || [];
    $("stat-total").textContent = state.users.length;
    $("stat-pending").textContent = state.users.filter(u => u.approval_status === "pending").length;
    $("stat-approved").textContent = state.users.filter(u => u.approval_status === "approved").length;
    $("stat-blocked").textContent = state.users.filter(u => ["rejected", "suspended"].includes(u.approval_status)).length;
    $("users-updated").textContent = `Aktualisiert: ${new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
    renderUsers();
  }

  async function updateUserStatus(userId, status, button) {
    if (!["approved", "rejected", "suspended"].includes(status)) return;
    const target = state.users.find(u => u.user_id === userId);
    if (!target || target.role === "admin" || userId === state.user.id) return;
    const label = status === "approved" ? "freischalten" : status === "rejected" ? "ablehnen" : "sperren";
    if (!confirm(`Möchtest du den Account „${target.display_name || "Ohne Namen"}“ wirklich ${label}?`)) return;
    button.disabled = true;
    const { data, error } = await state.supabase.from("cc_profiles")
      .update({ approval_status: status, updated_at: new Date().toISOString() })
      .eq("user_id", userId).neq("role", "admin").select("user_id").maybeSingle();
    if (error) { button.disabled = false; setMessage("admin-message", `Änderung fehlgeschlagen: ${error.message}`, true); return; }
    if (!data) { button.disabled = false; setMessage("admin-message", "Es wurde kein Account geändert. Bitte Admin-Berechtigungen prüfen.", true); return; }
    setMessage("admin-message", `Account wurde erfolgreich ${status === "approved" ? "freigeschaltet" : status === "rejected" ? "abgelehnt" : "gesperrt"}.`);
    await loadUsers();
  }

  function resetClassForm() {
    $("class-form").reset(); $("class-edit-id").value = "";
    $("class-form-title").textContent = "Neue Klasse anlegen"; $("class-submit").textContent = "Klasse speichern";
    show($("class-cancel"), false);
  }

  async function loadClasses() {
    $("classes-list").innerHTML = '<div class="loading-line">Lade Klassen …</div>'; setMessage("class-message", "");
    const { data, error } = await state.supabase.from("cc_classes")
      .select("id, grade, class_name, branch, school_year, active, created_at")
      .order("grade", { ascending: true }).order("class_name", { ascending: true });
    if (error) { $("classes-list").innerHTML = '<div class="empty-state">Klassen konnten nicht geladen werden.</div>'; setMessage("class-message", `${error.message} — Bitte Klassen-RLS prüfen.`, true); return; }
    state.classes = data || [];
    $("classes-count").textContent = `${state.classes.length} Klassen`;
    if (!state.classes.length) $("classes-list").innerHTML = '<div class="empty-state">Noch keine Klassen angelegt.</div>';
    else $("classes-list").innerHTML = state.classes.map(c => `<div class="class-row ${c.active ? "" : "class-inactive"}"><div><div class="class-title">${escapeHtml(c.class_name)} · Jahrgang ${escapeHtml(c.grade)}</div><div class="class-meta">${escapeHtml(c.branch || "Keine Ausbildungsrichtung")} · Schuljahr ${escapeHtml(c.school_year)} · ${c.active ? "Aktiv" : "Deaktiviert"}</div></div><div class="class-actions"><button class="mini-button approve" data-class-edit="${escapeHtml(c.id)}">Bearbeiten</button><button class="mini-button ${c.active ? "reject" : "approve"}" data-class-toggle="${escapeHtml(c.id)}">${c.active ? "Deaktivieren" : "Aktivieren"}</button></div></div>`).join("");
    fillTimetableClassSelect();
    fillCalendarClassSelect();
    await loadAdminTimetable();
    await loadAdminCalendar();
  }

  async function saveClass(event) {
    event.preventDefault();
    const id = $("class-edit-id").value, grade = Number($("class-grade").value);
    const className = $("class-name").value.trim(), branch = $("class-branch").value.trim() || null, schoolYear = $("class-year").value.trim();
    if (!grade || !className || !schoolYear) return setMessage("class-message", "Bitte Jahrgang, Klassenname und Schuljahr ausfüllen.", true);
    const payload = { grade, class_name: className, branch, school_year: schoolYear }, button = $("class-submit");
    button.disabled = true;
    try {
      const result = id
        ? await state.supabase.from("cc_classes").update(payload).eq("id", id).select("id").maybeSingle()
        : await state.supabase.from("cc_classes").insert({ ...payload, school_id: state.profile.school_id, active: true }).select("id").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Keine Klasse geändert. Bitte Admin-Berechtigungen und RLS prüfen.");
      setMessage("class-message", id ? "Klasse wurde aktualisiert." : "Klasse wurde angelegt.");
      resetClassForm(); await loadClasses();
    } catch (error) { setMessage("class-message", error.message || "Klasse konnte nicht gespeichert werden.", true); }
    finally { button.disabled = false; }
  }

  function editClass(id) {
    const c = state.classes.find(item => item.id === id); if (!c) return;
    $("class-edit-id").value = c.id; $("class-grade").value = String(c.grade); $("class-name").value = c.class_name || "";
    $("class-branch").value = c.branch || ""; $("class-year").value = c.school_year || "";
    $("class-form-title").textContent = `Klasse ${c.class_name} bearbeiten`; $("class-submit").textContent = "Änderungen speichern";
    show($("class-cancel"), true); $("class-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function toggleClass(id) {
    const c = state.classes.find(item => item.id === id); if (!c) return;
    const active = !c.active; if (!confirm(`Klasse ${c.class_name} wirklich ${active ? "aktivieren" : "deaktivieren"}?`)) return;
    const { data, error } = await state.supabase.from("cc_classes").update({ active }).eq("id", id).select("id").maybeSingle();
    if (error) return setMessage("class-message", `Änderung fehlgeschlagen: ${error.message}`, true);
    if (!data) return setMessage("class-message", "Keine Änderung gespeichert. Bitte RLS prüfen.", true);
    setMessage("class-message", `Klasse ${active ? "aktiviert" : "deaktiviert"}.`); await loadClasses();
  }

  async function loadStudentClassOptions() {
    const select = $("student-class-select"); if (!select || !state.profile) return;
    const { data, error } = await state.supabase.from("cc_classes")
      .select("id, grade, class_name, branch, school_year").eq("school_id", state.profile.school_id).eq("active", true).order("grade");
    if (error) { setMessage("student-class-request-message", error.message, true); return; }
    const classes = data || [];
    select.innerHTML = '<option value="">Klasse auswählen</option>';
    classes.forEach(c => { const o = document.createElement("option"); o.value = c.id; o.textContent = `${c.grade}. Klasse – ${c.class_name}${c.branch ? ` (${c.branch})` : ""}`; select.appendChild(o); });
    const current = classes.find(c => c.id === state.profile.class_id);
    $("student-current-class").textContent = current ? `Deine aktuelle Klasse: ${current.grade}. Klasse – ${current.class_name}` : "Dir wurde noch keine Klasse zugewiesen.";
    await loadMyClassRequest(classes);
  }

  async function loadMyClassRequest(classes = []) {
    const { data, error } = await state.supabase.from("cc_class_requests")
      .select("id, requested_class_id, status, created_at").eq("user_id", state.user.id)
      .order("created_at", { ascending: false }).limit(1);
    if (error) return;
    const request = data?.[0], message = $("student-class-request-message");
    if (!message || !request) return;
    const requested = classes.find(c => c.id === request.requested_class_id);
    const name = requested ? `${requested.grade}. Klasse – ${requested.class_name}` : "ausgewählte Klasse";
    message.textContent = request.status === "pending" ? `Dein Antrag für ${name} wird noch geprüft.`
      : request.status === "approved" ? `Dein Antrag für ${name} wurde genehmigt.` : `Dein Antrag für ${name} wurde abgelehnt. Du kannst einen neuen Antrag stellen.`;
  }

  async function submitStudentClassRequest() {
    const classId = $("student-class-select").value;
    if (!classId) return setMessage("student-class-request-message", "Bitte wähle zuerst eine Klasse aus.", true);
    const button = $("student-class-submit"); button.disabled = true;
    const { error } = await state.supabase.rpc("cc_submit_class_request", { p_class_id: classId });
    button.disabled = false;
    if (error) return setMessage("student-class-request-message", error.message, true);
    setMessage("student-class-request-message", "Dein Klassenantrag wurde erfolgreich gesendet."); await loadMyClassRequest(state.classes);
  }

  async function loadClassRequests() {
    const list = $("class-requests-list"); if (!list) return;
    list.innerHTML = '<div class="loading-line">Lade Anträge …</div>';
    const { data: requests, error } = await state.supabase.from("cc_class_requests")
      .select("id, user_id, requested_class_id, created_at").eq("status", "pending").order("created_at", { ascending: true });
    if (error) { list.textContent = error.message; return; }
    if (!requests?.length) { list.innerHTML = '<div class="empty-state">Aktuell gibt es keine offenen Klassenanträge.</div>'; return; }
    const userIds = [...new Set(requests.map(r => r.user_id))], classIds = [...new Set(requests.map(r => r.requested_class_id))];
    const [{ data: profiles }, { data: classes }] = await Promise.all([
      state.supabase.from("cc_profiles").select("user_id, display_name").in("user_id", userIds),
      state.supabase.from("cc_classes").select("id, grade, class_name, branch").in("id", classIds)
    ]);
    const pm = new Map((profiles || []).map(p => [p.user_id, p])), cm = new Map((classes || []).map(c => [c.id, c]));
    list.innerHTML = requests.map(r => {
      const p = pm.get(r.user_id), c = cm.get(r.requested_class_id);
      const cn = c ? `${c.grade}. Klasse – ${escapeHtml(c.class_name)}${c.branch ? ` (${escapeHtml(c.branch)})` : ""}` : "Unbekannte Klasse";
      return `<div class="class-row"><div><strong>${escapeHtml(p?.display_name || "Unbekannter Schüler")}</strong><div class="class-meta">Beantragt: ${cn}</div></div><div class="class-actions"><button class="mini-button approve" data-class-request-action="approve" data-request-id="${escapeHtml(r.id)}">Genehmigen</button><button class="mini-button reject" data-class-request-action="reject" data-request-id="${escapeHtml(r.id)}">Ablehnen</button></div></div>`;
    }).join("");
  }

  async function handleClassRequestAction(requestId, action, button) {
    button.disabled = true;
    const fn = action === "approve" ? "cc_approve_class_request" : "cc_reject_class_request";
    const { error } = await state.supabase.rpc(fn, { p_request_id: requestId });
    if (error) { button.disabled = false; setMessage("class-requests-message", error.message, true); return; }
    setMessage("class-requests-message", action === "approve" ? "Klassenantrag genehmigt." : "Klassenantrag abgelehnt.");
    await loadClassRequests(); await loadUsers();
  }

  function fillTimetableClassSelect() {
    const select = $("timetable-class"); if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">Klasse auswählen</option>';
    state.classes.filter(c => c.active).forEach(c => {
      const option = document.createElement("option"); option.value = c.id;
      option.textContent = `${c.class_name} · Jahrgang ${c.grade}`; select.appendChild(option);
    });
    if (state.classes.some(c => c.id === selected && c.active)) select.value = selected;
  }

  function resetTimetableForm() {
    $("timetable-form").reset(); $("timetable-edit-id").value = "";
    $("timetable-submit").textContent = "Stunde speichern"; show($("timetable-cancel"), false);
  }

  async function loadAdminTimetable() {
    const classId = $("timetable-class").value, list = $("admin-timetable");
    if (!classId) { list.innerHTML = '<div class="empty-state">Wähle eine Klasse aus, um ihren Stundenplan zu sehen.</div>'; return; }
    list.innerHTML = '<div class="loading-line">Lade Stundenplan …</div>';
    const { data, error } = await state.supabase.from("cc_timetable_entries")
      .select("id, class_id, weekday, period, subject, room, starts_at, ends_at, teacher")
      .eq("class_id", classId).order("weekday").order("period");
    if (error) { list.textContent = `Stundenplan konnte nicht geladen werden: ${error.message}`; return; }
    state.timetable = data || [];
    renderAdminTimetable();
  }

  function renderAdminTimetable() {
    const list = $("admin-timetable");
    if (!state.timetable.length) { list.innerHTML = '<div class="empty-state">Für diese Klasse gibt es noch keine Unterrichtsstunden.</div>'; return; }
    list.innerHTML = state.timetable.map(e => `<div class="class-row"><div><div class="class-title">${escapeHtml(weekdays[e.weekday] || "Unbekannt")} · ${escapeHtml(e.period)}. Stunde – ${escapeHtml(e.subject)}</div><div class="class-meta">${escapeHtml(e.starts_at ? e.starts_at.slice(0,5) : "Zeit offen")}${e.ends_at ? `–${escapeHtml(e.ends_at.slice(0,5))}` : ""} · Raum ${escapeHtml(e.room || "—")} · ${escapeHtml(e.teacher || "Kein Lehrer eingetragen")}</div></div><div class="class-actions"><button class="mini-button approve" data-timetable-edit="${escapeHtml(e.id)}">Bearbeiten</button><button class="mini-button reject" data-timetable-delete="${escapeHtml(e.id)}">Löschen</button></div></div>`).join("");
  }

  async function saveTimetableEntry(event) {
    event.preventDefault();
    const classId = $("timetable-class").value, id = $("timetable-edit-id").value;
    const start = $("timetable-start").value || null, end = $("timetable-end").value || null;
    if (!classId || !$("timetable-subject").value.trim()) return setMessage("timetable-admin-message", "Bitte Klasse und Fach angeben.", true);
    if (start && end && start >= end) return setMessage("timetable-admin-message", "Die Endzeit muss nach der Startzeit liegen.", true);
    const payload = {
      class_id: classId, weekday: Number($("timetable-weekday").value), period: Number($("timetable-period").value),
      subject: $("timetable-subject").value.trim(), teacher: $("timetable-teacher").value.trim() || null,
      room: $("timetable-room").value.trim() || null, starts_at: start, ends_at: end
    };
    const button = $("timetable-submit"); button.disabled = true;
    try {
      const result = id
        ? await state.supabase.from("cc_timetable_entries").update(payload).eq("id", id).select("id").maybeSingle()
        : await state.supabase.from("cc_timetable_entries").insert(payload).select("id").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Keine Unterrichtsstunde gespeichert. Bitte Admin-RLS prüfen.");
      setMessage("timetable-admin-message", id ? "Unterrichtsstunde aktualisiert." : "Unterrichtsstunde gespeichert.");
      resetTimetableForm(); await loadAdminTimetable();
    } catch (err) { setMessage("timetable-admin-message", err.message || "Speichern fehlgeschlagen.", true); }
    finally { button.disabled = false; }
  }

  function editTimetableEntry(id) {
    const e = state.timetable.find(x => x.id === id); if (!e) return;
    $("timetable-edit-id").value = e.id; $("timetable-class").value = e.class_id;
    $("timetable-weekday").value = String(e.weekday); $("timetable-period").value = String(e.period);
    $("timetable-subject").value = e.subject || ""; $("timetable-teacher").value = e.teacher || "";
    $("timetable-room").value = e.room || ""; $("timetable-start").value = e.starts_at ? e.starts_at.slice(0,5) : "";
    $("timetable-end").value = e.ends_at ? e.ends_at.slice(0,5) : "";
    $("timetable-submit").textContent = "Änderungen speichern"; show($("timetable-cancel"), true);
    $("timetable-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function deleteTimetableEntry(id) {
    const entry = state.timetable.find(x => x.id === id); if (!entry) return;
    if (!confirm(`${entry.subject} am ${weekdays[entry.weekday]} wirklich löschen?`)) return;
    const { error } = await state.supabase.from("cc_timetable_entries").delete().eq("id", id);
    if (error) { setMessage("timetable-admin-message", error.message, true); return; }
    setMessage("timetable-admin-message", "Unterrichtsstunde gelöscht."); await loadAdminTimetable();
  }

  async function loadStudentTimetable() {
    const classId = state.profile?.class_id, list = $("student-timetable");
    if (!classId) { $("student-timetable-class").textContent = "Dir wurde noch keine Klasse zugewiesen."; list.innerHTML = '<div class="empty-state">Sobald du einer Klasse zugeordnet bist, erscheint hier dein Stundenplan.</div>'; return; }
    const c = await state.supabase.from("cc_classes").select("class_name, grade").eq("id", classId).maybeSingle();
    $("student-timetable-class").textContent = c.data ? `Stundenplan für ${c.data.class_name} · Jahrgang ${c.data.grade}` : "Dein Klassenstundenplan";
    list.innerHTML = '<div class="loading-line">Lade Stundenplan …</div>';
    const { data, error } = await state.supabase.from("cc_timetable_entries")
      .select("id, weekday, period, subject, room, starts_at, ends_at, teacher")
      .eq("class_id", classId).order("weekday").order("period");
    if (error) { list.textContent = `Stundenplan konnte nicht geladen werden: ${error.message}`; return; }
    if (!data?.length) { list.innerHTML = '<div class="empty-state">Für deine Klasse wurde noch kein Stundenplan eingetragen.</div>'; return; }
    list.innerHTML = data.map(e => `<div class="timetable-entry"><div class="timetable-time">${escapeHtml(e.starts_at ? e.starts_at.slice(0,5) : `${e.period}. Std.`)}${e.ends_at ? `–${escapeHtml(e.ends_at.slice(0,5))}` : ""}</div><div><div class="timetable-subject">${escapeHtml(weekdays[e.weekday] || "Unbekannt")} · ${escapeHtml(e.period)}. Stunde · ${escapeHtml(e.subject)}</div><div class="timetable-detail">Raum ${escapeHtml(e.room || "—")} · ${escapeHtml(e.teacher || "Lehrer nicht eingetragen")}</div></div></div>`).join("");
  }


  const calendarTypes = {
    schulaufgabe: "Schulaufgabe", kasl: "KASL", test: "Test",
    referat: "Referat / Präsentation", abgabe: "Abgabe", sonstiges: "Sonstiges"
  };

  function fillCalendarClassSelect() {
    const select = $("calendar-class"); if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">Klasse auswählen</option>';
    state.classes.filter(c => c.active).forEach(c => {
      const option = document.createElement("option");
      option.value = c.id;
      option.textContent = `${c.class_name} · Jahrgang ${c.grade}`;
      select.appendChild(option);
    });
    if (state.classes.some(c => c.id === selected && c.active)) select.value = selected;
  }

  function formatCalendarDate(value) {
    if (!value) return "Datum offen";
    return new Date(value).toLocaleString("de-DE", {
      weekday: "short", day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
  }

  function renderCalendarItem(event, admin = false) {
    const category = calendarTypes[event.event_type] || "Sonstiges";
    const date = formatCalendarDate(event.starts_at);
    const end = event.ends_at ? ` – ${formatCalendarDate(event.ends_at)}` : "";
    const description = event.description
      ? `<div class="calendar-description">${escapeHtml(event.description)}</div>` : "";
    const actions = admin
      ? `<div class="class-actions"><button class="mini-button approve" data-calendar-edit="${escapeHtml(event.id)}">Bearbeiten</button><button class="mini-button reject" data-calendar-delete="${escapeHtml(event.id)}">Löschen</button></div>`
      : "";
    return `<div class="calendar-row"><div><span class="calendar-kind">${escapeHtml(category)}</span><div class="class-title">${escapeHtml(event.title)}</div><div class="class-meta">${escapeHtml(date + end)}</div>${description}</div>${actions}</div>`;
  }

  async function loadStudentCalendar() {
    const list = $("student-calendar");
    if (!list) return;
    const classId = state.profile?.class_id;
    if (!classId) {
      list.innerHTML = '<div class="empty-state">Sobald dir eine Klasse zugewiesen wurde, erscheinen hier ihre Termine.</div>';
      return;
    }
    list.innerHTML = '<div class="loading-line">Lade Termine …</div>';
    const { data, error } = await state.supabase.from("cc_calendar_events")
      .select("id, title, description, starts_at, ends_at, event_type")
      .eq("class_id", classId).eq("visibility", "class").eq("status", "approved")
      .order("starts_at", { ascending: true });
    if (error) {
      list.innerHTML = '<div class="empty-state">Termine konnten nicht geladen werden.</div>';
      setMessage("student-calendar-message", error.message, true);
      return;
    }
    const now = new Date().toISOString();
    const upcoming = (data || []).filter(e => !e.ends_at || e.ends_at >= now || e.starts_at >= now);
    list.innerHTML = upcoming.length
      ? upcoming.map(e => renderCalendarItem(e)).join("")
      : '<div class="empty-state">Für deine Klasse sind aktuell keine zukünftigen Termine eingetragen.</div>';
    setMessage("student-calendar-message", "");
  }

  function resetCalendarForm() {
    $("calendar-form").reset();
    $("calendar-edit-id").value = "";
    $("calendar-submit").textContent = "Termin speichern";
    show($("calendar-cancel"), false);
  }

  async function loadAdminCalendar() {
    const list = $("admin-calendar");
    const classId = $("calendar-class")?.value;
    if (!list) return;
    if (!classId) {
      list.innerHTML = '<div class="empty-state">Wähle eine Klasse aus, um ihre Termine zu sehen.</div>';
      state.calendarEvents = [];
      return;
    }
    list.innerHTML = '<div class="loading-line">Lade Termine …</div>';
    const { data, error } = await state.supabase.from("cc_calendar_events")
      .select("id, class_id, title, description, starts_at, ends_at, event_type, visibility, status")
      .eq("class_id", classId).order("starts_at", { ascending: true });
    if (error) {
      list.innerHTML = `<div class="empty-state">Termine konnten nicht geladen werden: ${escapeHtml(error.message)}</div>`;
      return;
    }
    state.calendarEvents = data || [];
    list.innerHTML = state.calendarEvents.length
      ? state.calendarEvents.map(e => renderCalendarItem(e, true)).join("")
      : '<div class="empty-state">Für diese Klasse gibt es noch keine Termine.</div>';
  }

  async function saveCalendarEvent(event) {
    event.preventDefault();
    const classId = $("calendar-class").value;
    const id = $("calendar-edit-id").value;
    const title = $("calendar-title").value.trim();
    const startValue = $("calendar-start").value;
    const endValue = $("calendar-end").value;
    if (!classId || !title || !startValue) {
      return setMessage("calendar-admin-message", "Bitte Klasse, Titel und Beginn angeben.", true);
    }
    const startsAt = new Date(startValue).toISOString();
    const endsAt = endValue ? new Date(endValue).toISOString() : null;
    if (endsAt && endsAt <= startsAt) {
      return setMessage("calendar-admin-message", "Das Ende muss nach dem Beginn liegen.", true);
    }
    const payload = {
      class_id: classId,
      school_id: state.profile.school_id,
      created_by: state.user.id,
      title,
      description: $("calendar-description").value.trim() || null,
      starts_at: startsAt,
      ends_at: endsAt,
      event_type: $("calendar-type").value,
      visibility: "class",
      status: "approved"
    };
    const button = $("calendar-submit");
    button.disabled = true;
    try {
      const result = id
        ? await state.supabase.from("cc_calendar_events").update(payload).eq("id", id).select("id").maybeSingle()
        : await state.supabase.from("cc_calendar_events").insert(payload).select("id").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Kein Termin gespeichert. Bitte Admin-Rechte und RLS prüfen.");
      setMessage("calendar-admin-message", id ? "Termin aktualisiert." : "Termin gespeichert.");
      resetCalendarForm();
      await loadAdminCalendar();
    } catch (error) {
      setMessage("calendar-admin-message", error.message || "Termin konnte nicht gespeichert werden.", true);
    } finally {
      button.disabled = false;
    }
  }

  function editCalendarEvent(id) {
    const event = state.calendarEvents.find(e => e.id === id);
    if (!event) return;
    $("calendar-edit-id").value = event.id;
    $("calendar-class").value = event.class_id;
    $("calendar-type").value = event.event_type || "sonstiges";
    $("calendar-title").value = event.title || "";
    $("calendar-description").value = event.description || "";
    const toLocalInput = value => {
      if (!value) return "";
      const d = new Date(value);
      const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
      return local.toISOString().slice(0, 16);
    };
    $("calendar-start").value = toLocalInput(event.starts_at);
    $("calendar-end").value = toLocalInput(event.ends_at);
    $("calendar-submit").textContent = "Änderungen speichern";
    show($("calendar-cancel"), true);
    $("calendar-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function deleteCalendarEvent(id) {
    const event = state.calendarEvents.find(e => e.id === id);
    if (!event || !confirm(`„${event.title}“ wirklich löschen?`)) return;
    const { error } = await state.supabase.from("cc_calendar_events").delete().eq("id", id);
    if (error) {
      setMessage("calendar-admin-message", error.message, true);
      return;
    }
    setMessage("calendar-admin-message", "Termin gelöscht.");
    await loadAdminCalendar();
  }


  function learningLevel(totalXp) {
    const xp = Math.max(0, Number(totalXp) || 0);
    const level = Math.floor(xp / 100) + 1;
    return { level, current: xp % 100, remaining: 100 - (xp % 100), total: xp };
  }

  const learningCities = {
    nuernberg: { name: "Nürnberg", country: "Deutschland", x: 510, y: 205, lat: 49.4521, lon: 11.0767 },
    paris: { name: "Paris", country: "Frankreich", x: 475, y: 215, lat: 48.8566, lon: 2.3522 },
    london: { name: "London", country: "Vereinigtes Königreich", x: 460, y: 190, lat: 51.5072, lon: -0.1276 },
    rom: { name: "Rom", country: "Italien", x: 520, y: 250, lat: 41.9028, lon: 12.4964 },
    madrid: { name: "Madrid", country: "Spanien", x: 450, y: 265, lat: 40.4168, lon: -3.7038 },
    istanbul: { name: "Istanbul", country: "Türkei", x: 565, y: 235, lat: 41.0082, lon: 28.9784 },
    newyork: { name: "New York", country: "USA", x: 275, y: 205, lat: 40.7128, lon: -74.006 },
    losangeles: { name: "Los Angeles", country: "USA", x: 205, y: 235, lat: 34.0522, lon: -118.2437 },
    tokyo: { name: "Tokio", country: "Japan", x: 790, y: 230, lat: 35.6762, lon: 139.6503 },
    dubai: { name: "Dubai", country: "VAE", x: 610, y: 280, lat: 25.2048, lon: 55.2708 },
    sydney: { name: "Sydney", country: "Australien", x: 805, y: 390, lat: -33.8688, lon: 151.2093 },
    kapstadt: { name: "Kapstadt", country: "Südafrika", x: 545, y: 390, lat: -33.9249, lon: 18.4241 }
  };
  function cityLabel(id) { const c = learningCities[id]; return c ? `${c.name}, ${c.country}` : "—"; }
  function initLearningMap() {
    const host = $("learning-map-real");
    if (!host || !window.L || state.learningMap) return;
    state.learningMap = L.map(host, { zoomControl: true, scrollWheelZoom: false }).setView([35, 15], 2);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 8, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(state.learningMap);
    state.learningRouteLayer = L.layerGroup().addTo(state.learningMap);
    updateLearningRoute();
    window.setTimeout(() => state.learningMap && state.learningMap.invalidateSize(), 250);
  }
  function updateLearningRoute() {
    const fromId = $("learning-origin")?.value || "nuernberg";
    const toId = $("learning-destination")?.value || "paris";
    const from = learningCities[fromId], to = learningCities[toId];
    if (!from || !to) return;
    const a = $("learning-origin-label"), b = $("learning-destination-label");
    if (a) a.textContent = cityLabel(fromId);
    if (b) b.textContent = cityLabel(toId);
    const km = $("learning-distance");
    const R=6371, rad=v=>v*Math.PI/180;
    const dLat=rad(to.lat-from.lat), dLon=rad(to.lon-from.lon);
    const h=Math.sin(dLat/2)**2+Math.cos(rad(from.lat))*Math.cos(rad(to.lat))*Math.sin(dLon/2)**2;
    const distance=Math.round(2*R*Math.asin(Math.sqrt(h)));
    if(km) km.textContent=`ca. ${distance.toLocaleString("de-DE")} km`;
    if (state.learningMap && state.learningRouteLayer) {
      state.learningRouteLayer.clearLayers();
      const p1=[from.lat,from.lon], p2=[to.lat,to.lon];
      L.marker(p1).bindPopup(`<b>Abflug</b><br>${escapeHtml(cityLabel(fromId))}`).addTo(state.learningRouteLayer);
      L.marker(p2).bindPopup(`<b>Ankunft</b><br>${escapeHtml(cityLabel(toId))}`).addTo(state.learningRouteLayer);
      const points=[p1,p2];
      L.polyline(points,{color:"#79baff",weight:4,dashArray:"9 9",opacity:.95}).addTo(state.learningRouteLayer);
      const mid=[(from.lat+to.lat)/2,(from.lon+to.lon)/2];
      L.marker(mid,{icon:L.divIcon({className:"learning-plane-marker",html:"✈",iconSize:[28,28],iconAnchor:[14,14]})}).addTo(state.learningRouteLayer);
      state.learningMap.fitBounds(L.latLngBounds(points),{padding:[35,35],maxZoom:5});
    }
  }
  function renderSeatMap() {
    const root=$("learning-seat-map"); if(!root) return;
    const letters=["A","B","C","D","E","F"], rows=Array.from({length:24},(_,i)=>i+1);
    root.innerHTML=`<div class="seat-cabin-label">COCKPIT</div><div class="seat-grid">${rows.map(n=>
      `<div class="seat-row"><span class="seat-row-number">${n}</span>${letters.map((letter,i)=>{
        const id=`${n}${letter}`, aisle=i===2;
        const blocked=(n===1&&["A","F"].includes(letter))||(n===7&&letter==="C")||(n===18&&letter==="D");
        const selected=state.learningSeat===id;
        return `${aisle?'<span class="seat-aisle"></span>':""}<button type="button" class="seat ${blocked?"seat-unavailable":""} ${selected?"seat-selected":""}" data-seat="${id}" ${blocked?"disabled":""} aria-pressed="${selected}">${letter}</button>`;
      }).join("")}</div>`).join("")}</div><div class="seat-legend"><span>Frei</span><span class="selected-key">Ausgewählt</span><span class="unavailable-key">Belegt</span></div>`;
    root.querySelectorAll("[data-seat]").forEach(btn=>btn.addEventListener("click",()=>{
      state.learningSeat=btn.dataset.seat; renderSeatMap();
      const label=$("learning-seat-selected"); if(label) label.textContent=`Sitzplatz ${state.learningSeat}`;
    }));
    const label=$("learning-seat-selected"); if(label) label.textContent=`Sitzplatz ${state.learningSeat}`;
  }
  function playArrivalSound() {
    if ($("learning-sound-toggle")?.checked === false) return;
    try {
      const Ctx=window.AudioContext||window.webkitAudioContext; if(!Ctx)return;
      const ctx=new Ctx(), now=ctx.currentTime;
      [660,880,1046].forEach((freq,i)=>{
        const osc=ctx.createOscillator(), gain=ctx.createGain();
        osc.frequency.value=freq; osc.type="sine";
        gain.gain.setValueAtTime(.0001,now+i*.18);
        gain.gain.exponentialRampToValueAtTime(.12,now+i*.18+.04);
        gain.gain.exponentialRampToValueAtTime(.0001,now+i*.18+.45);
        osc.connect(gain);gain.connect(ctx.destination);osc.start(now+i*.18);osc.stop(now+i*.18+.5);
      });
      window.setTimeout(()=>ctx.close(),1200);
    } catch(e) {}
  }
  async function updateLearningPresence() {
    if(!state.user||!state.supabase||state.profile?.approval_status!=="approved")return;
    const presence={user_id:state.user.id,display_name:state.profile.display_name||"Schüler",last_seen:new Date().toISOString()};
    await state.supabase.from("cc_learning_presence").upsert(presence,{onConflict:"user_id"});
    const {data,error}=await state.supabase.from("cc_learning_presence")
      .select("user_id,display_name,last_seen").neq("user_id",state.user.id)
      .gte("last_seen",new Date(Date.now()-90000).toISOString()).order("display_name");
    const list=$("learning-partners-list"); if(!list)return;
    if(error){list.innerHTML='<div class="empty-state">Online-Lernpartner sind noch nicht verfügbar. Bitte Lernflug-SQL aktualisieren.</div>';return;}
    if(!data?.length){list.innerHTML='<div class="empty-state">Gerade ist kein anderer Lernpartner online.</div>';return;}
    const query=($("learning-partner-search")?.value||"").trim().toLocaleLowerCase("de");
    const matches=data.filter(p=>(p.display_name||"Schüler").toLocaleLowerCase("de").includes(query));
    if(!matches.length){list.innerHTML='<div class="empty-state">Kein passender Lernpartner online.</div>';return;}
    list.innerHTML=matches.map(p=>`<div class="learning-partner"><span class="online-dot"></span><strong>${escapeHtml(p.display_name||"Schüler")}</strong><span>Online</span></div>`).join("");
  }
  function renderLearningFlights() {
    const sessions = state.learningSessions || [];
    const totalMinutes = sessions.reduce((sum, item) => sum + Number(item.duration_minutes || 0), 0);
    const totalXp = sessions.reduce((sum, item) => sum + Number(item.xp_earned || 0), 0);
    const level = learningLevel(totalXp);
    if (!$ ("learning-level")) return;
    $("learning-level").textContent = `Level ${level.level}`;
    $("learning-xp").textContent = `${totalXp} XP`;
    $("learning-minutes").textContent = `${totalMinutes} Min.`;
    $("learning-flight-count").textContent = String(sessions.length);
    $("learning-progress-fill").style.width = `${level.current}%`;
    $("learning-progress-label").textContent = `${level.current} / 100 XP bis Level ${level.level + 1}`;
    const list = $("learning-history");
    if (!sessions.length) list.innerHTML = '<div class="empty-state">Noch keine Lernflüge. Plane deine erste Reise!</div>';
    else list.innerHTML = sessions.slice(0, 12).map(item => `
      <div class="learning-history-row">
        <div><strong>✈ ${escapeHtml(item.departure_city || "Start")} → ${escapeHtml(item.destination_city || "Ziel")}</strong><div class="learning-history-meta">${escapeHtml(item.subject)} · ${escapeHtml(item.goal || "Lerneinheit")} · ${escapeHtml(new Date(item.created_at).toLocaleDateString("de-DE", { dateStyle: "medium" }))}</div></div>
        <div class="learning-history-result"><strong>+${Number(item.xp_earned)} XP</strong><span>${Number(item.duration_minutes)} Min.</span></div>
      </div>`).join("");
    updateLearningTimer();
  }
  async function loadLearningFlights() {
    if (!state.user || !state.supabase) return;
    const { data, error } = await state.supabase.from("cc_learning_sessions")
      .select("id, subject, goal, duration_minutes, xp_earned, departure_city, destination_city, created_at")
      .eq("user_id", state.user.id).order("created_at", { ascending: false }).limit(100);
    if (error) {
      $("learning-history").innerHTML = `<div class="empty-state">Lernflug-Daten konnten nicht geladen werden: ${escapeHtml(error.message)}. Bitte das neue Lernflug-Update-SQL ausführen.</div>`;
      setMessage("learning-message", "Die Lernflug-Datenbank muss aktualisiert werden.", true); return;
    }
    state.learningSessions = data || []; setMessage("learning-message", ""); renderLearningFlights();
  }
  function formatLearningTime(seconds) {
    const h=Math.floor(seconds/3600), m=Math.floor((seconds%3600)/60), sec=seconds%60;
    return [h,m,sec].map(value=>String(value).padStart(2,"0")).join(":");
  }
  function updateLearningTimer() {
    const timer=$("learning-timer"); if(!timer)return;
    if(!state.learningStartedAt){timer.textContent="00:00:00";show($("learning-start"),true);show($("learning-finish"),false);show($("learning-active"),false);return;}
    const elapsed=Math.max(0,Math.floor((Date.now()-state.learningStartedAt)/1000));
    timer.textContent=formatLearningTime(elapsed);
    show($("learning-start"),false);show($("learning-finish"),true);show($("learning-active"),true);
    const planned=Number(state.learningFlight?.planned||0)*60;
    const remaining=Math.max(0,planned-elapsed);
    const remain=$("learning-remaining");
    if(remain)remain.textContent=remaining>0?`Geplante Ankunft in ${formatLearningTime(remaining)}`:"Geplante Flugzeit erreicht – du kannst weiterlernen oder landen.";
    const bar=$("learning-flight-progress");
    if(bar)bar.style.width=`${planned?Math.min(100,elapsed/planned*100):100}%`;
  }
  function startLearningFlight() {
    const subject=$("learning-subject").value, goal=$("learning-goal").value.trim();
    const origin=$("learning-origin").value, destination=$("learning-destination").value;
    const aircraft=$("learning-aircraft").value, mode=$("learning-mode").value, planned=Number($("learning-duration").value);
    if(!subject)return setMessage("learning-message","Bitte wähle zuerst ein Fach aus.",true);
    if(!goal)return setMessage("learning-message","Gib dein Lernziel ein.",true);
    if(!origin||!destination||origin===destination)return setMessage("learning-message","Bitte wähle zwei unterschiedliche Städte.",true);
    if(!aircraft||!mode||!planned)return setMessage("learning-message","Bitte vervollständige deine Flugauswahl.",true);
    state.learningFlight={subject,goal,origin:cityLabel(origin),destination:cityLabel(destination),originId:origin,destinationId:destination,aircraft,mode,planned,seat:state.learningSeat,extraMinutes:0};
    $("learning-active-subject").textContent=`${subject} · ${cityLabel(origin)} → ${cityLabel(destination)}`;
    $("learning-active-goal").textContent=`${goal} · ${aircraft} · Sitz ${state.learningSeat} · ${mode} · geplant ${planned} Min.`;
    show($("learning-preflight"),false);show($("learning-inflight"),true);
    state.learningStartedAt=Date.now();setMessage("learning-message","Boarding abgeschlossen. Guten Lernflug!");
    updateLearningTimer();state.learningTimer=window.setInterval(updateLearningTimer,1000);
  }
  function extendLearningFlight() {
    if(!state.learningFlight)return;
    const input=$("learning-extension-minutes"),mins=Math.max(1,Math.min(180,Number(input?.value)||5));
    state.learningFlight.extraMinutes+=mins;
    state.learningFlight.planned+=mins;
    updateLearningTimer();
    setMessage("learning-message",`Flug um ${mins} Minuten verlängert. Neue geplante Flugzeit: ${state.learningFlight.planned} Minuten.`);
  }
  async function finishLearningFlight() {
    if(!state.learningStartedAt||!state.user||!state.learningFlight)return;
    const elapsedSeconds=Math.max(0,Math.floor((Date.now()-state.learningStartedAt)/1000));
    const duration=Math.max(1,Math.ceil(elapsedSeconds/60));
    const button=$("learning-finish");button.disabled=true;
    try {
      const f=state.learningFlight;
      const {error}=await state.supabase.rpc("cc_finish_learning_flight",{
        p_subject:f.subject,p_goal:f.goal,p_duration_minutes:duration,
        p_departure_city:f.origin,p_destination_city:f.destination,p_aircraft:f.aircraft,p_learning_mode:f.mode,p_planned_minutes:f.planned
      });
      if(error)throw error;
      if(state.learningTimer)window.clearInterval(state.learningTimer);
      state.learningTimer=null;state.learningStartedAt=null;state.learningFlight=null;
      playArrivalSound();
      $("learning-goal").value="";show($("learning-inflight"),false);show($("learning-preflight"),true);
      updateLearningTimer();setMessage("learning-message",`Willkommen am Ziel! ${duration} Min. gelernt · +${duration*2} XP`);
      await loadLearningFlights();
    } catch(error){setMessage("learning-message",`Speichern fehlgeschlagen: ${error.message}`,true);}
    finally{button.disabled=false;}
  }

  function notificationCategory(type) {
    const categories = {
      calendar: "Kalender",
      timetable: "Stundenplan",
      class_request: "Klassenantrag",
      general: "Allgemein"
    };
    return categories[type] || "Sonstiges";
  }

  function renderNotifications() {
    const list = $("notifications-list");
    const count = $("notification-count");
    const summary = $("notifications-summary");
    if (!list || !count) return;
    const unread = state.notifications.filter(n => !n.read_at).length;
    count.textContent = unread > 99 ? "99+" : String(unread);
    count.classList.toggle("hidden", unread === 0);
    if (summary) summary.textContent = `${unread} ungelesen · ${state.notifications.length} insgesamt`;

    const visible = state.notifications.filter(n => {
      if (state.notificationFilter === "unread") return !n.read_at;
      if (state.notificationFilter === "read") return Boolean(n.read_at);
      return true;
    });
    if (!visible.length) {
      const messages = {
        all: "Du hast noch keine Benachrichtigungen.",
        unread: "Alles erledigt – keine ungelesenen Benachrichtigungen.",
        read: "Noch keine gelesenen Benachrichtigungen."
      };
      list.innerHTML = `<div class="empty-state">${messages[state.notificationFilter] || messages.all}</div>`;
      return;
    }
    list.innerHTML = visible.map(n => `
      <div class="notification-item ${n.read_at ? "notification-read" : "notification-unread"}">
        <div class="notification-copy">
          <span class="notification-category">${escapeHtml(notificationCategory(n.notification_type))}</span>
          <strong>${escapeHtml(n.title)}</strong>
          ${n.body ? `<p>${escapeHtml(n.body)}</p>` : ""}
          <span>${escapeHtml(new Date(n.created_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }))}</span>
        </div>
        ${n.read_at ? '<span class="notification-status">Gelesen</span>' : `<button class="mini-button approve" type="button" data-notification-read="${escapeHtml(n.id)}">Gelesen</button>`}
      </div>`).join("");
  }

  async function loadNotifications() {
    if (!state.user || !state.supabase) return;
    const list = $("notifications-list");
    if (list) list.innerHTML = '<div class="loading-line">Lade Benachrichtigungen …</div>';
    const { data, error } = await state.supabase.from("cc_notifications")
      .select("id, title, body, notification_type, created_at, read_at")
      .eq("user_id", state.user.id)
      .order("created_at", { ascending: false }).limit(40);
    if (error) {
      if (list) list.innerHTML = `<div class="empty-state">Benachrichtigungen konnten nicht geladen werden: ${escapeHtml(error.message)}</div>`;
      return;
    }
    state.notifications = data || [];
    renderNotifications();
  }

  async function markNotificationRead(id, button) {
    if (button) button.disabled = true;
    const { data, error } = await state.supabase.from("cc_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id).eq("user_id", state.user.id).is("read_at", null)
      .select("id").maybeSingle();
    if (error) {
      if (button) button.disabled = false;
      return;
    }
    if (data) {
      const item = state.notifications.find(n => n.id === id);
      if (item) item.read_at = new Date().toISOString();
      renderNotifications();
    }
  }

  async function markAllNotificationsRead() {
    if (!state.user || !state.supabase) return;
    const unreadIds = state.notifications.filter(n => !n.read_at).map(n => n.id);
    if (!unreadIds.length) return;
    const timestamp = new Date().toISOString();
    const { error } = await state.supabase.from("cc_notifications")
      .update({ read_at: timestamp })
      .eq("user_id", state.user.id)
      .is("read_at", null);
    if (error) {
      const summary = $("notifications-summary");
      if (summary) summary.textContent = `Fehler: ${error.message}`;
      return;
    }
    state.notifications.forEach(n => { if (!n.read_at) n.read_at = timestamp; });
    renderNotifications();
  }

  async function handleAuth(event) {
    event.preventDefault(); setMessage("auth-message", "");
    const email = $("email").value.trim(), password = $("password").value, submit = $("auth-submit");
    submit.disabled = true;
    try {
      if (state.mode === "signup") {
        const displayName = $("display-name").value.trim(); if (!displayName) throw new Error("Bitte gib einen Anzeigenamen ein.");
        const { data, error } = await state.supabase.auth.signUp({ email, password, options: { data: { display_name: displayName } } });
        if (error) throw error;
        if (data.session) await loadProfile(data.user);
        else setMessage("auth-message", "Registrierung angelegt. Bitte bestätige gegebenenfalls deine E-Mail-Adresse. Danach kannst du dich anmelden.");
      } else {
        const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
        if (error) throw error; await loadProfile(data.user);
      }
    } catch (err) { setMessage("auth-message", err.message || "Es ist ein Fehler aufgetreten.", true); }
    finally { submit.disabled = false; }
  }

  async function init() {
    if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      $("connection-state").textContent = "Konfiguration fehlt";
      setMessage("auth-message", "Supabase-Konfiguration konnte nicht geladen werden. Bitte config.js prüfen.", true); return;
    }
    state.supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    $("connection-state").innerHTML = "<i></i> Verbunden"; $("connection-state").classList.add("online");
    document.querySelectorAll(".auth-tab").forEach(tab => tab.addEventListener("click", () => setMode(tab.dataset.mode)));
    $("auth-form").addEventListener("submit", handleAuth);
    $("logout-btn").addEventListener("click", async () => {
      if(state.learningTimer)window.clearInterval(state.learningTimer);
      if(state.learningPresenceTimer)window.clearInterval(state.learningPresenceTimer);
      if(state.user)await state.supabase.from("cc_learning_presence").delete().eq("user_id",state.user.id);
      state.learningTimer=null;state.learningPresenceTimer=null;state.learningStartedAt=null;
      await state.supabase.auth.signOut();showAuth();
    });
    $("notification-toggle").addEventListener("click", () => {
      const panel = $("notifications-panel");
      const opening = panel.classList.contains("hidden");
      show(panel, opening);
      $("notification-toggle").setAttribute("aria-expanded", String(opening));
      if (opening) loadNotifications();
    });
    $("notifications-list").addEventListener("click", event => {
      const button = event.target.closest("button[data-notification-read]");
      if (button) markNotificationRead(button.dataset.notificationRead, button);
    });
    $("notifications-refresh").addEventListener("click", loadNotifications);
    $("notifications-mark-all").addEventListener("click", markAllNotificationsRead);
    document.querySelectorAll("[data-notification-filter]").forEach(button => {
      button.addEventListener("click", () => {
        state.notificationFilter = button.dataset.notificationFilter;
        document.querySelectorAll("[data-notification-filter]").forEach(item => {
          const active = item === button;
          item.classList.toggle("active", active);
          item.setAttribute("aria-pressed", String(active));
        });
        renderNotifications();
      });
    });
    $("learning-start").addEventListener("click", startLearningFlight);
    $("learning-origin").addEventListener("change", updateLearningRoute);
    $("learning-destination").addEventListener("change", updateLearningRoute);
    $("learning-extend").addEventListener("click", extendLearningFlight);
    $("learning-partner-search").addEventListener("input", updateLearningPresence);
    renderSeatMap();
    initLearningMap();
    updateLearningPresence();
    state.learningPresenceTimer=window.setInterval(updateLearningPresence,30000);
    $("learning-finish").addEventListener("click", finishLearningFlight);
    $("learning-refresh").addEventListener("click", loadLearningFlights);
    $("refresh-users").addEventListener("click", loadUsers);
    $("refresh-classes").addEventListener("click", loadClasses);
    $("class-form").addEventListener("submit", saveClass);
    $("class-cancel").addEventListener("click", resetClassForm);
    $("classes-list").addEventListener("click", event => {
      const edit = event.target.closest("button[data-class-edit]"), toggle = event.target.closest("button[data-class-toggle]");
      if (edit) editClass(edit.dataset.classEdit); if (toggle) toggleClass(toggle.dataset.classToggle);
    });
    $("user-search").addEventListener("input", renderUsers); $("user-filter").addEventListener("change", renderUsers);
    $("users-list").addEventListener("click", event => {
      const button = event.target.closest("button[data-user][data-status]");
      if (button) updateUserStatus(button.dataset.user, button.dataset.status, button);
    });
    $("class-requests-list").addEventListener("click", event => {
      const button = event.target.closest("button[data-class-request-action][data-request-id]");
      if (button) handleClassRequestAction(button.dataset.requestId, button.dataset.classRequestAction, button);
    });
    $("student-class-submit").addEventListener("click", submitStudentClassRequest);
    $("refresh-student-timetable").addEventListener("click", loadStudentTimetable);
    $("refresh-admin-timetable").addEventListener("click", loadAdminTimetable);
    $("refresh-student-calendar").addEventListener("click", loadStudentCalendar);
    $("refresh-admin-calendar").addEventListener("click", loadAdminCalendar);
    $("calendar-class").addEventListener("change", () => { resetCalendarForm(); loadAdminCalendar(); });
    $("calendar-form").addEventListener("submit", saveCalendarEvent);
    $("calendar-cancel").addEventListener("click", resetCalendarForm);
    $("admin-calendar").addEventListener("click", event => {
      const edit = event.target.closest("button[data-calendar-edit]");
      const del = event.target.closest("button[data-calendar-delete]");
      if (edit) editCalendarEvent(edit.dataset.calendarEdit);
      if (del) deleteCalendarEvent(del.dataset.calendarDelete);
    });
    $("timetable-class").addEventListener("change", () => { resetTimetableForm(); loadAdminTimetable(); });
    $("timetable-form").addEventListener("submit", saveTimetableEntry);
    $("timetable-cancel").addEventListener("click", resetTimetableForm);
    $("admin-timetable").addEventListener("click", event => {
      const edit = event.target.closest("button[data-timetable-edit]");
      const del = event.target.closest("button[data-timetable-delete]");
      if (edit) editTimetableEntry(edit.dataset.timetableEdit);
      if (del) deleteTimetableEntry(del.dataset.timetableDelete);
    });
    $("refresh-class-requests").addEventListener("click", loadClassRequests);
    $("reset-password").addEventListener("click", async () => {
      const email = $("email").value.trim();
      if (!email) return setMessage("auth-message", "Bitte gib zuerst deine E-Mail-Adresse ein.", true);
      const { error } = await state.supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      setMessage("auth-message", error ? error.message : "Falls ein Konto zu dieser Adresse existiert, wurde eine E-Mail zum Zurücksetzen versendet.", Boolean(error));
    });
    const { data: { session } } = await state.supabase.auth.getSession();
    if (session?.user) {
      try { await loadProfile(session.user); } catch (err) { setMessage("auth-message", err.message, true); showAuth(); }
    } else showAuth();
    window.setInterval(() => { if (state.user) loadNotifications(); }, 60000);
    state.supabase.auth.onAuthStateChange(async (event, sessionNow) => {
      if (event === "SIGNED_OUT") showAuth();
      else if (event === "SIGNED_IN" && sessionNow?.user && !state.profile) {
        try { await loadProfile(sessionNow.user); } catch (err) { setMessage("auth-message", err.message, true); }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();