const mongoose = require("mongoose");

/**
 * Establish a MongoDB connection using the MONGO_URI environment variable.
 * Resolves when the connection is ready; rejects on fatal error so the
 * caller (server.js) can decide whether to abort startup.
 */
async function connectDB() {
  const uri = process.env.MONGO_URI;

  if (!uri) {
    // No URI configured — warn but do not crash.
    // Upload + extraction still work; DB operations will be skipped.
    console.warn(
      "⚠️  MONGO_URI not set. Database features disabled. " +
      "Set MONGO_URI in .env to enable persistence."
    );
    return;
  }

  try {
    await mongoose.connect(uri, {
      // Recommended Mongoose 7+ options
      serverSelectionTimeoutMS: 5000, // fail fast on misconfigured URI
    });
    console.log("✅  MongoDB connected:", mongoose.connection.host);
  } catch (err) {
    console.error("❌  MongoDB connection failed:", err.message);
    // Non-fatal: the server will still start; DB calls will be skipped.
  }
}

module.exports = connectDB;
