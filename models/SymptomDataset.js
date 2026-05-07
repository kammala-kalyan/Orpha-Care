const mongoose = require("mongoose");

const symptomDatasetSchema = new mongoose.Schema({
  disease: { type: String, required: true },
  category: { type: String, required: true },
  symptoms: { type: [String], default: [] }
}, {
  timestamps: true
});

module.exports = mongoose.model("SymptomDataset", symptomDatasetSchema);
