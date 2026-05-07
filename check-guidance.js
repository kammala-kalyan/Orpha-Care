const fs = require('fs');
const html = fs.readFileSync('public/index.html', 'utf8');
const start = html.indexOf('id="view-guidance"');
const end = html.indexOf('id="view-regulatory"');
const chunk = html.substring(start, end);
const opens = (chunk.match(/<div\b[^>]*>/g) || []).length;
const closes = (chunk.match(/<\/div>/g) || []).length;
console.log('view-guidance opens:', opens, 'closes:', closes, 'diff:', opens - closes);
