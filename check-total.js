const fs = require('fs');
const html = fs.readFileSync('public/index.html', 'utf8');
const opens = (html.match(/<div\b[^>]*>/gs) || []).length;
const closes = (html.match(/<\/div>/g) || []).length;
console.log('Total opens:', opens, 'Total closes:', closes, 'Diff:', opens - closes);
