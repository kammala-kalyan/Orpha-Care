const mongoose = require("mongoose");

const RegulatoryDocSchema = new mongoose.Schema({
  title:       { type: String, required: true, trim: true },
  category:    { type: String, required: true, trim: true },
  status:      { type: String, enum: ["Active", "Pending", "Expired"], required: true },
  description: { type: String, default: "" },
  fileUrl:     { type: String, default: "" },
  fileType:    { type: String, default: "" },  // "pdf" | "docx"
  parsedHtml:  { type: String, default: "" },
  uploadedBy:  { type: String, default: "Admin" },
  uploadedAt:  { type: Date,   default: Date.now },
});

module.exports = mongoose.model("RegulatoryDoc", RegulatoryDocSchema);
