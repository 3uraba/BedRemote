// Only a real page visit uses up the code, not a camera app's link preview.
fetch(location.pathname, { method: 'POST' }).then(r => r.ok ? r.json() : Promise.reject()).then(r => location.replace(r.url))
  .catch(() => { document.getElementById('m').textContent = 'This code has been used or has run out. Scan the new one on the PC.'; });
