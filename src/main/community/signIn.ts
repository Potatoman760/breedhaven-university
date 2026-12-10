import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { t } from '../../shared/i18n'
import type { CommunityClient } from './client'

// A forwarded sign-in link redirects to the browser's own machine. The verifier stays in this process.
export async function localSignIn(client: CommunityClient, open: (url: string) => Promise<void>, signal: AbortSignal): Promise<string> {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('hex')
  const server = createServer()
  const stop = AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)])
  try {
    return await new Promise<string>((resolve, reject) => {
      const cancel = () => reject(new Error(t(signal.aborted ? 'community.signIn.stopped' : 'community.signIn.timedOut')))
      if (stop.aborted) return cancel()
      stop.addEventListener('abort', cancel, { once: true })
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (!address || typeof address === 'string') return cancel()
        const { port } = address
        let claimed = false
        server.on('request', (request, response) => {
          const code = request.url?.match(/^\/([a-f0-9]{64})\?code=([\w-]{43})$/)
          if (claimed || request.method !== 'GET' || request.headers.host !== `127.0.0.1:${port}` || code?.[1] !== challenge) {
            response.writeHead(404).end()
            return
          }
          claimed = true
          response.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' })
          response.end('Return to the game to finish signing in.')
          void client.exchange(verifier, code[2]).then(resolve, reject)
        })
        void open(client.signInPage(challenge, port)).catch(reject)
      })
    })
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
