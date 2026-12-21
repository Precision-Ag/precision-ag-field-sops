---
title: Submit a document
---

# :material-upload: Submit a document

Use this page to send a new or updated SOP document, or to ask for one to be removed.
Nothing goes live straight away. Brandon is notified, turns your document into
step-by-step pages, and you can check the draft before it is published.

!!! note "WHO CAN USE THIS"
    Uploads are limited to approved management accounts. If you get a "not set up" message, ask Brandon.

<form id="upload-form" class="upload-form">
  <p>
    <label for="u-kind"><b>What do you need?</b></label><br>
    <select id="u-kind" name="kind" required>
      <option value="add">Add a new document</option>
      <option value="replace">Replace an existing page</option>
      <option value="remove">Remove a page</option>
    </select>
  </p>
  <p>
    <label for="u-book"><b>Which book?</b></label><br>
    <select id="u-book" name="book" required>
      <option>DualEM</option><option>EM38</option><option>Gamma</option>
      <option>Grid Sampling</option><option>Strategics</option><option>Carbon</option>
      <option>Software</option><option>Equipment &amp; Repairs</option>
      <option>Tech Hygiene</option><option>New book</option>
    </select>
  </p>
  <p id="u-target-wrap" hidden>
    <label for="u-target"><b>Which page?</b> (title or link)</label><br>
    <input id="u-target" name="target" type="text" maxlength="200" style="width:100%;max-width:30rem">
  </p>
  <p id="u-files-wrap">
    <label for="u-files"><b>Files</b> (Word, PDF, PowerPoint, Excel, text or images, 25 MB each)</label><br>
    <input id="u-files" name="files" type="file" multiple
           accept=".docx,.pdf,.pptx,.xlsx,.md,.txt,.png,.jpg,.jpeg">
  </p>
  <p>
    <label for="u-notes"><b>Notes</b> (optional: what changed, who signed it off)</label><br>
    <textarea id="u-notes" name="notes" rows="4" maxlength="2000" style="width:100%;max-width:30rem"></textarea>
  </p>
  <p><button type="submit" class="md-button md-button--primary" id="u-send">Send</button></p>
  <p id="u-msg" role="status"></p>
</form>

<script>
(function () {
  var f = document.getElementById('upload-form');
  var kind = document.getElementById('u-kind');
  var msg = document.getElementById('u-msg');
  var btn = document.getElementById('u-send');
  function sync() {
    document.getElementById('u-target-wrap').hidden = kind.value === 'add';
    document.getElementById('u-files-wrap').hidden = kind.value === 'remove';
  }
  kind.addEventListener('change', sync); sync();
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    btn.disabled = true; msg.textContent = 'Sending...';
    fetch('/api/upload', { method: 'POST', body: new FormData(f), credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (x.ok) { msg.textContent = 'Sent. Reference ' + x.j.id + '. Brandon has been notified' + (x.j.emailed ? '.' : ' (email did not send; he will see it in the inbox).'); f.reset(); sync(); }
        else { msg.textContent = 'Not sent: ' + (x.j.error || 'unknown error'); }
      })
      .catch(function () { msg.textContent = 'Not sent: no connection. Try again when you have signal.'; })
      .then(function () { btn.disabled = false; });
  });
})();
</script>
