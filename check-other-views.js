const fs = require('fs');
const html = fs.readFileSync('public/index.html', 'utf8');

function checkBalance(startStr, endStr) {
  const start = html.indexOf(startStr);
  const end = html.indexOf(endStr);
  if (start === -1 || end === -1) {
    console.log(startStr, 'not found');
    return;
  }
  const chunk = html.substring(start, end);
  const opens = (chunk.match(/<div\b[^>]*>/g) || []).length;
  const closes = (chunk.match(/<\/div>/g) || []).length;
  console.log(startStr, 'opens:', opens, 'closes:', closes, 'diff:', opens - closes);
}

checkBalance('id="view-admin-home"', 'id="view-nonadmin-home"');
checkBalance('id="view-dashboard"', 'id="view-upload"');
checkBalance('id="view-upload"', 'id="view-list"');
checkBalance('id="view-detail"', 'id="view-guidance-static-detail"');
checkBalance('id="view-guidance-static-detail"', 'id="view-guidance"');
