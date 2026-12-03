(function () {
  'use strict';

  const toggle = document.getElementById('navToggle');
  const nav = document.getElementById('nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      document.body.classList.toggle('menu-open', open);
    });
    nav.addEventListener('click', event => {
      if (event.target.closest('a')) {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('menu-open');
      }
    });
  }

  document.querySelectorAll('[data-filter]').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-filter]').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      const filter = button.dataset.filter;
      document.querySelectorAll('[data-category]').forEach(card => {
        card.classList.toggle('hidden', filter !== 'all' && card.dataset.category !== filter);
      });
    });
  });

  document.querySelectorAll('.accordion-button').forEach(button => {
    button.addEventListener('click', () => {
      const expanded = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', String(!expanded));
    });
  });

  const modal = document.getElementById('inquiryModal');
  document.querySelectorAll('[data-open-inquiry]').forEach(button => {
    button.addEventListener('click', () => {
      const interest = document.getElementById('interest');
      if (interest && button.dataset.trip) interest.value = button.dataset.trip;
      if (modal && typeof modal.showModal === 'function') modal.showModal();
      else if (modal) modal.setAttribute('open', '');
    });
  });
  document.querySelectorAll('[data-close-modal]').forEach(button => {
    button.addEventListener('click', () => modal && modal.close());
  });
  if (modal) modal.addEventListener('click', event => {
    if (event.target === modal) modal.close();
  });

  document.querySelectorAll('[data-inquiry-form]').forEach(form => {
    const message = form.querySelector('.form-msg');
    const button = form.querySelector('[type="submit"]');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      data.website = form.website ? form.website.value : '';
      if (!data.name || !data.email || !data.message || data.message.length < 10) {
        message.textContent = 'Please complete all required fields.';
        message.className = 'form-msg err';
        return;
      }
      button.disabled = true;
      button.textContent = 'Sending…';
      message.textContent = '';
      try {
        const response = await fetch('/api/inquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'We could not send your inquiry.');
        form.reset();
        message.textContent = 'Thank you. Our travel team will be in touch shortly.';
        message.className = 'form-msg ok';
      } catch (error) {
        message.textContent = error.message;
        message.className = 'form-msg err';
      } finally {
        button.disabled = false;
        button.textContent = form.dataset.submitLabel || 'Send inquiry';
      }
    });
  });
})();
