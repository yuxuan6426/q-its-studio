import { publicAccess, publicSettings } from './public.mjs'
import { configuration } from './model.mjs'
import { join } from 'node:path'
import { compiler, compilerSettings } from './compiler.mjs'
import { broker, settings } from './cloud.mjs'
import { start, close } from './app.mjs'

const port = Number(process.env.QITS_PORT ?? 43189)
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('请选择 1024 到 65535 之间的回环端口。')
const published = process.argv.includes('--public')
if (!published && process.env.QITS_PUBLIC_ORIGIN) throw Error('公网配置需显式使用 --public')
const policy = published ? publicSettings() : null
const opts = policy
  ? settings({
      ...process.env,
      QITS_CLOUD_HOME: join(policy.home, 'jobs'),
      QITS_QPU_SHOTS: String(policy.caps.shots[0]),
    })
  : settings()
if (
  published &&
  ((process.env.QITS_CLOUD_KEY && !opts) || (process.env.QITS_MODEL_KEY && !configuration()))
)
  throw Error('请核对服务端的模型或天衍配置')
const compilerPool = compiler(compilerSettings())
const { server, url } = await start({
  publicGate: policy ? publicAccess(policy) : null,
  port,
  cloud: broker(opts),
  compilerPool,
})
// Advanced compilers are started by explicit requests and released after use.
console.log('Q-ITS ' + url + '/')
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => void close(server))
