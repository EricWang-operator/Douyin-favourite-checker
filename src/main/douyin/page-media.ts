function quietMediaInPage() {
  const pause = (node: EventTarget | null) => {
    if (node instanceof HTMLMediaElement) {
      node.muted = true
      node.pause()
    }
  }
  document.querySelectorAll('video, audio').forEach(pause)
  document.addEventListener('play', (event) => pause(event.target), true)
}

export const quietMediaScript = `(${quietMediaInPage.toString()})()`
