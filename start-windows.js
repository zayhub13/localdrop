import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { createApp, localURLs } from './server.js'

export async function startLocalDrop(preferredPort = 3030, host = '0.0.0.0') {
  const app = createApp({ host, port: preferredPort })
  try {
    await app.start()
    return app
  } catch (error) {
    await app.close()
    if (error.code !== 'EADDRINUSE' || !preferredPort) throw error
    // A preview may still be running. Pair only with this new server.
    return startLocalDrop(0, host)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server } = await startLocalDrop()
  const port = server.address().port
  const laptop = 'http://127.0.0.1:' + port
  const [phone] = localURLs(port, '0.0.0.0')
  console.log('\nLocalDrop is running. Keep this window open. Press Ctrl+C to stop.\n')
  console.log('  Laptop   ' + laptop)
  if (phone) {
    console.log('  Phone    ' + phone)
    console.log('\nScan the QR code in the new laptop tab while on the same Wi-Fi.')
    console.log('Waiting for another device to open the page...')
  } else {
    console.log('Connect to Wi-Fi and restart LocalDrop to pair a phone.')
  }
  server.on('request', (req) => {
    const { remoteAddress, localAddress } = req.socket
    if (req.method === 'GET' && req.url === '/' && remoteAddress !== localAddress) {
      console.log('Another device reached LocalDrop.')
    }
  })
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
    spawn('explorer.exe', [laptop], { windowsHide: true, stdio: 'ignore' }).on('error', () =>
      console.log('Open the laptop address above in your browser.'),
    )
  }
}
