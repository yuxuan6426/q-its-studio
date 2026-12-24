import { directRequest, type DirectTask } from './provider.ts'
// Only this short-lived dedicated worker may contact the visitor's HTTPS endpoint.
self.onmessage = async ({ data }: MessageEvent<DirectTask>) => {
  if (new URL(data.access.base).origin === self.location.origin) {
    self.postMessage({ error: '请填写外部大模型开放平台的 API 地址。' })
    return
  }
  self.postMessage(await directRequest(data))
}
