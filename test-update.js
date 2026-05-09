const fs = require("fs");
const jwt = require("jsonwebtoken");

async function run() {
  const form = new FormData();
  
  form.append("title", "Test Title Update");
  form.append("targetAudience", "general");
  // No docx file
  // No image file
  
  const token = jwt.sign({ id: "test", role: "admin" }, "orphaCareSuperSecretKey123456789", { expiresIn: "1h" });

  try {
    // We need to fetch an existing slug first or just use a dummy
    // Since we have an empty DB or dummy, let's see what it returns
    const res = await fetch("http://localhost:5000/api/diseases/test-slug", {
      method: "PUT",
      headers: {
        "Authorization": "Bearer " + token,
      },
      body: form
    });
    const data = await res.json();
    console.log("Response:", res.status, data);
  } catch (e) {
    console.error("Fetch error:", e);
  }
}
run();
