export type UploadStage = 'process' | 'presign' | 'original' | 'thumbnail' | 'confirm'

export const uploadStages = {
  process: '处理图片',
  presign: '获取上传凭证',
  original: '上传原图',
  thumbnail: '上传缩略图',
  confirm: '确认入库',
} as const

export class DuplicateImage extends Error {}

export function storageError(status: number) {
  let hint = '请稍后重试'
  if (status === 401 || status === 403) hint = '请重新上传，若仍失败请检查存储权限和签名'
  if (status === 412) hint = '目标文件已存在，请重新选择图片上传'
  if (status === 413) hint = '文件过大，请压缩后重试'
  return new Error(`对象存储返回 HTTP ${status}，${hint}`)
}

export function uploadIssue(stage: UploadStage, error: unknown) {
  if (error instanceof DuplicateImage)
    return { skipped: true, label: '已跳过', message: '图库中已有相同图片，无需重复上传。' }

  const network = error instanceof TypeError
  let message: string
  if (stage === 'process' && (error instanceof DOMException || network)) {
    message = '无法读取图片，请检查文件是否损坏，或换用 JPG、PNG、WebP 图片。'
  } else if (network && (stage === 'original' || stage === 'thumbnail')) {
    message = '无法连接对象存储，请检查网络。若反复失败，请联系管理员检查存储桶的跨域配置（CORS）。'
  } else if (network) {
    message = '无法连接管理服务，请检查网络或服务状态。'
  } else {
    message = error instanceof Error && error.message ? error.message : '请稍后重试。'
  }
  if (stage === 'confirm')
    message = '图片已传到存储，但未能确认入库。' + message + ' 请先刷新图库核对，再决定是否重传。'
  return { skipped: false, label: uploadStages[stage] + '失败', message }
}
