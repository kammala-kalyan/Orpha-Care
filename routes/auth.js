const express = require("express");
const router  = express.Router();
const bcrypt  = require("bcryptjs");
const jwt     = require("jsonwebtoken");
const User    = require("../models/User");

// ── POST /api/auth/register ───────────────────────────────────────────────────
router.post("/register", async (req, res) => {
  try {
    const { fullName, email, password, confirmPassword, role } = req.body;

    // Field validation
    if (!fullName || !email || !password || !confirmPassword) {
      return res.status(400).json({ success: false, message: "All fields are required." });
    }
    if (fullName.trim().length < 2) {
      return res.status(400).json({ success: false, message: "Full name must be at least 2 characters." });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters." });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ success: false, message: "Passwords do not match." });
    }

    // Block admin registration via public endpoint
    if (role === "admin") {
      return res.status(403).json({ success: false, message: "Admin registration is not permitted." });
    }

    const allowedRoles = ["general", "pharma"];
    const userRole = allowedRoles.includes(role) ? role : "general";

    // Email uniqueness
    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ success: false, message: "Email is already registered." });
    }

    // Hash password
    const hashed = await bcrypt.hash(password, 12);

    const user = await User.create({
      fullName: fullName.trim(),
      email:    email.toLowerCase().trim(),
      password: hashed,
      role:     userRole,
    });

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role, fullName: user.fullName },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
    );

    return res.status(201).json({
      success: true,
      token,
      user: {
        id:       user._id,
        fullName: user.fullName,
        email:    user.email,
        role:     user.role,
      },
    });
  } catch (err) {
    console.error("[POST /api/auth/register]", err.message);
    res.status(500).json({ success: false, message: "Registration failed. Please try again." });
  }
});

// ── POST /api/auth/login ──────────────────────────────────────────────────────
router.post("/login", async (req, res) => {
  console.log("[LOGIN] login request received");
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      console.log("[LOGIN] missing email or password");
      return res.status(400).json({ success: false, message: "Email and password are required." });
    }

    const user = await User.findOne({ email: String(email).toLowerCase().trim() });
    
    if (!user) {
      console.log("[LOGIN] user not found");
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    console.log("[LOGIN] user found");

    const valid = await bcrypt.compare(String(password), user.password);
    
    if (!valid) {
      console.log("[LOGIN] password compare failure");
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    console.log("[LOGIN] password compare success");

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role, fullName: user.fullName },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
    );

    console.log("[LOGIN] token generated");
    console.log("[LOGIN] response sent");

    return res.json({
      success: true,
      token,
      user: {
        id:       user._id,
        fullName: user.fullName,
        email:    user.email,
        role:     user.role,
      },
    });
  } catch (err) {
    console.error("[POST /api/auth/login] exact thrown error:", err.message, err.stack);
    // Ensure we always return valid JSON even on error
    return res.status(500).json({ success: false, message: "Login failed. Please try again." });
  }
});

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get("/me", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }
    const token   = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    return res.json({
      success: true,
      user: {
        id:       user._id,
        fullName: user.fullName,
        email:    user.email,
        role:     user.role,
      },
    });
  } catch (err) {
    return res.status(401).json({ success: false, message: "Invalid or expired token." });
  }
});

// ── PUT /api/auth/change-password ──────────────────────────────────────────────
router.put("/change-password", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }
    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ success: false, message: "All fields are required." });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, message: "New password must be at least 8 characters." });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ success: false, message: "New passwords do not match." });
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) {
      return res.status(400).json({ success: false, message: "Incorrect current password." });
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    user.password = hashed;
    await user.save();

    return res.json({ success: true, message: "Password updated successfully." });
  } catch (err) {
    console.error("[PUT /api/auth/change-password]", err.message);
    res.status(500).json({ success: false, message: "Failed to change password." });
  }
});

module.exports = router;
