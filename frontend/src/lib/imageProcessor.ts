export async function processImage(file: File) {
  if (!crypto.subtle) throw Error('请通过 HTTPS 或 localhost 上传')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const maxSide = Math.max(bitmap.width, bitmap.height)
    const scale = Math.min(1, 2560 / maxSide)
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw Error('无法创建画布')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) =>
          b?.type === 'image/webp'
            ? resolve(b)
            : reject(Error('无法生成 WebP')),
        'image/webp',
        0.86,
      ),
    )
    if (blob.size > 5242880) throw Error('压缩后超过 5 MiB')
    let thumb: Blob | undefined
    if (maxSide > 480) {
      try {
        const thumbCanvas = document.createElement('canvas')
        const thumbScale = 480 / maxSide
        thumbCanvas.width = Math.max(1, Math.round(bitmap.width * thumbScale))
        thumbCanvas.height = Math.max(1, Math.round(bitmap.height * thumbScale))
        const thumbContext = thumbCanvas.getContext('2d')
        if (thumbContext) {
          thumbContext.drawImage(
            bitmap,
            0,
            0,
            thumbCanvas.width,
            thumbCanvas.height,
          )
          const candidate = await new Promise<Blob | null>((resolve) =>
            thumbCanvas.toBlob((b) => resolve(b), 'image/webp', 0.8),
          )
          if (
            candidate &&
            candidate.type === 'image/webp' &&
            candidate.size < blob.size
          ) {
            thumb = candidate
          }
        }
      } catch {
        thumb = undefined
      }
    }
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await blob.arrayBuffer(),
    )
    return {
      blob,
      hash: Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join(''),
      thumb,
    }
  } finally {
    bitmap.close()
  }
}
