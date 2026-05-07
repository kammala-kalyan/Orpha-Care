const mongoose = require('mongoose');

const guidanceSchema = new mongoose.Schema({
  diseaseName: {
    type: String,
    required: true,
    trim: true
  },
  category: {
    type: String,
    required: true,
    trim: true,
    index: true
  },
  symptoms: {
    type: [String],
    index: true
  },
  description: {
    type: String,
    trim: true
  },
  diseaseRef: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Disease'
  }
}, { timestamps: true });

module.exports = mongoose.model('Guidance', guidanceSchema);
