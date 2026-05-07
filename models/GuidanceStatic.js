const mongoose = require("mongoose");

const guidanceStaticSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, required: true },
  icon: { type: String, default: "" },
  image: { type: String, default: "" },
  order: { type: Number, default: 0 },
  htmlContent: { type: String, default: "" },
  structuredContent: { type: mongoose.Schema.Types.Mixed, default: [] },
  hasDocument: { type: Boolean, default: false },
  // AST: validated Abstract Syntax Tree produced by lib/docxAst.js.
  // Null for legacy records — /content endpoint falls back to on-the-fly buildAst().
  ast: { type: mongoose.Schema.Types.Mixed, default: null }
}, {
  timestamps: true
});

module.exports = mongoose.model("GuidanceStatic", guidanceStaticSchema);
