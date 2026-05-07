const mongoose = require("mongoose");

const AboutDocumentSchema = new mongoose.Schema({
  title:       { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  fileUrl:     { type: String, default: "" },
  fileType:    { type: String, default: "" },  // "pdf" | "docx"
  parsedHtml:  { type: String, default: "" },
  ast:         { type: mongoose.Schema.Types.Mixed, default: null },
  uploadedBy:  { type: String, default: "Admin" },
  uploadedAt:  { type: Date,   default: Date.now },
  size:        { type: Number, default: 0 },
});

module.exports = mongoose.model("AboutDocument", AboutDocumentSchema);
