(() => {
  "use strict";

  const cfg = window.CHRIS_CLASS_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const state = {
  mode: "login",
  supabase: null,
  user: null,
  profile: null,
  users: [],
  classes: [],
  classRequests: [],
  busy: false
};

  function setMessage(id, message, isError = false) {
    const el = $(id);
    el.textContent = message || "";
    el.classList.toggle("error", Boolean(isError));
  }
  function show(el, visible) { el.classList.toggle("hidden", !visible); }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll(".auth-tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.mode === mode));
    show($("name-field"), mode === "signup");
    $("auth-submit").innerHTML = mode === "login" ? 'Anmelden <span>→</span>' : 'Konto erstellen <span>→</span>';
    $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
    setMessage("auth-message", "");
  }

  function showAuth() {
    show($("auth-view"), true);
    show($("app-view"), false);
    show($("logout-btn"), false);
    state.user = null;
    state.profile = null;
  }

  async function loadProfile(user) {
    const { data, error } = await state.supabase.from("cc_profiles")
      .select("user_id, display_name, role, approval_status, school_id, class_id")
      .eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Dein Profil wurde noch nicht angelegt. Bitte lade die Seite neu oder wende dich an den Admin.");
    state.user = user;
    state.profile = data;
    renderApp();
  }

  function renderApp() {
    const p = state.profile;
    show($("auth-view"), false);
    show($("app-view"), true);
    show($("logout-btn"), true);
    $("welcome-title").textContent = `Willkommen, ${p.display_name || "zurück"}.`;
    const isAdmin = p.role === "admin" && p.approval_status === "approved";
    $("role-chip").textContent = isAdmin ? "ADMINISTRATION" : "SCHÜLERBEREICH";
    $("welcome-subtitle").textContent = isAdmin ? "Verwalte die Zugänge zu Chris Class." : "Dein Schulbereich auf einen Blick.";
    show($("pending-panel"), !isAdmin && p.approval_status === "pending");
    show($("rejected-panel"), !isAdmin && ["rejected", "suspended"].includes(p.approval_status));
    show($("student-panel"), !isAdmin && p.approval_status === "approved");
show($("admin-panel"), isAdmin);

if (!isAdmin && p.approval_status === "approved") {
  initStudentClassUI();
}

if (isAdmin) {
  initAdminClassRequestsUI();
  loadUsers();
  loadClasses();
  loadClassRequests();
}
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  function statusLabel(status) {
    return ({ pending: "Wartet auf Freigabe", approved: "Freigeschaltet", rejected: "Abgelehnt", suspended: "Gesperrt" })[status] || "Unbekannter Status";
  }

  function renderUsers() {
    const query = $("user-search").value.trim().toLocaleLowerCase("de");
    const filter = $("user-filter").value;
    const users = state.users.filter((u) => {
      const matchesStatus = filter === "all" || u.approval_status === filter;
      const searchable = `${u.display_name || ""} ${u.user_id || ""}`.toLocaleLowerCase("de");
      return matchesStatus && searchable.includes(query);
    });

    if (!users.length) {
      $("users-list").innerHTML = '<div class="empty-state">Keine passenden Accounts gefunden.</div>';
      return;
    }

    $("users-list").innerHTML = users.map((u) => {
      const own = u.user_id === state.user.id;
      const admin = u.role === "admin";
      const date = u.created_at ? new Date(u.created_at).toLocaleDateString("de-DE") : "—";
      let actions = "";
      if (own) {
        actions = '<span class="muted small">Dein Account</span>';
      } else if (admin) {
        actions = '<span class="muted small">Admin-Konto geschützt</span>';
      } else if (u.approval_status === "pending") {
        actions = `<button class="mini-button approve" data-user="${escapeHtml(u.user_id)}" data-status="approved">Freischalten</button><button class="mini-button reject" data-user="${escapeHtml(u.user_id)}" data-status="rejected">Ablehnen</button>`;
      } else if (u.approval_status === "approved") {
        actions = `<button class="mini-button reject" data-user="${escapeHtml(u.user_id)}" data-status="suspended">Sperren</button>`;
      } else {
        actions = `<button class="mini-button approve" data-user="${escapeHtml(u.user_id)}" data-status="approved">Freischalten</button>`;
      }
      return `<div class="user-row">
        <div class="user-main">
          <div class="user-name">${escapeHtml(u.display_name || "Ohne Namen")}${admin ? " · Admin" : ""}</div>
          <div class="user-meta">${escapeHtml(statusLabel(u.approval_status))} · Registriert ${escapeHtml(date)}</div>
          <div class="user-meta">${escapeHtml(u.user_id)}</div>
        </div>
        <div class="user-actions">${actions}</div>
      </div>`;
    }).join("");
  }

  async function loadUsers() {
    if (state.busy) return;
    $("users-list").innerHTML = '<div class="loading-line">Lade Benutzer …</div>';
    setMessage("admin-message", "");
    const { data, error } = await state.supabase.from("cc_profiles")
      .select("user_id, display_name, role, approval_status, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      $("users-list").innerHTML = '<div class="empty-state">Benutzer konnten nicht geladen werden.</div>';
      setMessage("admin-message", `${error.message} — Bitte Admin-Leserechte und RLS prüfen.`, true);
      return;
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
      .eq("user_id", userId)
      .neq("role", "admin")
      .select("user_id")
      .maybeSingle();

    if (error) {
      button.disabled = false;
      setMessage("admin-message", `Änderung fehlgeschlagen: ${error.message}`, true);
      return;
    }
    if (!data) {
      button.disabled = false;
      setMessage("admin-message", "Es wurde kein Account geändert. Bitte prüfe die Admin-Berechtigungen (RLS).", true);
      return;
    }
    setMessage("admin-message", `Account wurde erfolgreich ${status === "approved" ? "freigeschaltet" : status === "rejected" ? "abgelehnt" : "gesperrt"}.`);
    await loadUsers();
  }


  function resetClassForm() {
    $("class-form").reset();
    $("class-edit-id").value = "";
    $("class-form-title").textContent = "Neue Klasse anlegen";
    $("class-submit").textContent = "Klasse speichern";
    show($("class-cancel"), false);
  }

  async function loadClasses() {
    $("classes-list").innerHTML = '<div class="loading-line">Lade Klassen …</div>';
    setMessage("class-message", "");
    const { data, error } = await state.supabase.from("cc_classes")
      .select("id, grade, class_name, branch, school_year, active, created_at")
      .order("grade", { ascending: true })
      .order("class_name", { ascending: true });
    if (error) {
      $("classes-list").innerHTML = '<div class="empty-state">Klassen konnten nicht geladen werden.</div>';
      setMessage("class-message", `${error.message} — Bitte Klassen-RLS prüfen.`, true);
      return;
    }
    state.classes = data || [];
    $("classes-count").textContent = `${state.classes.length} Klassen`;
    if (!state.classes.length) {
      $("classes-list").innerHTML = '<div class="empty-state">Noch keine Klassen angelegt.</div>';
      return;
    }
    $("classes-list").innerHTML = state.classes.map(c => `
      <div class="class-row ${c.active ? "" : "class-inactive"}">
        <div>
          <div class="class-title">${escapeHtml(c.class_name)} · Jahrgang ${escapeHtml(c.grade)}</div>
          <div class="class-meta">${escapeHtml(c.branch || "Keine Ausbildungsrichtung")} · Schuljahr ${escapeHtml(c.school_year)} · ${c.active ? "Aktiv" : "Deaktiviert"}</div>
        </div>
        <div class="class-actions">
          <button class="mini-button approve" data-class-edit="${escapeHtml(c.id)}">Bearbeiten</button>
          <button class="mini-button ${c.active ? "reject" : "approve"}" data-class-toggle="${escapeHtml(c.id)}">${c.active ? "Deaktivieren" : "Aktivieren"}</button>
        </div>
      </div>`).join("");
  }

  async function saveClass(event) {
    event.preventDefault();
    const id = $("class-edit-id").value;
    const grade = Number($("class-grade").value);
    const className = $("class-name").value.trim();
    const branch = $("class-branch").value.trim() || null;
    const schoolYear = $("class-year").value.trim();
    if (!grade || !className || !schoolYear) return setMessage("class-message", "Bitte Jahrgang, Klassenname und Schuljahr ausfüllen.", true);
    const payload = { grade, class_name: className, branch, school_year: schoolYear };
    const button = $("class-submit");
    button.disabled = true;
    try {
      let query = state.supabase.from("cc_classes");
      const result = id
        ? await query.update(payload).eq("id", id).select("id").maybeSingle()
        : await query.insert({ ...payload, school_id: state.profile.school_id, active: true }).select("id").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Keine Klasse geändert. Bitte Admin-Berechtigungen und RLS prüfen.");
      setMessage("class-message", id ? "Klasse wurde aktualisiert." : "Klasse wurde angelegt.");
      resetClassForm();
      await loadClasses();
    } catch (error) {
      setMessage("class-message", error.message || "Klasse konnte nicht gespeichert werden.", true);
    } finally {
      button.disabled = false;
    }
  }

  function editClass(id) {
    const c = state.classes.find(item => item.id === id);
    if (!c) return;
    $("class-edit-id").value = c.id;
    $("class-grade").value = String(c.grade);
    $("class-name").value = c.class_name || "";
    $("class-branch").value = c.branch || "";
    $("class-year").value = c.school_year || "";
    $("class-form-title").textContent = `Klasse ${c.class_name} bearbeiten`;
    $("class-submit").textContent = "Änderungen speichern";
    show($("class-cancel"), true);
    $("class-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function toggleClass(id) {
    const c = state.classes.find(item => item.id === id);
    if (!c) return;
    const active = !c.active;
    if (!confirm(`Klasse ${c.class_name} wirklich ${active ? "aktivieren" : "deaktivieren"}?`)) return;
    const { data, error } = await state.supabase.from("cc_classes")
      .update({ active }).eq("id", id).select("id").maybeSingle();
    if (error) return setMessage("class-message", `Änderung fehlgeschlagen: ${error.message}`, true);
    if (!data) return setMessage("class-message", "Keine Änderung gespeichert. Bitte RLS prüfen.", true);
    setMessage("class-message", `Klasse ${active ? "aktiviert" : "deaktiviert"}.`);
    await loadClasses();
  }

  function initStudentClassUI() {
  const panel = $("student-panel");
  if (!panel || $("student-class-request-card")) return;

  panel.insertAdjacentHTML("afterbegin", `
    <section class="class-row" id="student-class-request-card">
      <h3>Meine Klasse</h3>
      <p id="student-current-class">Klasseninformationen werden geladen ...</p>
      <p>Du kannst hier deine Klasse auswählen oder einen Klassenwechsel beantragen.</p>
      <select id="student-class-select">
        <option value="">Klasse auswählen</option>
      </select>
      <button type="button" id="student-class-submit">Klasse beantragen</button>
      <p id="student-class-request-message"></p>
    </section>
  `);

  $("student-class-submit").addEventListener("click", submitStudentClassRequest);
  loadStudentClassOptions();
}

async function loadStudentClassOptions() {
  const select = $("student-class-select");
  if (!select || !state.profile) return;

  const { data, error } = await state.supabase
    .from("cc_classes")
    .select("id, grade, class_name, branch, school_year")
    .eq("school_id", state.profile.school_id)
    .eq("active", true)
    .order("grade");

  if (error) {
    setMessage("student-class-request-message", error.message, true);
    return;
  }

  state.classes = data || [];

  select.innerHTML = '<option value="">Klasse auswählen</option>';

  state.classes.forEach((c) => {
    const option = document.createElement("option");
    option.value = c.id;
    option.textContent = `${c.grade}. Klasse – ${c.class_name}${c.branch ? " (" + c.branch + ")" : ""}`;
    select.appendChild(option);
  });

  const current = state.classes.find((c) => c.id === state.profile.class_id);
  $("student-current-class").textContent = current
    ? `Deine aktuelle Klasse: ${current.grade}. Klasse – ${current.class_name}`
    : "Dir wurde noch keine Klasse zugewiesen.";

  loadMyClassRequest();
}

async function loadMyClassRequest() {
  const { data, error } = await state.supabase
    .from("cc_class_requests")
    .select("id, requested_class_id, status, created_at")
    .eq("user_id", state.user.id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) return;

  const request = data?.[0];
  const message = $("student-class-request-message");
  if (!message || !request) return;

  const requested = state.classes.find((c) => c.id === request.requested_class_id);
  const className = requested
    ? `${requested.grade}. Klasse – ${requested.class_name}`
    : "ausgewählte Klasse";

  if (request.status === "pending") {
    message.textContent = `Dein Antrag für ${className} wird noch geprüft.`;
  } else if (request.status === "approved") {
    message.textContent = `Dein Antrag für ${className} wurde genehmigt.`;
  } else {
    message.textContent = `Dein Antrag für ${className} wurde abgelehnt. Du kannst einen neuen Antrag stellen.`;
  }
}

async function submitStudentClassRequest() {
  const classId = $("student-class-select")?.value;
  if (!classId) {
    setMessage("student-class-request-message", "Bitte wähle zuerst eine Klasse aus.", true);
    return;
  }

  const button = $("student-class-submit");
  button.disabled = true;

  const { error } = await state.supabase.rpc("cc_submit_class_request", {
    p_class_id: classId
  });

  button.disabled = false;

  if (error) {
    setMessage("student-class-request-message", error.message, true);
    return;
  }

  setMessage("student-class-request-message", "Dein Klassenantrag wurde erfolgreich gesendet.");
  loadMyClassRequest();
}

function initAdminClassRequestsUI() {
  const panel = $("admin-panel");
  if (!panel || $("class-requests-section")) return;

  panel.insertAdjacentHTML("afterbegin", `
    <section class="class-row" id="class-requests-section">
      <h2>Klassenanträge</h2>
      <button type="button" id="refresh-class-requests">Aktualisieren</button>
      <div id="class-requests-list">Lade Anträge ...</div>
      <p id="class-requests-message"></p>
    </section>
  `);

  $("refresh-class-requests").addEventListener("click", loadClassRequests);
}

async function loadClassRequests() {
  const list = $("class-requests-list");
  if (!list) return;

  list.innerHTML = "Lade Anträge ...";

  const { data: requests, error } = await state.supabase
    .from("cc_class_requests")
    .select("id, user_id, requested_class_id, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) {
    list.textContent = error.message;
    return;
  }

  if (!requests?.length) {
    list.textContent = "Aktuell gibt es keine offenen Klassenanträge.";
    return;
  }

  const userIds = [...new Set(requests.map((r) => r.user_id))];
  const classIds = [...new Set(requests.map((r) => r.requested_class_id))];

  const [{ data: profiles }, { data: classes }] = await Promise.all([
    state.supabase.from("cc_profiles")
      .select("user_id, display_name")
      .in("user_id", userIds),
    state.supabase.from("cc_classes")
      .select("id, grade, class_name, branch")
      .in("id", classIds)
  ]);

  const profileMap = new Map((profiles || []).map((p) => [p.user_id, p]));
  const classMap = new Map((classes || []).map((c) => [c.id, c]));

  list.innerHTML = requests.map((r) => {
    const profile = profileMap.get(r.user_id);
    const cls = classMap.get(r.requested_class_id);
    const student = escapeHtml(profile?.display_name || "Unbekannter Schüler");
    const className = cls
      ? `${cls.grade}. Klasse – ${escapeHtml(cls.class_name)}${cls.branch ? " (${escapeHtml(cls.branch)})" : ""}`
      : "Unbekannte Klasse";

    return `
      <div class="class-row">
        <strong>${student}</strong>
        <p>Beantragt: ${className}</p>
        <button type="button" data-class-request-action="approve" data-request-id="${r.id}">Genehmigen</button>
        <button type="button" data-class-request-action="reject" data-request-id="${r.id}">Ablehnen</button>
      </div>
    `;
  }).join("");
}

async function handleClassRequestAction(requestId, action, button) {
  button.disabled = true;

  const functionName = action === "approve"
    ? "cc_approve_class_request"
    : "cc_reject_class_request";

  const { error } = await state.supabase.rpc(functionName, {
    p_request_id: requestId
  });

  if (error) {
    button.disabled = false;
    setMessage("class-requests-message", error.message, true);
    return;
  }

  setMessage(
    "class-requests-message",
    action === "approve" ? "Klassenantrag genehmigt." : "Klassenantrag abgelehnt."
  );

  await loadClassRequests();
  await loadUsers();
}
  
  async function handleAuth(event) {
    event.preventDefault();
    setMessage("auth-message", "");
    const email = $("email").value.trim();
    const password = $("password").value;
    const submit = $("auth-submit");
    submit.disabled = true;
    try {
      if (state.mode === "signup") {
        const displayName = $("display-name").value.trim();
        if (!displayName) throw new Error("Bitte gib einen Anzeigenamen ein.");
        const { data, error } = await state.supabase.auth.signUp({ email, password, options: { data: { display_name: displayName } } });
        if (error) throw error;
        if (data.session) await loadProfile(data.user);
        else setMessage("auth-message", "Registrierung angelegt. Bitte bestätige gegebenenfalls deine E-Mail-Adresse. Danach kannst du dich anmelden.");
      } else {
        const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await loadProfile(data.user);
      }
    } catch (err) {
      setMessage("auth-message", err.message || "Es ist ein Fehler aufgetreten.", true);
    } finally {
      submit.disabled = false;
    }
  }

  async function init() {
    if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      $("connection-state").textContent = "Konfiguration fehlt";
      setMessage("auth-message", "Supabase-Konfiguration konnte nicht geladen werden. Bitte config.js prüfen.", true);
      return;
    }
    state.supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    $("connection-state").innerHTML = "<i></i> Verbunden";
    $("connection-state").classList.add("online");

    document.querySelectorAll(".auth-tab").forEach(tab => tab.addEventListener("click", () => setMode(tab.dataset.mode)));
    $("auth-form").addEventListener("submit", handleAuth);
    $("logout-btn").addEventListener("click", async () => {
      await state.supabase.auth.signOut();
      showAuth();
    });
    $("refresh-users").addEventListener("click", loadUsers);
    $("refresh-classes").addEventListener("click", loadClasses);
    $("class-form").addEventListener("submit", saveClass);
    $("class-cancel").addEventListener("click", resetClassForm);
    $("classes-list").addEventListener("click", (event) => {
      const edit = event.target.closest("button[data-class-edit]");
      const toggle = event.target.closest("button[data-class-toggle]");
      if (edit) editClass(edit.dataset.classEdit);
      if (toggle) toggleClass(toggle.dataset.classToggle);
    });
    $("user-search").addEventListener("input", renderUsers);
    $("user-filter").addEventListener("change", renderUsers);
    $("users-list").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-user][data-status]");
      if (button) updateUserStatus(button.dataset.user, button.dataset.status, button);
    });
    $("admin-panel").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-class-request-action][data-request-id]");
  if (!button) return;

  handleClassRequestAction(
    button.dataset.requestId,
    button.dataset.classRequestAction,
    button
  );
});
    $("reset-password").addEventListener("click", async () => {
      const email = $("email").value.trim();
      if (!email) return setMessage("auth-message", "Bitte gib zuerst deine E-Mail-Adresse ein.", true);
      const { error } = await state.supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      setMessage("auth-message", error ? error.message : "Falls ein Konto zu dieser Adresse existiert, wurde eine E-Mail zum Zurücksetzen versendet.", Boolean(error));
    });

    const { data: { session } } = await state.supabase.auth.getSession();
    if (session?.user) {
      try { await loadProfile(session.user); }
      catch (err) { setMessage("auth-message", err.message, true); showAuth(); }
    } else showAuth();

    state.supabase.auth.onAuthStateChange(async (event, sessionNow) => {
      if (event === "SIGNED_OUT") showAuth();
      else if (event === "SIGNED_IN" && sessionNow?.user && !state.profile) {
        try { await loadProfile(sessionNow.user); }
        catch (err) { setMessage("auth-message", err.message, true); }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
