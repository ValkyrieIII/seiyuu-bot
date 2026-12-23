export async function processImage(file: File) {
  if (!crypto.subtle) throw Error('请通过 HTTPS 或 localhost 上传')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height))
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
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await blob.arrayBuffer(),
    )
    return {
      blob,
      hash: Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join(''),
    }
  } finally {
    bitmap.close()
  }
}
