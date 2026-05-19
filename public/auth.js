/* ============================================================
   OrphaCare – auth.js
   Handles: login, register, session restore, logout,
            JWT injection into all fetch() calls,
            role-based UI gating
   ============================================================ */
(function () {
  "use strict";

  /* ── Safe Storage Abstraction ─────────────────────────────────────────────── */
  window.sessionStorageFallback = {};
  window.safeStorage = {
    getItem: function(key) {
      try {
        const val = localStorage.getItem(key);
        if (val !== null) return val;
      } catch (e) {
        // ignore
      }
      return window.sessionStorageFallback[key] || null;
    },
    setItem: function(key, value) {
      window.sessionStorageFallback[key] = value;
      try {
        localStorage.setItem(key, value);
      } catch (e) {
        // ignore
      }
    },
    removeItem: function(key) {
      delete window.sessionStorageFallback[key];
      try {
        localStorage.removeItem(key);
      } catch (e) {
        // ignore
      }
    },
    clear: function() {
      window.sessionStorageFallback = {};
      try {
        localStorage.clear();
      } catch (e) {
        // ignore
      }
    }
  };

  /* ── Global Error Tracing ─────────────────────────────────────────────────── */
  window.addEventListener('error', (event) => {
    console.error("[GLOBAL ERROR]", event.message, "at", event.filename, event.lineno, event.colno, event.error);
  });
  window.addEventListener('unhandledrejection', (event) => {
    console.error("[UNHANDLED PROMISE REJECTION]", event.reason);
  });


  /* ── Patch fetch globally to inject Authorization header ──────────────────── */
  const _nativeFetch = window.fetch.bind(window);
  window.fetch = async function (url, options) {
    const requestId = Math.random().toString(36).substring(2, 8);
    const reqUrl = typeof url === 'object' && url.url ? url.url : url;
    console.log(`[FETCH START] [${requestId}]`, reqUrl, options?.method || "GET");

    options = options || {};
    let token = window.safeStorage.getItem("token");
    if (!token && window.sessionToken) {
      token = window.sessionToken;
    }

    if (token) {
      options.headers = options.headers || {};
      if (!(options.headers instanceof Headers)) {
        options.headers["Authorization"] = "Bearer " + token;
      } else {
        options.headers.set("Authorization", "Bearer " + token);
      }
    }

    try {
      const res = await _nativeFetch(url, options);
      console.log(`[FETCH END] [${requestId}]`, reqUrl, "Status:", res.status);

      // Patch res.json to track parsing errors
      const origJson = res.json.bind(res);
      res.json = async function () {
        console.log(`[FETCH JSON START] [${requestId}] Parsing JSON...`);
        try {
          const data = await origJson();
          console.log(`[FETCH JSON SUCCESS] [${requestId}] Parsed OK`);
          return data;
        } catch (err) {
          console.error(`[FETCH JSON ERROR] [${requestId}] Failed to parse JSON:`, err);
          throw err;
        }
      };

      return res;
    } catch (err) {
      console.error(`[FETCH ERROR] [${requestId}]`, reqUrl, err);
      throw err;
    }
  };

  /* ── Constants ────────────────────────────────────────────────────────────── */
  const OVERLAY_ID = "auth-overlay";
  const LOGIN_VIEW_ID = "auth-login-view";
  const REGISTER_VIEW_ID = "auth-register-view";

  /* ── Show / hide the auth overlay ────────────────────────────────────────── */
  function showAuthOverlay(view) {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) overlay.style.display = "flex";
    showAuthView(view || "login");
    // Hide the main layout
    const layout = document.querySelector(".layout");
    if (layout) layout.style.display = "none";
  }

  function hideAuthOverlay() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) overlay.style.display = "none";
    // Show the main layout
    const layout = document.querySelector(".layout");
    if (layout) layout.style.display = "flex";
  }

  function showAuthView(view) {
    const loginView = document.getElementById(LOGIN_VIEW_ID);
    const registerView = document.getElementById(REGISTER_VIEW_ID);
    if (!loginView || !registerView) return;
    if (view === "login") {
      loginView.style.display = "flex";
      registerView.style.display = "none";
    } else {
      loginView.style.display = "none";
      registerView.style.display = "flex";
    }
  }

  /* ── Persist / clear session ──────────────────────────────────────────────── */
  function saveSession(token, user) {
    console.log("[AUTH] Saving session for user:", user?.email);
    window.sessionToken = token;
    window.currentUser = user;
    
    // Deep isolation: Clear previous state before saving new
    window.safeStorage.clear();
    
    window.safeStorage.setItem("token",       token);
    window.safeStorage.setItem("orpha_token", token); // Sync alternative key
    window.safeStorage.setItem("currentUser", JSON.stringify(user));
    window.safeStorage.setItem("userRole",    user.role);
  }

  function clearSession() {
    console.log("[AUTH] Clearing session and globally isolated state.");
    window.sessionToken = null;
    window.currentUser = null;
    // Wipe all storage keys
    window.safeStorage.clear();
  }

  /* ── Apply role-based UI after successful auth ────────────────────────────── */
  function applyRoleUI(user) {
    hideAuthOverlay();

    // Update top navbar name/role
    const nameEl = document.querySelector(".top-navbar__name");
    const roleEl = document.querySelector(".top-navbar__role");
    if (nameEl) {
      nameEl.textContent = user.fullName || (user.email ? user.email.split('@')[0] : "User");
    }
    if (roleEl) roleEl.textContent = user.role.charAt(0).toUpperCase() + user.role.slice(1);

    // Synchronize the avatar immediately on initialization/login
    const navAvatar = document.getElementById("navbarAvatarEl");
    if (navAvatar) {
      if (user.profileImage) {
        navAvatar.innerHTML = `<img src="${user.profileImage}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" alt="Profile" />`;
      } else {
        const initial = (user.fullName || (user.email ? user.email.split('@')[0] : "U"))[0].toUpperCase();
        navAvatar.innerHTML = `<span style="font-size:15px;font-weight:700;color:var(--clr-primary);">${initial}</span>`;
      }
    }

    if (user.role === "admin") {
      applyAdminUI();
    } else {
      applyNonAdminUI(user.role);
    }
  }

  /* ── Admin UI ─────────────────────────────────────────────────────────────── */
  function applyAdminUI() {
    document.body.setAttribute("data-role", "admin");
    // Full interface — existing app.js takes over
    const storedUser = window.safeStorage.getItem("currentUser");
    window.currentUser = window.currentUser || JSON.parse(storedUser || "null");
    // Show admin badge
    const badge = document.querySelector(".sidebar__admin-badge");
    if (badge) badge.style.display = "flex";
    // Show impersonate section
    const impGrp = document.getElementById("group-impersonate");
    if (impGrp) impGrp.style.display = "flex";
    // Reveal admin-only upload nav
    const navUpload = document.getElementById("nav-upload-doc");
    if (navUpload) navUpload.style.display = "flex";
  }

  /* ── Non-Admin UI (pharma + general) ─────────────────────────────────────── */
  function applyNonAdminUI(role) {
    // 1. Apply role attribute — CSS handles all hiding/showing
    document.body.setAttribute("data-role", role);

    // 2. Update navbar role label
    const roleEl = document.querySelector(".top-navbar__role");
    if (roleEl) roleEl.textContent = role === "pharma" ? "Pharma Professional" : "General User";

    // 3. Seed the non-admin home hero with role-specific content
    const titleEl = document.getElementById("naHomeTitle");
    const subEl = document.getElementById("naHomeSub");
    const iconEl = document.getElementById("naHomeIcon");
    if (role === "pharma") {
      if (titleEl) titleEl.textContent = "Pharma Professional Dashboard";
      if (subEl) subEl.textContent = "Access pharma-focused rare disease intelligence, regulatory insights, and clinical guidance resources.";
      if (iconEl) iconEl.style.background = "#7c3aed";
    } else {
      if (titleEl) titleEl.textContent = "Welcome to OrphaCare";
      if (subEl) subEl.textContent = "Explore rare disease awareness resources, educational guidance, and healthcare information.";
      if (iconEl) iconEl.style.background = "#0d9d74";
    }

    // 4. Route to non-admin home (app.js wires this up)
    if (typeof window.switchNonAdminView === "function") {
      window.switchNonAdminView("home");
    } else {
      // Fallback before app.js is ready
      document.querySelectorAll("#main > div[id^='view-']").forEach(v => { v.hidden = true; });
      const homeView = document.getElementById("view-nonadmin-home");
      if (homeView) homeView.hidden = false;
    }
  }

  /* ── Logout ───────────────────────────────────────────────────────────────── */
  function logout() {
    console.log("[AUTH] Logout requested. Wiping session.");
    clearSession();
    // Remove data-role so CSS resets cleanly
    document.body.removeAttribute("data-role");
    
    // Clear legacy coming-soon
    const cs = document.getElementById("view-coming-soon");
    if (cs) cs.remove();
    
    // Reset all views
    document.querySelectorAll("#main > div[id^='view-']").forEach(v => {
      v.hidden = (v.id !== "view-dashboard");
      v.style.display = "";
    });
    
    // Announce logout so other modules clear memory
    document.dispatchEvent(new CustomEvent("orphacare:logout"));
    
    // Redirect to base path to clear stale JS closures and memory state safely
    window.location.href = "/";
  }

  /* ── Inject logout button into top navbar ─────────────────────────────────── */
  function injectLogoutButton() {
    if (document.getElementById("btn-logout-nav")) return;
    
    const dropdownMenu = document.getElementById("profileDropdownMenu");
    const navbar = document.querySelector(".top-navbar");
    if (!dropdownMenu && !navbar) return;
    
    const btn = document.createElement("button");
    btn.id = "btn-logout-nav";
    btn.className = "btn-logout-nav";
    btn.title = "Sign out";
    btn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
        <polyline points="16 17 21 12 16 7"/>
        <line x1="21" y1="12" x2="9" y2="12"/>
      </svg>
      <span>Logout</span>`;
    btn.addEventListener("click", logout);
    
    if (dropdownMenu) {
      dropdownMenu.appendChild(btn);
    } else {
      navbar.insertBefore(btn, navbar.firstChild);
    }
  }

  /* ── Session restore on page load ─────────────────────────────────────────── */
  async function restoreSession() {
    console.log("[AUTH] Restoring session...");
    let token = window.safeStorage.getItem("token");
    if (!token && window.sessionToken) {
      token = window.sessionToken;
    }

    if (!token) {
      console.log("[AUTH] No token found during restore.");
      showAuthOverlay("login");
      return;
    }
    try {
      const res = await _nativeFetch("/api/auth/me", {
        headers: { Authorization: "Bearer " + token },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        saveSession(token, data.user);
        injectLogoutButton();
        applyRoleUI(data.user);
      } else {
        clearSession();
        showAuthOverlay("login");
      }
    } catch (_) {
      // Network error — show login
      clearSession();
      showAuthOverlay("login");
    }
  }

  /* ── Error helpers ────────────────────────────────────────────────────────── */
  function showError(id, msg) {
    const el = document.getElementById(id);
    if (el) { el.textContent = msg; el.style.display = "block"; }
  }
  function clearError(id) {
    const el = document.getElementById(id);
    if (el) { el.textContent = ""; el.style.display = "none"; }
  }
  function setLoading(btnId, loadingId, loading) {
    const btn = document.getElementById(btnId);
    const spin = document.getElementById(loadingId);
    if (btn) btn.disabled = loading;
    if (spin) spin.style.display = loading ? "inline-block" : "none";
  }

  /* ── LOGIN handler ────────────────────────────────────────────────────────── */
  async function handleLogin(e) {
    e.preventDefault();
    clearError("login-error");

    const email = document.getElementById("login-email")?.value.trim();
    const password = document.getElementById("login-password")?.value;

    if (!email || !password) {
      return showError("login-error", "Please enter your email and password.");
    }

    setLoading("btn-login", "login-spinner", true);
    try {
      console.log("[FRONTEND LOGIN] Sending request...");
      const res = await _nativeFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      console.log("[FRONTEND LOGIN] frontend response received", res.status, res.statusText);

      let data;
      try {
        data = await res.json();
      } catch (parseErr) {
        console.error("[FRONTEND LOGIN] frontend parsing result failed", parseErr);
        throw new Error("Invalid server response.");
      }
      console.log("[FRONTEND LOGIN] frontend parsing result", data);

      if (!res.ok || !data.success) {
        return showError("login-error", data.message || "Login failed.");
      }

      saveSession(data.token, data.user);
      injectLogoutButton();
      applyRoleUI(data.user);
    } catch (err) {
      console.error("[FRONTEND LOGIN] exact thrown error:", err);
      showError("login-error", err.message === "Invalid server response." ? err.message : "Network error. Please try again.");
    } finally {
      setLoading("btn-login", "login-spinner", false);
    }
  }

  /* ── REGISTER handler ─────────────────────────────────────────────────────── */
  async function handleRegister(e) {
    e.preventDefault();
    clearError("register-error");

    const fullName = document.getElementById("reg-fullname")?.value.trim();
    const email = document.getElementById("reg-email")?.value.trim();
    const password = document.getElementById("reg-password")?.value;
    const confirmPassword = document.getElementById("reg-confirm")?.value;
    const role = document.querySelector(".role-card.selected")?.dataset.role || "general";
    const terms = document.getElementById("reg-terms")?.checked;

    if (!fullName || !email || !password || !confirmPassword) {
      return showError("register-error", "All fields are required.");
    }
    if (password.length < 8) {
      return showError("register-error", "Password must be at least 8 characters.");
    }
    if (password !== confirmPassword) {
      return showError("register-error", "Passwords do not match.");
    }
    if (!terms) {
      return showError("register-error", "Please agree to the Terms of Service.");
    }

    setLoading("btn-register", "register-spinner", true);
    try {
      const res = await _nativeFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, password, confirmPassword, role }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return showError("register-error", data.message || "Registration failed.");
      }
      saveSession(data.token, data.user);
      injectLogoutButton();
      applyRoleUI(data.user);
    } catch (_) {
      showError("register-error", "Network error. Please try again.");
    } finally {
      setLoading("btn-register", "register-spinner", false);
    }
  }

  /* ── Password visibility toggles ──────────────────────────────────────────── */
  function bindPasswordToggles() {
    document.querySelectorAll("[data-toggle-pw]").forEach(btn => {
      btn.addEventListener("click", () => {
        const targetId = btn.dataset.togglePw;
        const input = document.getElementById(targetId);
        if (!input) return;
        const isText = input.type === "text";
        input.type = isText ? "password" : "text";
        btn.querySelector(".eye-open")?.style.setProperty("display", isText ? "block" : "none");
        btn.querySelector(".eye-closed")?.style.setProperty("display", isText ? "none" : "block");
      });
    });
  }

  /* ── Role card selection ───────────────────────────────────────────────────── */
  function bindRoleCards() {
    document.querySelectorAll(".role-card").forEach(card => {
      card.addEventListener("click", () => {
        document.querySelectorAll(".role-card").forEach(c => c.classList.remove("selected"));
        card.classList.add("selected");
      });
    });
  }

  /* ── Loading bar animation on left panel ──────────────────────────────────── */
  function startLoadingBar() {
    const bar = document.getElementById("auth-loading-bar");
    if (!bar) return;
    let w = 0;
    const interval = setInterval(() => {
      w = w >= 95 ? 10 : w + Math.random() * 8;
      bar.style.width = Math.min(w, 95) + "%";
    }, 400);
    // Complete after 2s
    setTimeout(() => {
      clearInterval(interval);
      bar.style.width = "100%";
      setTimeout(() => { bar.style.width = "5%"; }, 600);
    }, 2000);
  }

  /* ── Profile Dropdown Toggle ─────────────────────────────────────────────────── */
  function bindProfileDropdown() {
    const profileTrigger = document.querySelector(".profile-trigger");
    const dropdownMenu = document.getElementById("profileDropdownMenu");

    if (profileTrigger && dropdownMenu) {
      profileTrigger.addEventListener("click", (e) => {
        e.stopPropagation();
        dropdownMenu.classList.toggle("profile-dropdown--open");
      });

      document.addEventListener("click", (e) => {
        if (!dropdownMenu.contains(e.target) && !profileTrigger.contains(e.target)) {
          dropdownMenu.classList.remove("profile-dropdown--open");
        }
      });
    }
  }

  /* ── Wire up all auth events ───────────────────────────────────────────────── */
  function bindAuthEvents() {
    // Profile dropdown toggle
    bindProfileDropdown();
    // Login form
    document.getElementById("login-form")?.addEventListener("submit", handleLogin);

    // Register form
    document.getElementById("register-form")?.addEventListener("submit", handleRegister);

    // Switch to register
    document.getElementById("link-to-register")?.addEventListener("click", e => {
      e.preventDefault();
      showAuthView("register");
    });

    // Switch to login
    document.getElementById("link-to-login")?.addEventListener("click", e => {
      e.preventDefault();
      showAuthView("login");
    });

    // Password toggles
    bindPasswordToggles();

    // Role cards
    bindRoleCards();

    // Select General by default
    document.querySelector('.role-card[data-role="general"]')?.classList.add("selected");

    // Start loading bar loop
    startLoadingBar();
    setInterval(startLoadingBar, 3000);
  }

  /* ── Boot ─────────────────────────────────────────────────────────────────── */
  document.addEventListener("DOMContentLoaded", () => {
    bindAuthEvents();
    restoreSession();
  });

})();