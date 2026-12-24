# LocalDrop

Send files between two browsers on the same local network. Open LocalDrop on a laptop, scan the pairing code with a phone, and choose a file on either device. The receiver approves each file before the transfer starts.

![LocalDrop interface concept showing the desktop sender and phone receiver](docs/preview.png)

## Run

On Windows with Node.js 22.12 or newer, double-click **Start LocalDrop.cmd**. It installs missing dependencies on the first run and opens a new browser tab. Keep the terminal open and use the QR code in that new tab. If port 3030 is busy, the launcher picks a free port.

To start manually, install Node.js 22.12 or newer, then run these commands in the project folder.

```sh
npm ci
npm start
```

1. Open [LocalDrop](http://127.0.0.1:3030) on the computer running the server.
2. Connect both devices to the same trusted Wi-Fi. Scan the QR code with your phone’s camera. If the computer has several network adapters, select the Wi-Fi address below the QR code first.
3. Alternatively, open the network address printed below the QR code on the second device and enter the six-digit code from the first screen. Each unused invitation expires after five minutes.
4. Choose or drop files. The receiver can accept or decline each one. Select **Next file** after each transfer to continue through a batch.
5. Keep both tabs open. Either side can pause, resume or cancel. Use **Devices** to disconnect. Stop the server with Ctrl+C.

For a quick test on one computer, open the local page in two tabs and pair using the numeric code. Change the device names before pairing to tell the tabs apart.

### If the phone times out

Open the full **Phone** address shown by the Windows launcher, including the printed port and the `http://` prefix. The **Laptop** address only works on the computer. When the phone opens the page, the launcher prints **Another device reached LocalDrop**. If you see a timeout and no message, check that both devices are on the same Wi-Fi outside the guest network. To test another network, connect the laptop to your phone's hotspot, restart LocalDrop and scan the new QR code.

## How transfers work

- Node serves the app and coordinates one-to-one sessions over WebSockets. The QR image is generated locally. After installing dependencies, the app does not require internet access.
- **Direct** uses an ordered WebRTC data channel with 16 KiB chunks and a 1 MiB acknowledgement window. No external STUN or TURN server is configured.
- For direct transfers up to 128 MiB, the receiver saves a browser download. For larger direct transfers the receiving browser needs a writable file picker. A canceled save dialog returns to the request.
- **Via server** streams data through the host to a one-use HTTP download. The server stores no file on disk. This option requires explicit confirmation, including after a failed direct connection. The browser may prompt for a download location. Check its downloads list when finished.
- Pausing keeps the current connection alive. Reloading or losing the connection requires a new transfer. File history is not saved. The browser remembers only the device name and color preference.

## Network and privacy

The default server listens on all IPv4 interfaces on port 3030. Set `HOST=127.0.0.1` for a single-computer preview or change `PORT` before startup. LAN access depends on local network rules. Guest Wi-Fi can prevent devices from communicating with each other.

Use this project on a private network you trust. The default server uses HTTP. Pairing, filenames and the optional server transfer travel over that connection. Treat the pairing code as private, verify the paired device and only accept files you expect. Do not expose this server to the public internet.

## Tests

```sh
npm test
```

The tests run two jsdom clients against a temporary loopback server. They cover pairing, acceptance, rejection, queued transfers, pause and resume, interrupted downloads and fallback consent. The server-stream test compares real transferred bytes. The WebRTC tests use a simulated ordered channel. Check a physical phone and laptop separately for browser permissions and network compatibility.
