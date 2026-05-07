const xlsx = require('xlsx');

try {
  const workbook = xlsx.readFile('diseases_domain_symptoms.xlsx');
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const data = xlsx.utils.sheet_to_json(sheet);
  
  console.log("Total rows:", data.length);
  console.log("Columns:", Object.keys(data[0] || {}));
  console.log("First 3 rows:", JSON.stringify(data.slice(0, 3), null, 2));
} catch(err) {
  console.error("Error reading excel:", err);
}
