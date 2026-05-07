const mongoose = require("mongoose");

const RegulatoryFlowchartSchema = new mongoose.Schema({
  imageUrl:  { type: String, default: "" },
  updatedBy: { type: String, default: "Admin" },
  updatedAt: { type: Date,   default: Date.now },
});

module.exports = mongoose.model("RegulatoryFlowchart", RegulatoryFlowchartSchema);
