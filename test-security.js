const jwt = require("jsonwebtoken");

const SECRET = "orphaCareSuperSecretKey123456789";

async function run() {
  // 1. Fetch diseases (no auth) - simulates General/Pharma user
  console.log("=== Test 1: GET /api/diseases (no auth) ===");
  const r1 = await fetch("http://localhost:5000/api/diseases");
  const d1 = await r1.json();
  console.log("Status:", r1.status, "| Disease count:", d1.length, "| First:", d1[0]?.disease || "none");

  // 2. Try PUT without token (should 401/403)
  console.log("\n=== Test 2: PUT /api/diseases/:slug (no auth) ===");
  const slug = d1[0]?.slug;
  if (!slug) { console.log("No disease to test with."); return; }
  const form2 = new FormData();
  form2.append("title", "Hacked Title");
  form2.append("categories", JSON.stringify(["test"]));
  form2.append("targetAudience", "general");
  const r2 = await fetch(`http://localhost:5000/api/diseases/${slug}`, { method: "PUT", body: form2 });
  const d2 = await r2.json();
  console.log("Status:", r2.status, "| Message:", d2.message || d2.error);

  // 3. Try PUT with admin token (should 200)
  console.log("\n=== Test 3: PUT /api/diseases/:slug (with admin token) ===");
  const token = jwt.sign({ id: "test-admin-id", role: "admin" }, SECRET, { expiresIn: "1h" });
  const form3 = new FormData();
  form3.append("title", d1[0].disease);  // keep same name
  form3.append("categories", JSON.stringify(d1[0].categories || ["general"]));
  form3.append("targetAudience", d1[0].targetAudience || "general");
  const r3 = await fetch(`http://localhost:5000/api/diseases/${slug}`, {
    method: "PUT",
    headers: { "Authorization": `Bearer ${token}` },
    body: form3
  });
  const d3 = await r3.json();
  console.log("Status:", r3.status, "| Message:", d3.message || d3.error);
}
run().catch(console.error);
