import test from 'node:test'
import assert from 'node:assert/strict'
import { DuplicateImage, storageError, uploadIssue } from '../src/lib/uploadFeedback.ts'

test('存储与管理服务的网络错误按阶段提示，不暴露签名地址', () => {
  const error = new TypeError('Failed to fetch?X-Amz-Signature=secret')
  for (const stage of ['original', 'thumbnail']) {
    const issue = uploadIssue(stage, error)
    assert.equal(issue.label, stage === 'original' ? '上传原图失败' : '上传缩略图失败')
    assert.match(issue.message, /网络.*CORS/)
    assert.doesNotMatch(issue.message, /secret|Failed to fetch/)
  }
  assert.match(uploadIssue('presign', error).message, /管理服务/)
  assert.match(uploadIssue('confirm', error).message, /刷新图库/)
  assert.doesNotMatch(uploadIssue('confirm', error).message, /CORS/)
})

test('存储 HTTP 错误保留状态码，入库失败保留服务端提示', () => {
  for (const code of [403, 412, 413, 500]) {
    assert.match(uploadIssue('original', storageError(code)).message, new RegExp('HTTP ' + code))
  }
  assert.match(uploadIssue('confirm', new Error('文件缺失或大小无效')).message, /文件缺失或大小无效/)
})

test('重复图片在预签名和入库时均跳过，处理失败单独显示', () => {
  for (const stage of ['presign', 'confirm']) {
    assert.equal(uploadIssue(stage, new DuplicateImage()).skipped, true)
  }
  assert.equal(uploadIssue('process', new Error('压缩后超过 5 MiB')).message, '压缩后超过 5 MiB')
  assert.match(uploadIssue('process', new DOMException('decode failed')).message, /损坏/)
})
