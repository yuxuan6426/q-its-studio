// From EM Particle Virtual Lab (Apache-2.0). See NOTICE.
/**
 * AI 导览会话版本守卫。
 * 通过单调递增 session version 阻止旧异步响应写入新情景或新角色会话。
 */
export const isTutorSessionCurrent = (
  currentVersion: number,
  requestVersion: number,
) => currentVersion === requestVersion

export type TutorSessionGate = {
  capture: () => number
  accepts: (requestVersion: number) => boolean
  reset: (activeRequest?: AbortController | null) => number
}

export const createTutorSessionGate = (): TutorSessionGate => {
  let version = 0

  return {
    capture: () => version,
    accepts: (requestVersion) => isTutorSessionCurrent(version, requestVersion),
    reset: (activeRequest) => {
      // abort 会同步触发完成回调，必须先让旧请求失效。
      version += 1
      activeRequest?.abort()
      return version
    },
  }
}
