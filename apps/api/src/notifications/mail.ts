export async function sendMail(email: string, subject: string, text: string, key?: string) {
  const local = process.env.NODE_ENV !== 'production' && process.env.LOCAL_MAILPIT === '1'
  if (!local && (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM)) throw new Error('mail configuration')
  const result = await fetch(local ? 'http://127.0.0.1:8025/api/v1/send' : 'https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      ...(local ? {} : { Authorization: 'Bearer ' + process.env.RESEND_API_KEY }),
      ...(key && !local ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify(local
      ? { From: { Email: 'rep@example.test' }, To: [{ Email: email }], Subject: subject, Text: text }
      : { from: process.env.MAIL_FROM, to: [email], subject, text }),
  })
  if (!result.ok) throw new Error('mail delivery')
}
