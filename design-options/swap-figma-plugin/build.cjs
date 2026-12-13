// Builds code.js from code.src.js, embedding the app icon and QU's logo as base64.
const fs = require('fs');
const path = require('path');
const here = __dirname;
const b64 = (p) => fs.readFileSync(p).toString('base64');
const src = fs.readFileSync(path.join(here, 'code.src.js'), 'utf8');
const out = src
  .replace('__ICON__', b64(path.join(here, '../../mobile-app/assets/images/icon.png')))
  .replace('__QU__', b64(path.join(here, 'qu.png')));
fs.writeFileSync(path.join(here, 'code.js'), out);
console.log('code.js', out.length);
