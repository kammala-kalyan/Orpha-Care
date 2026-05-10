/* ═══════════════════════════════════════════════════════════════
   OrphaCare AI Disease Assistant — Frontend Module
   Lightweight, context-aware chatbot for Disease Detail pages.
   Session storage: in-memory (per page session, no DB persistence).
   ═══════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  // ── State ────────────────────────────────────────────────────────
  let currentDiseaseId   = null;
  let currentDiseaseName = "";
  let isSending          = false;

  // Session history keyed by diseaseId (in-memory only)
  const sessionHistories = {};

  // Track which disease the chat is currently showing
  let chatOpenDiseaseId = null;

  // ── DOM refs (desktop) ──────────────────────────────────────────
  const panel         = () => document.getElementById("aiChatPanel");
  const msgArea       = () => document.getElementById("aiChatMessages");
  const inputEl       = () => document.getElementById("aiChatInput");
  const sendBtn       = () => document.getElementById("aiChatSendBtn");
  const welcomeEl     = () => document.getElementById("aiChatWelcome");
  const diseaseNameEl = () => document.getElementById("aiChatDiseaseName");

  // ── DOM refs (mobile) ───────────────────────────────────────────
  const floatBtn      = () => document.getElementById("chatFloatingBtn");
  const drawerOverlay = () => document.getElementById("chatDrawerOverlay");
  const drawer        = () => document.getElementById("chatDrawer");
  const drawerClose   = () => document.getElementById("chatDrawerClose");
  const msgAreaMob    = () => document.getElementById("aiChatMessagesMobile");
  const inputMob      = () => document.getElementById("aiChatInputMobile");
  const sendBtnMob    = () => document.getElementById("aiChatSendBtnMobile");

  // ── Auth helper ─────────────────────────────────────────────────
  function getToken() {
    return window.safeStorage ? window.safeStorage.getItem("token") || "" : localStorage.getItem("token") || "";
  }

  // ── Simple Markdown renderer (safe, no external lib) ────────────
  function renderMarkdown(text) {
    if (!text) return "";
    let html = text
      // Bold **text**
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      // Italic *text*
      .replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, "<em>$1</em>")
      // Inline code `code`
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      // Headings ### ## #
      .replace(/^### (.+)$/gm, "<h3>$1</h3>")
      .replace(/^## (.+)$/gm,  "<h2>$1</h2>")
      .replace(/^# (.+)$/gm,   "<h2>$1</h2>")
      // Unordered list items
      .replace(/^[\*\-] (.+)$/gm, "<li>$1</li>")
      // Ordered list items
      .replace(/^\d+\. (.+)$/gm, "<li>$1</li>")
      // Wrap consecutive <li> in <ul>
      .replace(/(<li>[\s\S]*?<\/li>)(?=\s*<li>|$)/g, (match) => match)
      // Paragraphs: double newlines
      .replace(/\n\n+/g, "</p><p>")
      // Single newlines inside paragraphs
      .replace(/\n/g, "<br>");

    // Wrap consecutive li in ul
    html = html.replace(/(<li>.*?<\/li>\s*)+/gs, (block) => `<ul>${block}</ul>`);

    // Wrap in p if no block element starts the content
    if (!html.match(/^<(h[1-6]|ul|ol|p)/)) {
      html = `<p>${html}</p>`;
    }
    html = html.replace(/<p><\/p>/g, "");
    return html;
  }

  // ── Create message bubble DOM ────────────────────────────────────
  function createBubble({ role, text, suggestions = [] }) {
    const wrapper = document.createElement("div");
    wrapper.className = `ai-msg ai-msg--${role}`;

    const bubble = document.createElement("div");
    bubble.className = "ai-msg__bubble";

    if (role === "user") {
      bubble.textContent = text;
    } else {
      bubble.innerHTML = renderMarkdown(text);

      // Disclaimer footer
      const disclaimer = document.createElement("div");
      disclaimer.className = "ai-msg__disclaimer";
      disclaimer.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0;margin-top:1px">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        ⚠️ OrphaCare AI provides educational assistance only and should not replace professional medical advice.
      `;
      bubble.appendChild(disclaimer);

      // Follow-up suggestions
      if (suggestions && suggestions.length > 0) {
        const sugRow = document.createElement("div");
        sugRow.className = "ai-msg__suggestions";
        suggestions.forEach(sug => {
          const btn = document.createElement("button");
          btn.className = "ai-msg__suggestion-btn";
          btn.textContent = sug;
          btn.addEventListener("click", () => sendMessage(sug));
          sugRow.appendChild(btn);
        });
        wrapper.appendChild(bubble);
        wrapper.appendChild(sugRow);
        return wrapper;
      }
    }

    wrapper.appendChild(bubble);
    return wrapper;
  }

  // ── Typing indicator ─────────────────────────────────────────────
  function createTypingIndicator() {
    const wrapper = document.createElement("div");
    wrapper.className = "ai-msg ai-msg--ai";
    wrapper.id = "aiTypingIndicator";
    wrapper.innerHTML = `
      <div class="ai-typing">
        <div class="ai-typing-dots">
          <div class="ai-typing-dot"></div>
          <div class="ai-typing-dot"></div>
          <div class="ai-typing-dot"></div>
        </div>
      </div>`;
    return wrapper;
  }

  // ── Append message to both panels ───────────────────────────────
  function appendMessage(bubbleEl, isMobile = false) {
    const area = isMobile ? msgAreaMob() : msgArea();
    if (!area) return;

    // Hide welcome on first message
    const welcome = isMobile ? null : welcomeEl();
    if (welcome) welcome.style.display = "none";

    area.appendChild(bubbleEl);
    area.scrollTop = area.scrollHeight;
  }

  function appendToBoth(bubbleFactory) {
    appendMessage(bubbleFactory(), false);
    appendMessage(bubbleFactory(), true);
  }

  // ── Restore session history ──────────────────────────────────────
  function restoreHistory(diseaseId) {
    const history = sessionHistories[diseaseId] || [];
    // Clear both panels
    [msgArea(), msgAreaMob()].forEach(area => {
      if (!area) return;
      // Remove all but welcome div
      Array.from(area.children).forEach(child => {
        if (child.id !== "aiChatWelcome") child.remove();
      });
    });

    if (history.length === 0) {
      const welcome = welcomeEl();
      if (welcome) welcome.style.display = "";
      return;
    }

    const welcome = welcomeEl();
    if (welcome) welcome.style.display = "none";

    history.forEach(({ role, text, suggestions }) => {
      appendMessage(createBubble({ role, text, suggestions }), false);
      appendMessage(createBubble({ role, text, suggestions }), true);
    });
  }

  // ── Set loading / sending state ──────────────────────────────────
  function setLoading(loading) {
    isSending = loading;
    [sendBtn(), sendBtnMob()].forEach(btn => {
      if (btn) btn.disabled = loading || !(inputEl()?.value.trim() || inputMob()?.value.trim());
    });
  }

  // ── Core: send message to API ────────────────────────────────────
  async function sendMessage(text) {
    if (!currentDiseaseId) {
      console.warn("[AI Chat] No disease loaded yet.");
      return;
    }
    const question = (text || "").trim();
    if (!question || isSending) return;

    // Clear inputs
    [inputEl(), inputMob()].forEach(el => { if (el) el.value = ""; autoResize(el); });
    [sendBtn(), sendBtnMob()].forEach(btn => { if (btn) btn.disabled = true; });

    // Push user bubble
    const userBubble = () => createBubble({ role: "user", text: question });
    appendToBoth(userBubble);

    // Save to session
    if (!sessionHistories[currentDiseaseId]) sessionHistories[currentDiseaseId] = [];
    sessionHistories[currentDiseaseId].push({ role: "user", text: question });

    // Typing indicator
    const typingEl  = createTypingIndicator();
    const typingEl2 = createTypingIndicator();
    typingEl2.id = "aiTypingIndicatorMobile";
    appendMessage(typingEl,  false);
    appendMessage(typingEl2, true);

    setLoading(true);

    try {
      const token = getToken();
      const res = await fetch("/api/chat/disease", {
        method: "POST",
        headers: {
          "Content-Type":  "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ diseaseId: currentDiseaseId, question })
      });

      const data = await res.json();

      // Remove typing indicators
      document.getElementById("aiTypingIndicator")?.remove();
      document.getElementById("aiTypingIndicatorMobile")?.remove();

      if (!res.ok || !data.success) {
        const errText = data.message || "Unable to generate response right now.";
        const errBubble = () => {
          const w = document.createElement("div");
          w.className = "ai-msg ai-msg--ai";
          w.innerHTML = `<div class="ai-chat-error-bubble">${errText}</div>`;
          return w;
        };
        appendToBoth(errBubble);
        return;
      }

      const { answer, suggestions } = data;

      // Save AI response to session
      sessionHistories[currentDiseaseId].push({ role: "ai", text: answer, suggestions });

      // Render AI bubbles
      const aiBubble = () => createBubble({ role: "ai", text: answer, suggestions });
      appendToBoth(aiBubble);

    } catch (err) {
      document.getElementById("aiTypingIndicator")?.remove();
      document.getElementById("aiTypingIndicatorMobile")?.remove();

      const errBubble = () => {
        const w = document.createElement("div");
        w.className = "ai-msg ai-msg--ai";
        w.innerHTML = `<div class="ai-chat-error-bubble">Network error. Please check your connection and try again.</div>`;
        return w;
      };
      appendToBoth(errBubble);
      console.error("[AI Chat] Error:", err);
    } finally {
      setLoading(false);
    }
  }

  // ── Auto-resize textarea ─────────────────────────────────────────
  function autoResize(el) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }

  // ── Wire up an input + send button pair ─────────────────────────
  function wireInput(inputFn, sendBtnFn) {
    const inp = inputFn();
    const btn = sendBtnFn();
    if (!inp || !btn) return;

    inp.addEventListener("input", () => {
      autoResize(inp);
      const hasText = inp.value.trim().length > 0;
      btn.disabled = !hasText || isSending;
      // Mirror enable state to sibling send button
      [sendBtn(), sendBtnMob()].forEach(b => {
        if (b) b.disabled = !hasText || isSending;
      });
    });

    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const val = inputEl()?.value.trim() || inputMob()?.value.trim();
        if (val && !isSending) sendMessage(val);
      }
    });

    btn.addEventListener("click", () => {
      const val = inputEl()?.value.trim() || inputMob()?.value.trim();
      if (val && !isSending) sendMessage(val);
    });
  }

  // ── Wire chip clicks ─────────────────────────────────────────────
  function wireChips(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.addEventListener("click", (e) => {
      const chip = e.target.closest(".ai-chat-chip");
      if (!chip) return;
      const prompt = chip.dataset.chip;
      if (prompt) sendMessage(prompt);
    });
  }

  // ── Mobile drawer open/close ─────────────────────────────────────
  function openDrawer() {
    const d = drawer();
    const o = drawerOverlay();
    const f = floatBtn();
    if (d)  { d.classList.add("open"); d.setAttribute("aria-hidden", "false"); }
    if (o)  { o.classList.add("active"); }
    if (f)  { f.style.display = "none"; }
    document.body.style.overflow = "hidden";
    setTimeout(() => inputMob()?.focus(), 350);
  }

  function closeDrawer() {
    const d = drawer();
    const o = drawerOverlay();
    const f = floatBtn();
    if (d) { d.classList.remove("open"); d.setAttribute("aria-hidden", "true"); }
    if (o) { o.classList.remove("active"); }
    document.body.style.overflow = "";

    // Only show floating button if we're in disease detail view
    const detailView = document.getElementById("view-detail");
    if (f && detailView && !detailView.hidden) {
      f.style.display = "flex";
    }
  }

  // ── Initialise chat for a specific disease ────────────────────────
  function initChatForDisease(diseaseId, diseaseName) {
    currentDiseaseId   = diseaseId;
    currentDiseaseName = diseaseName;
    chatOpenDiseaseId  = diseaseId;

    // Update disease name in welcome message
    const nameEl = diseaseNameEl();
    if (nameEl) nameEl.textContent = diseaseName;

    // Restore previous session for this disease (if any)
    restoreHistory(diseaseId);

    // Enable send buttons
    [sendBtn(), sendBtnMob()].forEach(btn => {
      if (btn) btn.disabled = true; // disabled until user types
    });

    console.log(`[AI Chat] Initialised for: ${diseaseName} (${diseaseId})`);
  }

  // ── Show / hide floating button based on current view ────────────
  function syncFloatingBtn() {
    const detailView = document.getElementById("view-detail");
    const f = floatBtn();
    if (!f) return;
    const isMobile = window.innerWidth <= 860;
    const isDetail = detailView && !detailView.hidden;
    f.style.display = (isMobile && isDetail && currentDiseaseId) ? "flex" : "none";
  }

  // ── Listen for disease loaded event ──────────────────────────────
  document.addEventListener("orphacare:diseaseLoaded", (e) => {
    const { diseaseId, diseaseName } = e.detail;
    initChatForDisease(diseaseId, diseaseName);
    syncFloatingBtn();
  });

  // ── Listen for view switches (hide floating btn when leaving detail) ──
  const origSwitchView = window.switchView;
  window.switchView = function(view) {
    if (typeof origSwitchView === "function") origSwitchView(view);
    // Small delay to let DOM update
    setTimeout(() => {
      syncFloatingBtn();
      if (view !== "detail") closeDrawer();
    }, 50);
  };

  // ── Boot: wire everything up after DOM ready ─────────────────────
  function boot() {
    // Desktop inputs
    wireInput(inputEl, sendBtn);

    // Mobile inputs
    wireInput(inputMob, sendBtnMob);

    // Chips
    wireChips("aiChatChips");
    wireChips("aiChatChipsMobile");

    // Floating button
    const fb = floatBtn();
    if (fb) {
      fb.style.display = "none"; // hidden until a disease loads
      fb.addEventListener("click", openDrawer);
    }

    // Drawer close
    const dc = drawerClose();
    if (dc) dc.addEventListener("click", closeDrawer);

    const overlay = drawerOverlay();
    if (overlay) overlay.addEventListener("click", closeDrawer);

    // Escape key closes drawer
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawer();
    });

    // Handle resize: show/hide panel vs floating button
    window.addEventListener("resize", syncFloatingBtn);

    console.log("[AI Chat] Module initialised.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

})();
