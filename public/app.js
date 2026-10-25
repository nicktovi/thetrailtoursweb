(function () {
  'use strict';

  var toggle = document.getElementById('navToggle');
  var nav = document.getElementById('nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  var form = document.getElementById('applyForm');
  if (!form) return;

  var about = document.getElementById('about');
  var count = document.getElementById('count');
  var msg = document.getElementById('formMsg');
  var btn = document.getElementById('submitBtn');

  about.addEventListener('input', function () {
    count.textContent = about.value.length + ' / 1000';
  });

  function show(text, ok) {
    msg.textContent = text;
    msg.className = 'msg ' + (ok ? 'ok' : 'err');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var data = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      phone: form.phone.value.trim(),
      theme: form.theme.value,
      about: form.about.value.trim(),
      website: form.website.value,
      consent: form.consent.checked
    };

    if (!data.name || !data.email || !data.theme || !data.about) {
      show('Please fill in your name, email, the Trail you like and what you hope to get from it.', false);
      return;
    }
    if (!data.consent) {
      show('Please tick the box so we may contact you.', false);
      return;
    }

    btn.disabled = true;
    show('Sending...', true);

    fetch('/api/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(data)
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          return { ok: res.ok, body: body };
        });
      })
      .then(function (r) {
        if (r.ok) {
          form.reset();
          count.textContent = '0 / 1000';
          show('Thank you. We have your application and will be in touch soon.', true);
        } else {
          show(r.body.error || 'Something went wrong. Please try again later.', false);
        }
      })
      .catch(function () {
        show('We could not send that. Please check your connection and try again.', false);
      })
      .then(function () { btn.disabled = false; });
  });
})();
