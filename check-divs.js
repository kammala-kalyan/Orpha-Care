const fs = require('fs');
const html = fs.readFileSync('public/index.html', 'utf8');
const views = ['view-admin-home', 'view-nonadmin-home', 'view-list', 'view-guidance', 'view-regulatory', 'view-about', 'view-users', 'view-settings'];

views.forEach(v => {
  const start = html.indexOf('id="' + v + '"');
  const endText = 'end #' + v + ' ';
  let end = html.indexOf(endText);
  if(end === -1) end = html.indexOf('end #' + v + '-'); // check if we missed
  if(end === -1) end = html.indexOf('end #' + v + '-');
  
  // Actually, let's just find "end #" + v + " -->"
  end = html.indexOf('end #' + v + ' -->');

  if (start !== -1 && end !== -1) {
    const chunk = html.substring(start, end);
    const opens = (chunk.match(/<div\b[^>]*>/g) || []).length;
    const closes = (chunk.match(/<\/div>/g) || []).length;
    console.log(v, 'opens:', opens, 'closes:', closes, 'diff:', opens - closes);
  } else {
    console.log(v, 'NOT FOUND end tag');
  }
});
