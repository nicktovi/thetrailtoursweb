module.exports = async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return response.status(405).json({ error: 'Method not allowed.' });
  }

  const body = request.body || {};
  const name = String(body.name || '').trim().slice(0, 100);
  const email = String(body.email || '').trim().slice(0, 150);
  const phone = String(body.phone || '').trim().slice(0, 25);
  const interest = String(body.interest || '').trim().slice(0, 100);
  const message = String(body.message || '').trim().slice(0, 2000);
  if (body.website) return response.status(200).json({ ok: true });
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || message.length < 10) {
    return response.status(400).json({ error: 'Please check your name, email and message.' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.INQUIRY_TO_EMAIL;
  const from = process.env.INQUIRY_FROM_EMAIL || 'The Trail <onboarding@resend.dev>';
  if (!apiKey || !to) {
    return response.status(503).json({ error: 'Email is not configured yet. Set the inquiry email settings in Vercel.' });
  }

  try {
    const sent = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [to], reply_to: email,
        subject: `New The Trail inquiry: ${interest || 'General'}`,
        text: `Name: ${name}\nEmail: ${email}\nPhone: ${phone || 'Not provided'}\nInterest: ${interest || 'General'}\n\n${message}`
      })
    });
    if (!sent.ok) throw new Error(`Resend returned ${sent.status}`);
    return response.status(200).json({ ok: true });
  } catch (error) {
    console.error('Inquiry email failed:', error.message);
    return response.status(502).json({ error: 'We could not send your inquiry. Please try again.' });
  }
}
