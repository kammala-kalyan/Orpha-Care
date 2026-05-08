// ── config/cloudinary.js ──────────────────────────────────────────────────────
// Centralised Cloudinary v2 initialisation + reusable multer storage engine.
//
// Usage in server.js:
//   const { cloudinary, imageStorage } = require("./config/cloudinary");
//   const uploadImageOnly = multer({ storage: imageStorage });
//
// Requirements:
//   CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET  in .env

const cloudinary       = require("cloudinary").v2;
const { CloudinaryStorage } = require("multer-storage-cloudinary");

// ── Initialise Cloudinary ─────────────────────────────────────────────────────
cloudinary.config({
  cloud_name : process.env.CLOUDINARY_CLOUD_NAME,
  api_key    : process.env.CLOUDINARY_API_KEY,
  api_secret : process.env.CLOUDINARY_API_SECRET,
  secure     : true,
});

// ── Reusable CloudinaryStorage for multer ─────────────────────────────────────
// All image uploads are placed in the "orphacare" folder.
// Cloudinary automatically converts format and optimises quality.
const imageStorage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder          : "orphacare",
    allowed_formats : ["jpg", "jpeg", "png", "webp"],
    transformation  : [{ fetch_format: "auto", quality: "auto" }],
  },
});

module.exports = { cloudinary, imageStorage };
