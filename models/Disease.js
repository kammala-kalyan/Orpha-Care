const mongoose = require("mongoose");

// ── Constants ─────────────────────────────────────────────────────────────────
const HTML_SIZE_THRESHOLD = 500 * 1024; // 500 KB

// ── Disease schema ────────────────────────────────────────────────────────────
const DiseaseSchema = new mongoose.Schema({
  // Core identity
  disease: {
    type:    String,
    index:   true,
    default: "Unknown",
  },

  // Slug: unique, lowercase-hyphenated identifier derived from disease name.
  // Fix 1 & 2: slug is the upsert key — eliminates race conditions caused
  // by text-variation in the disease field (e.g. "Cystic fibrosis" vs
  // "Cystic Fibrosis"). sparse: true allows documents without a slug during
  // migration without violating the unique constraint.
  slug: {
    type:   String,
    unique: true,
    sparse: true,
    index:  true,
    default: "",
  },

  // Document categories
  categories: { type: [String], default: [] },

  // Drug approval stages (e.g. "Preclinical", "Clinical Trials", etc.)
  stages: { type: [String], default: [] },

  // Target audience for role-based filtering
  targetAudience: {
    type: String,
    enum: ["pharma", "general"],
    default: "general"
  },

  // Uploaded thumbnail path, e.g. "/uploads/images/filename.png"
  image: { type: String, default: "" },

  // Human-readable description (first paragraph after title)
  description: { type: String, default: "" },

  // Layer 1 — known medical sections (symptoms, treatment, causes, diagnosis)
  known: { type: mongoose.Schema.Types.Mixed, default: {} },

  // Layer 2 — dynamically discovered sections
  otherSections: { type: mongoose.Schema.Types.Mixed, default: {} },

  // Layer 3 — full document text (fallback / search surface)
  rawText: { type: String, default: "" },

  // Full converted HTML.
  // Fix 4: if the converted HTML exceeds HTML_SIZE_THRESHOLD the field still
  // stores the full content but isLargeDocument is flagged true so callers
  // can decide whether to stream or paginate rather than load it all at once.
  html:             { type: String,  default: "" },
  isLargeDocument:  { type: Boolean, default: false },

  // AST: validated Abstract Syntax Tree produced by lib/docxAst.js.
  // Null for legacy records — API layer falls back to on-the-fly buildAst(html).
  ast: { type: mongoose.Schema.Types.Mixed, default: null },

  // Relative paths to extracted images, e.g. ["/uploads/images/123_1_abc.png"]
  images: { type: [String], default: [] },

  // Original upload metadata
  sourceFileName: { type: String, default: "" },
  size:           { type: Number, default: 0 },  // bytes

  // Timestamps
  createdAt: { type: Date, default: Date.now },
});

// ── Text index on disease + rawText for scalable full-text search ─────────────
// Fix 3: $text queries are O(log n) vs $regex O(n).
// rawText is included so body content is searchable too.
DiseaseSchema.index({ disease: "text", rawText: "text" });

// ── Slug generator (Fix 1 & 2) ────────────────────────────────────────────────
// Exported so server.js can call it directly (pre-hooks fire asynchronously
// and cannot be relied upon for the upsert filter key).
function buildSlug(name) {
  return (name || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")   // strip special chars
    .trim()
    .replace(/\s+/g, "-")           // spaces → hyphens
    .replace(/-+/g, "-")            // collapse multiple hyphens
    .replace(/^-|-$/g, "");         // trim leading/trailing hyphens
}

// ── Pre-hooks: keep slug in sync on every write path ─────────────────────────
DiseaseSchema.pre("findOneAndUpdate", function () {
  const update = this.getUpdate();
  if (update && update.$set && update.$set.disease) {
    update.$set.slug = buildSlug(update.$set.disease);
  }
});

DiseaseSchema.pre("save", function (next) {
  if (this.disease) this.slug = buildSlug(this.disease);
  next();
});

// ── Exports ───────────────────────────────────────────────────────────────────
const Disease = mongoose.model("Disease", DiseaseSchema);
module.exports = Disease;
module.exports.buildSlug       = buildSlug;
module.exports.HTML_SIZE_THRESHOLD = HTML_SIZE_THRESHOLD;
