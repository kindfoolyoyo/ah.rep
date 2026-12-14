export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Не удалось открыть изображение доски.'))
    image.src = src
  })
}

// Fixed board coordinates keep stroke widths and images identical for both participants.
export async function renderElements(canvas, elements, imageLoader = loadImage) {
  const images = new Map()
  await Promise.all(elements.filter(el => el.type === 'image').map(async el => {
    images.set(el.id, await imageLoader(el.src))
  }))
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  for (const el of elements) {
    ctx.save()
    if (el.type === 'image') {
      ctx.drawImage(images.get(el.id), el.x * canvas.width, el.y * canvas.height, el.w * canvas.width, el.h * canvas.height)
    } else if (el.type === 'text') {
      ctx.fillStyle = el.color || '#111827'
      const size = (el.font_size || 20) * canvas.width / 1200
      ctx.font = `${size}px Manrope, system-ui, sans-serif`
      ctx.textBaseline = 'top'
      String(el.text || '').split('\n').forEach((line, i) => ctx.fillText(line, el.x * canvas.width, el.y * canvas.height + i * size * 1.3))
    } else if (el.type === 'stroke') {
      ctx.globalCompositeOperation = el.tool === 'eraser' ? 'destination-out' : 'source-over'
      ctx.strokeStyle = el.color
      ctx.lineWidth = el.width * canvas.width / 1200
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      const first = el.points[0]
      ctx.moveTo(first.x * canvas.width, first.y * canvas.height)
      for (const p of el.points.slice(1)) ctx.lineTo(p.x * canvas.width, p.y * canvas.height)
      if (el.points.length === 1) ctx.lineTo(first.x * canvas.width + .1, first.y * canvas.height + .1)
      ctx.stroke()
    }
    ctx.restore()
  }
  ctx.save()
  ctx.globalCompositeOperation = 'destination-over'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.restore()
}
