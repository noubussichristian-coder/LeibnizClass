(() => {
  "use strict";

  const cfg = window.CHRIS_CLASS_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const state = { mode: "login", supabase: null, user: null, profile: null, users: [] };

  function setMessage(id, message, isError = false) {
    const el = $(id);
    el.textContent = message || "";
    el.classList.toggle("error", Boolean(isError));
  }
  function show(el, visible) { el.classList.toggle("hidden", !visible); }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll(".auth-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.mode === mode);
    });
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
    const { data, error } = await state.supabase
      .from("cc_profiles")
      .select("user_id, display_name, role, approval_status, school_id, class_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Dein Profil wurde noch nicht angelegt. Bitte lade die Seite neu oder wende dich an den Admin.");
    state.profile = data;
    renderApp();
  }

  function renderApp() {
    const p = state.profile;
    show($("auth-view"), false);
    show($("app-view"), true);
    show($("logout-btn"), true);
    $("welcome-title").textContent = `Willkommen, ${p.display_name || "zurück"}.`;
    const isAdmin = p.role === "admin";
    $("role-chip").textContent = isAdmin ? "ADMINISTRATION" : "SCHÜLERBEREICH";
    $("welcome-subtitle").textContent = isAdmin ? "Verwalte die Zugänge zu Chris Class." : "Dein Schulbereich auf einen Blick.";
    show($("pending-panel"), !isAdmin && p.approval_status === "pending");
    show($("rejected-panel"), !isAdmin && ["rejected", "suspended"].includes(p.approval_status));
    show($("student-panel"), !isAdmin && p.approval_status === "approved");
    show($("admin-panel"), isAdmin && p.approval_status === "approved");
    if (isAdmin && p.approval_status === "approved") loadUsers();
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
  }

  async function loadUsers() {
    $("users-list").innerHTML = '<div class="loading-line">Lade Benutzer …</div>';
    setMessage("admin-message", "");
    const { data, error } = await state.supabase
      .from("cc_profiles")
      .select("user_id, display_name, role, approval_status, created_at")
      .order("created_at", { ascending: false });
    if (error) {
      $("users-list").innerHTML = '<div class="empty-state">Benutzer konnten nicht geladen werden.</div>';
      setMessage("admin-message", `${error.message} — Bitte RLS-/Admin-Leserechte prüfen.`, true);
      return;
    }
    state.users = data || [];
    const users = state.users;
    $("stat-total").textContent = users.length;
    $("stat-pending").textContent = users.filter(u => u.approval_status === "pending").length;
    $("stat-approved").textContent = users.filter(u => u.approval_status === "approved").length;
    $("users-updated").textContent = `Aktualisiert: ${new Date().toLocaleTimeString("de-DE", {hour:"2-digit",minute:"2-digit"})}`;
    if (!users.length) {
      $("users-list").innerHTML = '<div class="empty-state">Noch keine Benutzer vorhanden.</div>';
      return;
    }
    $("users-list").innerHTML = users.map((u) => {
      const own = u.user_id === state.user.id;
      const date = u.created_at ? new Date(u.created_at).toLocaleDateString("de-DE") : "—";
      const status = ({pending:"Wartet auf Freigabe", approved:"Freigeschaltet", rejected:"Abgelehnt", suspended:"Gesperrt"})[u.approval_status] || u.approval_status;
      let actions = "";
      if (!own && u.role !== "admin" && u.approval_status === "pending") {
        actions = `<button class="mini-button approve" data-user="${escapeHtml(u.user_id)}" data-status="approved">Freischalten</button><button class="mini-button reject" data-user="${escapeHtml(u.user_id)}" data-status="rejected">Ablehnen</button>`;
      } else if (!own && u.role !== "admin" && u.approval_status === "approved") {
        actions = `<button class="mini-button reject" data-user="${escapeHtml(u.user_id)}" data-status="suspended">Sperren</button>`;
      } else if (!own && u.role !== "admin" && ["rejected","suspended"].includes(u.approval_status)) {
        actions = `<button class="mini-button approve" data-user="${escapeHtml(u.user_id)}" data-status="approved">Freischalten</button>`;
      } else if (own) {
        actions = '<span class="muted small">Dein Account</span>';
      }
      return `<div class="user-row"><div class="user-main"><div class="user-name">${escapeHtml(u.display_name || "Ohne Namen")}${u.role === "admin" ? " · Admin" : ""}</div><div class="user-meta">${escapeHtml(status)} · Registriert ${escapeHtml(date)}</div></div><div class="user-actions">${actions}</div></div>`;
    }).join("");
  }

  async function updateUserStatus(userId, status) {
    if (!["approved", "rejected", "suspended"].includes(status)) return;
    const label = status === "approved" ? "freigeschaltet" : status === "rejected" ? "abgelehnt" : "gesperrt";
    if (!confirm(`Diesen Account wirklich ${label}?`)) return;
    const { error } = await state.supabase
      .from("cc_profiles")
      .update({ approval_status: status, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .neq("role", "admin");
    if (error) {
      setMessage("admin-message", `Änderung fehlgeschlagen: ${error.message}`, true);
      return;
    }
    setMessage("admin-message", `Account wurde ${label}.`);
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
        const { data, error } = await state.supabase.auth.signUp({
          email, password, options: { data: { display_name: displayName } }
        });
        if (error) throw error;
        if (data.session) {
          await loadProfile(data.user);
        } else {
          setMessage("auth-message", "Registrierung angelegt. Bitte bestätige gegebenenfalls deine E-Mail-Adresse. Danach kannst du dich anmelden.");
        }
      } else {
        const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        state.user = data.user;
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
    $("users-list").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-user][data-status]");
      if (button) updateUserStatus(button.dataset.user, button.dataset.status);
    });
    $("reset-password").addEventListener("click", async () => {
      const email = $("email").value.trim();
      if (!email) return setMessage("auth-message", "Bitte gib zuerst deine E-Mail-Adresse ein.", true);
      const { error } = await state.supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
      setMessage("auth-message", error ? error.message : "Falls ein Konto zu dieser Adresse existiert, wurde eine E-Mail zum Zurücksetzen versendet.", Boolean(error));
    });

    const { data: { session } } = await state.supabase.auth.getSession();
    if (session?.user) {
      state.user = session.user;
      try { await loadProfile(session.user); }
      catch (err) { setMessage("auth-message", err.message, true); showAuth(); }
    } else {
      showAuth();
    }
    state.supabase.auth.onAuthStateChange(async (event, sessionNow) => {
      if (event === "SIGNED_OUT") showAuth();
      else if (event === "SIGNED_IN" && sessionNow?.user && !state.profile) {
        state.user = sessionNow.user;
        try { await loadProfile(sessionNow.user); } catch (err) { setMessage("auth-message", err.message, true); }
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
