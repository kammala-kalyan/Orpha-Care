const mongoose = require("mongoose");

const AboutContentSchema = new mongoose.Schema({
  title:       { type: String, default: "" },
  subtitle:    { type: String, default: "" },
  description: { type: String, default: "" },
  mission:     { type: String, default: "" },
  vision:      { type: String, default: "" },
  imageUrl:    { type: String, default: "" },
  updatedBy:   { type: String, default: "Admin" },
  updatedAt:   { type: Date,   default: Date.now },
});

module.exports = mongoose.model("AboutContent", AboutContentSchema);
