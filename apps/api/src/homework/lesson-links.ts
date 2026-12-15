type Kind = 'call' | 'board'

export function allowedHosts(kind: Kind) {
  const hosts = kind === 'call'
    ? process.env.LESSON_CALL_HOSTS ?? 'meet.google.com,zoom.us,telemost.yandex.ru'
    : process.env.LESSON_BOARD_HOSTS ?? 'miro.com,www.figma.com'
  return hosts.toLowerCase().split(',').map(host => host.trim()).filter(Boolean)
}

// Apply the current policy on read as well, including for previously stored links.
export function lessonUrl(value: unknown, kind: Kind): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value.trim())) return null
  const url = URL.parse(value.trim())
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null
  return allowedHosts(kind).includes(url.hostname) ? url.href : null
}
