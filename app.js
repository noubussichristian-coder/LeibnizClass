(() => {
  "use strict";

  const cfg = window.CHRIS_CLASS_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const state = {
    mode: "login", supabase: null, user: null, profile: null,
    users: [], classes: [], classRequests: [], timetable: [], calendarEvents: [], notifications: [], notificationFilter: "all", tasks: [], grades: [], vocabCards: [], taskFilter: "open", vocabIndex: 0, vocabFlipped: false, learningSessions: [], learningStartedAt: null, learningTimer: null, learningFlight: null, presenceTimer: null, presenceVisible: false, busy: false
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
    document.body.classList.toggle("cc-admin-role",isAdmin);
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
      loadTasks(); loadGrades(); loadVocabCards();
      startLearningPresence();
    }
    if (isAdmin) {
      loadUsers(); loadClasses(); loadClassRequests();
      fillTimetableClassSelect();
      ccFillAdminMaterialClasses();
    }
    ccSetPage("overview");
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
    ccFillAdminMaterialClasses();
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
    nuernberg: { name: "Nürnberg", country: "Deutschland", lat: 49.4521, lng: 11.0767 },
    paris: { name: "Paris", country: "Frankreich", lat: 48.8566, lng: 2.3522 },
    london: { name: "London", country: "Vereinigtes Königreich", lat: 51.5072, lng: -0.1276 },
    rom: { name: "Rom", country: "Italien", lat: 41.9028, lng: 12.4964 },
    madrid: { name: "Madrid", country: "Spanien", lat: 40.4168, lng: -3.7038 },
    istanbul: { name: "Istanbul", country: "Türkei", lat: 41.0082, lng: 28.9784 },
    newyork: { name: "New York", country: "USA", lat: 40.7128, lng: -74.0060 },
    losangeles: { name: "Los Angeles", country: "USA", lat: 34.0522, lng: -118.2437 },
    tokyo: { name: "Tokio", country: "Japan", lat: 35.6762, lng: 139.6503 },
    dubai: { name: "Dubai", country: "VAE", lat: 25.2048, lng: 55.2708 },
    sydney: { name: "Sydney", country: "Australien", lat: -33.8688, lng: 151.2093 },
    kapstadt: { name: "Kapstadt", country: "Südafrika", lat: -33.9249, lng: 18.4241 }
  };
  let learningMap = null, learningRouteLayer = null, learningOriginMarker = null, learningDestinationMarker = null, learningPlaneMarker = null;
  let learningFlightMap = null, learningFlightLayer = null, learningFlightPlane = null;
  function cityLabel(id) { const c = learningCities[id]; return c ? `${c.name}, ${c.country}` : "—"; }
  function greatCircleKm(a, b) {
    const rad = value => value * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }
  function initLearningMap() {
    const element = $("learning-world-map");
    if (!element || !window.L || learningMap) return;
    learningMap = L.map(element, { worldCopyJump: true, zoomControl: true, scrollWheelZoom: false }).setView([25, 10], 2);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 8, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(learningMap);
    learningRouteLayer = L.layerGroup().addTo(learningMap);
    updateLearningRoute();
    window.setTimeout(() => learningMap && learningMap.invalidateSize(), 150);
  }
  function updateLearningRoute() {
    const fromId = $("learning-origin")?.value || "nuernberg";
    const toId = $("learning-destination")?.value || "paris";
    const from = learningCities[fromId], to = learningCities[toId];
    if (!from || !to) return;
    const a = $("learning-origin-label"), b = $("learning-destination-label");
    if (a) a.textContent = cityLabel(fromId);
    if (b) b.textContent = cityLabel(toId);
    const distance = Math.round(greatCircleKm(from, to));
    const km = $("learning-distance");
    if (km) km.textContent = `${distance.toLocaleString("de-DE")} km`;
    if (!learningMap || !window.L) return;
    learningRouteLayer.clearLayers();
    const start = [from.lat, from.lng], end = [to.lat, to.lng];
    const midpoint = [(from.lat + to.lat) / 2, (from.lng + to.lng) / 2];
    const originIcon = L.divIcon({ className: "learning-map-pin", html: '<span class="learning-pin-origin"></span>', iconSize: [18, 18], iconAnchor: [9, 9] });
    const destinationIcon = L.divIcon({ className: "learning-map-pin", html: '<span class="learning-pin-destination"></span>', iconSize: [18, 18], iconAnchor: [9, 9] });
    learningOriginMarker = L.marker(start, { icon: originIcon }).bindTooltip(`Abflug: ${cityLabel(fromId)}`).addTo(learningRouteLayer);
    learningDestinationMarker = L.marker(end, { icon: destinationIcon }).bindTooltip(`Ankunft: ${cityLabel(toId)}`).addTo(learningRouteLayer);
    L.polyline([start, midpoint, end], { color: "#8ccaff", weight: 3, opacity: .95, dashArray: "9 9" }).addTo(learningRouteLayer);
    const planeIcon = L.divIcon({ className: "learning-plane-pin", html: '<span>✈</span>', iconSize: [30, 30], iconAnchor: [15, 15] });
    learningPlaneMarker = L.marker(midpoint, { icon: planeIcon, interactive: false }).addTo(learningRouteLayer);
    learningMap.fitBounds(L.latLngBounds([start, end]).pad(.28), { maxZoom: 5, animate: true });
  }
  function renderLearningSeats() {
    const grid = $("learning-seat-grid"); if (!grid) return;
    const letters = ["A", "B", "C", "D", "E", "F"];
    const rows = [];
    for (let row = 1; row <= 12; row++) {
      for (let col = 0; col < 7; col++) {
        if (col === 3) { rows.push('<span class="learning-seat aisle" aria-hidden="true"></span>'); continue; }
        const letter = letters[col < 3 ? col : col - 1];
        const seat = `${row}${letter}`;
        rows.push(`<button type="button" class="learning-seat${seat === (state.selectedLearningSeat || "12A") ? " selected" : ""}" data-learning-seat="${seat}" aria-pressed="${seat === (state.selectedLearningSeat || "12A")}">${seat}</button>`);
      }
    }
    grid.innerHTML = rows.join("");
    $("learning-selected-seat").textContent = state.selectedLearningSeat || "12A";
  }
  function selectLearningSeat(seat) {
    state.selectedLearningSeat = seat;
    renderLearningSeats();
  }
  function initLearningFlightMap() {
    const element = $("learning-flight-map");
    if (!element || !window.L || learningFlightMap) return;
    learningFlightMap = L.map(element, { worldCopyJump: true, zoomControl: false, scrollWheelZoom: false, dragging: false, doubleClickZoom: false, touchZoom: false }).setView([25, 10], 2);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 7, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(learningFlightMap);
    learningFlightLayer = L.layerGroup().addTo(learningFlightMap);
  }
  function flightPosition(progress) {
    const f = state.learningFlight;
    const from = learningCities[f.originKey], to = learningCities[f.destinationKey];
    if (!from || !to) return [0, 0];
    // Spherical interpolation keeps the aircraft on a believable great-circle route.
    const rad = n => n * Math.PI / 180, deg = n => n * 180 / Math.PI;
    const lat1 = rad(from.lat), lon1 = rad(from.lng), lat2 = rad(to.lat), lon2 = rad(to.lng);
    const d = 2 * Math.asin(Math.sqrt(Math.sin((lat2-lat1)/2)**2 + Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2));
    if (d < 1e-8) return [from.lat, from.lng];
    const A = Math.sin((1-progress)*d)/Math.sin(d), B = Math.sin(progress*d)/Math.sin(d);
    const x = A*Math.cos(lat1)*Math.cos(lon1)+B*Math.cos(lat2)*Math.cos(lon2);
    const y = A*Math.cos(lat1)*Math.sin(lon1)+B*Math.cos(lat2)*Math.sin(lon2);
    const z = A*Math.sin(lat1)+B*Math.sin(lat2);
    return [deg(Math.atan2(z, Math.sqrt(x*x+y*y))), deg(Math.atan2(y,x))];
  }
  function currentFlightProgress(now = Date.now()) {
    const f = state.learningFlight; if (!f) return 0;
    const segment = Math.min(1, Math.max(0, (now - f.segmentStartedAt) / f.segmentDurationMs));
    return f.progressStart + (1 - f.progressStart) * segment;
  }
  function updateLearningFlightMap(progress) {
    if (!learningFlightMap || !state.learningFlight || !window.L) return;
    const f = state.learningFlight, from = learningCities[f.originKey], to = learningCities[f.destinationKey];
    if (!from || !to) return;
    if (!learningFlightLayer) learningFlightLayer = L.layerGroup().addTo(learningFlightMap);
    const start = [from.lat, from.lng], end = [to.lat, to.lng];
    if (!learningFlightPlane) {
      learningFlightLayer.clearLayers();
      const routePoints = Array.from({ length: 61 }, (_, index) => flightPosition(index / 60));
      L.polyline(routePoints, { color: "#8ccaff", weight: 3, opacity: .8, dashArray: "10 10" }).addTo(learningFlightLayer);
      L.circleMarker(start, { radius: 6, color: "#d5eaff", fillColor: "#8ccaff", fillOpacity: 1, weight: 2 }).addTo(learningFlightLayer);
      L.circleMarker(end, { radius: 6, color: "#d6fff0", fillColor: "#75e0b5", fillOpacity: 1, weight: 2 }).addTo(learningFlightLayer);
      const icon = L.divIcon({ className: "learning-plane-pin", html: '<span>✈</span>', iconSize: [34,34], iconAnchor: [17,17] });
      learningFlightPlane = L.marker(start, { icon, interactive: false, zIndexOffset: 1000 }).addTo(learningFlightLayer);
      learningFlightMap.fitBounds(L.latLngBounds([start, end]).pad(.25), { maxZoom: 5, animate: false });
    }
    learningFlightPlane.setLatLng(flightPosition(progress));
  }
  function showLearningFlightMode(active) {
    document.body.classList.toggle("learning-flight-active", active);
    show($("learning-inflight"), active);
    show($("learning-preflight"), !active);
    if (active) {
      initLearningFlightMap();
      window.setTimeout(() => { if (learningFlightMap) learningFlightMap.invalidateSize(); updateLearningFlightMap(currentFlightProgress()); }, 180);
    } else {
      learningFlightPlane = null;
      if (learningFlightLayer) learningFlightLayer.clearLayers();
    }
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
    const timer=$("learning-timer"); if(!timer) return;
    if(!state.learningStartedAt || !state.learningFlight){ timer.textContent="00:00:00"; return; }
    const now = Date.now(), elapsed = Math.max(0, Math.floor((now-state.learningStartedAt)/1000));
    timer.textContent = formatLearningTime(elapsed);
    const progress = currentFlightProgress(now);
    updateLearningFlightMap(progress);
    const pct = Math.min(100, Math.round(progress*100));
    if ($("learning-flight-progress")) $("learning-flight-progress").textContent = `${pct} %`;
    if (progress >= 1 && !state.learningFlight.finishing && !state.learningFlight.saveFailed) finishLearningFlight();
  }
  function startLearningFlight() {
    const subject=$("learning-subject").value, goal=$("learning-goal").value.trim();
    const originKey=$("learning-origin").value, destinationKey=$("learning-destination").value;
    const aircraft=$("learning-aircraft").value, mode=$("learning-mode").value, planned=Number($("learning-duration").value);
    if(!subject) return setMessage("learning-message","Bitte wähle zuerst ein Fach aus.",true);
    if(!goal) return setMessage("learning-message","Gib dein Lernziel ein.",true);
    if(!originKey || !destinationKey || originKey===destinationKey) return setMessage("learning-message","Bitte wähle zwei unterschiedliche Städte.",true);
    if(!aircraft || !mode || !planned) return setMessage("learning-message","Bitte vervollständige deine Flugauswahl.",true);
    const origin=learningCities[originKey], destination=learningCities[destinationKey];
    if(!origin || !destination) return setMessage("learning-message","Die ausgewählte Flugroute ist ungültig.",true);
    const now=Date.now(), seat=state.selectedLearningSeat || "12A";
    state.learningFlight={subject,goal,origin:origin.name,destination:destination.name,originKey,destinationKey,aircraft,mode,planned,seat,progressStart:0,segmentStartedAt:now,segmentDurationMs:planned*60000,finishing:false};
    state.learningStartedAt=now;
    $("learning-active-subject").textContent=`${subject} · ${origin.name} → ${destination.name}`;
    $("learning-active-goal").textContent=`${goal} · ${aircraft} · ${mode} · Sitzplatz ${seat}`;
    $("learning-flight-route-title").textContent=`${origin.name} → ${destination.name}`;
    $("learning-flight-seat-label").textContent=`Sitzplatz ${seat} · ${aircraft}`;
    $("learning-flight-origin").textContent=origin.name;
    $("learning-flight-destination").textContent=destination.name;
    $("learning-flight-progress").textContent="0 %";
    $("learning-add-minutes").value="10";
    showLearningFlightMode(true);
    setMessage("learning-message","Boarding abgeschlossen. Guten Lernflug!");
    updateLearningTimer();
    if(state.learningTimer) window.clearInterval(state.learningTimer);
    state.learningTimer=window.setInterval(updateLearningTimer,1000);
  }
  function addLearningFlightTime() {
    const input=$("learning-add-minutes"), minutes=Number(input?.value);
    if(!state.learningFlight || !Number.isSafeInteger(minutes) || minutes<1) {
      if(input) input.focus();
      return;
    }
    const now=Date.now(), progress=currentFlightProgress(now);
    state.learningFlight.progressStart=progress;
    state.learningFlight.segmentStartedAt=now;
    state.learningFlight.segmentDurationMs=minutes*60000;
    state.learningFlight.saveFailed=false;
    updateLearningTimer();
    const button=$("learning-add-time");
    const old=button.textContent; button.textContent=`+${minutes} Min. hinzugefügt`;
    window.setTimeout(()=>{ if(button) button.textContent=old; },1600);
  }
  async function abortLearningFlight() {
    if(!state.learningStartedAt || !state.learningFlight) return;
    if(!window.confirm("Möchtest du diesen Lernflug wirklich abbrechen? Der Flug wird nicht gespeichert und du erhältst dafür keine XP.")) return;
    if(state.learningTimer) window.clearInterval(state.learningTimer);
    state.learningTimer=null; state.learningStartedAt=null; state.learningFlight=null;
    showLearningFlightMode(false);
    setMessage("learning-message","Der Lernflug wurde abgebrochen. Es wurden keine XP gutgeschrieben.");
    updateLearningTimer();
  }
  async function finishLearningFlight() {
    if(!state.learningStartedAt||!state.user||!state.learningFlight||state.learningFlight.finishing)return;
    state.learningFlight.finishing=true;
    const duration=Math.max(1,Math.floor((Date.now()-state.learningStartedAt)/60000));
    const f=state.learningFlight;
    try {
      const {error}=await state.supabase.rpc("cc_finish_learning_flight",{
        p_subject:f.subject,p_goal:f.goal,p_duration_minutes:duration,
        p_departure_city:f.origin,p_destination_city:f.destination,p_aircraft:f.aircraft,p_learning_mode:f.mode,p_planned_minutes:f.planned
      });
      if(error)throw error;
      if(state.learningTimer)window.clearInterval(state.learningTimer);
      state.learningTimer=null;state.learningStartedAt=null;state.learningFlight=null;
      showLearningFlightMode(false);
      $("learning-goal").value="";
      setMessage("learning-message",`Du bist angekommen! ${duration} Min. gelernt · +${duration*2} XP`);
      await loadLearningFlights();
    } catch(error){
      if(state.learningFlight) { state.learningFlight.finishing=false; state.learningFlight.saveFailed=true; }
      setMessage("learning-message",`Speichern fehlgeschlagen: ${error.message}. Du kannst den Flug abbrechen oder Zeit hinzufügen, um es erneut zu versuchen.`,true);
    }
  }

  async function setLearningPresenceVisible(visible) {
    if (!state.user || !state.profile || state.profile.approval_status !== "approved") return;
    const payload = {
      user_id: state.user.id,
      school_id: state.profile.school_id,
      display_name: state.profile.display_name || "Schüler",
      is_visible: Boolean(visible),
      last_seen: new Date().toISOString()
    };
    const { error } = await state.supabase.from("cc_learning_presence").upsert(payload, { onConflict: "user_id" });
    if (error) {
      setMessage("learning-partner-message", `Online-Status konnte nicht gespeichert werden: ${error.message}. Bitte das Lernpartner-SQL ausführen.`, true);
      return;
    }
    state.presenceVisible = Boolean(visible);
    const toggle = $("learning-presence-toggle");
    if (toggle) {
      toggle.checked = state.presenceVisible;
      $("learning-presence-state").textContent = state.presenceVisible ? "Für Lernpartner sichtbar" : "Unsichtbar";
    }
    if (state.presenceVisible) await refreshLearningPartners();
    else if ($("learning-partners-list")) $("learning-partners-list").innerHTML = '<div class="empty-state">Du bist gerade unsichtbar. Aktiviere deinen Online-Status, um Lernpartner zu finden.</div>';
  }

  async function refreshLearningPartners() {
    const list = $("learning-partners-list");
    if (!list || !state.user || !state.profile || !state.presenceVisible) return;
    const cutoff = new Date(Date.now() - 90000).toISOString();
    const { data, error } = await state.supabase.from("cc_learning_presence")
      .select("user_id, display_name, last_seen")
      .eq("school_id", state.profile.school_id)
      .eq("is_visible", true)
      .gte("last_seen", cutoff)
      .neq("user_id", state.user.id)
      .order("display_name", { ascending: true });
    if (error) {
      list.innerHTML = '<div class="empty-state">Lernpartner konnten nicht geladen werden. Bitte prüfe die RLS-Regeln des Lernpartner-SQLs.</div>';
      setMessage("learning-partner-message", error.message, true);
      return;
    }
    const partners = data || [];
    if (!partners.length) {
      list.innerHTML = '<div class="empty-state">Gerade ist niemand anderes sichtbar. Schau später noch einmal vorbei.</div>';
      return;
    }
    list.innerHTML = partners.map(person => `<div class="learning-partner-row"><span class="learning-partner-dot"></span><div class="learning-partner-info"><strong>${escapeHtml(person.display_name || "Schüler")}</strong><span>Online · ${escapeHtml(new Date(person.last_seen).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }))} zuletzt aktualisiert</span></div><span class="learning-partner-tag">Online</span></div>`).join("");
  }

  async function heartbeatLearningPresence() {
    if (!state.user || !state.profile || state.profile.approval_status !== "approved") return;
    const payload = {
      user_id: state.user.id,
      school_id: state.profile.school_id,
      display_name: state.profile.display_name || "Schüler",
      is_visible: state.presenceVisible,
      last_seen: new Date().toISOString()
    };
    const { error } = await state.supabase.from("cc_learning_presence").upsert(payload, { onConflict: "user_id" });
    if (!error && state.presenceVisible) await refreshLearningPartners();
  }

  function startLearningPresence() {
    if (state.presenceTimer) window.clearInterval(state.presenceTimer);
    state.presenceTimer = window.setInterval(heartbeatLearningPresence, 30000);
    heartbeatLearningPresence();
  }

  async function stopLearningPresence() {
    if (state.presenceTimer) window.clearInterval(state.presenceTimer);
    state.presenceTimer = null;
    if (state.user && state.supabase) {
      await state.supabase.from("cc_learning_presence").update({ is_visible: false, last_seen: new Date().toISOString() }).eq("user_id", state.user.id);
    }
    state.presenceVisible = false;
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


  // Persönliche Lernmodule: alle Datensätze sind über auth.uid() getrennt.
  function taskFormReset() { $("task-form").reset(); $("task-edit-id").value = ""; $("task-submit").textContent = "Aufgabe speichern"; show($("task-cancel"), false); }
  async function loadTasks() {
    if (!state.user) return;
    const { data, error } = await state.supabase.from("cc_tasks").select("*").order("completed", {ascending:true}).order("due_at", {ascending:true, nullsFirst:false}).order("created_at", {ascending:false});
    if (error) { $("tasks-list").innerHTML = '<div class="empty-state">Aufgaben konnten nicht geladen werden.</div>'; setMessage("task-message", error.message, true); return; }
    state.tasks = data || []; renderTasks();
  }
  function renderTasks() {
    const rows = state.tasks.filter(t => state.taskFilter === "all" || (state.taskFilter === "done" ? t.completed : !t.completed));
    $("tasks-list").innerHTML = rows.length ? rows.map(t => `<div class="module-item ${t.completed ? "done" : ""}"><div class="module-item-main"><input type="checkbox" aria-label="Aufgabe erledigt" data-task-toggle="${escapeHtml(t.id)}" ${t.completed ? "checked" : ""}><div><div class="module-item-title">${escapeHtml(t.title)}</div><div class="module-item-meta">${escapeHtml(t.subject || "Ohne Fach")} · ${t.due_at ? `Fällig: ${new Date(t.due_at+"T00:00:00").toLocaleDateString("de-DE")}` : "Kein Fälligkeitsdatum"}${t.description ? ` · ${escapeHtml(t.description)}` : ""}</div></div><span class="priority-pill ${t.priority === "high" ? "high" : ""}">${t.priority === "high" ? "Wichtig" : t.priority === "low" ? "Niedrig" : "Normal"}</span></div><div class="module-item-actions"><button class="mini-button approve" data-task-edit="${escapeHtml(t.id)}">Bearbeiten</button><button class="mini-button reject" data-task-delete="${escapeHtml(t.id)}">Löschen</button></div></div>`).join("") : '<div class="empty-state">Hier gibt es gerade keine Aufgaben.</div>';
  }
  async function saveTask(e) {
    e.preventDefault(); const id = $("task-edit-id").value;
    const payload = {user_id:state.user.id,title:$("task-title").value.trim(),subject:$("task-subject").value || null,due_at:$("task-due").value ? new Date(`${$("task-due").value}T12:00:00`).toISOString() : null,priority:$("task-priority").value,description:$("task-notes").value.trim() || null,updated_at:new Date().toISOString()};
    if (!payload.title) return;
    const q = id ? state.supabase.from("cc_tasks").update(payload).eq("id",id) : state.supabase.from("cc_tasks").insert(payload);
    const {error}=await q; if(error){setMessage("task-message",error.message,true);return;} taskFormReset();setMessage("task-message",id?"Aufgabe aktualisiert.":"Aufgabe hinzugefügt.");await loadTasks();
  }
  async function taskListAction(e) {
    const toggle=e.target.closest("[data-task-toggle]"), edit=e.target.closest("[data-task-edit]"), del=e.target.closest("[data-task-delete]");
    if(toggle && e.type === "change"){const t=state.tasks.find(x=>x.id===toggle.dataset.taskToggle);if(!t)return;const {error}=await state.supabase.from("cc_tasks").update({completed:toggle.checked,updated_at:new Date().toISOString()}).eq("id",t.id);if(error){setMessage("task-message",error.message,true);return;}await loadTasks();}
    if(edit){const t=state.tasks.find(x=>x.id===edit.dataset.taskEdit);if(!t)return;$("task-edit-id").value=t.id;$("task-title").value=t.title;$("task-subject").value=t.subject||"";$("task-due").value=t.due_at ? new Date(t.due_at).toISOString().slice(0,10) : "";$("task-priority").value=t.priority||"normal";$("task-notes").value=t.description||"";$("task-submit").textContent="Änderungen speichern";show($("task-cancel"),true);$("tasks-section").scrollIntoView({behavior:"smooth"});}
    if(del && confirm("Diese Aufgabe wirklich löschen?")){const {error}=await state.supabase.from("cc_tasks").delete().eq("id",del.dataset.taskDelete);if(error){setMessage("task-message",error.message,true);return;}await loadTasks();}
  }

  function gradeFormReset(){$("grade-form").reset();$("grade-edit-id").value="";$("grade-submit").textContent="Note speichern";show($("grade-cancel"),false);}
  async function loadGrades(){if(!state.user)return;const {data,error}=await state.supabase.from("cc_grades").select("*").order("grade_date",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false});if(error){$("grades-list").innerHTML='<div class="empty-state">Noten konnten nicht geladen werden.</div>';setMessage("grade-message",error.message,true);return;}state.grades=data||[];renderGrades();}
  function renderGrades(){const list=state.grades;$("grades-count").textContent=list.length;$("grades-average").textContent=list.length?(list.reduce((a,g)=>a+Number(g.grade_value),0)/list.length).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2}):"—";$("grades-list").innerHTML=list.length?list.map(g=>`<div class="module-item"><div class="module-item-main"><div><div class="module-item-title">${escapeHtml(g.subject)} · <strong>${Number(g.grade_value).toLocaleString("de-DE")}</strong></div><div class="module-item-meta">${escapeHtml(g.assessment)}${g.title?` · ${escapeHtml(g.title)}`:""} · ${g.grade_date?new Date(g.grade_date+"T00:00:00").toLocaleDateString("de-DE"):"Ohne Datum"}</div></div></div><div class="module-item-actions"><button class="mini-button approve" data-grade-edit="${escapeHtml(g.id)}">Bearbeiten</button><button class="mini-button reject" data-grade-delete="${escapeHtml(g.id)}">Löschen</button></div></div>`).join(""):'<div class="empty-state">Du hast noch keine Noten eingetragen.</div>';}
  async function saveGrade(e){e.preventDefault();const id=$("grade-edit-id").value,grade=Number($("grade-value").value);if(!Number.isFinite(grade)||grade<1||grade>6){setMessage("grade-message","Bitte eine Note zwischen 1 und 6 eintragen.",true);return;}const payload={user_id:state.user.id,subject:$("grade-subject").value,grade_value:grade,assessment:$("grade-type").value,grade_date:$("grade-date").value||null,title:$("grade-title").value.trim()||null,weight:1,updated_at:new Date().toISOString()};const q=id?state.supabase.from("cc_grades").update(payload).eq("id",id):state.supabase.from("cc_grades").insert(payload);const {error}=await q;if(error){setMessage("grade-message",error.message,true);return;}gradeFormReset();setMessage("grade-message",id?"Note aktualisiert.":"Note gespeichert.");await loadGrades();}
  async function gradeListAction(e){const edit=e.target.closest("[data-grade-edit]"),del=e.target.closest("[data-grade-delete]");if(edit){const g=state.grades.find(x=>x.id===edit.dataset.gradeEdit);if(!g)return;$("grade-edit-id").value=g.id;$("grade-subject").value=g.subject;$("grade-value").value=g.grade_value;$("grade-type").value=g.assessment;$("grade-date").value=g.grade_date||"";$("grade-title").value=g.title||"";$("grade-submit").textContent="Änderungen speichern";show($("grade-cancel"),true);$("grades-section").scrollIntoView({behavior:"smooth"});}if(del&&confirm("Diese Note wirklich löschen?")){const {error}=await state.supabase.from("cc_grades").delete().eq("id",del.dataset.gradeDelete);if(error){setMessage("grade-message",error.message,true);return;}await loadGrades();}}

  async function loadVocabCards(){if(!state.user)return;const {data,error}=await state.supabase.from("cc_vocab_cards").select("*").order("created_at",{ascending:false});if(error){$("vocab-list").innerHTML='<div class="empty-state">Vokabeln konnten nicht geladen werden.</div>';setMessage("vocab-message",error.message,true);return;}state.vocabCards=data||[];state.vocabIndex=0;state.vocabFlipped=false;renderVocab();}
  function filteredVocab(){const f=$("vocab-filter").value;return state.vocabCards.filter(c=>f==="all"||c.subject===f);}
  function renderVocab(){const list=filteredVocab();if(state.vocabIndex>=list.length)state.vocabIndex=0;const card=list[state.vocabIndex];$("vocab-progress").textContent=list.length?`Karte ${state.vocabIndex+1} von ${list.length}`:`${state.vocabCards.length} Karteikarten`;$("vocab-subject-label").textContent=card?card.subject:"Noch keine Karten in dieser Auswahl";$("vocab-card-side").textContent=card?(state.vocabFlipped?"RÜCKSEITE":"VORDERSEITE"):"CHRIS CLASS VOCAB";$("vocab-card-text").textContent=card?(state.vocabFlipped?card.back:card.front):"Noch keine Karteikarten vorhanden.";$("vocab-card").disabled=!card;$("vocab-list").innerHTML=state.vocabCards.length?state.vocabCards.map(c=>`<div class="vocab-row"><div><strong>${escapeHtml(c.front)}</strong><span>${escapeHtml(c.back)} · ${escapeHtml(c.subject)}</span></div><button class="mini-button reject" data-vocab-delete="${escapeHtml(c.id)}">Löschen</button></div>`).join(""):'<div class="empty-state">Noch keine Karteikarten. Erstelle oben deine erste Karte.</div>';}
  async function saveVocab(e){e.preventDefault();const payload={user_id:state.user.id,subject:$("vocab-subject").value,front:$("vocab-front").value.trim(),back:$("vocab-back").value.trim()};if(!payload.front||!payload.back)return;const {error}=await state.supabase.from("cc_vocab_cards").insert(payload);if(error){setMessage("vocab-message",error.message,true);return;}$("vocab-form").reset();setMessage("vocab-message","Karteikarte hinzugefügt.");await loadVocabCards();}
  async function vocabListAction(e){const del=e.target.closest("[data-vocab-delete]");if(del&&confirm("Diese Karteikarte löschen?")){const {error}=await state.supabase.from("cc_vocab_cards").delete().eq("id",del.dataset.vocabDelete);if(error){setMessage("vocab-message",error.message,true);return;}await loadVocabCards();}}
  function flipVocab(){const c=filteredVocab()[state.vocabIndex];if(!c)return;state.vocabFlipped=!state.vocabFlipped;renderVocab();}
  async function markVocabKnown(){const c=filteredVocab()[state.vocabIndex];if(!c)return;const {error}=await state.supabase.from("cc_vocab_cards").update({review_count:(c.review_count||0)+1,last_reviewed_at:new Date().toISOString()}).eq("id",c.id);if(error){setMessage("vocab-message",error.message,true);return;}c.review_count=(c.review_count||0)+1;c.last_reviewed_at=new Date().toISOString();state.vocabIndex=(state.vocabIndex+1)%Math.max(filteredVocab().length,1);state.vocabFlipped=false;renderVocab();}


  // Liquid Glass navigation, themes, class chat, materials, leaderboard and school assistant.
  const ccPageTitles = {overview:"Übersicht",tasks:"Aufgaben",calendar:"Kalender & Prüfungen",grades:"Noten",vocab:"Vokabeln",learning:"Lernen & Lernflug",community:"Community",materials:"Klassenmaterialien",assistant:"KI-Schulassistent",settings:"Einstellungen",admin:"Verwaltung"};
  let ccActivePage = "overview";
  let ccMessages = [], ccDmMessages = [], ccMemberNames = {};
  function ccSetPage(page){
    ccActivePage=page;
    document.querySelectorAll("[data-cc-page]").forEach(b=>b.classList.toggle("active",b.dataset.ccPage===page));
    const student= $("student-panel"), admin=$("admin-panel");
    if(student && !student.classList.contains("hidden")){
      const kids=[...student.children];
      const map={overview:[0,1],tasks:[2],grades:[3],vocab:[4],learning:[5],calendar:[6,7,8],community:[],materials:[],assistant:[],settings:[]};
      kids.forEach((el,i)=>{if(el.matches("[data-cc-page-content]")){el.classList.toggle("active",el.dataset.ccPageContent===page);return;} if(i<9) el.classList.toggle("hidden",!(map[page]||[]).includes(i));});
    }
    document.querySelectorAll("[data-cc-page-content]").forEach(el=>el.classList.toggle("active",el.dataset.ccPageContent===page));
    if(admin && !admin.classList.contains("hidden")){
      const children=[...admin.children];
      const groups={overview:[0,1,2,3],users:[0,1,2,3],classes:[4,5],timetable:[6,7],admincalendar:[8,9],requests:[10,11],materials:[12]};
      children.forEach((el,i)=>{if(el.id==="cc-admin-tools-page"){el.classList.toggle("active",page==="materials");return;}el.classList.toggle("hidden",!(groups[page]||groups.overview).includes(i));});
    }
    const nav=$("cc-shell-nav"); if(nav)nav.classList.remove("open");
    const toggle=$("cc-mobile-nav-toggle"); if(toggle)toggle.textContent="☰";
    if(page==="community"){ccLoadClassMembers();ccLoadClassMessages();ccLoadLeaderboard();}
    if(page==="materials")ccLoadMaterials();
  }
  function ccInitTheme(){
    const saved=JSON.parse(localStorage.getItem("cc-liquid-theme")||"{}");
    const accent=saved.accent||"#8db8ff",opacity=saved.opacity||10,mode=saved.mode||"dark";
    document.documentElement.style.setProperty("--cc-accent",accent);document.documentElement.style.setProperty("--cc-glass-alpha",String(Number(opacity)/100));
    document.body.classList.toggle("cc-light",mode==="light"||(mode==="system"&&matchMedia("(prefers-color-scheme: light)").matches));
    if($("cc-custom-accent"))$("cc-custom-accent").value=accent;if($("cc-glass-opacity"))$("cc-glass-opacity").value=opacity;if($("cc-theme-mode"))$("cc-theme-mode").value=mode;
  }
  function ccSaveTheme(){const obj={accent:$("cc-custom-accent").value,opacity:Number($("cc-glass-opacity").value),mode:$("cc-theme-mode").value};localStorage.setItem("cc-liquid-theme",JSON.stringify(obj));ccInitTheme();}
  function ccEscape(s){return escapeHtml(s).replace(/\n/g,"<br>");}
  async function ccLoadClassMembers(){
    const p=state.profile;if(!p?.class_id)return;
    const {data,error}=await state.supabase.from("cc_profiles").select("user_id,display_name").eq("class_id",p.class_id).eq("approval_status","approved").order("display_name");
    if(error){setMessage("cc-chat-status",error.message,true);return;}
    ccMemberNames=Object.fromEntries((data||[]).map(x=>[x.user_id,x.display_name||"Schüler"]));const sel=$("cc-chat-recipient");const keep=sel.value;sel.innerHTML='<option value="">Person auswählen</option>'+(data||[]).filter(x=>x.user_id!==state.user.id).map(x=>`<option value="${escapeHtml(x.user_id)}">${escapeHtml(x.display_name||"Schüler")}</option>`).join("");if(keep)sel.value=keep;
  }
  function ccRenderMessages(target,rows,dm=false){
    const el=$(target);if(!rows.length){el.innerHTML='<p class="muted">Noch keine Nachrichten. Starte die Unterhaltung.</p>';return;}
    el.innerHTML=rows.map(m=>{const mine=m.sender_id===state.user.id;return `<div class="cc-chat-bubble ${mine?"mine":""}"><strong>${mine?"Du":escapeHtml(m.sender_name||"Klassenmitglied")}</strong><div>${ccEscape(m.body)}</div><div class="cc-chat-meta">${new Date(m.created_at).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})}</div></div>`;}).join("");el.scrollTop=el.scrollHeight;
  }
  async function ccLoadClassMessages(){
    if(!state.profile?.class_id)return;const {data,error}=await state.supabase.from("cc_messages").select("id,sender_id,receiver_id,body,created_at").eq("class_id",state.profile.class_id).is("receiver_id",null).order("created_at").limit(100);
    if(error){setMessage("cc-chat-status",error.message,true);return;}ccMessages=(data||[]).map(x=>({...x,sender_name:ccMemberNames[x.sender_id]||"Klassenmitglied"}));ccRenderMessages("cc-chat-messages",ccMessages);
  }
  async function ccLoadDmMessages(){const peer=$("cc-chat-recipient").value;if(!peer){$("cc-dm-messages").innerHTML='<p class="muted">Wähle eine Person aus.</p>';return;}const uid=state.user.id;
    const {data,error}=await state.supabase.from("cc_messages").select("id,sender_id,receiver_id,body,created_at").or(`and(sender_id.eq.${uid},receiver_id.eq.${peer}),and(sender_id.eq.${peer},receiver_id.eq.${uid})`).order("created_at").limit(100);
    if(error){setMessage("cc-dm-status",error.message,true);return;}ccDmMessages=(data||[]).map(x=>({...x,sender_name:ccMemberNames[x.sender_id]||"Klassenmitglied"}));ccRenderMessages("cc-dm-messages",ccDmMessages,true);
  }
  async function ccSendMessage(e,dm=false){e.preventDefault();const input=$(dm?"cc-dm-input":"cc-chat-input"),body=input.value.trim(),peer=$("cc-chat-recipient")?.value;if(!body)return;if(dm&&!peer)return setMessage("cc-dm-status","Bitte wähle zuerst eine Person aus.",true);
    const payload={sender_id:state.user.id,receiver_id:dm?peer:null,class_id:state.profile.class_id,body};const {error}=await state.supabase.from("cc_messages").insert(payload);if(error){setMessage(dm?"cc-dm-status":"cc-chat-status",error.message,true);return;}input.value="";if(dm)await ccLoadDmMessages();else await ccLoadClassMessages();
  }
  async function ccLoadLeaderboard(){const el=$("cc-leaderboard-list");const {data,error}=await state.supabase.rpc("cc_class_leaderboard");if(error){el.innerHTML=`<p class="muted">Bestenliste nicht verfügbar: ${escapeHtml(error.message)}</p>`;return;}el.innerHTML=(data||[]).length?(data||[]).map((r,i)=>`<div class="cc-rank-row"><span class="cc-rank-number">${i+1}</span><strong>${escapeHtml(r.display_name||"Schüler")}</strong><span class="cc-rank-xp">${Number(r.total_xp||0)} XP</span><span class="muted small">${Number(r.total_minutes||0)} Min.</span></div>`).join(""):'<p class="muted">Noch keine Lernflüge in deiner Klasse.</p>';}
  async function ccLoadMaterials(){const p=state.profile;if(!p?.class_id){$("cc-material-list").innerHTML='<p class="muted">Du musst zuerst einer Klasse zugeordnet sein.</p>';return;}const {data,error}=await state.supabase.from("cc_class_materials").select("id,title,description,file_path,file_name,created_at,uploader_id").eq("class_id",p.class_id).order("created_at",{ascending:false});if(error){$("cc-material-list").innerHTML=`<p class="muted">${escapeHtml(error.message)}</p>`;return;}
    const rows=[];for(const m of data||[]){const {data:link}=await state.supabase.storage.from("class-materials").createSignedUrl(m.file_path,3600);rows.push({...m,url:link?.signedUrl,uploader_name:ccMemberNames[m.uploader_id]||"Klassenmitglied"});}
    $("cc-material-list").innerHTML=rows.length?rows.map(m=>`<div class="cc-material-row"><div><strong>${escapeHtml(m.title)}</strong><small>${escapeHtml(m.description||m.file_name)} · ${escapeHtml(m.uploader_name||"Klassenmitglied")} · ${new Date(m.created_at).toLocaleDateString("de-DE")}</small></div>${m.url?`<a href="${m.url}" target="_blank" rel="noopener">Öffnen ↗</a>`:"<span class=\"muted\">Nicht verfügbar</span>"}${m.uploader_id===state.user.id?`<button class="mini-button reject" data-material-delete="${m.id}">Löschen</button>`:""}</div>`).join(""):'<p class="muted">Noch keine Materialien hochgeladen.</p>';
  }
  async function ccUploadMaterial(e){e.preventDefault();const file=$("cc-material-file").files[0],title=$("cc-material-title").value.trim();if(!file||!title)return;if(file.size>20*1024*1024)return setMessage("cc-material-status","Datei zu groß. Maximal 20 MB.",true);if(!state.profile?.class_id)return setMessage("cc-material-status","Du bist keiner Klasse zugeordnet.",true);
    setMessage("cc-material-status","Datei wird hochgeladen …");const safe=file.name.replace(/[^\w.\-]+/g,"_");const path=`${state.profile.school_id}/${state.profile.class_id}/${crypto.randomUUID()}-${safe}`;
    const {error:upErr}=await state.supabase.storage.from("class-materials").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});if(upErr)return setMessage("cc-material-status",upErr.message,true);
    const {error}=await state.supabase.from("cc_class_materials").insert({school_id:state.profile.school_id,class_id:state.profile.class_id,uploader_id:state.user.id,title,description:$("cc-material-description").value.trim()||null,file_path:path,file_name:file.name,mime_type:file.type||null});if(error){await state.supabase.storage.from("class-materials").remove([path]);return setMessage("cc-material-status",error.message,true);}
    $("cc-material-form").reset();setMessage("cc-material-status","Material wurde für deine Klasse hochgeladen.");await ccLoadMaterials();
  }
  async function ccDeleteMaterial(id){const {data,error}=await state.supabase.from("cc_class_materials").select("file_path").eq("id",id).single();if(error)return setMessage("cc-material-status",error.message,true);const {error:del}=await state.supabase.from("cc_class_materials").delete().eq("id",id);if(del)return setMessage("cc-material-status",del.message,true);await state.supabase.storage.from("class-materials").remove([data.file_path]);await ccLoadMaterials();}
  async function ccAdminUploadMaterial(e){e.preventDefault();const cls=state.classes.find(c=>c.id===$("cc-admin-material-class").value),file=$("cc-admin-material-file").files[0],title=$("cc-admin-material-title").value.trim();if(!cls||!file||!title)return setMessage("cc-admin-material-status","Bitte Klasse, Titel und Datei auswählen.",true);if(file.size>20*1024*1024)return setMessage("cc-admin-material-status","Datei zu groß. Maximal 20 MB.",true);const schoolId=state.profile.school_id;const safe=file.name.replace(/[^\w.\-]+/g,"_");const path=`${schoolId}/${cls.id}/${crypto.randomUUID()}-${safe}`;setMessage("cc-admin-material-status","Datei wird hochgeladen …");const {error:upErr}=await state.supabase.storage.from("class-materials").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});if(upErr)return setMessage("cc-admin-material-status",upErr.message,true);const {error}=await state.supabase.from("cc_class_materials").insert({school_id:schoolId,class_id:cls.id,uploader_id:state.user.id,title,description:$("cc-admin-material-description").value.trim()||null,file_path:path,file_name:file.name,mime_type:file.type||null});if(error){await state.supabase.storage.from("class-materials").remove([path]);return setMessage("cc-admin-material-status",error.message,true);}$("cc-admin-material-form").reset();setMessage("cc-admin-material-status","Material für die Klasse bereitgestellt.");}
  function ccFillAdminMaterialClasses(){const sel=$("cc-admin-material-class");if(!sel)return;sel.innerHTML='<option value="">Klasse auswählen</option>'+(state.classes||[]).filter(c=>c.active!==false).map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.grade)} · ${escapeHtml(c.class_name)}</option>`).join("");}
  async function ccAskSchoolAssistant(e){e.preventDefault();const input=$("cc-ai-input"),message=input.value.trim();if(!message)return;const box=$("cc-ai-messages");const userBubble=document.createElement("div");userBubble.className="cc-ai-bubble user";userBubble.textContent=message;box.append(userBubble);input.value="";setMessage("cc-ai-status","Der Schulassistent denkt nach …");$("cc-ai-send").disabled=true;
    try{const {data,error}=await state.supabase.functions.invoke("cc-school-chat",{body:{message}});if(error)throw error;const answer=String(data?.answer||"Ich konnte gerade keine Antwort erstellen.");const bubble=document.createElement("div");bubble.className="cc-ai-bubble assistant";bubble.textContent=answer;box.append(bubble);box.scrollTop=box.scrollHeight;setMessage("cc-ai-status","");}
    catch(err){setMessage("cc-ai-status","KI nicht erreichbar. Prüfe, ob die Edge Function bereitgestellt und OPENAI_API_KEY gesetzt ist. "+(err.message||""),true);}finally{$("cc-ai-send").disabled=false;}
  }
  function ccInitNavigation(){
    document.querySelectorAll("[data-cc-page]").forEach(b=>b.addEventListener("click",()=>ccSetPage(b.dataset.ccPage)));
    $("cc-mobile-nav-toggle")?.addEventListener("click",()=>{$("cc-shell-nav").classList.toggle("open");});
    ccInitTheme();
    document.querySelectorAll("[data-cc-accent]").forEach(b=>b.addEventListener("click",()=>{$("cc-custom-accent").value=b.dataset.ccAccent;ccSaveTheme();}));
    $("cc-custom-accent")?.addEventListener("input",ccSaveTheme);$("cc-glass-opacity")?.addEventListener("input",ccSaveTheme);$("cc-theme-mode")?.addEventListener("change",ccSaveTheme);
    $("cc-reset-theme")?.addEventListener("click",()=>{localStorage.removeItem("cc-liquid-theme");ccInitTheme();});
    $("cc-chat-form")?.addEventListener("submit",e=>ccSendMessage(e,false));$("cc-dm-form")?.addEventListener("submit",e=>ccSendMessage(e,true));$("cc-chat-recipient")?.addEventListener("change",ccLoadDmMessages);
    $("cc-leaderboard-refresh")?.addEventListener("click",ccLoadLeaderboard);$("cc-material-form")?.addEventListener("submit",ccUploadMaterial);$("cc-material-refresh")?.addEventListener("click",ccLoadMaterials);
    $("cc-material-list")?.addEventListener("click",e=>{const b=e.target.closest("[data-material-delete]");if(b&&confirm("Material wirklich löschen?"))ccDeleteMaterial(b.dataset.materialDelete);});
    $("cc-ai-form")?.addEventListener("submit",ccAskSchoolAssistant);$("cc-admin-material-form")?.addEventListener("submit",ccAdminUploadMaterial);
  }

  async function init() {
    if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      $("connection-state").textContent = "Konfiguration fehlt";
      setMessage("auth-message", "Supabase-Konfiguration konnte nicht geladen werden. Bitte config.js prüfen.", true); return;
    }
    state.supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    ccInitNavigation();
    $("connection-state").innerHTML = "<i></i> Verbunden"; $("connection-state").classList.add("online");
    document.querySelectorAll(".auth-tab").forEach(tab => tab.addEventListener("click", () => setMode(tab.dataset.mode)));
    $("auth-form").addEventListener("submit", handleAuth);
    $("task-form").addEventListener("submit", saveTask); $("task-cancel").addEventListener("click", taskFormReset); $("tasks-refresh").addEventListener("click", loadTasks); $("tasks-list").addEventListener("click", taskListAction); $("tasks-list").addEventListener("change", taskListAction);
    document.querySelectorAll("[data-task-filter]").forEach(b=>b.addEventListener("click",()=>{state.taskFilter=b.dataset.taskFilter;document.querySelectorAll("[data-task-filter]").forEach(x=>x.classList.toggle("active",x===b));renderTasks();}));
    $("grade-form").addEventListener("submit",saveGrade); $("grade-cancel").addEventListener("click",gradeFormReset); $("grades-refresh").addEventListener("click",loadGrades); $("grades-list").addEventListener("click",gradeListAction);
    $("vocab-form").addEventListener("submit",saveVocab); $("vocab-refresh").addEventListener("click",loadVocabCards); $("vocab-filter").addEventListener("change",()=>{state.vocabIndex=0;state.vocabFlipped=false;renderVocab();}); $("vocab-card").addEventListener("click",flipVocab); $("vocab-flip").addEventListener("click",flipVocab); $("vocab-next").addEventListener("click",()=>{const n=filteredVocab().length;if(n){state.vocabIndex=(state.vocabIndex+1)%n;state.vocabFlipped=false;renderVocab();}}); $("vocab-prev").addEventListener("click",()=>{const n=filteredVocab().length;if(n){state.vocabIndex=(state.vocabIndex-1+n)%n;state.vocabFlipped=false;renderVocab();}}); $("vocab-known").addEventListener("click",markVocabKnown); $("vocab-list").addEventListener("click",vocabListAction);
    $("logout-btn").addEventListener("click", async () => { if (state.learningTimer) window.clearInterval(state.learningTimer); state.learningTimer = null; state.learningStartedAt = null; await stopLearningPresence(); await state.supabase.auth.signOut(); showAuth(); });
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
    renderLearningSeats();
    $("learning-seat-grid").addEventListener("click", event => {
      const seatButton=event.target.closest("button[data-learning-seat]");
      if(seatButton) selectLearningSeat(seatButton.dataset.learningSeat);
    });
    $("learning-add-time").addEventListener("click", addLearningFlightTime);
    $("learning-abort").addEventListener("click", abortLearningFlight);
    $("learning-origin").addEventListener("change", updateLearningRoute);
    $("learning-destination").addEventListener("change", updateLearningRoute);
    initLearningMap();
    updateLearningRoute();
    $("learning-refresh").addEventListener("click", loadLearningFlights);
    $("learning-presence-toggle").addEventListener("change", event => setLearningPresenceVisible(event.target.checked));
    $("learning-partners-refresh").addEventListener("click", refreshLearningPartners);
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