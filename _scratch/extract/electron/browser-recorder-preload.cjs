const { ipcRenderer } = require('electron')
window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  let recorder
  let pending = Promise.resolve()
  ipcRenderer.on('browser:recording-frame', async (_event, src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    if (!recorder) {
      canvas.width = image.width
      canvas.height = image.height
      recorder = new MediaRecorder(canvas.captureStream(5), {
        mimeType: 'video/webm;codecs=vp8',
        videoBitsPerSecond: 1500000,
      })
      recorder.ondataavailable = (event) => {
        const final = recorder.state === 'inactive'
        pending = pending.then(async () =>
          ipcRenderer.send('browser:recording-data', {
            bytes: new Uint8Array(await event.data.arrayBuffer()),
            final,
          }),
        )
      }
      recorder.onerror = () =>
        ipcRenderer.send('browser:recording-data', {
          error: 'Video encoder failed.',
        })
      recorder.start(1000)
    }
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  })
  ipcRenderer.on('browser:recording-stop', () => {
    if (recorder?.state === 'recording') recorder.stop()
    else
      ipcRenderer.send('browser:recording-data', {
        error: 'No frames were recorded.',
      })
  })
})
