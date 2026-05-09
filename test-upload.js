const fs = require("fs");
const jwt = require("jsonwebtoken");

async function run() {
  const form = new FormData();
  
  // Create a dummy docx file
  fs.writeFileSync("dummy.docx", Buffer.from("PK\x03\x04test"));
  const buffer = fs.readFileSync("dummy.docx");
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  
  form.append("docx", blob, "dummy.docx");
  form.append("title", "Test Title");
  form.append("targetAudience", "general");

  const token = jwt.sign({ id: "test", role: "admin" }, "orphaCareSuperSecretKey123456789", { expiresIn: "1h" });

  try {
    const res = await fetch("http://localhost:5000/upload", {
      method: "POST",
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
