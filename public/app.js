/* ============================================================
   OrphaCare – Upload Document  |  app.js
   Handles: file selection, drag & drop, validation, upload
   ============================================================ */

(function () {
  "use strict";
  console.log("app.js loaded successfully");

  /* ── DOM refs ─────────────────────────────────────────────── */
  const dropZone        = document.getElementById("dropZone");
  const fileInput       = document.getElementById("fileInput");
  const btnChoose       = document.getElementById("btnChoose");
  const btnRemove       = document.getElementById("btnRemove");
  const btnReplace      = document.getElementById("btnReplace");
  const btnCancel       = document.getElementById("btnCancel");
  const btnUpload       = document.getElementById("btnUpload");
  const btnUploadLabel  = document.getElementById("btnUploadLabel");
  const btnUploadSpinner= document.getElementById("btnUploadSpinner");

  const selectedFileRow = document.getElementById("selectedFileRow");
  const selectedFileName= document.getElementById("selectedFileName");
  const selectedFileSize= document.getElementById("selectedFileSize");

  const feedbackBar     = document.getElementById("feedbackBar");
  const feedbackIcon    = document.getElementById("feedbackIcon");
  const feedbackMsg     = document.getElementById("feedbackMsg");

  // Inline preview elements (hidden until conversion returns html)
  const htmlPreviewContainer = document.getElementById("htmlPreviewContainer");
  const htmlPreviewFrame     = document.getElementById("htmlPreviewFrame");
  const btnClosePreview      = document.getElementById("btnClosePreview");

  /* ── State ────────────────────────────────────────────────── */
  // window.selectedFile always reflects the currently chosen file.
  // null  → no file is selected; upload is blocked.
  window.selectedFile = null;

  // lastConvertedHtml stores the most recent conversion result.
  // Available for inline preview and future features (e.g. export, diff).
  let lastConvertedHtml = null;

  // ── Edit Mode State ──────────────────────────────────────────
  let editingSlug = null;    // slug of document being edited (null = upload mode)
  let editingData = null;    // full document data when editing

  /* ── Category Data ───────────────────────────────────────── */
  let allDomains = [
    "genetics", "biochemistry", "metabolic disorder", "neurology", "endocrinology",
    "pediatrics", "molecular biology", "immunology", "pathology", "microbiology",
    "hematology", "dermatology", "orthopedics", "oncology", "hepatology",
    "nephrology", "cardiology", "lysosomal storage disease", "developmental biology",
    "geriatrics", "nutrition", "ophthalmology", "organic acidemias",
    "mitochondrial disorder", "gastroenterology", "allergology", "pulmonology",
    "connective tissue disorder", "audiology", "dentistry", "psychiatry",
    "gynecology", "psychology", "reproductive medicine", "clinical immunology",
    "infectious disease", "myology", "pharmacology", "ent",
    "medicine/biomedical science", "neuromuscular disorder",
    "inherited metabolic disorder", "neurodegenerative disorder"
  ];
  let selectedCategories = [];

  // Global role state
  let currentUserRole = "general";

  /* ── Category Autocomplete ───────────────────────────────── */
  const categoryInput = document.getElementById("categoryInput");
  const suggestionsBox = document.getElementById("suggestionsBox");

  if (categoryInput && suggestionsBox) {
    categoryInput.addEventListener("input", function () {
      const value = this.value.toLowerCase().trim();
      suggestionsBox.innerHTML = "";

      if (!value) {
        suggestionsBox.style.display = "none";
        return;
      }
      suggestionsBox.style.display = "block";

      const matches = allDomains.filter(domain => domain.toLowerCase().includes(value));

      matches.forEach(domain => {
        const div = document.createElement("div");
        div.textContent = domain;
        div.style.padding = "8px 12px";
        div.style.cursor = "pointer";
        div.style.fontSize = "13px";
        div.style.borderBottom = "1px solid var(--clr-border)";
        div.onmouseover = () => div.style.backgroundColor = "var(--clr-primary-light)";
        div.onmouseout = () => div.style.backgroundColor = "transparent";
        
        div.onclick = () => selectCategory(domain);
        suggestionsBox.appendChild(div);
      });

      if (!allDomains.some(d => d.toLowerCase() === value)) {
        const addOption = document.createElement("div");
        addOption.textContent = `➕ Add "${value}"`;
        addOption.style.padding = "8px 12px";
        addOption.style.cursor = "pointer";
        addOption.style.fontSize = "13px";
        addOption.style.color = "var(--clr-primary)";
        addOption.style.fontWeight = "600";
        addOption.onmouseover = () => addOption.style.backgroundColor = "var(--clr-primary-light)";
        addOption.onmouseout = () => addOption.style.backgroundColor = "transparent";
        
        addOption.onclick = () => selectCategory(value);
        suggestionsBox.appendChild(addOption);
      }
    });

    document.addEventListener("click", (e) => {
      if (e.target !== categoryInput && e.target !== suggestionsBox) {
        suggestionsBox.style.display = "none";
      }
    });
  }

  function selectCategory(category) {
    category = category.toLowerCase().trim();
    if (selectedCategories.includes(category)) return;

    selectedCategories.push(category);
    if (!allDomains.includes(category)) {
      allDomains.push(category);
    }

    renderTags();
    if (categoryInput) categoryInput.value = "";
    if (suggestionsBox) {
      suggestionsBox.innerHTML = "";
      suggestionsBox.style.display = "none";
    }
  }

  function renderTags() {
    const container = document.getElementById("selectedTags");
    if (!container) return;
    container.innerHTML = "";

    selectedCategories.forEach((cat, index) => {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = cat + " ❌";
      tag.style.background = "var(--clr-primary-light)";
      tag.style.color = "var(--clr-primary)";
      tag.style.padding = "4px 8px";
      tag.style.borderRadius = "6px";
      tag.style.fontSize = "12px";
      tag.style.fontWeight = "600";
      tag.style.cursor = "pointer";
      tag.style.display = "inline-flex";
      tag.style.alignItems = "center";
      
      tag.onclick = () => {
        selectedCategories.splice(index, 1);
        renderTags();
      };
      
      container.appendChild(tag);
    });
  }

  /* ── Helpers ──────────────────────────────────────────────── */
  function formatBytes(bytes) {
    if (bytes < 1024)         return bytes + " B";
    if (bytes < 1024 * 1024)  return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  /* ── Shared AST Renderer ──────────────────────────────────────
   * This is the SINGLE rendering function used by ALL modules.
   * Input:  AST node (DocumentNode from /content endpoints)
   * Output: HTML string
   * Rule:   Zero text manipulation — pure structural mapping.
   * ──────────────────────────────────────────────────────────── */
  function renderAst(node) {
    if (!node || typeof node !== "object") return "";

    switch (node.type) {

      case "document":
        return `<div class="ast-document">${(node.children || []).map(renderAst).join("")}</div>`;

      case "section": {
        const inner = (node.children || []).map(renderAst).join("");
        return `<section class="ast-section">${inner}</section>`;
      }

      case "heading": {
        const lvl = Math.min(Math.max(node.level || 2, 1), 6);
        const tag = `h${lvl}`;
        return `<${tag} class="ast-heading ast-heading--${lvl}">${node.value || ""}</${tag}>`;
      }

      case "paragraph":
        if (!node.value || !node.value.trim()) return "";
        return `<p class="ast-paragraph">${node.value}</p>`;

      case "list": {
        const tag   = node.ordered ? "ol" : "ul";
        const items = (node.items || []).map(item =>
          `<li class="ast-list-item">${item}</li>`
        ).join("");
        return `<${tag} class="ast-list">${items}</${tag}>`;
      }

      case "image":
        if (!node.src) return "";
        return `<figure class="ast-image-figure">
          <img src="${node.src}" alt="${node.alt || ""}" class="ast-image" loading="lazy" />
          ${node.alt ? `<figcaption class="ast-image-caption">${node.alt}</figcaption>` : ""}
        </figure>`;

      default:
        // Unknown node type — skip gracefully, do not crash
        return "";
    }
  }

  function isDocx(file) {
    const validMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const ext = file.name.split(".").pop().toLowerCase();
    return ext === "docx" && file.type === validMime;
  }

  /* ── Feedback ─────────────────────────────────────────────── */
  function showFeedback(type, message) {
    // type: 'success' | 'error'
    feedbackBar.hidden = false;
    feedbackBar.className = "feedback-bar feedback-bar--" + type;

    if (type === "success") {
      feedbackIcon.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0d9d74" stroke-width="2.5">
          <polyline points="20 6 9 17 4 12"/>
        </svg>`;
    } else {
      feedbackIcon.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e74c3c" stroke-width="2.5">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>`;
    }
    feedbackMsg.textContent = message;

    // Scroll feedback into view
    feedbackBar.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function hideFeedback() {
    feedbackBar.hidden = true;
    feedbackBar.className = "feedback-bar";
  }

  /* ── File selection ───────────────────────────────────────── */
  function handleFileSelected(file) {
    hideFeedback();

    if (!file) return;

    if (!isDocx(file)) {
      showFeedback("error", "Invalid file type. Please select a .docx file.");
      clearFile();
      return;
    }

    const MAX_SIZE = 20 * 1024 * 1024; // 20 MB
    if (file.size > MAX_SIZE) {
      showFeedback("error", "File is too large. Maximum allowed size is 20 MB.");
      clearFile();
      return;
    }

    window.selectedFile = file;
    console.log("STEP 1: File selected:", file);
    selectedFileName.textContent = file.name;
    selectedFileSize.textContent = formatBytes(file.size);
    selectedFileRow.hidden = false;
  }

  function clearFile() {
    window.selectedFile = null;
    fileInput.value = "";      // reset so same file can be re-selected after Remove
    selectedFileRow.hidden = true;
    const btnViewDisease = document.getElementById("btnViewDisease");
    if (btnViewDisease) btnViewDisease.hidden = true;
  }

  // ── Browser Native File Picker handles selection ──
  // The 'btnChoose' is now a <label> linked directly to #fileInput.
  // No JS click() binding is needed to open the file dialog.

  /* ── File input reset ─────────────────────────────────────── */
  fileInput.addEventListener("click", (e) => {
    // Hide feedback and reset value to allow re-selection of the same file
    hideFeedback();
    e.target.value = "";
  });

  /* ── File input change ────────────────────────────────────── */
  document.getElementById("fileInput").addEventListener("change", (e) => {
    console.log("STEP 1: File input change triggered");
    const file = e.target.files[0];
    console.log("Selected file:", file);

    if (!file) return;

    window.selectedFile = file;
    console.log("STEP 1: File selected:", file);
    handleFileSelected(file);
  });

  /* ── Drag & Drop ──────────────────────────────────────────── */
  ["dragenter", "dragover"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.add("drop-zone--dragover");
    });
  });

  ["dragleave", "dragend"].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropZone.classList.remove("drop-zone--dragover");
    });
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZone.classList.remove("drop-zone--dragover");
    const file = e.dataTransfer.files[0] || null;
    handleFileSelected(file);
  });

  /* ── Remove / Replace ─────────────────────────────────────── */
  btnRemove.addEventListener("click", (e) => {
    e.stopPropagation(); // prevent bubbling to dropZone click handler
    clearFile();
    hideFeedback();
  });
  // ── Browser Native File Picker (Replace Button is now a label) ──
  // Replaced JS click binding. value reset is handled by input click below.

  /* ── Cancel ───────────────────────────────────────────────── */
  btnCancel.addEventListener("click", () => {
    clearFile();
    hideFeedback();
    // Reset form fields
    document.getElementById("docTitle").value       = "";
    document.getElementById("docDescription").value = "";
    if (document.getElementById("targetAudience")) document.getElementById("targetAudience").value = "";
    if (document.getElementById("categoryInput")) document.getElementById("categoryInput").value = "";
    selectedCategories = [];
    renderTags();

    const imageInput = document.getElementById('diseaseImage');
    if (imageInput) imageInput.value = '';
    document.getElementById("autoExtract").checked  = true;
    // Also collapse the inline preview when the form is cancelled
    lastConvertedHtml = null;
    htmlPreviewContainer.hidden = true;
    htmlPreviewFrame.srcdoc = "";
    // Exit edit mode if active
    if (editingSlug) exitEditMode();
  });

  /* -- Close inline preview --------------------------------- */
  btnClosePreview.addEventListener("click", () => {
    htmlPreviewContainer.hidden = true;
    htmlPreviewFrame.srcdoc = "";
  });



  function validateForm() {
    const titleInput = document.getElementById("docTitle");
    const title = titleInput ? titleInput.value.trim() : "";

    if (!title) {
      alert("Title is required");
      if (titleInput) titleInput.focus();
      return false;
    }

    if (selectedCategories.length === 0) {
      alert("Select at least one category");
      if (document.getElementById("categoryInput")) document.getElementById("categoryInput").focus();
      return false;
    }



    const targetAudienceInput = document.getElementById("targetAudience");
    if (targetAudienceInput && !targetAudienceInput.value) {
      alert("Please select target audience");
      targetAudienceInput.focus();
      return false;
    }

    return true;
  }

  /* ── Upload / Update ───────────────────────────────────────── */
  async function uploadFile() {
    console.log(editingSlug ? "UPDATE triggered" : "UPLOAD triggered");
    console.log("Selected file state:", window.selectedFile);

    hideFeedback();

    if (!validateForm()) return;

    // In upload mode, file is required. In edit mode, file is optional.
    if (!editingSlug) {
      if (!window.selectedFile) {
        alert("No file selected");
        showFeedback("error", "No file selected. Please choose a .docx file first.");
        return;
      }
      if (!isDocx(window.selectedFile)) {
        showFeedback("error", "Invalid file type. Only .docx files are allowed.");
        return;
      }
    }

    // Set loading state
    btnUpload.disabled     = true;
    btnUploadLabel.hidden  = true;
    btnUploadSpinner.hidden = false;

    const formData = new FormData();

    // Attach file only if selected (edit mode: optional)
    if (window.selectedFile) {
      formData.append("docx", window.selectedFile);
    }
    
    const titleInput = document.getElementById("docTitle");
    if (titleInput) formData.append("title", titleInput.value.trim());
    formData.append("categories", JSON.stringify(selectedCategories));

    // Append description for edit mode
    const descInput = document.getElementById("docDescription");
    if (descInput) formData.append("description", descInput.value.trim());

    const targetAudienceInput = document.getElementById("targetAudience");
    if (targetAudienceInput) {
      formData.append("targetAudience", targetAudienceInput.value);
    }

    const imageInput = document.getElementById("diseaseImage");
    if (imageInput && imageInput.files[0]) {
      formData.append("image", imageInput.files[0]);
    }

    console.log("Submitting...");
    console.log([...formData.entries()]);

    try {
      // Determine endpoint and method
      const url    = editingSlug ? `/api/diseases/${editingSlug}` : "/upload";
      const method = editingSlug ? "PUT" : "POST";
      console.log(`Sending ${method} to ${url}`);

      const token = window.safeStorage.getItem("orpha_token") || "";
      const response = await fetch(url, {
        method,
        headers: token ? { "Authorization": `Bearer ${token}` } : {},
        body: formData
      });
      const data = await response.json();

      if (!response.ok) {
        console.error(data);
        alert(data.message || (editingSlug ? "Update failed" : "Upload failed"));
        showFeedback("error", data.message || "Operation failed. Please try again.");
        return;
      }

      console.log(editingSlug ? "Update success:" : "Upload success:", data);

      if (editingSlug) {
        // ── Edit mode success ──────────────────────────────────────────────
        showFeedback("success", `"${data.disease?.disease || 'Document'}" updated successfully`);
        exitEditMode();

        // Refresh list and navigate to it
        await fetchDiseaseList();
        switchView("list");

      } else {
        // ── Upload mode success ────────────────────────────────────────────
        const detail = [
          `Stored as: ${data.fileName}`,
          `Size: ${data.size}`,
          `Uploaded at: ${new Date(data.timestamp).toLocaleString()}`,
        ].join("  ·  ");
        showFeedback("success", `${data.message}  ·  ${detail}`);
        alert("Upload successful");

        const returnedSlug = data.slug || (data.document && data.document.slug) || (data.disease && data.disease.slug);
        const btnViewDisease = document.getElementById("btnViewDisease");
        if (btnViewDisease && returnedSlug) {
           btnViewDisease.hidden = false;
           btnViewDisease.onclick = () => fetchDiseaseDetail(returnedSlug);
        }

        // -- Store and render converted HTML ---------------------------------
        if (data.html) {
          lastConvertedHtml = data.html;
          const fullDoc = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8" />
<style>
  body { font-family:Georgia,serif; max-width:760px; margin:28px auto;
         padding:0 18px 36px; line-height:1.7; color:#1a202c; }
  img  { max-width:100%; height:auto; display:block; margin:12px 0; }
  h1,h2,h3 { color:#0d9d74; }
  table { border-collapse:collapse; width:100%; }
  td,th { border:1px solid #e2e8f0; padding:6px 10px; }
  th { background:#e6f7f2; }
</style>
</head><body>${data.html}</body></html>`;
          htmlPreviewFrame.srcdoc = fullDoc;
          htmlPreviewContainer.hidden = false;
          htmlPreviewContainer.scrollIntoView({ behavior: "smooth", block: "start" });
        }

        clearFile();
        if (typeof fetchDiseaseList === "function") fetchDiseaseList();
      }

    } catch (error) {
      console.error("Operation failed:", error);
      alert(editingSlug ? "Update failed" : "Upload failed");
      showFeedback("error", "Server error. Could not connect to the service.");
    } finally {
      btnUpload.disabled      = false;
      btnUploadLabel.hidden   = false;
      btnUploadSpinner.hidden = true;
    }
  }

  /* ── Enter Edit Mode ──────────────────────────────────────── */
  async function enterEditMode(slug) {
    console.log("Entering edit mode for:", slug);
    try {
      const res = await fetch(`/api/diseases/slug/${slug}`);
      if (!res.ok) throw new Error("Failed to fetch document");
      const doc = await res.json();

      editingSlug = slug;
      editingData = doc;

      // Switch to upload view
      switchView("upload");

      // Update page UI for edit mode
      const breadcrumb = document.getElementById("breadcrumbCurrent");
      if (breadcrumb) breadcrumb.textContent = "Edit Document";

      const pageTitle = document.getElementById("uploadPageTitle");
      if (pageTitle) pageTitle.textContent = "Edit Document";

      const pageSub = document.getElementById("uploadPageSub");
      if (pageSub) pageSub.textContent = `Editing: ${doc.disease}`;

      const btnText = document.getElementById("btnUploadText");
      if (btnText) btnText.textContent = "Update Document";

      const btnIcon = document.getElementById("btnUploadIcon");
      if (btnIcon) {
        btnIcon.innerHTML = '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>';
      }

      // Pre-fill Title
      document.getElementById("docTitle").value = doc.disease || "";

      // Pre-fill Description
      document.getElementById("docDescription").value = doc.description || "";

      // Pre-fill Categories
      selectedCategories = [];
      if (Array.isArray(doc.categories)) {
        doc.categories.forEach(cat => {
          if (!selectedCategories.includes(cat)) selectedCategories.push(cat);
          if (!allDomains.includes(cat)) allDomains.push(cat);
        });
      }
      renderTags();

      // Pre-fill Target Audience
      const audienceSelect = document.getElementById("targetAudience");
      if (audienceSelect && doc.targetAudience) {
        audienceSelect.value = doc.targetAudience;
      }

      // Show thumbnail preview if exists
      const thumbPreview = document.getElementById("thumbnailPreview");
      const thumbImg = document.getElementById("thumbnailPreviewImg");
      if (thumbPreview && thumbImg && doc.image && doc.image.trim()) {
        thumbImg.src = doc.image + "?t=" + Date.now();
        thumbPreview.hidden = false;
      } else if (thumbPreview) {
        thumbPreview.hidden = true;
      }

      // Show existing file indicator in the drop zone area
      if (doc.sourceFileName) {
        const dropZoneEl = document.getElementById("dropZone");
        // Add an indicator below the drop zone
        let indicator = document.getElementById("existingFileIndicator");
        if (!indicator) {
          indicator = document.createElement("div");
          indicator.id = "existingFileIndicator";
          indicator.className = "existing-file-indicator";
          dropZoneEl.parentElement.insertBefore(indicator, dropZoneEl.nextSibling);
        }
        indicator.innerHTML = `
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          Current file: <strong>${doc.sourceFileName}</strong>
          <span style="color: var(--clr-text-muted); font-size: 11px; margin-left: auto;">Upload new file to replace</span>
        `;
        indicator.hidden = false;
      }

      // Scroll to top of form
      document.getElementById("view-upload").scrollIntoView({ behavior: "smooth", block: "start" });

    } catch (err) {
      console.error("Failed to enter edit mode:", err);
      alert("Could not load document for editing");
    }
  }

  /* ── Exit Edit Mode ───────────────────────────────────────── */
  function exitEditMode() {
    editingSlug = null;
    editingData = null;

    // Restore page UI
    const breadcrumb = document.getElementById("breadcrumbCurrent");
    if (breadcrumb) breadcrumb.textContent = "Upload Document";

    const pageTitle = document.getElementById("uploadPageTitle");
    if (pageTitle) pageTitle.textContent = "Upload Medical Document";

    const pageSub = document.getElementById("uploadPageSub");
    if (pageSub) pageSub.textContent = "Add structured disease or treatment content to knowledge base";

    const btnText = document.getElementById("btnUploadText");
    if (btnText) btnText.textContent = "Upload & Process";

    const btnIcon = document.getElementById("btnUploadIcon");
    if (btnIcon) {
      btnIcon.innerHTML = '<polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>';
    }

    // Reset form fields
    clearFile();
    document.getElementById("docTitle").value = "";
    document.getElementById("docDescription").value = "";
    if (document.getElementById("targetAudience")) document.getElementById("targetAudience").value = "";
    if (document.getElementById("categoryInput")) document.getElementById("categoryInput").value = "";
    selectedCategories = [];
    renderTags();
    const imageInput = document.getElementById("diseaseImage");
    if (imageInput) imageInput.value = "";
    document.getElementById("autoExtract").checked = true;

    // Hide thumbnail preview
    const thumbPreview = document.getElementById("thumbnailPreview");
    if (thumbPreview) thumbPreview.hidden = true;

    // Hide existing file indicator
    const indicator = document.getElementById("existingFileIndicator");
    if (indicator) indicator.hidden = true;

    // Hide inline preview
    lastConvertedHtml = null;
    htmlPreviewContainer.hidden = true;
    htmlPreviewFrame.srcdoc = "";
  }

  // ── SPA RE-INITIALIZATION (CRITICAL) ──
  function initUploadFlow() {
    console.log("Rebinding upload handlers");
    document.getElementById("btnUpload").onclick = uploadFile;
  }

  // Call on initial page load
  initUploadFlow();

  /* ============================================================
     SPA ROUTING & MONGODB API INTEGRATION
     ============================================================ */
 
  // ── Guidance System State ─────────
  let guidanceDataLoaded = false;
  let guidanceStaticDataLoaded = false;
  let guidanceData = [];
  let allSymptoms = [];
  let guidanceStaticData = [];
  // Navigation source is tracked via URL query param ?from=symptoms|list (no global state)
  /**
   * Universal navigation helper (stateless, URL-driven)
   * @param {string} path - e.g. "/disease/cystic-fibrosis?from=symptoms"
   */
  function navigate(path) {
    console.log("Navigating to:", path);
    // Update URL bar
    history.replaceState(null, "", path);

    const url = new URL(window.location.origin + path);
    const from = url.searchParams.get("from");
    const segments = url.pathname.split("/").filter(Boolean);
    
    // Determine context and switch views
    // Matches /disease/slug
    if (segments[0] === "disease" && segments[1]) {
      const slug = segments[1];
      
      // Update back button UI label
      const backBtn = document.getElementById("btnBackToList");
      if (backBtn) {
        const labelEl = backBtn.querySelector("span.back-label");
        if (labelEl) {
          labelEl.textContent = from === "symptoms" ? "Back to Symptom Checker" : "Back to List";
        }
      }
      
      fetchDiseaseDetail(slug);
    } else {
      // Default fallback (e.g. going back to main views)
      if (from === "symptoms") switchView("guidance");
      else switchView("list");
    }
  }

  // ── SPA DOM Refs ──────────────────────────────────────────────
  const viewDashboard        = document.getElementById("view-dashboard");
  const viewUpload           = document.getElementById("view-upload");
  const viewList             = document.getElementById("view-list");
  const viewDetail           = document.getElementById("view-detail");
  const viewGuidanceStaticDetail = document.getElementById("view-guidance-static-detail");
  const viewRegulatory  = document.getElementById("view-regulatory");

  const navDashboard         = document.getElementById("nav-dashboard");
  const navDocuments         = document.getElementById("nav-documents");
  const navUploadDoc         = document.getElementById("nav-upload-doc");
  const navDocList           = document.getElementById("nav-doc-list");
  const groupDocuments       = document.getElementById("group-documents");
  
  const navGuidance          = document.getElementById("nav-guidance");
  console.log("Nav Guidance element found:", !!navGuidance);
  const viewGuidance         = document.getElementById("view-guidance");
  console.log("View Guidance element found:", !!viewGuidance);

  const navImpersonate       = document.getElementById("nav-impersonate");
  const groupImpersonate     = document.getElementById("group-impersonate");

  const searchInput          = document.getElementById("searchInput");
  const listLoading          = document.getElementById("listLoading");
  const listError            = document.getElementById("listError");
  const diseaseListContainer = document.getElementById("diseaseListContainer");

  const btnBackToList        = document.getElementById("btnBackToList");
  const detailTitle          = document.getElementById("detailTitle");
  const detailDate           = document.getElementById("detailDate");
  const detailLoading        = document.getElementById("detailLoading");
  const detailError          = document.getElementById("detailError");
  const detailDescCard       = document.getElementById("detailDescCard");
  const detailDescription    = document.getElementById("detailDescription");
  const detailKnownSections  = document.getElementById("detailKnownSections");
  const detailOtherSections  = document.getElementById("detailOtherSections");
  const detailImagesCard     = document.getElementById("detailImagesCard");
  const detailImages         = document.getElementById("detailImages");

  // ── View Management ───────────────────────────────────────────
  async function switchView(viewName) {
    console.log("switchView called with:", viewName);
    console.log("Before logic execution");
    if (viewDashboard) viewDashboard.hidden = true;
    if (viewUpload) viewUpload.hidden = true;
    if (viewList) viewList.hidden   = true;
    if (viewDetail) viewDetail.hidden = true;
    if (viewGuidance) viewGuidance.hidden = true;
    if (viewRegulatory) viewRegulatory.hidden = true;
    if (viewGuidanceStaticDetail) viewGuidanceStaticDetail.hidden = true;
    const viewAbout = document.getElementById("view-about");
    if (viewAbout) viewAbout.hidden = true;
    const viewUsers = document.getElementById("view-users");
    if (viewUsers) viewUsers.hidden = true;
    const viewSettings = document.getElementById("view-settings");
    if (viewSettings) viewSettings.hidden = true;

    // Reset active states on sidebar
    if (navDashboard) navDashboard.classList.remove("sidebar-link--active");
    if (navUploadDoc) navUploadDoc.classList.remove("sidebar-child--active");
    if (navDocList) navDocList.classList.remove("sidebar-child--active");
    if (navDocuments) navDocuments.classList.remove("sidebar-link--subtle-active");
    
    if (navGuidance) navGuidance.classList.remove("sidebar-link--active");
    const navRegulatory = document.getElementById("nav-regulatory");
    if (navRegulatory) navRegulatory.classList.remove("sidebar-link--active");
    const navAboutNode = document.getElementById("nav-about");
    if (navAboutNode) navAboutNode.classList.remove("sidebar-link--active");
    const navUsersNode = document.getElementById("nav-users");
    if (navUsersNode) navUsersNode.classList.remove("sidebar-link--active");
    const navSettingsNode = document.getElementById("nav-settings");
    if (navSettingsNode) navSettingsNode.classList.remove("sidebar-link--active");

    if (viewName === "dashboard") {
      if (viewDashboard) viewDashboard.hidden = false;
      if (navDashboard) navDashboard.classList.add("sidebar-link--active");
      fetchDashboardData();
    } else if (viewName === "upload") {
      if (viewUpload) viewUpload.hidden = false;
      if (navUploadDoc) navUploadDoc.classList.add("sidebar-child--active");
      if (navDocuments) navDocuments.classList.add("sidebar-link--subtle-active");
      if (groupDocuments) groupDocuments.classList.add("sidebar-group--open");
      // Re-bind upload button handler every time we show the upload view
      if (typeof initUploadFlow === "function") initUploadFlow();
    } else if (viewName === "list") {
      if (viewList) viewList.hidden = false;
      if (navDocList) navDocList.classList.add("sidebar-child--active");
      if (navDocuments) navDocuments.classList.add("sidebar-link--subtle-active");
      if (groupDocuments) groupDocuments.classList.add("sidebar-group--open");
      if (diseaseListContainer && diseaseListContainer.innerHTML === "") {
        fetchDiseaseList(); // fetch on first load
      }
    } else if (viewName === "detail") {
      if (viewDetail) viewDetail.hidden = false;
      if (navDocList) navDocList.classList.add("sidebar-child--active");
      if (navDocuments) navDocuments.classList.add("sidebar-link--subtle-active");
      if (groupDocuments) groupDocuments.classList.add("sidebar-group--open");
    } else if (viewName === "guidance") {
      console.log("switchView: Entering guidance logic");
      if (viewGuidance) {
        viewGuidance.hidden = false;
        console.log("switchView: Guidance view shown");
      } else {
        console.error("switchView: view-guidance element not found!");
      }
      if (navGuidance) navGuidance.classList.add("sidebar-link--active");
      
      // Load data if not already loaded
      if (!guidanceDataLoaded) {
        console.log("Guidance data not loaded, fetching...");
        await fetchGuidanceData();
      }
      if (!guidanceStaticDataLoaded) {
        console.log("Guidance static data not loaded, fetching...");
        await fetchGuidanceStaticData();
      }
      // Symptom checker now fetches from its own /api/symptoms endpoint
      await initSymptomChecker();
      // Re-evaluate admin upload button visibility now that auth is fully hydrated
      if (typeof updateSymptomAdminControls === "function") updateSymptomAdminControls();
      console.log("Guidance view ready.");
    } else if (viewName === "guidance-static-detail") {
      if (viewGuidanceStaticDetail) viewGuidanceStaticDetail.hidden = false;
    } else if (viewName === "regulatory") {
      if (viewRegulatory) viewRegulatory.hidden = false;
      const navRegulatory = document.getElementById("nav-regulatory");
      if (navRegulatory) navRegulatory.classList.add("sidebar-link--active");
    } else if (viewName === "about") {
      const viewAbout = document.getElementById("view-about");
      if (viewAbout) viewAbout.hidden = false;
      const navAboutNode = document.getElementById("nav-about");
      if (navAboutNode) navAboutNode.classList.add("sidebar-link--active");
      
      if (typeof fetchAboutContent === "function") fetchAboutContent();
      if (typeof fetchAboutDocuments === "function") fetchAboutDocuments();
    } else if (viewName === "users") {
      const viewUsers = document.getElementById("view-users");
      if (viewUsers) viewUsers.hidden = false;
      const navUsersNode = document.getElementById("nav-users");
      if (navUsersNode) navUsersNode.classList.add("sidebar-link--active");
      // Reset filter state on each entry
      window.currentUsersRoleFilter = "all";
      window.currentUsersSearchQuery = "";
      const si = document.getElementById("usersSearchInput");
      if (si) si.value = "";
      const rf = document.getElementById("usersRoleFilters");
      if (rf) {
        Array.from(rf.children).forEach(btn => btn.classList.remove("users-pill--active"));
        const allBtn = rf.querySelector("[data-role='all']");
        if (allBtn) allBtn.classList.add("users-pill--active");
      }
      if (typeof fetchUserOverview === "function") fetchUserOverview();
    } else if (viewName === "settings") {
      const viewSettings = document.getElementById("view-settings");
      if (viewSettings) viewSettings.hidden = false;
      const navSettingsNode = document.getElementById("nav-settings");
      if (navSettingsNode) navSettingsNode.classList.add("sidebar-link--active");
      if (typeof fetchUserProfile === "function") fetchUserProfile();
    }
  }

  // ── MOBILE SIDEBAR DRAWER (admin only) ─────────────────────────────────
  const hamburgerBtn   = document.getElementById("hamburgerBtn");
  const sidebarOverlay = document.getElementById("sidebarOverlay");
  const adminSidebar   = document.querySelector(".sidebar");

  function openSidebar() {
    if (!adminSidebar) return;
    adminSidebar.classList.add("sidebar--open");
    sidebarOverlay && sidebarOverlay.classList.add("active");
    hamburgerBtn && hamburgerBtn.setAttribute("aria-expanded", "true");
    document.body.style.overflow = "hidden";
  }
  function closeSidebar() {
    if (!adminSidebar) return;
    adminSidebar.classList.remove("sidebar--open");
    sidebarOverlay && sidebarOverlay.classList.remove("active");
    hamburgerBtn && hamburgerBtn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
  }

  if (hamburgerBtn) {
    hamburgerBtn.addEventListener("click", () => {
      adminSidebar && adminSidebar.classList.contains("sidebar--open") ? closeSidebar() : openSidebar();
    });
  }
  if (sidebarOverlay) {
    sidebarOverlay.addEventListener("click", closeSidebar);
  }
  // Close sidebar on any sidebar nav link click (mobile UX)
  if (adminSidebar) {
    adminSidebar.querySelectorAll("a, button").forEach(el => {
      el.addEventListener("click", () => {
        if (window.innerWidth <= 768) closeSidebar();
      });
    });
  }

  if (navDashboard) {
    navDashboard.addEventListener("click", (e) => { e.preventDefault(); switchView("dashboard"); });
  }
  if (navUploadDoc) navUploadDoc.addEventListener("click", (e) => { e.preventDefault(); if (editingSlug) exitEditMode(); switchView("upload"); });
  if (navDocList) navDocList.addEventListener("click", (e) => { e.preventDefault(); switchView("list"); });
  
  if (navGuidance) {
    console.log("Sidebar: Attaching click listener to nav-guidance");
    navGuidance.addEventListener("click", (e) => {
      e.preventDefault();
      console.log("Sidebar: Guidance link clicked!");
      switchView("guidance");
    });
  } else {
    console.error("Sidebar Error: nav-guidance link NOT found!");
  }

  if (btnBackToList) btnBackToList.addEventListener("click", () => {
    const from = new URLSearchParams(window.location.search).get("from");
    // Clear the URL param so it doesn't persist
    history.replaceState(null, "", window.location.pathname);
    // Reset label
    const labelEl = btnBackToList.querySelector("span.back-label");
    if (labelEl) labelEl.textContent = "Back to List";
    // Navigate based on URL source
    if (from === "symptoms") {
      switchView("guidance");
    } else {
      switchView("list");
    }
  });
  
  const btnBackToGuidance = document.getElementById("btnBackToGuidance");
  if (btnBackToGuidance) btnBackToGuidance.addEventListener("click", () => switchView("guidance"));

  // Dashboard Cards Navigation
  const cardUpload = document.getElementById("card-upload");
  const cardDiseases = document.getElementById("card-diseases");
  const cardGuidance = document.getElementById("card-guidance");
  const cardRegulatory = document.getElementById("card-regulatory");

  if (cardUpload) cardUpload.addEventListener("click", () => switchView("upload"));
  if (cardDiseases) cardDiseases.addEventListener("click", () => switchView("list"));
  if (cardGuidance) cardGuidance.addEventListener("click", () => {
    console.log("Guidance card clicked");
    switchView("guidance");
  });
  if (cardRegulatory) cardRegulatory.addEventListener("click", () => switchView("regulatory"));

  // ── Sidebar Group Toggles ──────────────────────────────────────────────
  if (navDocuments && groupDocuments) {
    navDocuments.addEventListener("click", (e) => {
      e.preventDefault();
      groupDocuments.classList.toggle("sidebar-group--open");
    });
  }
  if (navImpersonate && groupImpersonate) {
    navImpersonate.addEventListener("click", (e) => {
      e.preventDefault();
      groupImpersonate.classList.toggle("sidebar-group--open");
    });
  }

  const navRegulatory = document.getElementById("nav-regulatory");
  if (navRegulatory) navRegulatory.addEventListener("click", (e) => { e.preventDefault(); switchView("regulatory"); });

  const navUsers = document.getElementById("nav-users");
  if (navUsers) navUsers.addEventListener("click", (e) => { e.preventDefault(); switchView("users"); });

  const navAbout = document.getElementById("nav-about");
  if (navAbout) navAbout.addEventListener("click", (e) => { e.preventDefault(); switchView("about"); });

  const navSettings = document.getElementById("nav-settings");
  if (navSettings) navSettings.addEventListener("click", (e) => { e.preventDefault(); switchView("settings"); });

  // Dashboard action cards
  document.getElementById("card-upload")?.addEventListener("click", () => switchView("upload"));
  document.getElementById("card-diseases")?.addEventListener("click", () => switchView("list"));
  document.getElementById("card-guidance")?.addEventListener("click", () => switchView("guidance"));
  document.getElementById("card-regulatory")?.addEventListener("click", () => switchView("regulatory"));

  // Set default view to dashboard on load
  switchView("dashboard");

  // ── Dashboard Data Fetching ───────────────────────────────────
  async function fetchDashboardData() {
    try {
      const res = await fetch('/api/diseases');
      if (!res.ok) return;
      const data = await res.json();
      
      const totalDiseases = data.length;
      
      const uniqueCategories = new Set();
      data.forEach(d => {
        if (d.categories && Array.isArray(d.categories)) {
          d.categories.forEach(c => uniqueCategories.add(c));
        }
      });
      const totalCategories = uniqueCategories.size;
      
      const statTotalDiseases = document.getElementById('stat-total-diseases');
      if (statTotalDiseases) statTotalDiseases.textContent = totalDiseases;
      
      const statTotalCategories = document.getElementById('stat-total-categories');
      if (statTotalCategories) statTotalCategories.textContent = totalCategories;
      
      // Recent activity (last 5)
      const activityList = document.getElementById('dashboardActivityList');
      if (!activityList) return;
      
      activityList.innerHTML = '';
      
      const recent = data.slice(0, 5);
      if (recent.length === 0) {
        activityList.innerHTML = '<div style="color: var(--clr-text-muted); text-align: center; padding: 20px;">No recent activity</div>';
        return;
      }
      
      recent.forEach(item => {
        // Document upload vs Disease update
        const isDocUpload = item.sourceFileName && item.sourceFileName.trim() !== '';
        const iconClass = isDocUpload ? 'activity-icon--upload' : 'activity-icon--update';
        const iconSvg = isDocUpload 
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1 V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>';
        
        let actionType = isDocUpload ? 'Document uploaded' : 'Disease updated';
        if (item.disease.endsWith('.docx') || item.disease.endsWith('.pdf')) {
           // If the disease name itself is a filename, it was a pure document upload
           actionType = 'Document uploaded';
        }
        
        let dateStr = 'Just now';
        if (item.createdAt) {
          const d = new Date(item.createdAt);
          const diff = Date.now() - d.getTime();
          if (diff < 1000 * 60 * 60) dateStr = Math.max(1, Math.floor(diff / (1000 * 60))) + ' mins ago';
          else if (diff < 1000 * 60 * 60 * 24) dateStr = Math.floor(diff / (1000 * 60 * 60)) + ' hrs ago';
          else if (diff < 1000 * 60 * 60 * 48) dateStr = 'Yesterday';
          else dateStr = Math.floor(diff / (1000 * 60 * 60 * 24)) + ' days ago';
        }
        
        activityList.innerHTML += `
          <div class="activity-item">
            <div class="activity-icon ${iconClass}">
              ${iconSvg}
            </div>
            <div class="activity-content">
              <h4 class="activity-title">${item.disease}</h4>
              <span class="activity-desc">${actionType}</span>
            </div>
            <span class="activity-time">${dateStr}</span>
          </div>
        `;
      });
      
    } catch (err) {
      console.error("Dashboard fetch error:", err);
      const activityList = document.getElementById('dashboardActivityList');
      if (activityList) activityList.innerHTML = '<div style="color: var(--clr-danger); text-align: center; padding: 20px;">Failed to load activity</div>';
    }
  }

  // ── Feature 1 & 3: Disease List & Search ──────────────────────
  let allDiseases = [];
  let filteredDiseases = [];
  let selectedCategoriesFilter = [];
  let currentListPage = 1;
  const perPage = 8;
  
  let searchTimeout = null;

  // ── ROLE TOGGLE LOGIC ──
  // activeAudienceFilter: tracks which audience tab is currently selected.
  // Initialized from the real user role so the first render targets the right audience.
  // Admin can freely toggle; pharma/general users toggle too but only see their own data.
  const _initRole = (window.currentUser && window.currentUser.role) || "general";
  let activeAudienceFilter = _initRole === "pharma" ? "pharma" : "general";

  const btnRoleGeneralList = [document.getElementById("roleGeneral"), document.getElementById("sidebarRoleGeneral")].filter(Boolean);
  const btnRolePharmaList  = [document.getElementById("rolePharma"),  document.getElementById("sidebarRolePharma")].filter(Boolean);

  const setRoleGeneral = () => {
    activeAudienceFilter = "general";
    currentUserRole = "general";
    setActiveRole("general");
    currentListPage = 1;
    applyFilters();
  };

  const setRolePharma = () => {
    activeAudienceFilter = "pharma";
    currentUserRole = "pharma";
    setActiveRole("pharma");
    currentListPage = 1;
    applyFilters();
  };

  // Highlight the correct toggle on first load
  setActiveRole(activeAudienceFilter);

  btnRoleGeneralList.forEach(btn => btn.onclick = setRoleGeneral);
  btnRolePharmaList.forEach(btn  => btn.onclick = setRolePharma);

  function setActiveRole(role) {
    btnRoleGeneralList.forEach(btn => {
      btn.classList.remove("active", "sidebar-btn--active");
      if (role === "general") btn.classList.add(btn.id.includes("sidebar") ? "sidebar-btn--active" : "active");
    });
    btnRolePharmaList.forEach(btn => {
      btn.classList.remove("active", "sidebar-btn--active");
      if (role === "pharma") btn.classList.add(btn.id.includes("sidebar") ? "sidebar-btn--active" : "active");
    });
  }

  searchInput.addEventListener("input", (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      currentListPage = 1; // Reset pagination on search
      fetchDiseaseList(e.target.value.trim());
    }, 300);
  });

  document.getElementById("btnApplyFilters").addEventListener("click", () => {
    currentListPage = 1;
    applyFilters();
  });

  document.getElementById("btnClearFilters").addEventListener("click", () => {
    selectedCategoriesFilter = [];
    searchInput.value = "";
    currentListPage = 1;
    
    // Re-render categories to uncheck boxes
    renderDiseaseSidebar();
    
    // Re-fetch without query to restore full list
    fetchDiseaseList();
  });

  async function fetchDiseaseList(query = "") {
    listError.hidden = true;
    listLoading.hidden = false;
    document.getElementById("listEmpty").hidden = true;
    diseaseListContainer.innerHTML = "";
    document.getElementById("paginationControls").innerHTML = "";

    try {
      const url = query ? `/api/search?q=${encodeURIComponent(query)}` : `/api/diseases`;
      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok) throw new Error(data.message || "Failed to fetch diseases");

      allDiseases = data; // Store response as base dataset
      
      // If we are NOT searching, we should rebuild the sidebar so it contains all available categories
      if (!query) {
         renderDiseaseSidebar();
      }

      applyFilters();

    } catch (err) {
      listLoading.hidden = true;
      listError.hidden = false;
      listError.textContent = err.message;
    }
  }

  function renderDiseaseSidebar() {
    const categoriesSet = new Set();
    allDiseases.forEach(d => {
      if (Array.isArray(d.categories)) {
        d.categories.forEach(c => categoriesSet.add(c));
      } else if (d.categories) {
         categoriesSet.add(d.categories);
      }
    });

    const container = document.getElementById("filterCategoriesList");
    if (!container) return;
    container.innerHTML = "";

    Array.from(categoriesSet).sort().forEach(cat => {
      const label = document.createElement("label");
      label.className = "checkbox-label";
      label.style.fontSize = "13px";
      label.style.marginBottom = "0";
      
      const isChecked = selectedCategoriesFilter.includes(cat);
      
      label.innerHTML = `
        <input type="checkbox" class="checkbox-input" value="${cat}" ${isChecked ? 'checked' : ''} />
        <span class="checkbox-custom"></span>
        ${cat}
      `;
      
      const checkbox = label.querySelector("input");
      checkbox.addEventListener("change", (e) => {
        if (e.target.checked) {
          selectedCategoriesFilter.push(cat);
        } else {
          selectedCategoriesFilter = selectedCategoriesFilter.filter(c => c !== cat);
        }
      });
      
      container.appendChild(label);
    });
  }

  function applyFilters() {
    let effectiveAudience = activeAudienceFilter;
    const role = typeof getCurrentUserRole === 'function' ? getCurrentUserRole() : "general";
    if (role !== "admin") {
      effectiveAudience = role;
    }

    filteredDiseases = allDiseases.filter(d => {
      // Always filter by the active audience toggle (works identically for admin, pharma, general).
      // A disease with no targetAudience is treated as matching the active tab.
      const audienceMatch = !d.targetAudience || d.targetAudience === effectiveAudience;
      if (!audienceMatch) return false;

      // Category filtering
      if (selectedCategoriesFilter.length === 0) return true;
      if (!d.categories || !Array.isArray(d.categories)) return false;
      return d.categories.some(cat => selectedCategoriesFilter.includes(cat));
    });

    renderDiseaseGrid();
  }

  function renderDiseaseGrid() {
    listLoading.hidden = true;
    diseaseListContainer.innerHTML = "";
    document.getElementById("paginationControls").innerHTML = "";

    const totalResults = filteredDiseases.length;
    const resultCountEl = document.getElementById("resultCount");
    
    if (totalResults === 0) {
      document.getElementById("listEmpty").hidden = false;
      resultCountEl.textContent = `Showing 0 of 0 diseases`;
      return;
    }

    document.getElementById("listEmpty").hidden = true;

    // Pagination bounds
    const start = (currentListPage - 1) * perPage;
    const end = start + perPage;
    const pageItems = filteredDiseases.slice(start, end);

    resultCountEl.textContent = `Showing ${start + 1} - ${Math.min(end, totalResults)} of ${totalResults} diseases`;

    pageItems.forEach(item => {
      const card = document.createElement("div");
      card.className = "disease-card";
      
      // Extract image — strict priority: uploaded thumbnail > DOCX-extracted > SVG placeholder
      const match = item.html?.match(/<img.*?src="(.*?)"/);

      let image = "";
      if (item.image && item.image.trim() !== "") {
        image = item.image;              // HIGHEST PRIORITY: uploaded thumbnail
      } else if (match && match[1]) {
        image = match[1];                // fallback: DOCX-extracted image
      }

      console.log("DB IMAGE:", item.image);
      console.log("FINAL IMAGE USED:", image);

      const ts = Date.now();
      let imgHTML = "";
      if (image) {
        imgHTML = `<img src="${image}?t=${ts}" class="disease-card__img" alt="${item.disease} Thumbnail"
          onerror="this.style.display='none'; this.parentElement.querySelector('.card-img-fallback').style.display='flex';" />
          <div class="disease-card__img card-img-fallback" style="display:none;align-items:center;justify-content:center;color:var(--clr-primary);">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12h4l2-9 5 18 3-9h6"/></svg>
          </div>`;
      } else {
        imgHTML = `<div class="disease-card__img" style="display:flex;align-items:center;justify-content:center;color:var(--clr-primary);">
                     <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12h4l2-9 5 18 3-9h6"/></svg>
                   </div>`;
      }
      
      let descText = item.description || "No description available.";
      if (descText.length > 120) descText = descText.substring(0, 120) + "...";

      card.innerHTML = `
        ${imgHTML}
        <div class="disease-card__body">
          <h3 class="disease-card__title">${item.disease}</h3>
          <p class="disease-card__desc">${descText}</p>
          <div class="disease-card__actions">
            <div class="disease-card__link">View Details <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></div>
            ${getCurrentUserRole() === 'admin' ? `
            <div style="display: flex; gap: 4px;">
              <button class="btn-edit-disease" data-slug="${item.slug}" title="Edit document">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              </button>
              <button class="btn-delete-disease" data-slug="${item.slug}" title="Delete disease">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
              </button>
            </div>
            ` : ''}
          </div>
        </div>
      `;

      // View detail on card click
      card.addEventListener("click", () => navigate(`/disease/${item.slug}?from=list`));

      // Edit button — stop propagation so it doesn't open detail view
      const editBtn = card.querySelector(".btn-edit-disease");
      if (editBtn) {
        editBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          enterEditMode(e.currentTarget.dataset.slug);
        });
      }

      // Delete button — stop propagation so it doesn't open detail view
      const deleteBtn = card.querySelector(".btn-delete-disease");
      if (deleteBtn) {
        deleteBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const slug = e.currentTarget.dataset.slug;
          if (!confirm(`Delete "${item.disease}"? This cannot be undone.`)) return;

          try {
            const res = await fetch(`/api/diseases/${slug}`, { method: "DELETE" });
            const data = await res.json();
            if (!res.ok) {
              alert(data.message || "Delete failed");
              return;
            }

            // Instantly remove the card from DOM
            card.style.transition = "opacity 0.3s, transform 0.3s";
            card.style.opacity = "0";
            card.style.transform = "scale(0.95)";
            setTimeout(() => {
              // Remove from local arrays and re-render
              allDiseases = allDiseases.filter(d => d.slug !== slug);
              applyFilters();
              showFeedback("success", `"${item.disease}" deleted successfully`);
            }, 300);

          } catch (err) {
            console.error("Delete failed:", err);
            alert("Delete request failed");
          }
        });
      }

      diseaseListContainer.appendChild(card);
    });

    renderPagination(totalResults);
  }

  function renderPagination(totalResults) {
    const totalPages = Math.ceil(totalResults / perPage);
    const container = document.getElementById("paginationControls");
    container.innerHTML = "";

    if (totalPages <= 1) return;

    // Prev
    const prevBtn = document.createElement("button");
    prevBtn.className = "pagination-btn";
    prevBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>`;
    prevBtn.disabled = currentListPage === 1;
    prevBtn.onclick = () => { currentListPage--; renderDiseaseGrid(); };
    container.appendChild(prevBtn);

    // Page numbers
    for (let i = 1; i <= totalPages; i++) {
      if (totalPages > 7) {
        if (i !== 1 && i !== totalPages && Math.abs(i - currentListPage) > 1) {
           if (i === 2 || i === totalPages - 1) {
             const ellipsis = document.createElement("span");
             ellipsis.textContent = "...";
             ellipsis.style.margin = "0 4px";
             ellipsis.style.color = "var(--clr-text-muted)";
             container.appendChild(ellipsis);
           }
           continue;
        }
      }

      const pageBtn = document.createElement("button");
      pageBtn.className = `pagination-btn ${i === currentListPage ? 'pagination-btn--active' : ''}`;
      pageBtn.textContent = i;
      pageBtn.onclick = () => { currentListPage = i; renderDiseaseGrid(); };
      container.appendChild(pageBtn);
    }

    // Next
    const nextBtn = document.createElement("button");
    nextBtn.className = "pagination-btn";
    nextBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>`;
    nextBtn.disabled = currentListPage === totalPages;
    nextBtn.onclick = () => { currentListPage++; renderDiseaseGrid(); };
    container.appendChild(nextBtn);
  }

  // ── Feature 2: Disease Detail ─────────────────────────────────
  async function fetchDiseaseDetail(slug) {
    switchView("detail");

    // Reset DOM
    detailTitle.textContent = "Loading...";
    detailDate.textContent  = "";
    const docContent = document.getElementById("docContent");
    if (docContent) docContent.innerHTML = "";
    detailError.hidden   = true;
    detailLoading.hidden = false;

    try {
      // ── Fetch from AST content endpoint (new) ─────────────────
      const contentRes  = await fetch(`/api/diseases/slug/${slug}/content`);
      const contentData = await contentRes.json();

      // Also fetch the full doc for legacy fallback & metadata
      const fullRes  = await fetch(`/api/diseases/slug/${slug}`);
      const fullData = await fullRes.json();

      if (!fullRes.ok) throw new Error(fullData.message || "Failed to load document");

      document.getElementById("view-detail").hidden = false;
      detailLoading.hidden = true;
      detailTitle.textContent = fullData.disease;
      detailDate.textContent  = `Imported on ${new Date(fullData.createdAt).toLocaleString()} from ${fullData.sourceFileName || "DOCX Upload"}`;

      const topImage = document.getElementById("topImage");
      if (topImage) {
        if (fullData.image) {
          topImage.src          = fullData.image;
          topImage.style.display = "block";
        } else {
          topImage.style.display = "none";
        }
      }

      if (docContent) {
        if (contentRes.ok && contentData.ast) {
          // ── PRIMARY PATH: AST → shared renderer ────────────────
          docContent.innerHTML = renderAst(contentData.ast);
        } else {
          // ── FALLBACK: raw HTML (legacy records or AST failure) ──
          console.warn("[Disease detail] AST not available, falling back to html");
          docContent.innerHTML = fullData.html || "<p>No content available</p>";
        }
      }

      // ── Notify AI chat module ───────────────────────────────────
      if (fullData._id) {
        document.dispatchEvent(new CustomEvent("orphacare:diseaseLoaded", {
          detail: { diseaseId: fullData._id, diseaseName: fullData.disease || slug }
        }));
      }
    } catch (err) {
      detailLoading.hidden = true;
      detailError.hidden   = false;
      detailError.textContent = err.message;
      detailTitle.textContent = "Error Loading Content";
    }
  }

  // ── Guidance Detail View ──────────────────────────────────────────
  async function fetchGuidanceDetail(id) {
    switchView("detail");
    
    // Reset DOM
    detailTitle.textContent = "Loading...";
    detailDate.textContent = "";
    
    const docContent = document.getElementById("docContent");
    if (docContent) docContent.innerHTML = "";
    
    detailError.hidden = true;
    detailLoading.hidden = false;

    try {
      const response = await fetch(`/api/guidance/detail/${id}`);
      const result = await response.json();

      if (!response.ok || !result.success) throw new Error(result.message || "Failed to load details");

      const data = result.data;
      
      document.getElementById("view-detail").hidden = false;
      detailLoading.hidden = true;
      
      if (result.isDocx) {
        detailTitle.textContent = data.disease || data.title;
        detailDate.textContent = `Imported on ${new Date(data.createdAt).toLocaleString()}`;
        
        const topImage = document.getElementById("topImage");
        if (topImage) {
          if (data.image) {
            topImage.src = data.image;
            topImage.style.display = "block";
          } else {
            topImage.style.display = "none";
          }
        }
        if (docContent) {
          docContent.innerHTML = data.html || "<p>No content available</p>";
        }
      } else {
        // Fallback UI
        detailTitle.textContent = data.diseaseName;
        detailDate.textContent = `Category: ${data.category || 'Uncategorized'}`;
        
        const topImage = document.getElementById("topImage");
        if (topImage) topImage.style.display = "none";
        
        if (docContent) {
          docContent.innerHTML = `
            <div style="font-family: var(--font-body); line-height: 1.6; color: var(--clr-text-primary);">
              <h3 style="margin-bottom: 12px;">Symptoms</h3>
              <ul style="list-style: disc; margin-left: 20px; margin-bottom: 24px;">
                ${(data.symptoms || []).map(s => `<li>${s.charAt(0).toUpperCase() + s.slice(1)}</li>`).join('')}
              </ul>
              ${data.description ? `<h3 style="margin-bottom: 12px;">Description</h3><p>${data.description}</p>` : ''}
            </div>
          `;
        }
      }
    } catch (err) {
      detailLoading.hidden = true;
      detailError.hidden = false;
      detailError.textContent = err.message;
      detailTitle.textContent = "Error Loading Content";
    }
  }

  // ── GUIDANCE SYSTEM LOGIC ───────────────────────────────────────────────────

  async function fetchGuidanceData() {
    console.log("Fetching guidance data...");
    try {
      const res = await fetch("/api/guidance");
      const json = await res.json();
      
      console.log("RAW RESPONSE:", json);
      const data = Array.isArray(json) ? json : json.data;
      console.log("FINAL DATA ARRAY:", data);
      console.log("Data fetched:", data);

      if (!Array.isArray(data)) {
        console.error("Data is not array. Rendering stopped.", json);
        return;
      }

      guidanceData = data;
      guidanceDataLoaded = true;
      console.log("DATA LOADED:", guidanceData);
      // NOTE: initSymptomChecker() is called separately after page init — it fetches from /api/symptoms directly
    } catch (err) {
      console.error("fetchGuidanceData Error:", err);
    }
  }

  // ── GUIDANCE STATIC DATA ───────────────────────────────────────────────────
  async function fetchGuidanceStaticData() {
    try {
      const res = await fetch("/api/guidance-static");
      const json = await res.json();
      if (json.success && json.data) {
        guidanceStaticDataLoaded = true;
        renderGuidanceStaticSystem(json.data);
      }
    } catch (err) {
      console.error("Failed to load static guidance data", err);
    }
  }

  function renderGuidanceStaticSystem(data) {
    const container = document.getElementById("guidanceStaticContainer");
    if (!container) return;
    container.innerHTML = "";

    const role = getCurrentUserRole();
    const adminControls = document.getElementById("guidanceAdminControls");
    if (adminControls) {
      adminControls.style.display = role === "admin" ? "block" : "none";
    }

    if (data.length === 0) {
      container.innerHTML = `<div style="grid-column: span 4; text-align: center;">No educational content available.</div>`;
      return;
    }

    data.forEach(d => {
      const iconSvg = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
      
      let imageHtml = "";
      const safeTitle = (d.title || "").replace(/"/g, '&quot;');
      const fallbackHtml = `<div class="guidance-card-image fallback-icon" style="background: var(--clr-primary-light); display: flex; align-items: center; justify-content: center; color: var(--clr-primary);">${d.icon || iconSvg}</div>`;
      
      if (d.image) {
        imageHtml = `
          <img src="${d.image}" alt="${safeTitle}" class="guidance-card-image" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
          <div class="guidance-card-image fallback-icon" style="background: var(--clr-primary-light); display: none; align-items: center; justify-content: center; color: var(--clr-primary);">${d.icon || iconSvg}</div>
        `;
      } else {
        imageHtml = fallbackHtml;
      }
      
      const actionsHtml = role === "admin" ? `
          <div class="guidance-card-actions">
            <button class="btn-edit" data-action="edit-static" data-id="${d._id}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
            <button class="btn-delete" data-action="delete-static" data-id="${d._id}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg></button>
          </div>
      ` : "";

      container.innerHTML += `
        <div class="guidance-card" data-id="${d._id}">
          ${imageHtml}
          ${actionsHtml}
          <div class="guidance-card-content">
            <h3 class="guidance-card-title">${d.title}</h3>
            <p class="guidance-card-desc">${d.description}</p>
            <button class="btn btn--outline" data-action="view-details-static" data-id="${d._id}" style="width: 100%; margin-top: 12px; justify-content: center;">
              View More
            </button>
          </div>
        </div>
      `;
    });

    if (role === "admin" && typeof Sortable !== "undefined") {
      Sortable.create(container, {
        animation: 150,
        ghostClass: 'sortable-ghost',
        onEnd: async function () {
          const orderedItems = Array.from(container.children).map((child, index) => {
            return {
              id: child.dataset.id,
              order: index
            };
          });
          
          try {
            const res = await fetch("/api/guidance-static/reorder", {
              method: "PATCH",
              headers: { 
                "Content-Type": "application/json",
                "x-user-role": role
              },
              body: JSON.stringify({ orderedItems })
            });
            const result = await res.json();
            if (!res.ok || !result.success) throw new Error("Failed to reorder");
          } catch (err) {
            console.error("Failed to reorder:", err);
            showFeedback("error", "Failed to save new order.");
          }
        }
      });
    }
  }

  // ── GUIDANCE STATIC DETAIL & UPLOAD ─────────────────────────────────────────
  
  function getCurrentUserRole() {
    if (window.currentUser && window.currentUser.role) return window.currentUser.role;
    if (typeof window.getCurrentUserRole === "function") return window.getCurrentUserRole();
    const stored = window.safeStorage.getItem("userRole");
    if (stored) return stored;
    if (typeof currentUserRole !== "undefined") return currentUserRole;
    return "general"; // Safe non-privileged fallback
  }

  let currentStaticDetailId = null;

  async function fetchGuidanceStaticDetail(id) {
    switchView("guidance-static-detail");
    currentStaticDetailId = id;

    const titleEl     = document.getElementById("staticDetailTitle");
    const descEl      = document.getElementById("staticDetailDesc");
    const contentEl   = document.getElementById("guidanceStaticDocContent");
    const loadingEl   = document.getElementById("staticDetailLoading");
    const errorEl     = document.getElementById("staticDetailError");
    const adminControls = document.getElementById("staticAdminControls");

    titleEl.textContent   = "Loading...";
    descEl.textContent    = "";
    contentEl.innerHTML   = "";
    errorEl.hidden        = true;
    loadingEl.hidden      = false;
    adminControls.style.display = "none";

    try {
      // ── Fetch metadata (existing endpoint, always available) ──
      const metaRes  = await fetch(`/api/guidance-static`);
      const allData  = await metaRes.json();
      const docData  = allData.data.find(d => d._id === id);

      loadingEl.hidden = true;
      if (!docData) throw new Error("Document not found");

      titleEl.textContent = docData.title;
      descEl.textContent  = docData.description;

      const role = getCurrentUserRole();
      if (role === "admin") adminControls.style.display = "flex";

      if (!docData.hasDocument) {
        // No document uploaded yet
        if (role === "admin") {
          contentEl.innerHTML = `<p style="color:var(--clr-text-muted);text-align:center;padding:2rem;">No document uploaded yet. Click 'Upload DOCX' above to add content.</p>`;
        } else {
          contentEl.innerHTML = `
            <div style="text-align:center;padding:3rem 1rem;">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:var(--clr-text-muted);margin-bottom:1rem;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <h3 style="font-size:1.1rem;color:var(--clr-text-primary);margin-bottom:0.5rem;">Content coming soon</h3>
              <p style="color:var(--clr-text-secondary);">This section will be updated by medical professionals.</p>
            </div>`;
        }
        return;
      }

      // ── Fetch AST from new /content endpoint ─────────────────
      const contentRes  = await fetch(`/api/guidance-static/${id}/content`);
      const contentData = await contentRes.json();

      if (contentRes.ok && contentData.ast) {
        // ── PRIMARY PATH: AST → shared renderer (SAME as Disease) ─
        contentEl.innerHTML = renderAst(contentData.ast);
      } else if (docData.structuredContent && docData.structuredContent.length > 0) {
        // ── FALLBACK 1: structuredContent (legacy seeded data) ────
        console.warn("[Guidance detail] AST not available, falling back to structuredContent");
        let html = `<div class="structured-document">`;
        docData.structuredContent.forEach(sec => {
          html += `<h2 style="font-size:1.25rem;font-weight:700;color:var(--clr-text-primary);margin-top:1.5rem;margin-bottom:0.75rem;padding-bottom:0.5rem;border-bottom:1px solid var(--clr-border);">${sec.heading}</h2>`;
          html += `<div style="color:var(--clr-text-secondary);line-height:1.6;">${sec.content.replace(/\n\n/g, "<br><br>")}</div>`;
        });
        html += `</div>`;
        contentEl.innerHTML = html;
      } else if (docData.htmlContent) {
        // ── FALLBACK 2: raw html ───────────────────────────────────
        contentEl.innerHTML = docData.htmlContent;
      }
    } catch (err) {
      loadingEl.hidden   = true;
      errorEl.hidden     = false;
      errorEl.textContent = err.message;
      titleEl.textContent = "Error Loading Content";
    }
  }

  // Upload Logic
  const staticDocxUploadInput = document.getElementById("staticDocxUploadInput");
  const btnUploadStaticDocx = document.getElementById("btnUploadStaticDocx");

  if (btnUploadStaticDocx && staticDocxUploadInput) {
    btnUploadStaticDocx.addEventListener("click", () => {
      staticDocxUploadInput.click();
    });

    staticDocxUploadInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file || !currentStaticDetailId) return;

      const formData = new FormData();
      formData.append("file", file);

      btnUploadStaticDocx.disabled = true;
      const originalText = btnUploadStaticDocx.innerHTML;
      btnUploadStaticDocx.innerHTML = `<span class="spinner" style="border-top-color: var(--clr-primary); width: 14px; height: 14px; border-width: 2px; margin-right: 8px;"></span> Uploading...`;

      try {
        const res = await fetch(`/api/guidance-static/${currentStaticDetailId}/upload`, {
          method: "POST",
          headers: { "x-user-role": getCurrentUserRole() },
          body: formData
        });
        const result = await res.json();
        
        if (!res.ok) throw new Error(result.message || "Upload failed");
        
        showFeedback("success", "Document uploaded and converted successfully!");
        fetchGuidanceStaticDetail(currentStaticDetailId); // Reload to show content
      } catch (err) {
        console.error("Upload Error:", err);
        showFeedback("error", err.message || "Upload failed. Try again.");
      } finally {
        btnUploadStaticDocx.disabled = false;
        btnUploadStaticDocx.innerHTML = originalText;
        staticDocxUploadInput.value = ""; // reset input
      }
    });
  }

  // Delete File Logic for Detail View
  const btnDeleteStaticFile = document.getElementById("btnDeleteStaticFile");
  if (btnDeleteStaticFile) {
    btnDeleteStaticFile.addEventListener("click", async () => {
      if (!currentStaticDetailId) return;
      if (!confirm("Are you sure you want to clear the document content? This will not delete the section itself.")) return;
      
      const originalText = btnDeleteStaticFile.textContent;
      btnDeleteStaticFile.disabled = true;
      btnDeleteStaticFile.textContent = "Deleting File...";

      console.log(`[DELETE FILE] Sending request for section ID: ${currentStaticDetailId}`);
      try {
        const res = await fetch(`/api/guidance-static/${currentStaticDetailId}/file`, { 
          method: 'DELETE',
          headers: { "x-user-role": getCurrentUserRole() }
        });
        const result = await res.json();
        console.log(`[DELETE FILE] Response:`, result);
        
        if (!res.ok || !result.success) throw new Error(result.message || "Failed to delete file");
        
        showFeedback("success", "Document file cleared successfully.");
        await fetchGuidanceStaticData(); // Refresh list data
        await fetchGuidanceStaticDetail(currentStaticDetailId); // Refresh the detail view to show empty state
      } catch (err) {
        console.error("Delete File Error:", err);
        showFeedback("error", err.message || "Failed to delete file. Try again.");
      } finally {
        btnDeleteStaticFile.disabled = false;
        btnDeleteStaticFile.textContent = originalText;
      }
    });
  }

  // ── SYMPTOM DATASET UPLOAD (ADMIN ONLY) ──────────────────────────────────────
  const btnUploadSymptomDataset = document.getElementById("btnUploadSymptomDataset");
  const symptomDatasetInput = document.getElementById("symptomDatasetInput");
  const symptomAdminControls = document.getElementById("symptomAdminControls");

  // Show/hide admin upload controls — evaluated each time guidance view is entered,
  // after auth has fully hydrated, so the role is always accurate.
  function updateSymptomAdminControls() {
    if (!symptomAdminControls) return;
    symptomAdminControls.style.display = getCurrentUserRole() === "admin" ? "flex" : "none";
  }
  updateSymptomAdminControls();

  if (btnUploadSymptomDataset && symptomDatasetInput) {
    btnUploadSymptomDataset.addEventListener("click", () => {
      symptomDatasetInput.value = "";
      symptomDatasetInput.click();
    });

    symptomDatasetInput.addEventListener("change", async () => {
      const file = symptomDatasetInput.files[0];
      if (!file) return;

      const originalText = btnUploadSymptomDataset.innerHTML;
      btnUploadSymptomDataset.disabled = true;
      btnUploadSymptomDataset.textContent = "Uploading...";

      try {
        const formData = new FormData();
        formData.append("file", file);
        const token = window.safeStorage.getItem("token") || "";
        const res = await fetch("/api/symptoms/upload", {
          method: "POST",
          headers: { 
            "x-user-role": getCurrentUserRole(),
            "Authorization": `Bearer ${token}`
          },
          body: formData
        });
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error(result.message || "Upload failed");
        showFeedback("success", result.message || "Dataset updated successfully!");
        await initSymptomChecker(); // Reload dataset
      } catch (err) {
        console.error("[DATASET UPLOAD]", err);
        showFeedback("error", err.message || "Failed to upload dataset.");
      } finally {
        btnUploadSymptomDataset.disabled = false;
        btnUploadSymptomDataset.innerHTML = originalText;
        symptomDatasetInput.value = "";
      }
    });
  }

  // ── SYMPTOM CHECKER (DB-DRIVEN) ───────────────────────────────────────────────
  // symptomDataset holds the full array from /api/symptoms for use in runSymptomMatch.
  let symptomDataset = [];

  async function initSymptomChecker() {
    const listEl = document.getElementById("symptomsList");
    const categoryFilter = document.getElementById("symptomCategoryFilter");
    if (!listEl) return;

    listEl.innerHTML = `<div style="text-align:center;padding:20px;color:var(--clr-text-muted);"><span class="spinner" style="border-top-color:var(--clr-primary);"></span> Loading symptoms...</div>`;

    try {
      const res = await fetch("/api/symptoms");
      const json = await res.json();

      if (!json.success || !json.data) throw new Error("Failed to load dataset");

      symptomDataset = json.data;
      const allCategories = json.categories || [];

      // --- Populate Category Dropdown ---
      if (categoryFilter) {
        categoryFilter.innerHTML = `<option value="all">All Categories</option>`;
        allCategories.forEach(cat => {
          const opt = document.createElement("option");
          opt.value = cat;
          opt.textContent = cat;
          categoryFilter.appendChild(opt);
        });

        // Bind category change to re-render symptoms
        const newFilter = categoryFilter.cloneNode(true); // remove old listeners
        categoryFilter.parentNode.replaceChild(newFilter, categoryFilter);
        newFilter.innerHTML = `<option value="all">All Categories</option>`;
        allCategories.forEach(cat => {
          const opt = document.createElement("option");
          opt.value = cat;
          opt.textContent = cat;
          newFilter.appendChild(opt);
        });
        newFilter.addEventListener("change", () => {
          renderSymptomList(newFilter.value);
          // Clear checked state and reset match UI on category change
          const container = document.getElementById("symptomMatchesContainer");
          const badge = document.getElementById("matchCountBadge");
          if (container) container.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);border:1px dashed var(--clr-border);border-radius:var(--radius-lg);">Select symptoms on the left to see possible matches.</div>`;
          if (badge) badge.textContent = "0 matches found";
        });
      }

      // Render initial symptom list (all categories)
      renderSymptomList("all");

    } catch (err) {
      console.error("[initSymptomChecker]", err);
      listEl.innerHTML = `<div style="text-align:center;padding:20px;color:var(--clr-text-muted);">No dataset uploaded yet. Ask your admin to upload an Excel dataset.</div>`;
    }

    // Search filter binding
    const searchInput = document.getElementById("symptomSearchInput");
    if (searchInput) {
      const newSearch = searchInput.cloneNode(true);
      searchInput.parentNode.replaceChild(newSearch, searchInput);
      newSearch.addEventListener("input", (e) => {
        const q = e.target.value.toLowerCase();
        document.querySelectorAll(".symptom-item").forEach(item => {
          const text = item.querySelector(".symptom-label").textContent.toLowerCase();
          item.style.display = text.includes(q) ? "flex" : "none";
        });
      });
    }

    // Reset match panel
    const container = document.getElementById("symptomMatchesContainer");
    const badge = document.getElementById("matchCountBadge");
    if (container) container.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);border:1px dashed var(--clr-border);border-radius:var(--radius-lg);">Select symptoms on the left to see possible matches.</div>`;
    if (badge) badge.textContent = "0 matches found";
  }

  function renderSymptomList(categoryValue) {
    const listEl = document.getElementById("symptomsList");
    if (!listEl) return;
    listEl.innerHTML = "";

    const filtered = categoryValue === "all"
      ? symptomDataset
      : symptomDataset.filter(d => d.category === categoryValue);

    const symptomSet = new Set();
    filtered.forEach(d => {
      (d.symptoms || []).forEach(s => symptomSet.add(s.trim().toLowerCase()));
    });
    const sortedSymptoms = Array.from(symptomSet).sort();

    if (sortedSymptoms.length === 0) {
      listEl.innerHTML = `<div style="text-align:center;padding:20px;color:var(--clr-text-muted);">No symptoms found for this category.</div>`;
      return;
    }

    sortedSymptoms.forEach((symptom, index) => {
      listEl.innerHTML += `
        <label class="symptom-item">
          <input type="checkbox" class="symptom-checkbox" value="${symptom}" id="symp_${index}">
          <span class="symptom-label">${symptom.charAt(0).toUpperCase() + symptom.slice(1)}</span>
        </label>
      `;
    });
  }

  function runSymptomMatch() {
    const checkedBoxes = document.querySelectorAll(".symptom-checkbox:checked");
    const selectedSymptoms = Array.from(checkedBoxes).map(cb => cb.value);

    const container = document.getElementById("symptomMatchesContainer");
    const badge = document.getElementById("matchCountBadge");
    if (!container || !badge) return;

    if (selectedSymptoms.length === 0) {
      container.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);border:1px dashed var(--clr-border);border-radius:var(--radius-lg);">Please select at least one symptom to find matches.</div>`;
      badge.textContent = "0 matches found";
      return;
    }

    if (symptomDataset.length === 0) {
      container.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);border:1px dashed var(--clr-border);border-radius:var(--radius-lg);">No dataset uploaded yet. Ask your admin to upload an Excel dataset.</div>`;
      return;
    }

    // Build a map of disease name (normalized) → Disease entry for linking (to get slugs)
    const diseaseSlugMap = {};
    (allDiseases || []).forEach(d => {
      const key = (d.disease || "").trim().toLowerCase();
      if (key) diseaseSlugMap[key] = d.slug;
    });

    const matches = symptomDataset.map(d => {
      const diseaseSymptoms = (d.symptoms || []).map(s => s.trim().toLowerCase());
      const matchCount = selectedSymptoms.filter(s => diseaseSymptoms.includes(s)).length;
      const score = Math.round((matchCount / selectedSymptoms.length) * 100);
      const linkedDiseaseSlug = diseaseSlugMap[(d.disease || "").trim().toLowerCase()] || null;
      return { ...d, matchCount, score, linkedDiseaseSlug };
    }).filter(d => d.matchCount > 0).sort((a, b) => b.score - a.score);

    badge.textContent = `${matches.length} match${matches.length === 1 ? '' : 'es'} found`;
    container.innerHTML = "";

    if (matches.length === 0) {
      container.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);border:1px dashed var(--clr-border);border-radius:var(--radius-lg);">No diseases match the selected symptoms.</div>`;
      return;
    }

    matches.slice(0, 8).forEach((match, index) => {
      let scoreClass, badgeClass, scoreText;
      if (match.score >= 70) {
        scoreClass = "match-score-high";
        badgeClass = "match-badge-high";
        scoreText = "High";
      } else if (match.score >= 40) {
        scoreClass = "match-score-moderate";
        badgeClass = "match-badge-moderate";
        scoreText = "Moderate";
      } else {
        scoreClass = "match-score-low";
        badgeClass = "match-badge-low";
        scoreText = "Low";
      }

      // Disease linking: show button only if disease exists in Disease module
      const viewBtn = match.linkedDiseaseSlug
        ? `<button class="btn btn--ghost" data-action="view-guidance-detail" data-slug="${match.linkedDiseaseSlug}" style="font-size:12px;color:var(--clr-primary);padding:4px 8px;">View Details &rarr;</button>`
        : `<button class="btn btn--ghost" disabled style="font-size:12px;color:var(--clr-text-muted);padding:4px 8px;cursor:not-allowed;" title="Details not available in Disease Module">Details not available</button>`;

      container.innerHTML += `
        <div class="match-card">
          <div class="match-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
          </div>
          <div class="match-content">
            <h4 class="match-title">${index + 1}. ${match.disease}</h4>
            <p class="match-desc">Matches ${match.matchCount} of ${selectedSymptoms.length} selected symptoms.</p>
            <span class="category-tag">${match.category || 'Uncategorized'}</span>
          </div>
          <div class="match-score-container" style="display:flex;flex-direction:column;align-items:flex-end;">
            <span class="match-score-label">Match</span>
            <span class="match-score-value ${scoreClass}">${match.score}%</span>
            <span class="match-badge ${badgeClass}" style="margin-bottom:8px;">${scoreText}</span>
            ${viewBtn}
          </div>
        </div>
      `;
    });
  }

  // FORCE EVENT DELEGATION
  document.addEventListener("click", (e) => {
    // We only care if we are in view-guidance or modals attached to it
    if (!e.target.closest('#view-guidance') && !e.target.closest('#editGuidanceModal')) return;

    console.log("CLICK DETECTED:", e.target);

    const btn = e.target.closest("[data-action]");
    if (btn) {
      console.log("ACTION BUTTON:", btn.dataset.action, btn.dataset.id);
      
      if (btn.dataset.action === "edit") {
        handleEdit(btn.dataset.id);
        return;
      }
      if (btn.dataset.action === "delete") {
        handleDelete(btn.dataset.id);
        return;
      }
      if (btn.dataset.action === "view-guidance-detail") {
        // Use the slug-based navigation with context param
        navigate(`/disease/${btn.dataset.slug}?from=symptoms`);
        return;
      }
      if (btn.dataset.action === "view-details-static") {
        fetchGuidanceStaticDetail(btn.dataset.id);
        return;
      }
      if (btn.dataset.action === "delete-static") {
        handleDeleteStatic(btn.dataset.id);
        return;
      }
      if (btn.dataset.action === "edit-static") {
        handleEditStatic(btn.dataset.id);
        return;
      }
    }

    const findBtn = e.target.closest("#btnFindDiseases");
    if (findBtn) {
      runSymptomMatch();
      return;
    }
    
    const btnCloseEditGuidance = e.target.closest("#btnCloseEditGuidance");
    const btnCancelEditGuidance = e.target.closest("#btnCancelEditGuidance");
    if (btnCloseEditGuidance || btnCancelEditGuidance) {
      const modal = document.getElementById("editGuidanceModal");
      if (modal) modal.style.display = "none";
      return;
    }
  });

  async function handleDelete(id) {
    if (!confirm("Are you sure you want to delete this disease from the dataset?")) return;
    try {
      console.log("Deleting ID:", id);
      const res = await fetch(`/api/guidance/${id}`, { method: 'DELETE' });
      const json = await res.json();
      console.log("Delete response:", json);
      showFeedback("success", "Disease removed from guidance dataset.");
      await fetchGuidanceData(); // Fetches and calls renderGuidanceSystem
    } catch (err) {
      console.error("Delete failed:", err);
      showFeedback("error", "Failed to delete disease.");
    }
  }

  async function handleDeleteStatic(id) {
    if (!confirm("Are you sure you want to delete this guidance section completely?")) return;
    try {
      console.log("Deleting static guidance ID:", id);
      const res = await fetch(`/api/guidance-static/${id}`, { 
        method: 'DELETE',
        headers: { "x-user-role": getCurrentUserRole() }
      });
      const json = await res.json();
      console.log("Delete static response:", json);
      if (json.success) {
        showFeedback("success", "Guidance section deleted successfully.");
        if (currentStaticDetailId === id) {
          switchView("guidance");
        }
        await fetchGuidanceStaticData(); // Instantly refresh the UI
      } else {
        throw new Error(json.message || "Failed to delete document.");
      }
    } catch (err) {
      console.error("Delete static failed:", err);
      showFeedback("error", "Failed to delete guidance document.");
    }
  }

  function handleEdit(id) {
    console.log("Editing ID:", id);
    const item = guidanceData.find(d => d._id === id);
    console.log("Loaded item:", item);
    
    if (!item) return;
    document.getElementById("editGuidanceId").value = item._id;
    document.getElementById("editGuidanceName").value = item.diseaseName || '';
    document.getElementById("editGuidanceCategory").value = item.category || '';
    document.getElementById("editGuidanceSymptoms").value = item.symptoms ? item.symptoms.join(', ') : '';
    const modal = document.getElementById("editGuidanceModal");
    if (modal) {
      modal.style.display = "flex";
    }
  }

  const editGuidanceForm = document.getElementById("editGuidanceForm");
  if (editGuidanceForm) {
    editGuidanceForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("editGuidanceId").value;
      const symptomsArray = document.getElementById("editGuidanceSymptoms").value
                              .split(',')
                              .map(s => s.trim())
                              .filter(s => s.length > 0);
      
      const payload = {
        diseaseName: document.getElementById("editGuidanceName").value,
        category: document.getElementById("editGuidanceCategory").value,
        symptoms: symptomsArray
      };

      try {
        await fetch(`/api/guidance/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        
        const modal = document.getElementById("editGuidanceModal");
        if (modal) modal.style.display = "none";
        
        showFeedback("success", "Guidance data updated successfully.");
        await fetchGuidanceData();
      } catch (err) {
        console.error("Edit failed:", err);
        showFeedback("error", "Failed to update guidance data.");
      }
    });
  }
  // ── GUIDANCE STATIC MODALS & LOGIC ──────────────────────────────────────────

  // Add Section Logic
  const btnAddStaticSection = document.getElementById("btnAddStaticSection");
  const addStaticModal = document.getElementById("addStaticSectionModal");
  const closeAddStatic = document.getElementById("btnCloseAddStaticSection");
  const cancelAddStatic = document.getElementById("btnCancelAddStaticSection");
  const addStaticForm = document.getElementById("addStaticSectionForm");

  if (btnAddStaticSection) {
    btnAddStaticSection.addEventListener("click", () => {
      if (addStaticForm) addStaticForm.reset();
      if (addStaticModal) addStaticModal.style.display = "flex";
    });
  }

  [closeAddStatic, cancelAddStatic].forEach(btn => {
    if (btn) btn.addEventListener("click", () => {
      if (addStaticModal) addStaticModal.style.display = "none";
    });
  });

  if (addStaticForm) {
    addStaticForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      
      const formData = new FormData();
      formData.append("title", document.getElementById("addStaticTitle").value);
      formData.append("description", document.getElementById("addStaticDescription").value);
      
      const fileInput = document.getElementById("addStaticImage");
      if (fileInput.files.length > 0) {
        formData.append("image", fileInput.files[0]);
      }

      console.log("Add Section Form Data:");
      for (let pair of formData.entries()) {
        console.log(pair[0] + ', ' + pair[1]);
      }

      try {
        const res = await fetch("/api/guidance-static", {
          method: "POST",
          headers: { 
            "x-user-role": getCurrentUserRole()
          },
          body: formData
        });
        const result = await res.json();
        
        if (!res.ok || !result.success) throw new Error(result.message || "Failed to create section");
        
        showFeedback("success", "Section created successfully.");
        addStaticModal.style.display = "none";
        await fetchGuidanceStaticData();
      } catch (err) {
        console.error("Add section failed:", err);
        showFeedback("error", err.message || "Failed to create section.");
      }
    });
  }

  // Edit Section Logic
  const editStaticModal = document.getElementById("editStaticSectionModal");
  const closeEditStatic = document.getElementById("btnCloseEditStaticSection");
  const cancelEditStatic = document.getElementById("btnCancelEditStaticSection");
  const editStaticForm = document.getElementById("editStaticSectionForm");

  // Also bind btnEditStaticMeta inside the Detail View
  const btnEditStaticMeta = document.getElementById("btnEditStaticMeta");
  if (btnEditStaticMeta) {
    btnEditStaticMeta.addEventListener("click", () => {
      if (currentStaticDetailId) handleEditStatic(currentStaticDetailId);
    });
  }

  async function handleEditStatic(id) {
    try {
      const res = await fetch("/api/guidance-static");
      const result = await res.json();
      const docData = result.data.find(d => d._id === id);
      if (!docData) throw new Error("Section not found.");

      document.getElementById("editStaticId").value = docData._id;
      document.getElementById("editStaticTitle").value = docData.title;
      document.getElementById("editStaticDescription").value = docData.description;
      // document.getElementById("editStaticImage").value = ... (cannot set value for file input)

      if (editStaticModal) editStaticModal.style.display = "flex";
    } catch (err) {
      console.error("Error opening edit static modal:", err);
      showFeedback("error", "Failed to load section data.");
    }
  }

  [closeEditStatic, cancelEditStatic].forEach(btn => {
    if (btn) btn.addEventListener("click", () => {
      if (editStaticModal) editStaticModal.style.display = "none";
    });
  });

  if (editStaticForm) {
    editStaticForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      
      const id = document.getElementById("editStaticId").value;
      const formData = new FormData();
      formData.append("title", document.getElementById("editStaticTitle").value);
      formData.append("description", document.getElementById("editStaticDescription").value);
      
      const fileInput = document.getElementById("editStaticImage");
      if (fileInput.files.length > 0) {
        formData.append("image", fileInput.files[0]);
      }

      console.log("Edit Section Form Data:");
      for (let pair of formData.entries()) {
        console.log(pair[0] + ', ' + pair[1]);
      }

      try {
        const res = await fetch(`/api/guidance-static/${id}`, {
          method: "PATCH",
          headers: { 
            "x-user-role": getCurrentUserRole()
          },
          body: formData
        });
        const result = await res.json();
        
        if (!res.ok || !result.success) throw new Error(result.message || "Failed to update section");
        
        showFeedback("success", "Section updated successfully.");
        editStaticModal.style.display = "none";
        
        // Refresh appropriate view
        await fetchGuidanceStaticData();
        if (currentStaticDetailId === id) {
          fetchGuidanceStaticDetail(id);
        }
      } catch (err) {
        console.error("Edit section failed:", err);
        showFeedback("error", err.message || "Failed to update section.");
      }
    });
  }

  /* ============================================================
     REGULATORY APPROVAL MODULE
     ============================================================ */

  let regDocsData = [];
  let regFlowchartData = null;

  // ── Initialise Regulatory view on switchView("regulatory") ────
  // We hook into switchView's "regulatory" branch by augmenting its logic:
  const _origSwitchView = switchView;
  // (switchView is already bound; we use a flag instead)
  let regViewInitialised = false;

  // Override the regulatory case inside switchView
  // Because switchView is declared with `async function`, we patch it:
  const _patchedSwitchView = switchView; // keep reference
  // Re-attach listener for nav-regulatory to also call initRegulatoryView
  const _navReg = document.getElementById("nav-regulatory");
  if (_navReg) {
    _navReg.addEventListener("click", () => {
      setTimeout(initRegulatoryView, 0); // run after switchView completes
    });
  }
  // Also patch dashboard card
  const _cardReg = document.getElementById("card-regulatory");
  if (_cardReg) {
    _cardReg.addEventListener("click", () => {
      setTimeout(initRegulatoryView, 0);
    });
  }

  async function initRegulatoryView() {
    const role = getCurrentUserRole();

    // Show admin-only controls
    const flowchartAdminActions = document.getElementById("flowchartAdminActions");
    const btnAddRegDoc           = document.getElementById("btnAddRegDoc");
    const btnAddRegDocEmpty      = document.getElementById("btnAddRegDocEmpty");
    const btnUploadFlowchartEmpty = document.getElementById("btnUploadFlowchartEmpty");

    if (flowchartAdminActions) flowchartAdminActions.style.display = role === "admin" ? "flex" : "none";
    if (btnAddRegDoc)           btnAddRegDoc.style.display          = role === "admin" ? "inline-flex" : "none";
    if (btnAddRegDocEmpty)      btnAddRegDocEmpty.style.display     = role === "admin" ? "inline-flex" : "none";
    if (btnUploadFlowchartEmpty) btnUploadFlowchartEmpty.style.display = role === "admin" ? "inline-flex" : "none";

    await Promise.all([loadFlowchart(), loadRegDocs()]);
    bindRegEvents();
  }

  // ── Load flowchart image ──────────────────────────────────────
  async function loadFlowchart() {
    try {
      const res  = await fetch("/api/regulatory/flowchart");
      const json = await res.json();
      regFlowchartData = json.data || null;
      renderFlowchart(regFlowchartData);
    } catch (err) {
      console.error("[Regulatory] Flowchart load error:", err);
    }
  }

  function renderFlowchart(data) {
    const imgWrapper     = document.getElementById("flowchartImageWrapper");
    const emptyState     = document.getElementById("flowchartEmptyState");
    const img            = document.getElementById("flowchartImg");
    const btnUpload      = document.getElementById("btnUploadFlowchart");
    const btnReplace     = document.getElementById("btnReplaceFlowchart");
    const btnDelete      = document.getElementById("btnDeleteFlowchart");
    const btnFullscreen  = document.getElementById("btnViewFlowchartFullscreen");

    if (!imgWrapper || !emptyState) return;

    if (data && data.imageUrl) {
      img.src = data.imageUrl + "?t=" + Date.now();
      imgWrapper.style.display  = "block";
      emptyState.style.display  = "none";
      // Admin controls
      if (btnUpload)  btnUpload.style.display  = "none";
      if (btnReplace) btnReplace.style.display = "inline-flex";
      if (btnDelete)  btnDelete.style.display  = "inline-flex";
      if (btnFullscreen) btnFullscreen.style.display = "inline-flex";
    } else {
      imgWrapper.style.display  = "none";
      emptyState.style.display  = "flex";
      if (btnUpload)  btnUpload.style.display  = "inline-flex";
      if (btnReplace) btnReplace.style.display = "none";
      if (btnDelete)  btnDelete.style.display  = "none";
      if (btnFullscreen) btnFullscreen.style.display = "none";
    }
  }

  // ── Load regulatory documents ─────────────────────────────────
  async function loadRegDocs() {
    const loading     = document.getElementById("regDocsLoading");
    const emptyEl     = document.getElementById("regDocsEmpty");
    const tableWrapper= document.getElementById("regDocsTableWrapper");
    const tbody       = document.getElementById("regDocsTableBody");

    if (loading) loading.style.display = "flex";
    if (emptyEl) emptyEl.hidden = true;
    if (tableWrapper) tableWrapper.hidden = true;

    try {
      const res  = await fetch("/api/regulatory/docs");
      const json = await res.json();
      regDocsData = json.data || [];

      if (loading) loading.style.display = "none";

      if (regDocsData.length === 0) {
        // Fallback to sample data instead of empty state
        regDocsData = [
          { _id: "mock1", title: "Drug Manufacturing License", category: "Manufacturing Approval", uploadedAt: new Date().toISOString(), status: "Active", fileType: "pdf" },
          { _id: "mock2", title: "Import License", category: "Import Approval", uploadedAt: new Date().toISOString(), status: "Active", fileType: "pdf" },
          { _id: "mock3", title: "Clinical Trial Approval", category: "Clinical Trial", uploadedAt: new Date().toISOString(), status: "Active", fileType: "docx" },
          { _id: "mock4", title: "Ethics Committee Approval", category: "Ethics Committee", uploadedAt: new Date().toISOString(), status: "Pending", fileType: "pdf" },
          { _id: "mock5", title: "Safety Compliance Report", category: "Safety Compliance", uploadedAt: new Date(Date.now() - 86400000 * 30).toISOString(), status: "Expired", fileType: "docx" }
        ];
      }

      if (tableWrapper) tableWrapper.hidden = false;
      renderRegDocsTable(regDocsData);
      
    } catch (err) {
      console.error("[Regulatory] Docs load error:", err);
      if (loading) loading.style.display = "none";
    }
  }

  function renderRegDocsTable(docs) {
    const tbody = document.getElementById("regDocsTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    const role = getCurrentUserRole();

    docs.forEach(doc => {
      const statusClass = {
        "Active":  "reg-status-badge--active",
        "Pending": "reg-status-badge--pending",
        "Expired": "reg-status-badge--expired",
      }[doc.status] || "reg-status-badge--pending";

      const statusDot = {
        "Active":  "●",
        "Pending": "◑",
        "Expired": "○",
      }[doc.status] || "◑";

      const extBadge = doc.fileType
        ? `<span class="reg-doc-ext-badge reg-doc-ext-badge--${doc.fileType}">${doc.fileType}</span>`
        : "";

      const dateStr = doc.uploadedAt
        ? new Date(doc.uploadedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        : "—";

      const adminActions = role === "admin" ? `
        <button class="reg-tbl-btn" data-action="edit-reg-doc" data-id="${doc._id}" title="Edit">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="reg-tbl-btn reg-tbl-btn--delete" data-action="delete-reg-doc" data-id="${doc._id}" title="Delete">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
        </button>` : "";

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>
          <span class="reg-doc-title">${doc.title}</span>${extBadge}
        </td>
        <td>${doc.category}</td>
        <td>${dateStr}</td>
        <td><span class="reg-status-badge ${statusClass}">${statusDot} ${doc.status}</span></td>
        <td>
          <div class="reg-tbl-actions">
            <button class="reg-tbl-btn" data-action="view-reg-doc" data-id="${doc._id}" title="View">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            ${adminActions}
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  // ── Bind all regulatory event listeners (idempotent guard) ────
  let regEventsBound = false;
  function bindRegEvents() {
    if (regEventsBound) return;
    regEventsBound = true;

    // Flowchart upload via file input
    const flowchartInput = document.getElementById("flowchartImageInput");
    if (flowchartInput) {
      flowchartInput.addEventListener("change", async () => {
        const file = flowchartInput.files[0];
        if (!file) return;
        const formData = new FormData();
        formData.append("flowchartImage", file);
        try {
          const res  = await fetch("/api/regulatory/flowchart", {
            method: "POST",
            headers: { "x-user-role": getCurrentUserRole() },
            body: formData,
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.message || "Upload failed");
          regFlowchartData = json.data;
          renderFlowchart(json.data);
          showFeedback("success", "Flowchart image uploaded successfully.");
        } catch (err) {
          showFeedback("error", err.message || "Failed to upload image.");
        } finally {
          flowchartInput.value = "";
        }
      });
    }

    // Flowchart delete
    const btnDeleteFlowchart = document.getElementById("btnDeleteFlowchart");
    if (btnDeleteFlowchart) {
      btnDeleteFlowchart.addEventListener("click", async () => {
        if (!confirm("Delete the flowchart image? This cannot be undone.")) return;
        try {
          const res  = await fetch("/api/regulatory/flowchart", {
            method: "DELETE",
            headers: { "x-user-role": getCurrentUserRole() },
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.message || "Delete failed");
          regFlowchartData = null;
          renderFlowchart(null);
          showFeedback("success", "Flowchart image deleted.");
        } catch (err) {
          showFeedback("error", err.message || "Failed to delete image.");
        }
      });
    }

    // Flowchart fullscreen
    const btnFullscreen    = document.getElementById("btnViewFlowchartFullscreen");
    const fullscreenModal  = document.getElementById("flowchartFullscreenModal");
    const fullscreenImg    = document.getElementById("flowchartFullscreenImg");
    const btnCloseFullscr  = document.getElementById("btnCloseFullscreen");
    const flowchartImg     = document.getElementById("flowchartImg");

    if (btnFullscreen && fullscreenModal && fullscreenImg) {
      btnFullscreen.addEventListener("click", () => {
        fullscreenImg.src = flowchartImg?.src || "";
        fullscreenModal.style.display = "flex";
      });
    }
    if (flowchartImg) {
      flowchartImg.addEventListener("click", () => {
        if (fullscreenImg) fullscreenImg.src = flowchartImg.src;
        if (fullscreenModal) fullscreenModal.style.display = "flex";
      });
    }
    if (btnCloseFullscr) {
      btnCloseFullscr.addEventListener("click", () => {
        if (fullscreenModal) fullscreenModal.style.display = "none";
      });
    }
    if (fullscreenModal) {
      fullscreenModal.addEventListener("click", (e) => {
        if (e.target === fullscreenModal) fullscreenModal.style.display = "none";
      });
    }

    // ── Add Document button (header + empty state) ─────────────
    const btnAddRegDoc      = document.getElementById("btnAddRegDoc");
    const btnAddRegDocEmpty = document.getElementById("btnAddRegDocEmpty");
    function openAddRegDocModal() { openRegDocModal(); }
    if (btnAddRegDoc)      btnAddRegDoc.addEventListener("click", openAddRegDocModal);
    if (btnAddRegDocEmpty) btnAddRegDocEmpty.addEventListener("click", openAddRegDocModal);

    // ── Modal close ────────────────────────────────────────────
    const addRegDocModal       = document.getElementById("addRegDocModal");
    const btnCloseRegDocModal  = document.getElementById("btnCloseRegDocModal");
    const btnCancelRegDocModal = document.getElementById("btnCancelRegDocModal");

    function closeRegDocModal() {
      if (addRegDocModal) addRegDocModal.style.display = "none";
      const form = document.getElementById("addRegDocForm");
      if (form) form.reset();
      document.getElementById("editRegDocId").value = "";
      document.getElementById("regDocModalTitle").textContent = "Add Document";
      document.getElementById("regDocSubmitLabel").textContent = "Save Document";
    }

    if (btnCloseRegDocModal)  btnCloseRegDocModal.addEventListener("click", closeRegDocModal);
    if (btnCancelRegDocModal) btnCancelRegDocModal.addEventListener("click", closeRegDocModal);
    if (addRegDocModal) {
      addRegDocModal.addEventListener("click", (e) => {
        if (e.target === addRegDocModal) closeRegDocModal();
      });
    }

    // ── Form submit (add + edit) ───────────────────────────────
    const addRegDocForm = document.getElementById("addRegDocForm");
    if (addRegDocForm) {
      addRegDocForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId       = document.getElementById("editRegDocId").value.trim();
        const title        = document.getElementById("regDocTitle").value.trim();
        const category     = document.getElementById("regDocCategory").value;
        const status       = document.getElementById("regDocStatus").value;
        const description  = document.getElementById("regDocDescription").value.trim();
        const fileInput    = document.getElementById("regDocFile");
        const file         = fileInput?.files[0];

        if (!title || !category || !status) {
          alert("Title, category, and status are required.");
          return;
        }

        const submitBtn  = document.getElementById("btnSubmitRegDoc");
        const labelEl    = document.getElementById("regDocSubmitLabel");
        const spinnerEl  = document.getElementById("regDocSubmitSpinner");
        submitBtn.disabled = true;
        labelEl.style.display  = "none";
        spinnerEl.hidden        = false;

        try {
          const formData = new FormData();
          formData.append("title",       title);
          formData.append("category",    category);
          formData.append("status",      status);
          formData.append("description", description);
          if (file) formData.append("regFile", file);

          const url    = editId ? `/api/regulatory/docs/${editId}` : "/api/regulatory/docs";
          const method = editId ? "PUT" : "POST";

          const res  = await fetch(url, {
            method,
            headers: { "x-user-role": getCurrentUserRole() },
            body: formData,
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.message || "Save failed");

          showFeedback("success", editId ? "Document updated successfully." : "Document added successfully.");
          closeRegDocModal();
          await loadRegDocs();
        } catch (err) {
          showFeedback("error", err.message || "Failed to save document.");
        } finally {
          submitBtn.disabled     = false;
          labelEl.style.display  = "inline";
          spinnerEl.hidden       = true;
        }
      });
    }

    // ── View Document Modal ────────────────────────────────────
    const viewRegDocModal    = document.getElementById("viewRegDocModal");
    const btnCloseViewRegDoc = document.getElementById("btnCloseViewRegDoc");

    function closeViewRegDocModal() {
      if (viewRegDocModal) viewRegDocModal.style.display = "none";
    }
    if (btnCloseViewRegDoc) btnCloseViewRegDoc.addEventListener("click", closeViewRegDocModal);
    if (viewRegDocModal) {
      viewRegDocModal.addEventListener("click", (e) => {
        if (e.target === viewRegDocModal) closeViewRegDocModal();
      });
    }

    // ── Table event delegation ─────────────────────────────────
    document.addEventListener("click", async (e) => {
      const target = e.target.closest("[data-action]");
      if (!target) return;

      const action = target.dataset.action;
      const id     = target.dataset.id;

      if (action === "view-reg-doc") {
        e.stopPropagation();
        openViewRegDocModal(id);

      } else if (action === "edit-reg-doc") {
        e.stopPropagation();
        openRegDocModal(id);

      } else if (action === "delete-reg-doc") {
        e.stopPropagation();
        const doc = regDocsData.find(d => d._id === id);
        if (!doc) return;
        if (!confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
        try {
          const res = await fetch(`/api/regulatory/docs/${id}`, {
            method: "DELETE",
            headers: { "x-user-role": getCurrentUserRole() },
          });
          const json = await res.json();
          if (!res.ok || !json.success) throw new Error(json.message || "Delete failed");
          showFeedback("success", `"${doc.title}" deleted.`);
          await loadRegDocs();
        } catch (err) {
          showFeedback("error", err.message || "Delete failed.");
        }
      }
    });
  }

  // ── Open Add / Edit modal ─────────────────────────────────────
  function openRegDocModal(editId = null) {
    const modal     = document.getElementById("addRegDocModal");
    const titleEl   = document.getElementById("regDocModalTitle");
    const submitLbl = document.getElementById("regDocSubmitLabel");
    const hiddenId  = document.getElementById("editRegDocId");

    if (!modal) return;

    if (editId) {
      const doc = regDocsData.find(d => d._id === editId);
      if (!doc) return;
      hiddenId.value = editId;
      document.getElementById("regDocTitle").value       = doc.title;
      document.getElementById("regDocCategory").value    = doc.category;
      document.getElementById("regDocStatus").value      = doc.status;
      document.getElementById("regDocDescription").value = doc.description || "";
      titleEl.textContent   = "Edit Document";
      submitLbl.textContent = "Save Changes";
    } else {
      const form = document.getElementById("addRegDocForm");
      if (form) form.reset();
      hiddenId.value        = "";
      titleEl.textContent   = "Add Document";
      submitLbl.textContent = "Save Document";
    }

    modal.style.display = "flex";
  }

  // ── Open View Document modal ──────────────────────────────────
  async function openViewRegDocModal(id) {
    const modal         = document.getElementById("viewRegDocModal");
    const titleEl       = document.getElementById("viewRegDocTitle");
    const categoryEl    = document.getElementById("viewRegDocCategory");
    const dateEl        = document.getElementById("viewRegDocDate");
    const statusBadge   = document.getElementById("viewRegDocStatusBadge");
    const descWrapper   = document.getElementById("viewRegDocDescWrapper");
    const descEl        = document.getElementById("viewRegDocDesc");
    const contentEl     = document.getElementById("viewRegDocContent");

    if (!modal || !contentEl) return;

    // Show modal with loading state
    modal.style.display = "flex";
    contentEl.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);">
      <span class="spinner" style="border-top-color:var(--clr-primary);"></span> Loading...
    </div>`;

    try {
      const res  = await fetch(`/api/regulatory/docs/${id}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Failed to load document");

      const doc = json.data;

      titleEl.textContent    = doc.title;
      categoryEl.textContent = doc.category;

      const dateStr = doc.uploadedAt
        ? new Date(doc.uploadedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        : "—";
      dateEl.textContent = `Uploaded on ${dateStr}`;

      const statusClass = {
        "Active":  "reg-status-badge--active",
        "Pending": "reg-status-badge--pending",
        "Expired": "reg-status-badge--expired",
      }[doc.status] || "reg-status-badge--pending";
      statusBadge.innerHTML = `<span class="reg-status-badge ${statusClass}">${doc.status}</span>`;

      if (doc.description && doc.description.trim()) {
        descEl.textContent = doc.description;
        descWrapper.style.display = "block";
      } else {
        descWrapper.style.display = "none";
      }

      // Render content based on file type
      if (!doc.fileUrl) {
        contentEl.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);">No file attached to this document.</div>`;
      } else if (doc.fileType === "pdf") {
        contentEl.innerHTML = `
          <div style="height: 65vh;">
            <embed src="${doc.fileUrl}" type="application/pdf" width="100%" height="100%"
              style="border-radius: var(--radius-md); border: 1px solid var(--clr-border);" />
          </div>
          <p style="text-align:center;margin-top:12px;font-size:12px;color:var(--clr-text-muted);">
            If the PDF does not display,
            <a href="${doc.fileUrl}" target="_blank" style="color:var(--clr-primary);font-weight:600;">open it in a new tab</a>.
          </p>`;
      } else if (doc.fileType === "docx" && doc.parsedHtml) {
        contentEl.innerHTML = `<div class="reg-parsed-content">${doc.parsedHtml}</div>`;
      } else {
        contentEl.innerHTML = `
          <div style="text-align:center;padding:40px;">
            <a href="${doc.fileUrl}" download class="btn btn--primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              Download Document
            </a>
          </div>`;
      }
    } catch (err) {
      contentEl.innerHTML = `<div style="color:var(--clr-danger);padding:20px;">${err.message}</div>`;
    }
  }

  // ── ABOUT MODULE ─────────────────────────────────────────────────────────────

  // DOM Elements
  const aboutTitle = document.getElementById("aboutTitle");
  const aboutSubtitle = document.getElementById("aboutSubtitle");
  const aboutDescription = document.getElementById("aboutDescription");
  const aboutMission = document.getElementById("aboutMission");
  const aboutVision = document.getElementById("aboutVision");
  const aboutHeroImg = document.getElementById("aboutHeroImg");
  const aboutHeroEmptyState = document.getElementById("aboutHeroEmptyState");
  const aboutImageActions = document.getElementById("aboutImageActions");
  const btnEditAboutContent = document.getElementById("btnEditAboutContent");

  const aboutHeroImageInput = document.getElementById("aboutHeroImageInput");
  const btnDeleteAboutImage = document.getElementById("btnDeleteAboutImage");

  const editAboutContentModal = document.getElementById("editAboutContentModal");
  const btnCloseEditAboutModal = document.getElementById("btnCloseEditAboutModal");
  const btnCancelEditAbout = document.getElementById("btnCancelEditAbout");
  const editAboutContentForm = document.getElementById("editAboutContentForm");
  const editAboutSubmitLabel = document.getElementById("editAboutSubmitLabel");
  const editAboutSubmitSpinner = document.getElementById("editAboutSubmitSpinner");

  const btnAddAboutDoc = document.getElementById("btnAddAboutDoc");
  const aboutDocsLoading = document.getElementById("aboutDocsLoading");
  const aboutDocsEmpty = document.getElementById("aboutDocsEmpty");
  const aboutDocsTableWrapper = document.getElementById("aboutDocsTableWrapper");
  const aboutDocsTableBody = document.getElementById("aboutDocsTableBody");

  const addAboutDocModal = document.getElementById("addAboutDocModal");
  const btnCloseAboutDocModal = document.getElementById("btnCloseAboutDocModal");
  const btnCancelAboutDocModal = document.getElementById("btnCancelAboutDocModal");
  const addAboutDocForm = document.getElementById("addAboutDocForm");
  const aboutDocSubmitLabel = document.getElementById("aboutDocSubmitLabel");
  const aboutDocSubmitSpinner = document.getElementById("aboutDocSubmitSpinner");

  const viewAboutDocModal = document.getElementById("viewAboutDocModal");
  const btnCloseViewAboutDoc = document.getElementById("btnCloseViewAboutDoc");
  const viewAboutDocTitle = document.getElementById("viewAboutDocTitle");
  const viewAboutDocDate = document.getElementById("viewAboutDocDate");
  const viewAboutDocDescWrapper = document.getElementById("viewAboutDocDescWrapper");
  const viewAboutDocDesc = document.getElementById("viewAboutDocDesc");
  const viewAboutDocContent = document.getElementById("viewAboutDocContent");

  window.fetchAboutContent = async function() {
    try {
      const res = await fetch("/api/about/content");
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Failed to load content.");

      const data = json.data;
      if (data) {
        aboutTitle.textContent = data.title || "About OrphaCare";
        aboutSubtitle.textContent = data.subtitle || "";
        aboutDescription.textContent = data.description || "";
        aboutMission.textContent = data.mission || "";
        aboutVision.textContent = data.vision || "";

        if (data.imageUrl) {
          aboutHeroImg.src = data.imageUrl;
          aboutHeroImg.style.display = "block";
          aboutHeroEmptyState.style.display = "none";
          if (getCurrentUserRole() === "admin") aboutImageActions.style.display = "flex";
        } else {
          aboutHeroImg.style.display = "none";
          aboutHeroEmptyState.style.display = "block";
          if (getCurrentUserRole() === "admin") aboutImageActions.style.display = "flex";
        }
      } else {
        aboutTitle.textContent = "About OrphaCare";
        if (getCurrentUserRole() === "admin") {
          aboutHeroEmptyState.style.display = "block";
          aboutImageActions.style.display = "flex";
        }
      }

      if (getCurrentUserRole() === "admin") {
        btnEditAboutContent.style.display = "inline-flex";
      } else {
        btnEditAboutContent.style.display = "none";
        aboutImageActions.style.display = "none";
      }
    } catch (err) {
      console.error(err);
      showFeedback("error", "Error loading About content.");
    }
  };

  if (btnEditAboutContent) {
    btnEditAboutContent.addEventListener("click", () => {
      document.getElementById("aboutEditTitle").value = aboutTitle.textContent !== "Loading..." ? aboutTitle.textContent : "";
      document.getElementById("aboutEditSubtitle").value = aboutSubtitle.textContent;
      document.getElementById("aboutEditDescription").value = aboutDescription.textContent;
      document.getElementById("aboutEditMission").value = aboutMission.textContent;
      document.getElementById("aboutEditVision").value = aboutVision.textContent;
      editAboutContentModal.style.display = "flex";
    });
  }

  const closeEditAboutModal = () => {
    editAboutContentModal.style.display = "none";
    editAboutContentForm.reset();
  };

  if (btnCloseEditAboutModal) btnCloseEditAboutModal.addEventListener("click", closeEditAboutModal);
  if (btnCancelEditAbout) btnCancelEditAbout.addEventListener("click", closeEditAboutModal);

  if (editAboutContentForm) {
    editAboutContentForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (getCurrentUserRole() !== "admin") return showFeedback("error", "Unauthorized");

      editAboutSubmitLabel.textContent = "Saving...";
      editAboutSubmitSpinner.hidden = false;
      document.getElementById("btnSubmitEditAbout").disabled = true;

      const title = document.getElementById("aboutEditTitle").value.trim();
      const subtitle = document.getElementById("aboutEditSubtitle").value.trim();
      const description = document.getElementById("aboutEditDescription").value.trim();
      const mission = document.getElementById("aboutEditMission").value.trim();
      const vision = document.getElementById("aboutEditVision").value.trim();

      const fd = new FormData();
      fd.append("title", title);
      fd.append("subtitle", subtitle);
      fd.append("description", description);
      fd.append("mission", mission);
      fd.append("vision", vision);

      const fileInput = document.getElementById("aboutHeroImageInput");
      if (fileInput.files.length > 0) {
        fd.append("aboutImage", fileInput.files[0]);
      }

      try {
        const token = window.safeStorage.getItem("orpha_token") || "";
        const res = await fetch("/api/about/content", {
          method: "PUT",
          headers: { "Authorization": `Bearer ${token}` },
          body: fd
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message);

        showFeedback("success", "About content updated.");
        closeEditAboutModal();
        fileInput.value = "";
        window.fetchAboutContent();
      } catch (err) {
        showFeedback("error", err.message);
      } finally {
        editAboutSubmitLabel.textContent = "Save Changes";
        editAboutSubmitSpinner.hidden = true;
        document.getElementById("btnSubmitEditAbout").disabled = false;
      }
    });
  }

  if (aboutHeroImageInput) {
    aboutHeroImageInput.addEventListener("change", async () => {
      if (!aboutHeroImageInput.files || aboutHeroImageInput.files.length === 0) return;
      if (getCurrentUserRole() !== "admin") return;

      const fd = new FormData();
      fd.append("aboutImage", aboutHeroImageInput.files[0]);
      // Carry over existing text so it doesn't get cleared
      fd.append("title", aboutTitle.textContent);
      fd.append("subtitle", aboutSubtitle.textContent);
      fd.append("description", aboutDescription.textContent);
      fd.append("mission", aboutMission.textContent);
      fd.append("vision", aboutVision.textContent);

      aboutHeroEmptyState.innerHTML = `<span class="spinner" style="border-top-color:var(--clr-primary);"></span> Uploading...`;

      try {
        const token = window.safeStorage.getItem("orpha_token") || "";
        const res = await fetch("/api/about/content", {
          method: "PUT",
          headers: { "Authorization": `Bearer ${token}` },
          body: fd
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message);
        showFeedback("success", "Image uploaded.");
        aboutHeroImageInput.value = "";
        window.fetchAboutContent();
      } catch (err) {
        showFeedback("error", "Image upload failed.");
        window.fetchAboutContent();
      }
    });
  }

  if (btnDeleteAboutImage) {
    btnDeleteAboutImage.addEventListener("click", async () => {
      if (getCurrentUserRole() !== "admin") return;
      if (!confirm("Remove about hero image?")) return;

      try {
        const token = window.safeStorage.getItem("orpha_token") || "";
        const res = await fetch("/api/about/content/image", {
          method: "DELETE",
          headers: { "Authorization": `Bearer ${token}` }
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message);
        showFeedback("success", "Image removed.");
        window.fetchAboutContent();
      } catch (err) {
        showFeedback("error", "Failed to remove image.");
      }
    });
  }

  window.fetchAboutDocuments = async function() {
    aboutDocsLoading.style.display = "block";
    aboutDocsEmpty.hidden = true;
    aboutDocsTableWrapper.hidden = true;
    aboutDocsTableBody.innerHTML = "";

    try {
      const res = await fetch("/api/about/documents");
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Failed to load documents.");

      aboutDocsLoading.style.display = "none";

      if (!json.data || json.data.length === 0) {
        aboutDocsEmpty.hidden = false;
      } else {
        aboutDocsTableWrapper.hidden = false;
        json.data.forEach(doc => {
          const tr = document.createElement("tr");

          const typeBadge = doc.fileType === "pdf"
            ? `<span style="font-weight:600;color:#e74c3c;">PDF</span>`
            : `<span style="font-weight:600;color:#2980b9;">DOCX</span>`;

          const dateStr = new Date(doc.uploadedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
          const sizeStr = doc.size ? formatBytes(doc.size) : "—";

          let actionsHtml = `<button class="btn btn--outline btn-view-about-doc" data-id="${doc._id}" style="padding: 4px 8px; font-size: 11px;">View</button>`;
          if (getCurrentUserRole() === "admin") {
            actionsHtml += ` <button class="btn btn--cancel btn-delete-about-doc" data-id="${doc._id}" style="padding: 4px 8px; font-size: 11px;">Delete</button>`;
          }

          tr.innerHTML = `
            <td><div style="font-weight:600;color:var(--clr-text-primary);">${doc.title}</div></td>
            <td>${typeBadge}</td>
            <td style="color:var(--clr-text-muted);font-size:13px;">${dateStr}</td>
            <td style="color:var(--clr-text-muted);font-size:13px;">${sizeStr}</td>
            <td style="text-align:right;">${actionsHtml}</td>
          `;
          aboutDocsTableBody.appendChild(tr);
        });

        document.querySelectorAll(".btn-view-about-doc").forEach(btn => {
          btn.addEventListener("click", () => openViewAboutDocModal(btn.dataset.id));
        });
        document.querySelectorAll(".btn-delete-about-doc").forEach(btn => {
          btn.addEventListener("click", () => deleteAboutDoc(btn.dataset.id));
        });
      }

      if (getCurrentUserRole() === "admin") {
        btnAddAboutDoc.style.display = "inline-flex";
      } else {
        btnAddAboutDoc.style.display = "none";
      }

    } catch (err) {
      console.error(err);
      aboutDocsLoading.innerHTML = `<span style="color:var(--clr-danger);">${err.message}</span>`;
    }
  };

  if (btnAddAboutDoc) {
    btnAddAboutDoc.addEventListener("click", () => {
      addAboutDocModal.style.display = "flex";
    });
  }

  const closeAddAboutDocModal = () => {
    addAboutDocModal.style.display = "none";
    addAboutDocForm.reset();
  };

  if (btnCloseAboutDocModal) btnCloseAboutDocModal.addEventListener("click", closeAddAboutDocModal);
  if (btnCancelAboutDocModal) btnCancelAboutDocModal.addEventListener("click", closeAddAboutDocModal);

  if (addAboutDocForm) {
    addAboutDocForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (getCurrentUserRole() !== "admin") return showFeedback("error", "Unauthorized");

      aboutDocSubmitLabel.textContent = "Uploading...";
      aboutDocSubmitSpinner.hidden = false;
      document.getElementById("btnSubmitAboutDoc").disabled = true;

      const title = document.getElementById("aboutDocTitle").value.trim();
      const description = document.getElementById("aboutDocDescription").value.trim();
      const fileInput = document.getElementById("aboutDocFile");

      const fd = new FormData();
      fd.append("title", title);
      fd.append("description", description);
      if (fileInput.files[0]) fd.append("aboutFile", fileInput.files[0]);

      try {
        const token = window.safeStorage.getItem("orpha_token") || "";
        const res = await fetch("/api/about/documents", {
          method: "POST",
          headers: { "Authorization": `Bearer ${token}` },
          body: fd
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message);

        showFeedback("success", "Document uploaded successfully.");
        closeAddAboutDocModal();
        window.fetchAboutDocuments();
      } catch (err) {
        showFeedback("error", err.message);
      } finally {
        aboutDocSubmitLabel.textContent = "Upload Document";
        aboutDocSubmitSpinner.hidden = true;
        document.getElementById("btnSubmitAboutDoc").disabled = false;
      }
    });
  }

  async function deleteAboutDoc(id) {
    if (getCurrentUserRole() !== "admin") return;
    if (!confirm("Are you sure you want to delete this document?")) return;
    try {
      const token = window.safeStorage.getItem("orpha_token") || "";
      const res = await fetch(`/api/about/documents/${id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message);
      showFeedback("success", "Document deleted.");
      window.fetchAboutDocuments();
    } catch (err) {
      showFeedback("error", err.message);
    }
  }

  async function openViewAboutDocModal(id) {
    viewAboutDocModal.style.display = "flex";
    viewAboutDocContent.innerHTML = `<div style="text-align:center;padding:40px;color:var(--clr-text-muted);"><span class="spinner" style="border-top-color:var(--clr-primary);"></span> Loading...</div>`;
    
    try {
      const res = await fetch(`/api/about/documents/${id}`);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message);

      const doc = json.data;
      viewAboutDocTitle.textContent = doc.title;
      const dateStr = new Date(doc.uploadedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
      viewAboutDocDate.textContent = `Uploaded on ${dateStr}`;

      if (doc.description && doc.description.trim()) {
        viewAboutDocDesc.textContent = doc.description;
        viewAboutDocDescWrapper.style.display = "block";
      } else {
        viewAboutDocDescWrapper.style.display = "none";
      }

      if (doc.fileType === "pdf") {
        viewAboutDocContent.innerHTML = `
          <div style="height: 65vh;">
            <embed src="${doc.fileUrl}" type="application/pdf" width="100%" height="100%"
              style="border-radius: var(--radius-md); border: 1px solid var(--clr-border);" />
          </div>
          <p style="text-align:center;margin-top:12px;font-size:12px;color:var(--clr-text-muted);">
            If the PDF does not display, <a href="${doc.fileUrl}" target="_blank" style="color:var(--clr-primary);font-weight:600;">open it in a new tab</a>.
          </p>`;
      } else if (doc.fileType === "docx" && doc.parsedHtml) {
        viewAboutDocContent.innerHTML = `<div class="reg-parsed-content">${doc.parsedHtml}</div>`;
      } else {
        viewAboutDocContent.innerHTML = `
          <div style="text-align:center;padding:40px;">
            <a href="${doc.fileUrl}" download class="btn btn--primary">
              Download Document
            </a>
          </div>`;
      }
    } catch (err) {
      viewAboutDocContent.innerHTML = `<div style="color:var(--clr-danger);padding:20px;">${err.message}</div>`;
    }
  }

  if (btnCloseViewAboutDoc) {
    btnCloseViewAboutDoc.addEventListener("click", () => {
      viewAboutDocModal.style.display = "none";
      viewAboutDocContent.innerHTML = "";
    });
  }

  // ── USER OVERVIEW & ENHANCEMENTS LOGIC ──────────────────────────────────
  window.allFetchedUsers = [];
  window.currentUsersRoleFilter = "all";
  window.currentUsersSearchQuery = "";

  window.fetchUserOverview = async function() {
    try {
      const token = window.safeStorage.getItem("orpha_token") || "";
      const res = await fetch("/api/dashboard/user-overview", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Failed to fetch user overview.");

      const { stats, recentUsers, registrationTrend } = json;
      window.allFetchedUsers = recentUsers || [];

      // Dashboard
      const dashTotal = document.getElementById("dash-total-users");
      const dashPharma = document.getElementById("dash-pharma-users");
      const dashGeneral = document.getElementById("dash-general-users");
      const dashAdmin = document.getElementById("dash-admin-users");
      if (dashTotal) dashTotal.textContent = stats.totalUsers;
      if (dashPharma) dashPharma.textContent = stats.pharmaUsers;
      if (dashGeneral) dashGeneral.textContent = stats.generalUsers;
      if (dashAdmin) dashAdmin.textContent = stats.adminUsers;

      // Users Page Stats
      const pageTotal = document.getElementById("page-total-users");
      const pagePharma = document.getElementById("page-pharma-users");
      const pageGeneral = document.getElementById("page-general-users");
      const pageAdmin = document.getElementById("page-admin-users");
      if (pageTotal) pageTotal.textContent = stats.totalUsers;
      if (pagePharma) pagePharma.textContent = stats.pharmaUsers;
      if (pageGeneral) pageGeneral.textContent = stats.generalUsers;
      if (pageAdmin) pageAdmin.textContent = stats.adminUsers;

      // Donut chart & legend
      const total = stats.totalUsers || 1;
      const pctPharma = Math.round((stats.pharmaUsers / total) * 100);
      const pctGeneral = Math.round((stats.generalUsers / total) * 100);
      const pctAdmin   = Math.round((stats.adminUsers  / total) * 100);

      // Legend counts
      const lp = document.getElementById("legend-pharma-count");
      const lg = document.getElementById("legend-general-count");
      const la = document.getElementById("legend-admin-count");
      if (lp) lp.textContent = stats.pharmaUsers;
      if (lg) lg.textContent = stats.generalUsers;
      if (la) la.textContent = stats.adminUsers;

      // Legend percentages
      const txtPharma  = document.getElementById("pct-pharma");
      const txtGeneral = document.getElementById("pct-general");
      const txtAdmin   = document.getElementById("pct-admin");
      if (txtPharma)  txtPharma.textContent  = `(${pctPharma}%)`;
      if (txtGeneral) txtGeneral.textContent = `(${pctGeneral}%)`;
      if (txtAdmin)   txtAdmin.textContent   = `(${pctAdmin}%)`;

      // Center count
      const centerCount = document.getElementById("donut-center-count");
      if (centerCount) centerCount.textContent = stats.totalUsers;

      // Donut segments (SVG stroke-dasharray on circumference 100 units)
      renderDonutChart(pctPharma, pctGeneral, pctAdmin);

      // Render Sub-components
      renderTrendChart(registrationTrend || []);
      renderUsersTable();

    } catch (err) {
      console.error(err);
    }
  };

  function renderDonutChart(pctPharma, pctGeneral, pctAdmin) {
    // Circumference of r=15.9 circle ≈ 100 units (we use 100 for easy pct mapping)
    const pharmaEl  = document.getElementById("donut-pharma");
    const generalEl = document.getElementById("donut-general");
    const adminEl   = document.getElementById("donut-admin");
    if (!pharmaEl) return;

    let offset = 0;
    function setSegment(el, pct, prevOffset) {
      const dash = pct;
      const gap  = 100 - pct;
      el.setAttribute("stroke-dasharray",  `${dash} ${gap}`);
      el.setAttribute("stroke-dashoffset", -prevOffset);
    }
    setSegment(pharmaEl,  pctPharma,  offset);
    offset += pctPharma;
    setSegment(generalEl, pctGeneral, offset);
    offset += pctGeneral;
    setSegment(adminEl,   pctAdmin,   offset);
  }

  function renderTrendChart(trendData) {
    const container = document.getElementById("registrationTrendChart");
    if (!container) return;
    container.innerHTML = "";

    if (!trendData || trendData.length === 0) {
      container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--clr-text-muted);font-size:13px;">No trend data available for the last 30 days.</div>`;
      return;
    }

    const W = container.clientWidth || 600;
    const H = 130;
    const pad = { top: 10, right: 20, bottom: 28, left: 32 };
    const maxVal = Math.max(...trendData.map(d => d.count), 1);
    const n = trendData.length;

    const xScale = i => pad.left + (i / Math.max(n - 1, 1)) * (W - pad.left - pad.right);
    const yScale = v => pad.top + (1 - v / maxVal) * (H - pad.top - pad.bottom);

    const points = trendData.map((d, i) => `${xScale(i)},${yScale(d.count)}`).join(" ");
    const areaPoints = `${xScale(0)},${H - pad.bottom} ` + points + ` ${xScale(n - 1)},${H - pad.bottom}`;

    // Build x-axis labels (show first, middle, last)
    const labelIdxs = [0, Math.floor(n / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);
    const labels = labelIdxs.map(i => {
      const d = trendData[i];
      const date = new Date(d.date);
      const label = date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
      return `<text x="${xScale(i)}" y="${H - 4}" text-anchor="middle" font-size="10" fill="var(--clr-text-muted)">${label}</text>`;
    }).join("");

    // Build y-axis gridlines
    const gridLines = [0, 0.25, 0.5, 0.75, 1].map(r => {
      const y = yScale(r * maxVal);
      const val = Math.round(r * maxVal);
      return `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="var(--clr-border)" stroke-width="1" />
              <text x="${pad.left - 4}" y="${y + 4}" text-anchor="end" font-size="9" fill="var(--clr-text-muted)">${val}</text>`;
    }).join("");

    // Primary color for line
    const lineColor = "#4f8ef7";
    const fillId = `trendFill${Date.now()}`;

    container.innerHTML = `
      <svg width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs>
          <linearGradient id="${fillId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"  stop-color="${lineColor}" stop-opacity="0.18"/>
            <stop offset="100%" stop-color="${lineColor}" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        ${gridLines}
        <polygon points="${areaPoints}" fill="url(#${fillId})" />
        <polyline points="${points}" fill="none" stroke="${lineColor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        ${trendData.map((d, i) => `<circle cx="${xScale(i)}" cy="${yScale(d.count)}" r="3" fill="${lineColor}">
          <title>${d.date}: ${d.count} user(s)</title>
        </circle>`).join("")}
        ${labels}
      </svg>
    `;
  }

  function getFilteredUsers() {
    let filtered = window.allFetchedUsers;
    
    if (window.currentUsersRoleFilter !== "all") {
      filtered = filtered.filter(u => u.role === window.currentUsersRoleFilter);
    }
    
    if (window.currentUsersSearchQuery) {
      const q = window.currentUsersSearchQuery.toLowerCase();
      filtered = filtered.filter(u => 
        (u.fullName && u.fullName.toLowerCase().includes(q)) || 
        (u.email && u.email.toLowerCase().includes(q))
      );
    }
    return filtered;
  }

  function renderUsersTable() {
    const tbody = document.getElementById("recentUsersTableBody");
    if (!tbody) return;
    
    const filtered = getFilteredUsers();

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--clr-text-muted);padding:20px;">No users found matching filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = "";
    filtered.forEach(user => {
      const tr = document.createElement("tr");
      tr.style.cursor = "pointer";
      const dateStr = new Date(user.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
      
      let roleBadge = "";
      if (user.role === "admin") roleBadge = `<span class="reg-status-badge reg-status-badge--active">Admin</span>`;
      else if (user.role === "pharma") roleBadge = `<span class="reg-status-badge reg-status-badge--pending">Pharma</span>`;
      else roleBadge = `<span class="reg-status-badge reg-status-badge--draft">General</span>`;

      tr.innerHTML = `
        <td style="font-weight: 600;">
          <div style="display:flex; align-items:center; gap:12px;">
            <div style="width:32px; height:32px; border-radius:50%; background:#e2e8f0; display:flex; align-items:center; justify-content:center; overflow:hidden; font-size:14px; color:#64748b;">
              ${user.profileImage ? `<img src="${user.profileImage}" style="width:100%;height:100%;object-fit:cover;" />` : (user.fullName || "U")[0].toUpperCase()}
            </div>
            ${user.fullName}
          </div>
        </td>
        <td style="color:var(--clr-text-muted);">${user.email}</td>
        <td>${roleBadge}</td>
        <td>${dateStr}</td>
      `;
      tr.addEventListener("click", () => openProfilePreview(user));
      tbody.appendChild(tr);
    });
  }

  const usersSearchInput = document.getElementById("usersSearchInput");
  if (usersSearchInput) {
    usersSearchInput.addEventListener("input", (e) => {
      window.currentUsersSearchQuery = e.target.value.trim();
      renderUsersTable();
    });
  }

  const usersRoleFilters = document.getElementById("usersRoleFilters");
  if (usersRoleFilters) {
    usersRoleFilters.addEventListener("click", (e) => {
      if (e.target.tagName.toLowerCase() === "button") {
        Array.from(usersRoleFilters.children).forEach(btn => btn.classList.remove("users-pill--active"));
        e.target.classList.add("users-pill--active");
        window.currentUsersRoleFilter = e.target.getAttribute("data-role");
        renderUsersTable();
      }
    });
  }

  const btnExportUsersCsv = document.getElementById("btnExportUsersCsv");
  if (btnExportUsersCsv) {
    btnExportUsersCsv.addEventListener("click", () => {
      const filtered = getFilteredUsers();
      if (filtered.length === 0) {
        showFeedback("error", "No users to export.");
        return;
      }
      let csv = "Full Name,Email,Role,Joined Date\n";
      filtered.forEach(u => {
        const dateStr = new Date(u.createdAt).toLocaleDateString("en-IN");
        csv += `"${u.fullName || ""}","${u.email || ""}","${u.role || ""}","${dateStr}"\n`;
      });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "orphacare-users.csv";
      link.click();
    });
  }

  // Profile Preview Modal
  const userProfilePreviewModal = document.getElementById("userProfilePreviewModal");
  const btnCloseUserProfileModal = document.getElementById("btnCloseUserProfileModal");
  if (btnCloseUserProfileModal) {
    btnCloseUserProfileModal.addEventListener("click", () => {
      if (userProfilePreviewModal) userProfilePreviewModal.style.display = "none";
    });
  }

  function openProfilePreview(user) {
    if (!userProfilePreviewModal) return;
    
    const avatar = document.getElementById("previewUserAvatar");
    const fullName = document.getElementById("previewUserFullName");
    const email = document.getElementById("previewUserEmail");
    const roleBadge = document.getElementById("previewUserRoleBadge");
    const joinedDate = document.getElementById("previewUserJoinedDate");

    if (avatar) {
      if (user.profileImage) {
        avatar.innerHTML = `<img src="${user.profileImage}" style="width:100%;height:100%;object-fit:cover;" />`;
      } else {
        avatar.innerHTML = (user.fullName || "U")[0].toUpperCase();
      }
    }
    if (fullName) fullName.textContent = user.fullName;
    if (email) email.textContent = user.email;
    
    if (roleBadge) {
      if (user.role === "admin") roleBadge.innerHTML = `<span class="reg-status-badge reg-status-badge--active">Admin</span>`;
      else if (user.role === "pharma") roleBadge.innerHTML = `<span class="reg-status-badge reg-status-badge--pending">Pharma</span>`;
      else roleBadge.innerHTML = `<span class="reg-status-badge reg-status-badge--draft">General</span>`;
    }
    
    if (joinedDate) {
      joinedDate.textContent = new Date(user.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    }

    userProfilePreviewModal.style.display = "flex";
  }

  // ── SETTINGS LOGIC ──────────────────────────────────────────────────────────
  const settingsAvatarInput = document.getElementById("settingsAvatarInput");
  const settingsAvatarPreview = document.getElementById("settingsAvatarPreview");
  const settingsAvatarInitials = document.getElementById("settingsAvatarInitials");
  const settingsFullName = document.getElementById("settingsFullName");
  const settingsEmail = document.getElementById("settingsEmail");
  const settingsRoleBadge = document.getElementById("settingsRoleBadge");
  const profileSettingsForm = document.getElementById("profileSettingsForm");
  
  const passwordSettingsForm = document.getElementById("passwordSettingsForm");
  const settingsCurrentPassword = document.getElementById("settingsCurrentPassword");
  const settingsNewPassword = document.getElementById("settingsNewPassword");
  const settingsConfirmPassword = document.getElementById("settingsConfirmPassword");

  window.fetchUserProfile = async function() {
    try {
      const token = window.safeStorage.getItem("token") || "";
      const res = await fetch("/api/users/profile", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || "Failed to fetch profile.");

      const user = json.data;
      if (settingsFullName) settingsFullName.value = user.fullName;
      if (settingsEmail) settingsEmail.value = user.email;

      if (settingsRoleBadge) {
        if (user.role === "admin") {
          settingsRoleBadge.textContent = "Admin";
          settingsRoleBadge.style.backgroundColor = "#d1fae5";
          settingsRoleBadge.style.color = "#065f46";
        } else if (user.role === "pharma") {
          settingsRoleBadge.textContent = "Pharma Professional";
          settingsRoleBadge.style.backgroundColor = "#ede9fe";
          settingsRoleBadge.style.color = "#5b21b6";
        } else {
          settingsRoleBadge.textContent = "General User";
          settingsRoleBadge.style.backgroundColor = "#dbeafe";
          settingsRoleBadge.style.color = "#1e40af";
        }
      }

      updateSettingsAvatarUI(user.profileImage, user.fullName);
    } catch (err) {
      showFeedback("error", err.message);
    }
  };

  function updateSettingsAvatarUI(imageUrl, fullName) {
    if (imageUrl) {
      if (settingsAvatarPreview) {
        settingsAvatarPreview.src = imageUrl;
        settingsAvatarPreview.style.display = "block";
      }
      if (settingsAvatarInitials) settingsAvatarInitials.style.display = "none";
    } else {
      if (settingsAvatarPreview) settingsAvatarPreview.style.display = "none";
      if (settingsAvatarInitials) {
        settingsAvatarInitials.textContent = (fullName || "U")[0].toUpperCase();
        settingsAvatarInitials.style.display = "block";
      }
    }
    
    // Also update navbar avatar
    const navAvatar = document.getElementById("navbarAvatarEl");
    if (navAvatar) {
      if (imageUrl) {
        navAvatar.innerHTML = `<img src="${imageUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" />`;
      } else {
        const initial = (fullName || "U")[0].toUpperCase();
        navAvatar.innerHTML = `<span style="font-size:15px;font-weight:700;color:var(--clr-primary);">${initial}</span>`;
      }
    }
    // Sync navbar name
    const navName = document.querySelector(".top-navbar__name");
    if (navName && fullName) navName.textContent = fullName;
  }

  if (settingsAvatarInput) {
    settingsAvatarInput.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (file) {
        const url = URL.createObjectURL(file);
        if (settingsAvatarPreview) {
          settingsAvatarPreview.src = url;
          settingsAvatarPreview.style.display = "block";
        }
        if (settingsAvatarInitials) settingsAvatarInitials.style.display = "none";
      }
    });
  }

  if (profileSettingsForm) {
    profileSettingsForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btnSaveProfile = document.getElementById("btnSaveProfile");
      const saveProfileLabel = document.getElementById("saveProfileLabel");
      const saveProfileSpinner = document.getElementById("saveProfileSpinner");

      if (btnSaveProfile) btnSaveProfile.disabled = true;
      if (saveProfileLabel) saveProfileLabel.textContent = "Saving...";
      if (saveProfileSpinner) saveProfileSpinner.hidden = false;

      const fd = new FormData();
      fd.append("fullName", settingsFullName.value);
      if (settingsAvatarInput.files[0]) {
        fd.append("image", settingsAvatarInput.files[0]);
      }

      try {
        const token = window.safeStorage.getItem("orpha_token") || "";
        const res = await fetch("/api/users/profile", {
          method: "PUT",
          headers: { "Authorization": `Bearer ${token}` },
          body: fd
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message);

        // Update token so new fullName is preserved across reloads
        window.safeStorage.setItem("orpha_token", json.token);
        
        // Update window.currentUser
        if (window.currentUser) {
          window.currentUser.fullName = json.data.fullName;
          window.currentUser.profileImage = json.data.profileImage;
        }

        updateSettingsAvatarUI(json.data.profileImage, json.data.fullName);
        showFeedback("success", "Profile updated successfully.");
      } catch (err) {
        showFeedback("error", err.message);
      } finally {
        if (btnSaveProfile) btnSaveProfile.disabled = false;
        if (saveProfileLabel) saveProfileLabel.textContent = "Save Changes";
        if (saveProfileSpinner) saveProfileSpinner.hidden = true;
      }
    });
  }

  if (passwordSettingsForm) {
    passwordSettingsForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      
      const currentPassword = settingsCurrentPassword.value;
      const newPassword = settingsNewPassword.value;
      const confirmPassword = settingsConfirmPassword.value;

      if (newPassword !== confirmPassword) {
        return showFeedback("error", "New passwords do not match.");
      }
      if (newPassword.length < 8) {
        return showFeedback("error", "New password must be at least 8 characters.");
      }

      const btnUpdatePassword = document.getElementById("btnUpdatePassword");
      const updatePasswordLabel = document.getElementById("updatePasswordLabel");
      const updatePasswordSpinner = document.getElementById("updatePasswordSpinner");

      if (btnUpdatePassword) btnUpdatePassword.disabled = true;
      if (updatePasswordLabel) updatePasswordLabel.textContent = "Updating...";
      if (updatePasswordSpinner) updatePasswordSpinner.hidden = false;

      try {
        const token = window.safeStorage.getItem("orpha_token") || "";
        const res = await fetch("/api/auth/change-password", {
          method: "PUT",
          headers: { 
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ currentPassword, newPassword, confirmPassword })
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message);

          showFeedback("success", "Password updated successfully.");
        passwordSettingsForm.reset();
      } catch (err) {
        showFeedback("error", err.message);
      } finally {
        if (btnUpdatePassword) btnUpdatePassword.disabled = false;
        if (updatePasswordLabel) updatePasswordLabel.textContent = "Update Password";
        if (updatePasswordSpinner) updatePasswordSpinner.hidden = true;
      }
    });
  }

  /* ══════════════════════════════════════════════════════════════════════════
     NON-ADMIN VIEW ROUTING
     Exposed on window so auth.js can call it after role is set.
     ══════════════════════════════════════════════════════════════════════════ */
  const NA_VIEW_MAP = {
    "home":       "view-nonadmin-home",
    "diseases":   "view-list",
    "guidance":   "view-guidance",
    "regulatory": "view-regulatory",
    "about":      "view-about",
    "settings":   "view-settings",
  };

  window.switchNonAdminView = function (naView) {
    const role = document.body.getAttribute("data-role");
    if (role === "admin") return; // safety guard

    // 1. Set currentUserRole to the logged-in user's actual role ALWAYS
    const userRole = (window.currentUser && window.currentUser.role) ||
                     window.safeStorage.getItem("userRole") || "general";
    currentUserRole = userRole;

    // 2. Hide all view divs inside #main
    const main = document.getElementById("main");
    if (main) {
      Array.from(main.children).forEach(child => {
        if (child.id && child.id.startsWith("view-")) {
          child.hidden = true;
        }
      });
    }

    // 3. Show target view
    const targetId = NA_VIEW_MAP[naView] || "view-nonadmin-home";
    const targetEl = document.getElementById(targetId);
    if (targetEl) targetEl.hidden = false;

    // 4. Sync active tab in nonAdminTopNav and sidebar
    document.querySelectorAll("#nonAdminTopNav .na-tab").forEach(tab => {
      tab.classList.toggle("na-tab--active", tab.dataset.naView === naView);
    });
    document.querySelectorAll("#naUserSidebar .nas__link").forEach(link => {
      link.classList.toggle("nas__link--active", link.dataset.naView === naView);
    });

    // 5. Trigger data fetch for the activated view
    if (naView === "diseases") {
      currentListPage = 1;
      fetchDiseaseList(); // fetches ALL then applyFilters() filters by currentUserRole
    } else if (naView === "guidance") {
      // fetchGuidanceStaticData is the real function in app.js
      if (typeof fetchGuidanceStaticData === "function") fetchGuidanceStaticData();
      if (typeof fetchGuidanceData === "function") fetchGuidanceData();
      if (typeof initSymptomChecker === "function") initSymptomChecker();
      // Re-evaluate admin upload button visibility with hydrated role
      if (typeof updateSymptomAdminControls === "function") updateSymptomAdminControls();
    } else if (naView === "regulatory") {
      // initRegulatoryView is the real function in app.js
      if (typeof initRegulatoryView === "function") initRegulatoryView();
    } else if (naView === "about") {
      if (typeof window.fetchAboutContent === "function") window.fetchAboutContent();
      if (typeof window.fetchAboutDocuments === "function") window.fetchAboutDocuments();
    } else if (naView === "settings") {
      if (typeof window.fetchUserProfile === "function") window.fetchUserProfile();
    }
  };

  /* ── Delegated click handler for non-admin nav tabs + home cards ─────────── */
  document.addEventListener("click", function (e) {
    const trigger = e.target.closest("[data-na-view]");
    if (!trigger) return;
    const role = document.body.getAttribute("data-role");
    if (role === "admin") return;
    e.preventDefault();
    window.switchNonAdminView(trigger.dataset.naView);
  });

})();
