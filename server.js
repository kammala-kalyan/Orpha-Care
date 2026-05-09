require("dotenv").config();

const express  = require("express");
const multer   = require("multer");
const path     = require("path");
const fs       = require("fs");
const cors     = require("cors");
const mammoth  = require("mammoth");
const cheerio  = require("cheerio");
const mongoose = require("mongoose");
const bcrypt   = require("bcryptjs");
const jwt      = require("jsonwebtoken");

const xlsx     = require("xlsx");
const { GoogleGenerativeAI } = require("@google/generative-ai");


// ── Cloudinary ─────────────────────────────────────────────────────────────────
const { cloudinary, imageStorage } = require("./config/cloudinary");
const connectDB            = require("./db");
const Disease              = require("./models/Disease");
const Guidance             = require("./models/Guidance");
const GuidanceStatic       = require("./models/GuidanceStatic");
const SymptomDataset       = require("./models/SymptomDataset");
const RegulatoryDoc        = require("./models/RegulatoryDoc");
const RegulatoryFlowchart  = require("./models/RegulatoryFlowchart");
const AboutContent         = require("./models/AboutContent");
const AboutDocument        = require("./models/AboutDocument");
const User                 = require("./models/User");
const { buildSlug,
        HTML_SIZE_THRESHOLD } = require("./models/Disease");

const { buildAst, AstValidationError } = require("./lib/docxAst");
const authRouter = require("./routes/auth");

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Constants ─────────────────────────────────────────────────────────────────
const MAX_FILE_SIZE        = 20 * 1024 * 1024; // 20 MB
const ALLOWED_EXT          = ".docx";
const PROCESSING_TIMEOUT_MS = 20_000;          // 20 seconds

// ZIP/DOCX magic bytes (PK\x03\x04)
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

// ── Ensure upload directories exist ───────────────────────────────────────────
const uploadsDir = path.join(__dirname, "uploads");
const imagesDir  = path.join(uploadsDir, "images");
fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(imagesDir,  { recursive: true });

// ── Middleware ─────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads/images", express.static(imagesDir));
app.use("/uploads",        express.static(uploadsDir));

// ── Auth Routes ───────────────────────────────────────────────────────────────
app.use("/api/auth", authRouter);

// ── Helpers ───────────────────────────────────────────────────────────────────
function verifyDocxIntegrity(filePath) {
  let fd;
  try {
    const header = Buffer.alloc(4);
    fd = fs.openSync(filePath, "r");
    const bytesRead = fs.readSync(fd, header, 0, 4, 0);
    if (bytesRead < 4) return false;
    return header.equals(ZIP_MAGIC);
  } catch (_) {
    return false;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) {}
  }
}

function formatBytes(bytes) {
  if (bytes < 1024)          return bytes + " B";
  if (bytes < 1024 * 1024)   return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function errorRes(res, status, message) {
  return res.status(status).json({ error: true, message });
}

// ── Multer: field-based file validation ────────────────────────────────────────
//
// SUPPORTED UPLOAD FIELDS — add new types here, never in route handlers:
//
//   fieldname │ route                               │ accepted types
//  ───────────┼─────────────────────────────────────┼────────────────────────────
//   "image"   │ POST/PATCH /api/guidance-static      │ image/* (JPEG, PNG, WebP…)
//   "file"    │ POST /api/symptoms/upload            │ .xlsx (Excel spreadsheets)
//   "docx"    │ POST /api/upload, /api/guidance/:id  │ .docx (Word documents)
//  ───────────┴─────────────────────────────────────┴────────────────────────────
//
// Note: destination is also field-aware — images go to /uploads/images, rest to /uploads.

function validateImageField(file, cb) {
  if (file.mimetype.startsWith("image/")) return cb(null, true);
  const e = new Error("Only image files (JPEG, PNG, WebP, etc.) are allowed.");
  e.code = "INVALID_IMAGE_TYPE";
  cb(e);
}

function validateExcelField(file, cb) {
  const ext      = path.extname(file.originalname).toLowerCase();
  const validExt = ext === ".xlsx";
  // Log exact MIME so we can diagnose browser-specific issues
  console.log(`[MULTER fileFilter] field=${file.fieldname} ext=${ext} mime=${file.mimetype}`);
  // Browsers and OS file managers send varying MIME types for .xlsx:
  //   Chrome/Edge (Win):  application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
  //   Some OS configs:    application/octet-stream
  //   Older Windows:      application/vnd.ms-excel
  //   LibreOffice/Linux:  application/zip (xlsx is a zip)
  const validMime = file.mimetype.includes("spreadsheetml") ||
                    file.mimetype.includes("ms-excel") ||
                    file.mimetype === "application/octet-stream" ||
                    file.mimetype === "application/zip";
  if (validExt && validMime) return cb(null, true);
  const e = new Error(`Only .xlsx Excel files are allowed. Received MIME: ${file.mimetype}`);
  e.code = "INVALID_FILE_TYPE";
  cb(e);
}

function validateDocxField(file, cb) {
  const ext      = path.extname(file.originalname).toLowerCase();
  const validExt = ext === ALLOWED_EXT;           // ".docx"
  const validMime = file.mimetype.includes("wordprocessingml");
  if (validExt && validMime) return cb(null, true);
  const e = new Error("Only .docx Word documents are allowed.");
  e.code = "INVALID_FILE_TYPE";
  cb(e);
}

// ── Disk storage: DOCX / Excel only (PDFs stay local too) ────────────────────
const docxDiskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, "uploads"),
  filename: (_req, file, cb) => {
    const unique = Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    cb(null, unique + path.extname(file.originalname));
  },
});

// upload — handles DOCX + Excel fields (disk). "image" field filtered out here.
const upload = multer({
  storage: docxDiskStorage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    switch (file.fieldname) {
      case "file":   return validateExcelField(file, cb);
      case "image":  return validateImageField(file, cb);
      default:       return validateDocxField(file, cb);
    }
  },
});

// uploadImageOnly — handles ALL image fields via Cloudinary
const uploadImageOnly = multer({
  storage: imageStorage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => validateImageField(file, cb),
});

// ── Helper: stream a Buffer to Cloudinary (used by mammoth inline images) ─────
function uploadBufferToCloudinary(buffer, contentType) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "orphacare", resource_type: "image", fetch_format: "auto", quality: "auto" },
      (err, result) => (err ? reject(err) : resolve(result))
    );
    stream.end(buffer);
  });
}

// ── Helper: safe Cloudinary delete (only for http URLs, skips local paths) ────
function safeDeleteCloudinaryImage(imageUrl) {
  if (!imageUrl || !imageUrl.startsWith("http")) return; // local path — skip
  try {
    // Extract public_id from URL: ...orphacare/<id>.<ext>
    const match = imageUrl.match(/orphacare\/([^.]+)/);
    if (match) {
      cloudinary.uploader.destroy(`orphacare/${match[1]}`, { resource_type: "image" })
        .catch(e => console.warn("[Cloudinary] destroy warning:", e.message));
    }
  } catch (e) {
    console.warn("[Cloudinary] destroy error:", e.message);
  }
}

// ── extractStructuredData ─────────────────────────────────────────────────────
function extractStructuredData(html) {
  const EMPTY = () => ({ disease: "Unknown", description: "", known: {}, otherSections: {}, rawText: "" });
  try {
    const $ = cheerio.load(html);
    const normalize = (t) => (t || "").toLowerCase().replace(/[^a-z\s]/g, "").replace(/\s+/g, " ").trim();
    const SECTION_MAP = {
      symptoms:  ["symptoms", "signs", "clinical features", "clinical presentation"],
      treatment: ["treatment", "management", "therapy", "therapeutics"],
      causes:    ["causes", "etiology", "aetiology", "pathogenesis", "risk factors"],
      diagnosis: ["diagnosis", "diagnostic", "tests", "investigations", "workup"],
    };
    const NORMALIZED_MAP = Object.fromEntries(
      Object.entries(SECTION_MAP).map(([k, a]) => [k, a.map(normalize)])
    );
    function matchKnown(h) {
      const n = normalize(h);
      for (const [key, aliases] of Object.entries(NORMALIZED_MAP)) {
        if (aliases.some((a) => n.includes(a))) return key;
      }
      return null;
    }
    const cleanArray = (arr) =>
      [...new Set(arr.map((s) => (s || "").replace(/\s+/g, " ").trim()).filter(Boolean))];
    const disease =
      $("h1").first().text().trim() ||
      $("h2").first().text().trim() ||
      $("p strong").first().text().trim() ||
      "Unknown";
    function collectItems($heading) {
      const items = [];
      $heading.nextUntil("h1, h2, h3, h4").each(function () {
        const el = $(this);
        if (el.is("ul, ol")) {
          el.find("li").each(function () { const t = $(this).text().trim(); if (t) items.push(t); });
        } else if (el.is("p")) {
          const t = el.text().trim(); if (t) items.push(t);
        }
      });
      return items;
    }
    const known = {}, otherSections = {};
    let description = "", titleDone = false;
    $("h1, h2, h3, h4").each(function () {
      const $h = $(this), rawHead = $h.text().trim();
      if (!rawHead) return;
      if (!titleDone) {
        titleDone = true;
        const first = collectItems($h);
        if (first.length) description = first[0];
        return;
      }
      const items = cleanArray(collectItems($h));
      if (!items.length) return;
      const key = matchKnown(rawHead);
      if (key) known[key] = cleanArray([...(known[key] || []), ...items]);
      else     otherSections[rawHead] = cleanArray([...(otherSections[rawHead] || []), ...items]);
    });
    if (!description) description = $("p").first().text().trim();
    const rawText = $.text().replace(/\s+/g, " ").trim();
    [known, otherSections].forEach((obj) => {
      Object.keys(obj).forEach((k) => { if (!obj[k]?.length) delete obj[k]; });
    });
    return { disease, description, known, otherSections, rawText };
  } catch (e) {
    console.error("[extractStructuredData] Parse error:", e.message);
    return EMPTY();
  }
}

// ── parseGenericSections (for GuidanceStatic) ─────────────────────────────────
function parseGenericSections(html) {
  try {
    const $ = cheerio.load(html);
    const sections = [];
    
    $("h1, h2, h3, h4").each(function () {
      const $h = $(this);
      const heading = $h.text().trim();
      if (!heading) return;
      
      const content = [];
      $h.nextUntil("h1, h2, h3, h4").each(function () {
        const el = $(this);
        // Only extract textual content for generic sections
        if (el.is("ul, ol")) {
          el.find("li").each(function () { 
            const t = $(this).text().trim(); 
            if (t) content.push(`• ${t}`); 
          });
        } else if (el.is("p")) {
          const t = el.text().trim(); 
          if (t) content.push(t);
        }
      });
      
      if (content.length > 0) {
        sections.push({ heading, content: content.join("\n\n") });
      }
    });
    
    return sections;
  } catch (e) {
    console.error("[parseGenericSections] Parse error:", e.message);
    return [];
  }
}

// ── POST /upload ───────────────────────────────────────────────────────────────
app.post("/upload", checkAdmin, (req, res) => {
  console.log("UPLOAD HIT");
  // Step 1: handle DOCX and image on disk
  upload.fields([
    { name: "docx", maxCount: 1 },
    { name: "image", maxCount: 1 }
  ])(req, res, async (multerErr) => {
      const reqId = Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      console.log(`[${reqId}] UPLOAD HIT`);

      // ── Timeout guard ────────────────────────────────────────────────────────
      let timedOut = false;
      const timeoutTimer = setTimeout(() => {
        timedOut = true;
        console.error(`[${reqId}] Processing timeout after ${PROCESSING_TIMEOUT_MS}ms`);
        if (!res.headersSent) errorRes(res, 504, "Processing timeout. Please try a smaller or simpler file.");
      }, PROCESSING_TIMEOUT_MS);

      function notTimedOut() {
        if (timedOut) { clearTimeout(timeoutTimer); return false; }
        return true;
      }

      try {
        // 1. Multer errors
        if (multerErr) {
          clearTimeout(timeoutTimer);
          if (multerErr.code === "INVALID_FILE_TYPE")  return errorRes(res, 400, "Invalid file type. Only .docx files are allowed.");
          if (multerErr.code === "INVALID_IMAGE_TYPE") return errorRes(res, 400, "Invalid image file uploaded.");
          if (multerErr.code === "LIMIT_FILE_SIZE")    return errorRes(res, 413, "File size exceeds limits.");
          console.error(`[${reqId}] Multer error:`, multerErr.message);
          return errorRes(res, 500, "Server error during upload.");
        }

        // 2. Extract & log files
        const docxFile  = req.files?.docx?.[0];
        const imageFile = req.files?.image?.[0];

        console.log(`[${reqId}] FILES:`, req.files);
        console.log(`[${reqId}] BODY:`,  req.body);
        console.log(`[${reqId}] DOCX:`,  docxFile  ? docxFile.originalname  : "undefined");
        console.log(`[${reqId}] IMAGE:`, imageFile ? imageFile.originalname : "undefined");

        if (!docxFile) {
          clearTimeout(timeoutTimer);
          return errorRes(res, 400, "No file uploaded.");
        }

      // 3. Parse & validate body
      const title = (req.body?.title || "").trim();
      const targetAudienceInput = req.body?.targetAudience;
      let parsedCategories = [], stages = [];

        try {
          parsedCategories = JSON.parse(req.body.categories || "[]");
          stages           = JSON.parse(req.body.stages     || "[]");
        } catch (parseErr) {
          clearTimeout(timeoutTimer);
          fs.unlink(docxFile.path, () => {});
          console.error(`[${reqId}] JSON PARSE ERROR`, parseErr);
          return errorRes(res, 400, "Invalid JSON data");
        }

        if (!title || parsedCategories.length === 0) {
          clearTimeout(timeoutTimer);
          fs.unlink(docxFile.path, () => {});
          return errorRes(res, 400, "Title and at least one Category are required");
        }



        if (!targetAudienceInput || !["pharma", "general"].includes(targetAudienceInput)) {
          clearTimeout(timeoutTimer);
          fs.unlink(docxFile.path, () => {});
          return errorRes(res, 400, "Invalid or missing target audience");
        }
        const safeAudience = targetAudienceInput || "general";

        // 4. Re-verify extension & MIME
        const ext        = path.extname(docxFile.originalname).toLowerCase();
        const isDocxExt  = ext === ALLOWED_EXT;
        const isDocxMime = docxFile.mimetype.includes("wordprocessingml");
        if (!isDocxExt || !isDocxMime) {
          clearTimeout(timeoutTimer);
          fs.unlink(docxFile.path, () => {});
          return errorRes(res, 400, "Invalid file type. Only .docx files are allowed.");
        }

        // 5. Size guard
        if (docxFile.size > MAX_FILE_SIZE) {
          clearTimeout(timeoutTimer);
          fs.unlink(docxFile.path, () => {});
          return errorRes(res, 413, "File size exceeds 20MB.");
        }

        // 6. Paths & timestamps
        const storedPath = docxFile.path;
        const storedName = docxFile.filename;
        const timestamp  = Date.now();
        const uploadTime = new Date(timestamp).toISOString();

        // Cloudinary sets req.file.path to the secure_url
        let imagePath = "";
        if (imageFile) {
          imagePath = imageFile.path;  // Cloudinary secure URL
          console.log(`[${reqId}] IMAGE URL (Cloudinary):`, imagePath);
        }

        // 7. ZIP magic byte check
        const isValid = verifyDocxIntegrity(storedPath);
        if (!isValid) {
          clearTimeout(timeoutTimer);
          try { fs.unlinkSync(storedPath); } catch (_) {}
          return errorRes(res, 400, "Invalid or corrupted DOCX file.");
        }

        console.log(`[${reqId}] File received:`, docxFile.originalname);
        console.log(`[${reqId}] Validation passed`);

        // 8. Convert DOCX → HTML (mammoth inline images → Cloudinary)
        const mammothOptions = {
          convertImage: mammoth.images.imgElement(async function (image) {
            if (!notTimedOut()) throw new Error("Request timed out during image extraction");
            try {
              const imageBuffer = await image.read();
              const result      = await uploadBufferToCloudinary(imageBuffer, image.contentType || "image/png");
              console.log(`[${reqId}] Inline image uploaded to Cloudinary:`, result.secure_url);
              return { src: result.secure_url };
            } catch (imgErr) {
              console.error(`[${reqId}] Cloudinary inline image upload error:`, imgErr.message);
              throw new Error("Failed to upload inline image to Cloudinary");
            }
          }),
        };

        let rawHtml;
        try {
          const result = await mammoth.convertToHtml({ path: storedPath }, mammothOptions);
          if (!notTimedOut()) return;
          rawHtml = result.value;
          if (result.messages?.length) {
            result.messages.forEach((m) => console.warn(`[${reqId}] [mammoth]`, m.message));
          }
          console.log(`[${reqId}] Conversion successful`);
        } catch (convErr) {
          clearTimeout(timeoutTimer);
          console.error(`[${reqId}] Processing error:`, convErr.message);
          return errorRes(res, 500, "DOCX conversion failed: " + convErr.message);
        }

      const html = rawHtml;
      console.log(`[${reqId}] HTML LENGTH:`, html ? html.length : 0);

      // 9. Delete DOCX from disk (non-blocking)
      fs.unlink(storedPath, (e) => {
        if (e) console.error(`[${reqId}] Could not delete DOCX:`, e.message);
        else   console.log(`[${reqId}] Deleted DOCX:`, storedName);
      });

      clearTimeout(timeoutTimer);

      // 10. Extract structured data
      console.log(`[${reqId}] Extracting structured data...`);
      const structuredData = extractStructuredData(html);
      console.log(`[${reqId}] Disease detected: "${structuredData.disease}"`);
      console.log(`[${reqId}] Known sections:`,  Object.keys(structuredData.known));
      console.log(`[${reqId}] Other sections:`,  Object.keys(structuredData.otherSections));

      // 10b. Build AST (single pipeline, shared by all modules)
      let docAst = null;
      try {
        docAst = buildAst(html);
        console.log(`[${reqId}] AST built — sections: ${docAst.children.length}`);
      } catch (astErr) {
        // AST failure is non-fatal; legacy html field remains the fallback
        console.warn(`[${reqId}] AST build warning:`, astErr.message);
      }

      // 11. Persist to MongoDB (fire-and-forget)
      if (mongoose.connection.readyState === 1) {
        (async () => {
          try {
            const slug      = buildSlug(title || structuredData.disease);
            const $img      = cheerio.load(html);
            const newImages = [];
            $img("img").each(function () {
              const src = $img(this).attr("src");
              if (src) newImages.push(src);
            });

            const existing = await Disease.findOne({ slug }).lean();
            if (existing) {
              if (Array.isArray(existing.images)) {
                // Old inline images — skip Cloudinary URLs (already permanent)
                existing.images
                  .filter((img) => !newImages.includes(img) && !img.startsWith("http"))
                  .forEach((relPath) => {
                    fs.unlink(path.join(__dirname, relPath), (e) => {
                      if (e && e.code !== "ENOENT") console.error(`[${reqId}] Image cleanup error:`, e.message);
                    });
                  });
              }
              if (imageFile && existing.image) {
                // Safely remove old thumbnail (Cloudinary or local)
                if (existing.image.startsWith("http")) {
                  safeDeleteCloudinaryImage(existing.image);
                } else {
                  fs.unlink(path.join(__dirname, existing.image), () => {});
                }
              }
            }

            const isLargeDocument = Buffer.byteLength(html, "utf8") > HTML_SIZE_THRESHOLD;
            if (isLargeDocument) console.warn(`[${reqId}] Large document flagged`);

            const docPayload = {
              disease:        title || structuredData.disease,
              categories:     parsedCategories,
              stages,
              targetAudience: safeAudience,
              slug,
              description:    structuredData.description,
              known:          structuredData.known,
              otherSections:  structuredData.otherSections,
              rawText:        structuredData.rawText,
              html,
              ast:            docAst,
              isLargeDocument,
              images:         newImages,
              image:          imagePath,
              sourceFileName: docxFile.originalname,
              size:           docxFile.size,
            };

            await Disease.findOneAndUpdate({ slug }, docPayload, { upsert: true, new: true });
            console.log(`[${reqId}] Persisted to MongoDB: ${slug}`);
          } catch (dbErr) {
            console.error(`[${reqId}] MONGODB PERSISTENCE ERROR:`, dbErr);
          }
        })();
      }

      return res.status(200).json({
        message: "File processed successfully",
        fileName:     storedName,
        originalName: docxFile.originalname,
        size:         formatBytes(docxFile.size),
        timestamp:    uploadTime,
        targetAudience: safeAudience,
        html,
        structuredData,
      });

    } catch (globalErr) {
      clearTimeout(timeoutTimer);
      console.error(`UPLOAD ERROR:`, globalErr);
      return res.status(500).json({ error: true, message: globalErr.message });
    }
    }); // end upload.fields
});


// ── PUT /api/diseases/:slug (Update) ──────────────────────────────────────────
app.put("/api/diseases/:slug", checkAdmin, (req, res) => {
  // Step 1: handle DOCX and image on disk
  upload.fields([
    { name: "docx", maxCount: 1 },
    { name: "image", maxCount: 1 }
  ])(req, res, async (multerErr) => {
      const reqId = Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      console.log(`[${reqId}] UPDATE HIT — slug: ${req.params.slug}`);

      try {
        // 1. Multer errors
        if (multerErr) {
          if (multerErr.code === "INVALID_FILE_TYPE")  return errorRes(res, 400, "Invalid file type. Only .docx files are allowed.");
          if (multerErr.code === "INVALID_IMAGE_TYPE") return errorRes(res, 400, "Invalid image file uploaded.");
          if (multerErr.code === "LIMIT_FILE_SIZE")    return errorRes(res, 413, "File size exceeds limits.");
          console.error(`[${reqId}] Multer error:`, multerErr.message);
          return errorRes(res, 500, "Server error during upload.");
        }

      // 2. Find existing document
      const existing = await Disease.findOne({ slug: req.params.slug });
      if (!existing) return errorRes(res, 404, "Document not found");

      // 3. Parse body fields
      const title = (req.body?.title || "").trim();
      const targetAudienceInput = req.body?.targetAudience;
      const descriptionInput = (req.body?.description || "").trim();
      let parsedCategories = [];

      try {
        parsedCategories = JSON.parse(req.body.categories || "[]");
      } catch (parseErr) {
        console.error(`[${reqId}] JSON PARSE ERROR`, parseErr);
        return errorRes(res, 400, "Invalid JSON data");
      }

      if (!title) return errorRes(res, 400, "Title is required");
      if (parsedCategories.length === 0) return errorRes(res, 400, "At least one Category is required");

      if (targetAudienceInput && !["pharma", "general"].includes(targetAudienceInput)) {
        return errorRes(res, 400, "Invalid target audience");
      }

      // 4. Build update payload — start with metadata fields
      const newSlug = buildSlug(title);
      const updatePayload = {
        disease:        title,
        slug:           newSlug,
        categories:     parsedCategories,
        targetAudience: targetAudienceInput || existing.targetAudience,
        description:    descriptionInput || existing.description,
      };

      // 5. Handle thumbnail image
      const imageFile = req.files?.image?.[0];
      if (imageFile) {
        // Safely remove old thumbnail
        if (existing.image && existing.image.trim() !== "") {
          if (existing.image.startsWith("http")) safeDeleteCloudinaryImage(existing.image);
          else fs.unlink(path.join(__dirname, existing.image), () => {});
        }
        try {
          const uploadResult = await cloudinary.uploader.upload(imageFile.path, {
            folder: "orphacare",
            resource_type: "image",
            fetch_format: "auto",
            quality: "auto"
          });
          updatePayload.image = uploadResult.secure_url;
        } catch (e) {
          console.error(`[${reqId}] Cloudinary thumbnail error:`, e.message);
        } finally {
          fs.unlink(imageFile.path, () => {});
        }
      }
      // If req.body.clearImage is explicitly "true", clear the image
      if (req.body.clearImage === "true") {
        if (existing.image && existing.image.trim() !== "") {
          if (existing.image.startsWith("http")) safeDeleteCloudinaryImage(existing.image);
          else fs.unlink(path.join(__dirname, existing.image), () => {});
        }
        updatePayload.image = "";
      }

      // 6. Handle DOCX file replacement
      const docxFile = req.files?.docx?.[0];
      if (docxFile) {
        // Validate
        const ext        = path.extname(docxFile.originalname).toLowerCase();
        const isDocxExt  = ext === ALLOWED_EXT;
        const isDocxMime = docxFile.mimetype.includes("wordprocessingml");

        if (!isDocxExt || !isDocxMime) {
          fs.unlink(docxFile.path, () => {});
          return errorRes(res, 400, "Invalid file type. Only .docx files are allowed.");
        }

        if (!verifyDocxIntegrity(docxFile.path)) {
          fs.unlink(docxFile.path, () => {});
          return errorRes(res, 400, "Invalid or corrupted DOCX file.");
        }

        // Convert DOCX → HTML
        const baseTime = Date.now();
        let imageIdx = 0;

        const mammothOptions = {
          convertImage: mammoth.images.imgElement(async function (image) {
            try {
              const imageBuffer = await image.read();
              const result      = await uploadBufferToCloudinary(imageBuffer, image.contentType || "image/png");
              return { src: result.secure_url };
            } catch (imgErr) {
              console.error(`[${reqId}] Cloudinary inline image upload error:`, imgErr.message);
              throw new Error("Failed to upload inline image to Cloudinary");
            }
          }),
        };

        try {
          const result = await mammoth.convertToHtml({ path: docxFile.path }, mammothOptions);
          const html = result.value;

          // Delete old DOCX-extracted images (only local ones)
          if (Array.isArray(existing.images)) {
            existing.images.forEach((relPath) => {
              if (!relPath.startsWith("http")) {
                fs.unlink(path.join(__dirname, relPath), () => {});
              }
            });
          }

          // Extract new images list
          const $ = cheerio.load(html);
          const newImages = [];
          $("img").each(function () {
            const src = $(this).attr("src");
            if (src) newImages.push(src);
          });

          const structuredData = extractStructuredData(html);
          const isLargeDocument = Buffer.byteLength(html, "utf8") > HTML_SIZE_THRESHOLD;

          // Build AST for updated document
          let updatedAst = null;
          try {
            updatedAst = buildAst(html);
            console.log(`[${reqId}] AST rebuilt — sections: ${updatedAst.children.length}`);
          } catch (astErr) {
            console.warn(`[${reqId}] AST rebuild warning:`, astErr.message);
          }

          updatePayload.html            = html;
          updatePayload.isLargeDocument  = isLargeDocument;
          updatePayload.ast              = updatedAst;
          updatePayload.images           = newImages;
          updatePayload.known            = structuredData.known;
          updatePayload.otherSections    = structuredData.otherSections;
          updatePayload.rawText          = structuredData.rawText;
          updatePayload.sourceFileName   = docxFile.originalname;
          updatePayload.size             = docxFile.size;

          // Update description from structured data only if user didn't provide one
          if (!descriptionInput && structuredData.description) {
            updatePayload.description = structuredData.description;
          }

          console.log(`[${reqId}] DOCX re-converted successfully`);
        } catch (convErr) {
          console.error(`[${reqId}] DOCX conversion error:`, convErr.message);
          return errorRes(res, 500, "DOCX conversion failed: " + convErr.message);
        } finally {
          // Delete uploaded DOCX from disk
          fs.unlink(docxFile.path, () => {});
        }
      }

      // 7. Perform the update
      console.log(`[${reqId}] Updating document: ${req.params.slug} → ${newSlug}`);
      const updated = await Disease.findOneAndUpdate(
        { slug: req.params.slug },
        { $set: updatePayload },
        { new: true }
      );

      if (!updated) return errorRes(res, 404, "Update failed — document not found");

      console.log(`[${reqId}] UPDATE SUCCESS — slug: "${updated.slug}"`);

      return res.status(200).json({
        message: "Document updated successfully",
        disease: updated,
      });

    } catch (globalErr) {
      console.error(`[${reqId}] UPDATE ERROR:`, globalErr);
      return res.status(500).json({ error: true, message: globalErr.message });
    }
  }); // end upload.fields
});

// ── DELETE /api/diseases/:slug ────────────────────────────────────────────────
app.delete("/api/diseases/:slug", checkAdmin, async (req, res) => {
  try {
    const { slug } = req.params;
    console.log("[DELETE] Requested slug:", slug);

    const disease = await Disease.findOne({ slug });
    if (!disease) {
      return res.status(404).json({ error: true, message: "Disease not found" });
    }

    // Delete uploaded thumbnail (Cloudinary or local)
    if (disease.image && disease.image.trim() !== "") {
      if (disease.image.startsWith("http")) {
        safeDeleteCloudinaryImage(disease.image);
      } else {
        fs.unlink(path.join(__dirname, disease.image), (err) => {
          if (err && err.code !== "ENOENT") console.error("[DELETE] Thumbnail error:", err.message);
        });
      }
    }

    // Delete DOCX-extracted inline images (Cloudinary or local)
    if (Array.isArray(disease.images)) {
      disease.images.forEach((imgPath) => {
        if (imgPath.startsWith("http")) {
          safeDeleteCloudinaryImage(imgPath);
        } else {
          fs.unlink(path.join(__dirname, imgPath), (err) => {
            if (err && err.code !== "ENOENT") console.error("[DELETE] Doc image error:", err.message);
          });
        }
      });
    }

    // Delete from database
    await Disease.deleteOne({ slug });
    console.log("[DELETE] Removed from DB:", slug);

    res.json({ message: "Disease deleted successfully" });

  } catch (err) {
    console.error("[DELETE] ERROR:", err);
    res.status(500).json({ error: true, message: "Failed to delete disease" });
  }
});

// ── GET /api/diseases ─────────────────────────────────────────────────────────
app.get("/api/diseases", async (req, res) => {
  try {
    let role = "general"; // Default to general if unauthenticated
    const authHeader = req.headers["authorization"];
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.split(" ")[1];
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded && decoded.role) {
          role = decoded.role;
        }
      } catch (err) {
        console.warn("[GET /api/diseases] Invalid token, defaulting to general role.");
      }
    }

    const filter = {};
    if (role === "general") {
      filter.targetAudience = "general";
    } else if (role === "pharma") {
      filter.targetAudience = "pharma";
    }

    const list = await Disease.find(
      filter,
      { _id: 1, disease: 1, slug: 1, categories: 1, stages: 1, targetAudience: 1, image: 1, images: 1, description: 1, html: 1, createdAt: 1 }
    ).sort({ createdAt: -1 });
    console.log("API OUTPUT sample:", list.slice(0, 3).map(d => ({ disease: d.disease, image: d.image, stages: d.stages })));
    res.json(list);
  } catch (err) {
    console.error("[GET /api/diseases]", err.message);
    res.status(500).json({ error: true, message: "Failed to fetch diseases." });
  }
});

// ── GET /api/search?q=... ─────────────────────────────────────────────────────
app.get("/api/search", async (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) return res.json([]);
  const projection = { _id: 1, disease: 1, slug: 1, categories: 1, stages: 1, targetAudience: 1, image: 1, images: 1, description: 1, html: 1, createdAt: 1 };
  try {
    const results = await Disease.find(
      { $text: { $search: q } },
      { ...projection, score: { $meta: "textScore" } }
    ).sort({ score: { $meta: "textScore" } });
    return res.json(results);
  } catch (_) {
    try {
      const results = await Disease.find(
        { disease: { $regex: q, $options: "i" } }, projection
      ).sort({ createdAt: -1 });
      return res.json(results);
    } catch (regexErr) {
      console.error("[GET /api/search]", regexErr.message);
      return res.status(500).json({ error: true, message: "Search failed." });
    }
  }
});

// ── GET /api/diseases/slug/:slug/content ── AST content endpoint ─────────────
// Returns { meta, ast } consumed by the shared DocumentRenderer.
// Falls back to on-the-fly buildAst(doc.html) for legacy records (ast: null).
app.get("/api/diseases/slug/:slug/content", async (req, res) => {
  try {
    const doc = await Disease.findOne({ slug: req.params.slug });
    if (!doc) return res.status(404).json({ error: true, message: "Not found." });

    let ast = doc.ast;

    // Legacy record: build AST on the fly and cache it back
    if (!ast && doc.html) {
      try {
        ast = buildAst(doc.html);
        // Cache asynchronously — no await, does not block the response
        Disease.findOneAndUpdate({ slug: req.params.slug }, { $set: { ast } }).exec().catch(() => {});
      } catch (e) {
        console.warn("[content] on-the-fly AST failed:", e.message);
      }
    }

    return res.json({
      meta: {
        title:          doc.disease,
        audience:       doc.targetAudience,
        createdAt:      doc.createdAt,
        sourceFileName: doc.sourceFileName,
        image:          doc.image || "",
      },
      ast,
    });
  } catch (err) {
    console.error("[GET /api/diseases/slug/:slug/content]", err.message);
    res.status(500).json({ error: true, message: "Failed to fetch document content." });
  }
});

// ── GET /api/diseases/slug/:slug ── MUST be before /:id ───────────────────────
app.get("/api/diseases/slug/:slug", async (req, res) => {
  try {
    const doc = await Disease.findOne({ slug: req.params.slug });
    if (!doc) return res.status(404).json({ error: true, message: "Not found." });
    res.json(doc);
  } catch (err) {
    console.error("[GET /api/diseases/slug]", err.message);
    res.status(500).json({ error: true, message: "Failed to fetch document." });
  }
});

// ── GET /api/diseases/:id ─────────────────────────────────────────────────────
app.get("/api/diseases/:id", async (req, res) => {
  try {
    const doc = await Disease.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: true, message: "Not found." });
    res.json(doc);
  } catch (err) {
    console.error("[GET /api/diseases/:id]", err.message);
    res.status(500).json({ error: true, message: "Failed to fetch document." });
  }
});

// ── GET /api/guidance ──────────────────────────────────────────────────────────
app.get("/api/guidance", async (req, res) => {
  try {
    const data = await Guidance.find({}).sort({ diseaseName: 1 });
    console.log("API RESPONSE:", data);
    res.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/guidance]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch guidance data." });
  }
});

// ── PUT /api/guidance/:id ──────────────────────────────────────────────────────
app.put("/api/guidance/:id", async (req, res) => {
  try {
    const updated = await Guidance.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error("[PUT /api/guidance/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to update guidance data." });
  }
});

// ── DELETE /api/guidance/:id ───────────────────────────────────────────────────
app.delete("/api/guidance/:id", async (req, res) => {
  try {
    const deleted = await Guidance.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: deleted });
  } catch (err) {
    console.error("[DELETE /api/guidance/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to delete guidance data." });
  }
});
// ── GET /api/guidance/detail/:id ───────────────────────────────────────────────
app.get("/api/guidance/detail/:id", async (req, res) => {
  try {
    const guidanceDoc = await Guidance.findById(req.params.id);
    if (!guidanceDoc) return res.status(404).json({ success: false, message: "Not found." });
    
    if (guidanceDoc.diseaseRef) {
      const diseaseDoc = await Disease.findById(guidanceDoc.diseaseRef);
      if (diseaseDoc) {
        return res.json({ success: true, isDocx: true, data: diseaseDoc });
      }
    }
    
    // Fallback if no diseaseRef or document not found
    return res.json({ success: true, isDocx: false, data: guidanceDoc });
  } catch (err) {
    console.error("[GET /api/guidance/detail/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch guidance details." });
  }
});

// ── GET /api/guidance-static/:id/content ── AST content endpoint ─────────────
// Returns { meta, ast } consumed by the shared DocumentRenderer.
// Falls back to on-the-fly buildAst(doc.htmlContent) for legacy records.
app.get("/api/guidance-static/:id/content", async (req, res) => {
  try {
    const doc = await GuidanceStatic.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Not found." });

    let ast = doc.ast;

    // Legacy record or document not yet uploaded
    if (!ast && doc.htmlContent) {
      try {
        ast = buildAst(doc.htmlContent);
        // Cache asynchronously
        GuidanceStatic.findByIdAndUpdate(req.params.id, { $set: { ast } }).exec().catch(() => {});
      } catch (e) {
        console.warn("[guidance-static content] on-the-fly AST failed:", e.message);
      }
    }

    return res.json({
      success: true,
      meta: {
        title:       doc.title,
        description: doc.description,
        hasDocument: doc.hasDocument,
      },
      ast,
    });
  } catch (err) {
    console.error("[GET /api/guidance-static/:id/content]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch content." });
  }
});

// ── GUIDANCE STATIC APIs ───────────────────────────────────────────────────────

// ── JWT-based Admin Guard ─────────────────────────────────────────────────────
// Reads Authorization: Bearer <token>, verifies it, and checks role === "admin".
function checkAdmin(req, res, next) {
  const authHeader = req.headers["authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== "admin") {
      return res.status(403).json({ success: false, message: "Forbidden: Admin access required" });
    }
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Unauthorized: Invalid or expired token" });
  }
}

// ── JWT-based Generic Auth Guard ──────────────────────────────────────────────
function checkAuth(req, res, next) {
  const authHeader = req.headers["authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Unauthorized: No token provided" });
  }
  const token = authHeader.split(" ")[1];
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Unauthorized: Invalid or expired token" });
  }
}

// ── DASHBOARD & USER APIs ──────────────────────────────────────────────────────

// GET User Overview Stats
app.get("/api/dashboard/user-overview", checkAuth, async (req, res) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [totalUsers, pharmaUsers, generalUsers, adminUsers, recentUsers, trendData] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ role: "pharma" }),
      User.countDocuments({ role: "general" }),
      User.countDocuments({ role: "admin" }),
      User.find({}).sort({ createdAt: -1 }).select("-password"),
      User.aggregate([
        { $match: { createdAt: { $gte: thirtyDaysAgo } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            count: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } }
      ])
    ]);

    // Format trend data
    const registrationTrend = trendData.map(t => ({ date: t._id, count: t.count }));

    res.json({
      success: true,
      stats: { totalUsers, pharmaUsers, generalUsers, adminUsers },
      recentUsers,
      registrationTrend
    });
  } catch (err) {
    console.error("[GET /api/dashboard/user-overview]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch user overview." });
  }
});

// GET Current User Profile
app.get("/api/users/profile", checkAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) return res.status(404).json({ success: false, message: "User not found." });
    res.json({ success: true, data: user });
  } catch (err) {
    console.error("[GET /api/users/profile]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch profile." });
  }
});

// PUT Update User Profile
app.put("/api/users/profile", checkAuth, uploadImageOnly.single("image"), async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: "User not found." });

    if (req.body.fullName) {
      user.fullName = req.body.fullName.trim();
    }
    
    if (req.file) {
      // Delete old profile image (Cloudinary or local)
      if (user.profileImage) {
        if (user.profileImage.startsWith("http")) safeDeleteCloudinaryImage(user.profileImage);
        else fs.unlink(path.join(__dirname, user.profileImage), () => {});
      }
      user.profileImage = req.file.path; // Cloudinary secure URL
    }

    await user.save();
    
    // Sign a new token since fullName is in the token payload
    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role, fullName: user.fullName },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
    );

    res.json({ 
      success: true, 
      message: "Profile updated successfully.", 
      token,
      data: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        profileImage: user.profileImage
      }
    });
  } catch (err) {
    console.error("[PUT /api/users/profile]", err.message);
    res.status(500).json({ success: false, message: "Failed to update profile." });
  }
});


app.get("/api/guidance-static", async (req, res) => {
  try {
    const data = await GuidanceStatic.find({}).sort({ order: 1 });
    res.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/guidance-static]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch static data." });
  }
});

app.post("/api/guidance-static", uploadImageOnly.single("image"), checkAdmin, async (req, res) => {
  try {
    console.log("[POST /api/guidance-static] req.body:", req.body);
    console.log("[POST /api/guidance-static] req.file:", req.file);

    if (!req.body.title || !req.body.description) {
      return res.status(400).json({ success: false, message: "Title and description are required." });
    }
    
    const payload = {
      title: req.body.title,
      description: req.body.description,
      image: req.file ? req.file.path : "" // Cloudinary secure URL
    };

    const newData = await GuidanceStatic.create(payload);
    res.json({ success: true, data: newData });
  } catch (err) {
    console.error("[POST /api/guidance-static]", err.message);
    res.status(500).json({ success: false, message: "Failed to create static data." });
  }
});

app.patch("/api/guidance-static/reorder", checkAdmin, async (req, res) => {
  try {
    const { orderedItems } = req.body;
    if (!Array.isArray(orderedItems)) {
      return res.status(400).json({ success: false, message: "orderedItems must be an array." });
    }
    
    const bulkOps = orderedItems.map(item => ({
      updateOne: {
        filter: { _id: item.id },
        update: { order: item.order }
      }
    }));
    
    if (bulkOps.length > 0) {
      await GuidanceStatic.bulkWrite(bulkOps);
    }
    
    res.json({ success: true, message: "Reordered successfully" });
  } catch (err) {
    console.error("[PATCH /api/guidance-static/reorder]", err.message);
    res.status(500).json({ success: false, message: "Failed to reorder sections." });
  }
});

app.patch("/api/guidance-static/:id", uploadImageOnly.single("image"), checkAdmin, async (req, res) => {
  try {
    console.log("[PATCH /api/guidance-static/:id] req.body:", req.body);
    console.log("[PATCH /api/guidance-static/:id] req.file:", req.file);

    const payload = { ...req.body };
    
    // Existing image handling inside the update logic below
    const existing = await GuidanceStatic.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: "Not found." });

    if (req.file) {
      if (existing.image && existing.image.startsWith("http")) safeDeleteCloudinaryImage(existing.image);
      else if (existing.image && existing.image.trim() !== "") fs.unlink(path.join(__dirname, existing.image), () => {});
      
      payload.image = req.file.path; // Cloudinary secure URL
    }

    const updated = await GuidanceStatic.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error("[PATCH /api/guidance-static/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to update static data." });
  }
});

app.delete("/api/guidance-static/:id", checkAdmin, async (req, res) => {
  try {
    const deleted = await GuidanceStatic.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: deleted });
  } catch (err) {
    console.error("[DELETE /api/guidance-static/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to delete static data." });
  }
});

app.delete("/api/guidance-static/:id/file", checkAdmin, async (req, res) => {
  try {
    const updated = await GuidanceStatic.findByIdAndUpdate(
      req.params.id,
      { 
        $set: { 
          hasDocument: false,
          htmlContent: null,
          structuredContent: [],
          ast: null
        } 
      },
      { new: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error("[DELETE /api/guidance-static/:id/file]", err.message);
    res.status(500).json({ success: false, message: "Failed to clear document content." });
  }
});

// Configure upload for static guidance with strict validation
const uploadStatic = multer({
  storage: multer.diskStorage({
    destination: "uploads",
    filename: (req, file, cb) => {
      const unique = Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      cb(null, "static_" + unique + path.extname(file.originalname));
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit strictly
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === ".docx" && file.mimetype.includes("wordprocessingml")) {
      return cb(null, true);
    }
    const e = new Error("INVALID_FILE_TYPE");
    e.code = "INVALID_FILE_TYPE";
    cb(e);
  }
});

app.post("/api/guidance-static/:id/upload", checkAdmin, (req, res) => {
  uploadStatic.single("file")(req, res, async (err) => {
    if (err) {
      if (err.code === "INVALID_FILE_TYPE") return res.status(400).json({ success: false, message: "Only .docx files are allowed." });
      if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ success: false, message: "File exceeds 5MB limit." });
      return res.status(500).json({ success: false, message: "Upload error." });
    }
    
    try {
      if (!req.file) return res.status(400).json({ success: false, message: "No file uploaded." });
      
      if (!verifyDocxIntegrity(req.file.path)) {
        fs.unlink(req.file.path, () => {});
        return res.status(400).json({ success: false, message: "Invalid or corrupted DOCX file." });
      }

      const docxBuf = fs.readFileSync(req.file.path);
      const result = await mammoth.convertToHtml({ buffer: docxBuf });
      const fullHtml = result.value;
      
      const parsedSections = parseGenericSections(fullHtml);

      // Build AST for GuidanceStatic — same pipeline as Disease uploads
      let staticAst = null;
      try {
        staticAst = buildAst(fullHtml);
        console.log(`[guidance-static upload] AST built — sections: ${staticAst.children.length}`);
      } catch (astErr) {
        console.warn(`[guidance-static upload] AST build warning:`, astErr.message);
      }
      
      const updated = await GuidanceStatic.findByIdAndUpdate(
        req.params.id, 
        { 
          htmlContent:       fullHtml, 
          structuredContent: parsedSections, 
          hasDocument:       true,
          ast:               staticAst
        }, 
        { new: true }
      );
      
      // Clean up file
      fs.unlink(req.file.path, () => {});
      
      if (!updated) return res.status(404).json({ success: false, message: "Not found." });
      res.json({ success: true, data: updated });
    } catch (err) {
      console.error("[POST /api/guidance-static/:id/upload]", err.message);
      if (req.file) fs.unlink(req.file.path, () => {});
      res.status(500).json({ success: false, message: "Upload failed." });
    }
  });
});

// ── Symptom Checker Dataset ───────────────────────────────────────────────────

app.get("/api/symptoms", async (req, res) => {
  try {
    const data = await SymptomDataset.find({});
    // Extract unique categories
    const categories = [...new Set(data.map(d => d.category))].sort();
    res.json({ success: true, categories, data });
  } catch (err) {
    console.error("[GET /api/symptoms]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch symptom dataset." });
  }
});

app.post("/api/symptoms/upload", upload.single("file"), checkAdmin, async (req, res) => {
  console.log("[UPLOAD] Step 2 — multer middleware passed, route handler entered");
  console.log("[UPLOAD] Step 5 — req.file:", req.file);
  try {
    if (!req.file) {
      console.error("[UPLOAD] Step 5 FAIL — req.file is undefined. multer rejected the file.");
      return res.status(400).json({ success: false, message: "No Excel file uploaded." });
    }
    // Validate file type (basic check based on extension from multer or mimetype)
    if (!req.file.originalname.match(/\.(xlsx)$/i)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ success: false, message: "Only .xlsx files are allowed." });
    }
    
    console.log("[UPLOAD] Step 7 — Starting Excel parse of:", req.file.path);
    // Parse the Excel file
    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(sheet);
    
    if (rows.length === 0) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ success: false, message: "Excel file is empty." });
    }
    
    // Validate column names — actual Excel schema: SN.NO | DISEASE | DOMAIN | SYMPTOM
    const firstRow = rows[0];
    const hasRequired = "DISEASE" in firstRow && "DOMAIN" in firstRow && "SYMPTOM" in firstRow;
    if (!hasRequired) {
      console.error("[UPLOAD] Column mismatch. Found keys:", Object.keys(firstRow));
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({
        success: false,
        message: "Excel must contain columns: 'DISEASE', 'DOMAIN', 'SYMPTOM'. Found: " + Object.keys(firstRow).join(", ")
      });
    }

    // Parse and expand: one DB document per disease+category combination.
    // DOMAIN may be comma-separated, e.g. "genetics,biochemistry,metabolic disorder"
    const parsedData = [];
    let skippedRows = 0;

    rows.forEach((row, index) => {
      const diseaseName = (row.DISEASE || "").toString().trim();
      const domainRaw   = (row.DOMAIN   || "").toString();
      const symptomRaw  = (row.SYMPTOM  || "").toString();

      const categories = domainRaw
        .split(",")
        .map(c => c.replace(/\s+/g, " ").trim().toLowerCase())
        .filter(c => c.length > 0);

      const symptoms = symptomRaw
        .split(",")
        .map(s => s.replace(/\s+/g, " ").trim().toLowerCase())
        .filter(s => s.length > 0);

      if (!diseaseName || categories.length === 0 || symptoms.length === 0) {
        console.warn(`[UPLOAD] Row ${index + 2} skipped — missing DISEASE, DOMAIN, or SYMPTOM.`);
        skippedRows++;
        return;
      }

      // Expand: one document per category so frontend category filtering works correctly
      categories.forEach(cat => {
        parsedData.push({ disease: diseaseName, category: cat, symptoms });
      });
    });

    if (parsedData.length === 0) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ success: false, message: "No valid rows found in Excel file." });
    }

    console.log("[PARSED DATA SAMPLE]", parsedData.slice(0, 5));
    console.log(`[UPLOAD] Step 8 — Inserting ${parsedData.length} documents (from ${rows.length} rows, ${skippedRows} skipped) | Starting DB replace`);
    // Replace Entire Dataset
    await SymptomDataset.deleteMany({});
    await SymptomDataset.insertMany(parsedData);

    if (req.file) fs.unlink(req.file.path, () => {});
    console.log("[UPLOAD] Step 9 — Sending success response");
    res.json({ success: true, message: `Dataset updated successfully. ${parsedData.length} records imported.` });
    
  } catch (err) {
    console.error("[POST /api/symptoms/upload]", err.message);
    if (req.file) fs.unlink(req.file.path, () => {});
    res.status(500).json({ success: false, message: err.message || "Failed to process dataset." });
  }
});

// ── REGULATORY APPROVAL MODULE ────────────────────────────────────────────────

// Multer config for regulatory files (PDF + DOCX) — images now go through uploadImageOnly
const regulatoryDocUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, "uploads"),
    filename: (req, file, cb) => {
      const unique = Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      cb(null, "reg_" + unique + path.extname(file.originalname));
    }
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype.toLowerCase();
    // regulatory document field
    const allowedExt  = [".pdf", ".docx"];
    const allowedMime = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
    ];
    if (allowedExt.includes(ext) && (allowedMime.some(m => mime.includes(m.split("/")[1])))) {
      return cb(null, true);
    }
    const e = new Error("Only PDF or DOCX files are allowed.");
    e.code = "INVALID_REG_FILE_TYPE";
    cb(e);
  }
});

// ── GET /api/regulatory/flowchart ─────────────────────────────────────────────
app.get("/api/regulatory/flowchart", async (req, res) => {
  try {
    const doc = await RegulatoryFlowchart.findOne({});
    res.json({ success: true, data: doc || null });
  } catch (err) {
    console.error("[GET /api/regulatory/flowchart]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch flowchart." });
  }
});

// ── POST /api/regulatory/flowchart ── upload / replace image ──────────────────
app.post("/api/regulatory/flowchart", checkAdmin, (req, res) => {
  uploadImageOnly.single("flowchartImage")(req, res, async (err) => {
    if (err) return res.status(400).json({ success: false, message: err.message });
    if (!req.file) return res.status(400).json({ success: false, message: "No image uploaded." });

    try {
      const imageUrl = req.file.path; // Cloudinary secure URL

      // Delete old image if it exists
      const existing = await RegulatoryFlowchart.findOne({});
      if (existing && existing.imageUrl) {
        if (existing.imageUrl.startsWith("http")) safeDeleteCloudinaryImage(existing.imageUrl);
        else fs.unlink(path.join(__dirname, existing.imageUrl), () => {});
      }

      const doc = await RegulatoryFlowchart.findOneAndUpdate(
        {},
        { imageUrl, updatedBy: "Admin", updatedAt: new Date() },
        { upsert: true, new: true }
      );
      res.json({ success: true, data: doc });
    } catch (dbErr) {
      console.error("[POST /api/regulatory/flowchart]", dbErr.message);
      res.status(500).json({ success: false, message: "Failed to save flowchart." });
    }
  });
});

// ── DELETE /api/regulatory/flowchart ──────────────────────────────────────────
app.delete("/api/regulatory/flowchart", checkAdmin, async (req, res) => {
  try {
    const doc = await RegulatoryFlowchart.findOne({});
    if (doc && doc.imageUrl) {
      if (doc.imageUrl.startsWith("http")) safeDeleteCloudinaryImage(doc.imageUrl);
      else fs.unlink(path.join(__dirname, doc.imageUrl), () => {});
    }
    await RegulatoryFlowchart.deleteMany({});
    res.json({ success: true, message: "Flowchart image deleted." });
  } catch (err) {
    console.error("[DELETE /api/regulatory/flowchart]", err.message);
    res.status(500).json({ success: false, message: "Failed to delete flowchart." });
  }
});

// ── GET /api/regulatory/docs ──────────────────────────────────────────────────
app.get("/api/regulatory/docs", async (req, res) => {
  try {
    const docs = await RegulatoryDoc.find({}).sort({ uploadedAt: -1 });
    res.json({ success: true, data: docs });
  } catch (err) {
    console.error("[GET /api/regulatory/docs]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch documents." });
  }
});

// ── GET /api/regulatory/docs/:id ─────────────────────────────────────────────
app.get("/api/regulatory/docs/:id", async (req, res) => {
  try {
    const doc = await RegulatoryDoc.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: doc });
  } catch (err) {
    console.error("[GET /api/regulatory/docs/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch document." });
  }
});

// ── POST /api/regulatory/docs ─────────────────────────────────────────────────
app.post("/api/regulatory/docs", checkAdmin, (req, res) => {
  regulatoryDocUpload.single("regFile")(req, res, async (err) => {
    if (err) {
      if (err.code === "INVALID_REG_FILE_TYPE") return res.status(400).json({ success: false, message: "Only PDF or DOCX files are allowed." });
      if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ success: false, message: "File too large. Max 20MB." });
      return res.status(500).json({ success: false, message: "Upload error: " + err.message });
    }

    try {
      const { title, category, status, description } = req.body;
      if (!title || !category || !status) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ success: false, message: "Title, category, and status are required." });
      }

      let fileUrl = "";
      let fileType = "";
      let parsedHtml = "";

      if (req.file) {
        const ext = path.extname(req.file.originalname).toLowerCase();
        fileType = ext === ".pdf" ? "pdf" : "docx";
        fileUrl = `/uploads/${req.file.filename}`;

        // If DOCX, parse to HTML using mammoth
        if (fileType === "docx") {
          try {
            const result = await mammoth.convertToHtml({ path: req.file.path });
            parsedHtml = result.value;
          } catch (parseErr) {
            console.warn("[POST /api/regulatory/docs] DOCX parse warning:", parseErr.message);
          }
        }
      }

      const doc = await RegulatoryDoc.create({
        title, category, status,
        description: description || "",
        fileUrl, fileType, parsedHtml,
        uploadedBy: "Admin",
        uploadedAt: new Date(),
      });

      res.json({ success: true, data: doc });
    } catch (dbErr) {
      console.error("[POST /api/regulatory/docs]", dbErr.message);
      if (req.file) fs.unlink(req.file.path, () => {});
      res.status(500).json({ success: false, message: "Failed to save document." });
    }
  });
});

// ── PUT /api/regulatory/docs/:id ─────────────────────────────────────────────
app.put("/api/regulatory/docs/:id", checkAdmin, (req, res) => {
  regulatoryDocUpload.single("regFile")(req, res, async (err) => {
    if (err) {
      if (err.code === "INVALID_REG_FILE_TYPE") return res.status(400).json({ success: false, message: "Only PDF or DOCX files are allowed." });
      return res.status(500).json({ success: false, message: "Upload error." });
    }

    try {
      const existing = await RegulatoryDoc.findById(req.params.id);
      if (!existing) return res.status(404).json({ success: false, message: "Not found." });

      const { title, category, status, description } = req.body;
      const updatePayload = {
        title:       title       || existing.title,
        category:    category    || existing.category,
        status:      status      || existing.status,
        description: description !== undefined ? description : existing.description,
      };

      if (req.file) {
        // Delete old file
        if (existing.fileUrl) {
          const oldPath = path.join(__dirname, existing.fileUrl);
          fs.unlink(oldPath, () => {});
        }
        const ext = path.extname(req.file.originalname).toLowerCase();
        updatePayload.fileType = ext === ".pdf" ? "pdf" : "docx";
        updatePayload.fileUrl  = `/uploads/${req.file.filename}`;
        if (updatePayload.fileType === "docx") {
          try {
            const result = await mammoth.convertToHtml({ path: req.file.path });
            updatePayload.parsedHtml = result.value;
          } catch (parseErr) {
            console.warn("[PUT /api/regulatory/docs] DOCX parse warning:", parseErr.message);
          }
        } else {
          updatePayload.parsedHtml = "";
        }
      }

      const updated = await RegulatoryDoc.findByIdAndUpdate(
        req.params.id,
        { $set: updatePayload },
        { new: true }
      );
      res.json({ success: true, data: updated });
    } catch (dbErr) {
      console.error("[PUT /api/regulatory/docs/:id]", dbErr.message);
      res.status(500).json({ success: false, message: "Failed to update document." });
    }
  });
});

// ── DELETE /api/regulatory/docs/:id ──────────────────────────────────────────
app.delete("/api/regulatory/docs/:id", checkAdmin, async (req, res) => {
  try {
    const doc = await RegulatoryDoc.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Not found." });

    if (doc.fileUrl) {
      const filePath = path.join(__dirname, doc.fileUrl);
      fs.unlink(filePath, () => {});
    }
    await RegulatoryDoc.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Document deleted." });
  } catch (err) {
    console.error("[DELETE /api/regulatory/docs/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to delete document." });
  }
});

// ── ABOUT MODULE ───────────────────────────────────────────────────────────────

const aboutUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, "uploads"),
    filename: (req, file, cb) => {
      const unique = Date.now() + "_" + Math.random().toString(36).slice(2, 7);
      cb(null, "about_" + unique + path.extname(file.originalname));
    }
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext  = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype.toLowerCase();
    const allowedExt  = [".pdf", ".docx"];
    const allowedMime = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/msword",
    ];
    if (allowedExt.includes(ext) && (allowedMime.some(m => mime.includes(m.split("/")[1])))) {
      return cb(null, true);
    }
    const e = new Error("Only PDF or DOCX files are allowed.");
    e.code = "INVALID_ABOUT_FILE_TYPE";
    cb(e);
  }
});

// GET About Content
app.get("/api/about/content", async (req, res) => {
  try {
    const content = await AboutContent.findOne({});
    res.json({ success: true, data: content || null });
  } catch (err) {
    console.error("[GET /api/about/content]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch about content." });
  }
});

// PUT About Content (Upload image + update text)
app.put("/api/about/content", checkAdmin, (req, res) => {
  uploadImageOnly.single("aboutImage")(req, res, async (err) => {
    if (err) return res.status(400).json({ success: false, message: err.message });

    try {
      const { title, subtitle, description, mission, vision } = req.body;
      const existing = await AboutContent.findOne({});
      
      let imageUrl = existing ? existing.imageUrl : "";
      if (req.file) {
        imageUrl = req.file.path; // Cloudinary secure URL
        if (existing && existing.imageUrl) {
          if (existing.imageUrl.startsWith("http")) safeDeleteCloudinaryImage(existing.imageUrl);
          else fs.unlink(path.join(__dirname, existing.imageUrl), () => {});
        }
      }

      const content = await AboutContent.findOneAndUpdate(
        {},
        { title, subtitle, description, mission, vision, imageUrl, updatedBy: "Admin", updatedAt: new Date() },
        { upsert: true, new: true }
      );
      res.json({ success: true, data: content });
    } catch (dbErr) {
      console.error("[PUT /api/about/content]", dbErr.message);
      res.status(500).json({ success: false, message: "Failed to update about content." });
    }
  });
});

// DELETE About Content Image
app.delete("/api/about/content/image", checkAdmin, async (req, res) => {
  try {
    const existing = await AboutContent.findOne({});
    if (existing && existing.imageUrl) {
      if (existing.imageUrl.startsWith("http")) safeDeleteCloudinaryImage(existing.imageUrl);
      else fs.unlink(path.join(__dirname, existing.imageUrl), () => {});
      existing.imageUrl = "";
      await existing.save();
    }
    res.json({ success: true, message: "Image deleted successfully." });
  } catch (err) {
    console.error("[DELETE /api/about/content/image]", err.message);
    res.status(500).json({ success: false, message: "Failed to delete image." });
  }
});

// GET About Documents
app.get("/api/about/documents", async (req, res) => {
  try {
    const docs = await AboutDocument.find({}).sort({ uploadedAt: -1 });
    res.json({ success: true, data: docs });
  } catch (err) {
    console.error("[GET /api/about/documents]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch about documents." });
  }
});

// GET About Document by ID
app.get("/api/about/documents/:id", async (req, res) => {
  try {
    const doc = await AboutDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Not found." });
    res.json({ success: true, data: doc });
  } catch (err) {
    console.error("[GET /api/about/documents/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to fetch document." });
  }
});

// POST About Documents
app.post("/api/about/documents", checkAdmin, (req, res) => {
  aboutUpload.single("aboutFile")(req, res, async (err) => {
    if (err) {
      if (err.code === "INVALID_ABOUT_FILE_TYPE") return res.status(400).json({ success: false, message: "Only PDF or DOCX files are allowed." });
      if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ success: false, message: "File too large. Max 20MB." });
      return res.status(500).json({ success: false, message: "Upload error: " + err.message });
    }

    try {
      const { title, description } = req.body;
      if (!title) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({ success: false, message: "Title is required." });
      }

      let fileUrl = "";
      let fileType = "";
      let parsedHtml = "";
      let size = 0;

      if (req.file) {
        const ext = path.extname(req.file.originalname).toLowerCase();
        fileType = ext === ".pdf" ? "pdf" : "docx";
        fileUrl = `/uploads/${req.file.filename}`;
        size = req.file.size;

        if (fileType === "docx") {
          try {
            const result = await mammoth.convertToHtml({ path: req.file.path });
            parsedHtml = result.value;
          } catch (parseErr) {
            console.warn("[POST /api/about/documents] DOCX parse warning:", parseErr.message);
          }
        }
      }

      const doc = await AboutDocument.create({
        title,
        description: description || "",
        fileUrl, fileType, parsedHtml, size,
        uploadedBy: "Admin",
        uploadedAt: new Date(),
      });

      res.json({ success: true, data: doc });
    } catch (dbErr) {
      console.error("[POST /api/about/documents]", dbErr.message);
      if (req.file) fs.unlink(req.file.path, () => {});
      res.status(500).json({ success: false, message: "Failed to save document." });
    }
  });
});

// DELETE About Documents
app.delete("/api/about/documents/:id", checkAdmin, async (req, res) => {
  try {
    const doc = await AboutDocument.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Not found." });

    if (doc.fileUrl) {
      const filePath = path.join(__dirname, doc.fileUrl);
      fs.unlink(filePath, () => {});
    }
    await AboutDocument.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Document deleted." });
  } catch (err) {
    console.error("[DELETE /api/about/documents/:id]", err.message);
    res.status(500).json({ success: false, message: "Failed to delete document." });
  }
});

// ── AI CHAT ────────────────────────────────────────────────────────────────────

// In-memory rate limiter: 10 requests / 60s / user
const chatRateLimiter = new Map(); // userId -> { count, resetAt }
const CHAT_RATE_LIMIT     = 10;
const CHAT_RATE_WINDOW_MS = 60 * 1000;

function checkChatRateLimit(userId) {
  const now  = Date.now();
  const entry = chatRateLimiter.get(userId);
  if (!entry || now > entry.resetAt) {
    chatRateLimiter.set(userId, { count: 1, resetAt: now + CHAT_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= CHAT_RATE_LIMIT) return false;
  entry.count++;
  return true;
}

// Initialise Gemini once
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Simple markdown → plain-text strip for context (not for display)
function stripMarkdown(text = "") {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/[#*_`>~|]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 12000); // hard cap to stay within token budget
}

// POST /api/chat/disease
app.post("/api/chat/disease", checkAuth, async (req, res) => {
  try {
    const { diseaseId, question } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role || "general";

    // ── 1. Validate inputs ─────────────────────────────────────────────────────
    if (!diseaseId || !question || !question.trim()) {
      return res.status(400).json({ success: false, message: "diseaseId and question are required." });
    }
    if (question.trim().length > 500) {
      return res.status(400).json({ success: false, message: "Question too long (max 500 characters)." });
    }

    // ── 2. Rate limiting ──────────────────────────────────────────────────────
    if (!checkChatRateLimit(userId)) {
      return res.status(429).json({
        success: false,
        message: "Rate limit reached. Please wait a moment before asking another question."
      });
    }

    // ── 3. Fetch disease from MongoDB ──────────────────────────────────────────
    const disease = await Disease.findById(diseaseId).lean();
    if (!disease) {
      return res.status(404).json({ success: false, message: "Disease not found." });
    }

    // Role-based access: general users cannot access pharma diseases and vice-versa
    if (userRole !== "admin") {
      if (disease.targetAudience && disease.targetAudience !== userRole) {
        return res.status(403).json({ success: false, message: "Access denied for this disease." });
      }
    }

    // ── 4. Build context from disease content ────────────────────────────────
    const diseaseName = disease.disease || "Unknown Disease";
    const description = disease.description || "";
    const rawText     = disease.rawText     || stripMarkdown(disease.html || "");

    // Build structured sections from known/otherSections
    const knownSections = disease.known     ? Object.entries(disease.known)
      .map(([k, v]) => `${k.toUpperCase()}:\n${Array.isArray(v) ? v.join(", ") : v}`)
      .join("\n\n") : "";

    const otherSections = disease.otherSections ? Object.entries(disease.otherSections)
      .map(([k, v]) => `${k.toUpperCase()}:\n${v}`)
      .join("\n\n") : "";

    // Compose context — cap at ~10k chars to stay within Gemini's token budget
    const contextParts = [
      description && `DESCRIPTION:\n${description}`,
      knownSections,
      otherSections,
      rawText && `FULL DOCUMENT CONTENT:\n${rawText}`,
    ].filter(Boolean);

    const diseaseContext = contextParts.join("\n\n").slice(0, 12000);

    // ── 5. Role-aware tone guidance ───────────────────────────────────────────
    const toneGuide = {
      general: "Use simple, patient-friendly, educational language. Avoid heavy jargon. Explain medical terms when used. Be empathetic and clear.",
      pharma:  "Use professional clinical and pharmacological terminology appropriate for pharma researchers and healthcare professionals. Include technical depth where the documentation supports it.",
      admin:   "Use a balanced, professional, educational tone suitable for administrators reviewing medical content.",
    }[userRole] || "Use clear, educational language.";

    // ── 6. Compose system prompt ────────────────────────────────────────────
    const systemPrompt = `You are OrphaCare AI, a specialised medical information assistant embedded inside the OrphaCare rare disease platform.

Your ONLY task is to answer questions about the disease: "${diseaseName}".

STRICT RULES:
1. Answer ONLY using the disease documentation provided below.
2. Do NOT make up, invent, or extrapolate information not present in the documentation.
3. Do NOT provide personalised medical diagnosis, treatment recommendations, or drug dosages.
4. Do NOT discuss any other disease, drug, or medical topic unrelated to "${diseaseName}".
5. If the documentation does not contain enough information to answer the question, respond EXACTLY with:
   "The available disease documentation does not contain enough information to answer that."
6. ${toneGuide}
7. Format your response with clear structure: use **bold** for key terms, bullet points for lists, and short paragraphs. Keep responses medium-length (150–350 words).
8. Generate 2-3 relevant follow-up questions the user might want to ask next, as a JSON array at the END of your response in this exact format:
   SUGGESTIONS:["question 1","question 2","question 3"]

--- DISEASE DOCUMENTATION START ---
${diseaseContext}
--- DISEASE DOCUMENTATION END ---`;

    // ── 7. Call Gemini 1.5 Flash ───────────────────────────────────────────────
    const model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      systemInstruction: systemPrompt,
      generationConfig: {
        temperature:    0.3,   // low temp = factual, grounded
        topP:           0.85,
        maxOutputTokens: 1024,
      },
      safetySettings: [
        { category: "HARM_CATEGORY_HARASSMENT",        threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_HATE_SPEECH",       threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      ],
    });

    const chat = model.startChat({
      history: [],
    });

    const result = await chat.sendMessage(question.trim());
    const rawAnswer = result.response.text();

    // ── 8. Parse answer + suggestions ──────────────────────────────────────────
    let answer = rawAnswer;
    let suggestions = [];

    const sugMatch = rawAnswer.match(/SUGGESTIONS:\s*(\[.*?\])/s);
    if (sugMatch) {
      try {
        suggestions = JSON.parse(sugMatch[1]);
        answer = rawAnswer.replace(/SUGGESTIONS:\s*\[.*?\]/s, "").trim();
      } catch (_) {
        // keep suggestions empty
      }
    }

    console.log(`[AI CHAT] disease=${diseaseName} role=${userRole} q="${question.trim().slice(0, 60)}..."`);

    return res.json({ success: true, answer, suggestions, diseaseName });

  } catch (err) {
    console.error("[POST /api/chat/disease]", err.message);
    return res.status(500).json({ success: false, message: "Unable to generate response right now. Please try again." });
  }
});

// ── Seed admin account ────────────────────────────────────────────────────────
async function seedAdmin() {
  try {
    const adminEmail = "kammakalyan2006@gmail.com";
    const adminPassword = "Kalyan@Admin123";
    const existing = await User.findOne({ email: adminEmail });
    
    // Check if it exists but the password isn't a bcrypt hash (starts with $2)
    if (existing && !existing.password.startsWith("$2")) {
      await User.deleteOne({ email: adminEmail });
      console.log("ℹ️   Deleted existing admin account with plain text password.");
    }
    
    const existingAgain = await User.findOne({ email: adminEmail });
    if (!existingAgain) {
      const hashed = await bcrypt.hash(adminPassword, 12);
      await User.create({
        fullName: "Kammala Kalyan",
        email:    adminEmail,
        password: hashed,
        role:     "admin",
      });
      console.log(`✅  Admin account seeded: ${adminEmail} / ${adminPassword}`);
    } else {
      console.log(`ℹ️   Admin account already exists: ${adminEmail}`);
    }
  } catch (err) {
    console.error("❌  Admin seed failed:", err.message);
  }
}

// ── Start server ──────────────────────────────────────────────────────────────
connectDB().finally(async () => {
  await seedAdmin();
  app.listen(PORT, () => {
    console.log(`✅  Server running at http://localhost:${PORT}`);
  });
});
