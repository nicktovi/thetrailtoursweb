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

  const updateLocalSky = () => {
    const hour = new Date().getHours();
    let phase = 'night';
    if (hour >= 5 && hour < 7) phase = 'dawn';
    else if (hour >= 7 && hour < 11) phase = 'morning';
    else if (hour >= 11 && hour < 15) phase = 'day';
    else if (hour >= 15 && hour < 17) phase = 'afternoon';
    else if (hour >= 17 && hour < 20) phase = 'sunset';
    else if (hour >= 20 && hour < 22) phase = 'twilight';
    document.body.dataset.localHour = String(hour).padStart(2, '0');
    document.body.dataset.skyPhase = phase;
  };
  updateLocalSky();
  window.setInterval(updateLocalSky, 60_000);

  document.querySelectorAll('.hero, .page-hero').forEach(scene => {
    const atmosphere = document.createElement('div');
    atmosphere.className = 'sky-atmosphere';
    atmosphere.setAttribute('aria-hidden', 'true');
    atmosphere.innerHTML = '<span class="sky-sun"></span><span class="sky-moon"></span><span class="sky-cloud sky-cloud-one"></span><span class="sky-cloud sky-cloud-two"></span><span class="sky-cloud sky-cloud-three"></span><span class="sky-horizon sky-horizon-back"></span><span class="sky-horizon sky-horizon-front"></span><span class="sky-tree sky-tree-one"></span><span class="sky-tree sky-tree-two"></span>';
    scene.prepend(atmosphere);
  });

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sceneTargets = document.querySelectorAll('main > section, main.error-page, main.narrow');
  if (!reduceMotion && 'IntersectionObserver' in window && sceneTargets.length) {
    const revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });

    const sunsetObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        entry.target.classList.toggle('sunset-active', entry.isIntersecting);
      });
    }, { threshold: 0, rootMargin: '-120px 0px -120px 0px' });

    sceneTargets.forEach(scene => {
      scene.classList.add('scroll-reveal', 'sunset-scene');
      revealObserver.observe(scene);
      sunsetObserver.observe(scene);

      scene.querySelectorAll('.card, .process article, .stat, .testimonial').forEach(item => {
        item.classList.add('scroll-reveal-item');
        revealObserver.observe(item);
      });
    });
  }
})();
